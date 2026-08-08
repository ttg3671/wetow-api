// workers/webhookWorker.js
import { Worker } from 'bullmq';
import Stripe from 'stripe';
import redisClient from '../config/redis.js';
import dbConnectionPromise from '../config/db.js';
import logger from '../libs/logger.js';
import { sendNotification } from '../utils/notificationHelper.js';
import { clearCache } from '../utils/cache.js';
import { withTransaction } from '../utils/paginationHelper.js';
import { STRIPE_SECRET_KEY } from '../config/env.js';

const stripe = new Stripe(STRIPE_SECRET_KEY);

const worker = new Worker('stripe-webhooks', async (job) => {
  const { event } = job.data;
  const { name } = job;
  const db = await dbConnectionPromise;

  logger.info(`Processing job ${job.id} of type ${name} (Event: ${event.type})`);

  try {
    if (name === 'onboarding-webhook') {
      await handleOnboardingWebhook(event, db);
    } else if (name === 'payment-webhook') {
      await handlePaymentWebhook(event, db);
    } else {
      logger.warn(`Unknown job name: ${name}`);
    }
  } catch (error) {
    logger.error(`Error processing job ${job.id}:`, error);
    throw error; // Rethrow to let BullMQ handle retries
  }
}, { 
  connection: redisClient,
  concurrency: 5 
});

async function handleOnboardingWebhook(event, db) {
  if (event.type === 'account.updated') {
    const account = event.data.object;
    if (account.details_submitted) {
      const stripeAccountId = account.id;
      const [result] = await db.query(
        "UPDATE tow_providers SET stripe_onboarding_complete = 1 WHERE stripe_account_id = ?",
        [stripeAccountId]
      );
      if (result.affectedRows > 0) {
        logger.info(`Provider ${stripeAccountId} marked as onboarding complete.`);
        const [[provider]] = await db.query(
          "SELECT user_id FROM tow_providers WHERE stripe_account_id = ? LIMIT 1",
          [stripeAccountId]
        );
        if (provider?.user_id) {
          await sendNotification(provider.user_id, {
            title: "Onboarding Complete",
            body: "Your Stripe onboarding is complete. You can now accept requests and receive payouts!",
            eventType: "onboarding_status",
            status: "complete"
          });
        }
      }
    }
  }
}

async function handlePaymentWebhook(event, db) {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      if (session.mode === 'payment') {
        const paymentIntent = await stripe.paymentIntents.retrieve(session.payment_intent, {
          expand: ['latest_charge.balance_transaction']
        });
        
        const { bidId, requestId, customerId, providerId, userId } = paymentIntent.metadata;
        const amountTotal = session.amount_total / 100;
        
        const charge = paymentIntent.latest_charge;
        const balanceTransaction = charge.balance_transaction;
        
        const stripeFee = balanceTransaction.fee / 100;
        const platformCommission = paymentIntent.application_fee_amount / 100;
        const providerPayout = amountTotal - platformCommission - stripeFee;

        await withTransaction(db, async (connection) => {
          const [payResult] = await connection.query(
            `INSERT INTO payments (request_id, customer_id, stripe_payment_intent_id, amount_total, status) 
             VALUES (?, ?, ?, ?, 'SUCCEEDED')`,
            [requestId, customerId, paymentIntent.id, amountTotal]
          );

          const paymentId = payResult.insertId;

          await connection.query(
            `INSERT INTO payout_ledger (payment_id, provider_id, total_amount, platform_commission, processing_fee, provider_payout, payout_status)
             VALUES (?, ?, ?, ?, ?, ?, 'PAID')`,
            [paymentId, providerId, amountTotal, platformCommission, stripeFee, providerPayout]
          );

          await connection.query("UPDATE bids SET status = 'ACCEPTED' WHERE id = ?", [bidId]);
          await connection.query("UPDATE bids SET status = 'REJECTED' WHERE request_id = ? AND id != ?", [requestId, bidId]);
          await connection.query("UPDATE service_requests SET status = 'ACCEPTED' WHERE id = ?", [requestId]);

          await clearCache(`payments:history:${userId}`);
          const [[provider]] = await connection.query("SELECT user_id FROM tow_providers WHERE id = ?", [providerId]);
          if (provider) {
            await clearCache(`payouts:history:${provider.user_id}`);
            if (provider.user_id) {
              await sendNotification(provider.user_id, {
                title: "Job Confirmed!",
                body: `Payment of $${amountTotal.toFixed(2)} received for Service Request #${requestId}.`,
                eventType: "payment_status",
                success: "true",
                bidId: bidId ? String(bidId) : "",
                requestId: requestId ? String(requestId) : ""
              });
            }
          }

          if (userId) {
            await sendNotification(userId, {
              title: "Payment Successful",
              body: "Your service is confirmed! The provider is on their way.",
              eventType: "payment_status",
              success: "true",
              bidId: bidId ? String(bidId) : ""
            });
          }
          logger.info(`Payment succeeded for Bid #${bidId}.`);
        });
      }
      break;
    }

    case 'checkout.session.async_payment_failed':
    case 'payment_intent.payment_failed': {
      const paymentIntent = event.data.object;
      const { bidId, userId, requestId, customerId } = paymentIntent.metadata || {};

      if (bidId) {
        await db.query(
          "INSERT INTO payments (request_id, customer_id, stripe_payment_intent_id, amount_total, status) VALUES (?, ?, ?, ?, 'FAILED')",
          [requestId, customerId, paymentIntent.id, paymentIntent.amount / 100]
        );
      }

      if (userId) {
        await sendNotification(userId, {
          title: "Payment Failed",
          body: "Your payment could not be processed. Please try again.",
          eventType: "payment_status",
          success: "false",
          bidId: bidId?.toString()
        });
      }
      break;
    }

    case 'checkout.session.expired': {
      const session = event.data.object;
      const { userId, bidId } = session.metadata || {};
      if (userId) {
        await sendNotification(userId, {
          title: "Session Expired",
          body: "Your payment session has expired.",
          eventType: "payment_status",
          success: "false",
          bidId: bidId?.toString()
        });
      }
      break;
    }
  }
}

worker.on('completed', (job) => {
  logger.info(`Job ${job.id} completed successfully`);
});

worker.on('failed', (job, err) => {
  logger.error(`Job ${job.id} failed with error: ${err.message}`);
});
