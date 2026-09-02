import Stripe from "stripe";
import dbConnectionPromise from "../config/db.js";
import logger from "../libs/logger.js";
import { sendNotification } from "../utils/notificationHelper.js";
import { getOrSetCache, clearCache } from "../utils/cache.js";
import {
  STRIPE_SECRET_KEY,
  PAYMENT_ENDPOINT_SECRET,
  BASE_CUSTOMER_URL
} from "../config/env.js";

import {
  handleValidationErrors,
  createError
} from "../utils/validationHelper.js";

import {
  sendSuccess,
  asyncHandler,
  withTransaction
} from '../utils/paginationHelper.js';

const stripe = new Stripe(STRIPE_SECRET_KEY);
/**
 * Get Payment History (Customer)
 */
export const getPaymentHistory = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const cacheKey = `payments:history:${userId}`;

  const history = await getOrSetCache(cacheKey, async () => {
    const db = await dbConnectionPromise;
    const [data] = await db.query(
      `SELECT p.*, sr.service_type 
       FROM payments p
       JOIN service_requests sr ON p.request_id = sr.id
       JOIN customers c ON p.customer_id = c.id
       WHERE c.user_id = ? ORDER BY p.created_at DESC`,
      [userId]
    );
    return data;
  }, 300);

  return sendSuccess(res, history);
});

/**
 * Get Payout History (Provider)
 */
export const getPayoutHistory = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const cacheKey = `payouts:history:${userId}`;

  const history = await getOrSetCache(cacheKey, async () => {
    const db = await dbConnectionPromise;
    const [data] = await db.query(
      `SELECT pl.*, p.amount_total, sr.service_type
       FROM payout_ledger pl
       JOIN payments p ON pl.payment_id = p.id
       JOIN service_requests sr ON p.request_id = sr.id
       JOIN tow_providers tp ON pl.provider_id = tp.id
       WHERE tp.user_id = ? ORDER BY pl.created_at DESC`,
      [userId]
    );
    return data;
  }, 300);

  return sendSuccess(res, history);
});

/**
 * Initiate Payment for a Bid
...
 * Creates a Stripe Checkout Session for a specific bid.
 * Implements a 20/80 split (80% to provider, 20% to platform).
 */
export const createBidPaymentSession = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const { bidId } = req.body;
  const userId = req.user.id;
  const db = await dbConnectionPromise;

  // 1. Fetch Bid, Request, and Provider details
  const [[bid]] = await db.query(
    `SELECT b.id, b.amount, b.request_id, b.provider_id, 
            sr.customer_id, sr.service_type,
            tp.stripe_account_id, tp.stripe_onboarding_complete,
            c.user_id as customer_user_id,
            u.email as customer_email,
            c.user_id as socket_id
     FROM bids b
     JOIN service_requests sr ON b.request_id = sr.id
     JOIN tow_providers tp ON b.provider_id = tp.user_id
     JOIN customers c ON sr.customer_id = c.id
     JOIN users u ON c.user_id = u.id
     WHERE b.id = ? AND b.status = 'PENDING'`,
    [bidId]
  );

  if (!bid) {
    throw createError("Bid not found or already processed.", 404);
  }

  if (bid.customer_user_id !== userId) {
    throw createError("You are not authorized to pay for this bid.", 403);
  }

  if (!bid.stripe_account_id || !bid.stripe_onboarding_complete) {
    throw createError("Provider is not set up to receive payments.", 400);
  }

  // 2. Calculate Math
  const totalAmount = parseFloat(bid.amount);
  const platformCommission = totalAmount * 0.20; // 20%
  
  // Stripe works in cents
  const amountInCents = Math.round(totalAmount * 100);
  const applicationFeeInCents = Math.round(platformCommission * 100);

  // 3. Create Stripe Checkout Session
  const session = await stripe.checkout.sessions.create({
    payment_method_types: ['card'],
    line_items: [{
      price_data: {
        currency: 'usd',
        product_data: {
          name: `${bid.service_type} Service - Bid #${bid.id}`,
          description: `Service request #${bid.request_id}`,
        },
        unit_amount: amountInCents,
      },
      quantity: 1,
    }],
    mode: 'payment',
    customer_email: bid.customer_email,
    payment_intent_data: {
      application_fee_amount: applicationFeeInCents,
      transfer_data: {
        destination: bid.stripe_account_id,
      },
      metadata: {
        bidId: bid.id.toString(),
        requestId: bid.request_id.toString(),
        customerId: bid.customer_id.toString(),
        providerId: bid.provider_id.toString(),
        userId: userId.toString()
      }
    },
    success_url: `${BASE_CUSTOMER_URL}/payment-success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${BASE_CUSTOMER_URL}/payment-cancelled`,
  });

  return sendSuccess(res, { url: session.url });
});

/**
 * Request Instant Payout
 * Triggers an immediate payout to the connected account's bank/debit card.
 * If no providerId is passed and user is ADMIN, it triggers a platform payout.
 */
export const requestInstantPayout = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const { providerId, amountInCents } = req.body;
  const userId = req.user.id;
  const userType = req.user.user_type;
  const db = await dbConnectionPromise;

  let stripeAccountId = null;

  // 1. Identify target account
  if (userType === 'ADMIN' && !providerId) {
    // Platform payout (Admin withdrawing platform commission)
    // Uses the platform's primary balance (no stripeAccount header needed)
  } else {
    // Provider payout
    // If providerId is passed (Admin acting), use it. Otherwise use authenticated userId.
    const query = providerId 
      ? "SELECT stripe_account_id FROM tow_providers WHERE id = ? LIMIT 1"
      : "SELECT stripe_account_id FROM tow_providers WHERE user_id = ? LIMIT 1";
    
    const [[provider]] = await db.query(query, [providerId || userId]);

    if (!provider?.stripe_account_id) {
      throw createError("Stripe account not found or not connected.", 404);
    }
    stripeAccountId = provider.stripe_account_id;
  }

  try {
    // 2. Trigger the Instant Payout via Stripe
    const payout = await stripe.payouts.create({
      amount: amountInCents,
      currency: 'usd',
      method: 'instant',
    }, stripeAccountId ? { stripeAccount: stripeAccountId } : {});

    // 3. Update Payout Ledger if it was a provider payout
    if (stripeAccountId) {
      await db.query(
        "UPDATE payout_ledger SET payout_status = 'PAID' WHERE provider_id = (SELECT id FROM tow_providers WHERE stripe_account_id = ?) AND payout_status = 'PENDING'",
        [stripeAccountId]
      );
      // Clear cache
      await clearCache(`payouts:history:${userId}`);
    }

    return sendSuccess(res, { payoutId: payout.id }, "Instant payout processed successfully.");
  } catch (err) {
    logger.error("Instant payout failed: ", err.message);
    throw createError(err.message, 400);
  }
});

import { webhookQueue } from "../libs/queue.js";

/**
 * Handle Stripe Webhooks
 */
export const stripe_webhook = async (req, res) => {
  logger.info("Payment Webhook Received");
  const sig = req.headers['stripe-signature'];
  let event;

  if (!req.body || req.body.length === 0) {
    logger.error("Webhook Error: Empty request body");
    return res.status(400).send("Webhook Error: Empty body");
  }

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      PAYMENT_ENDPOINT_SECRET
    );
    
    logger.info(`Payment Webhook Verified: ${event.type}`);

    // Queue the job
    await webhookQueue.add('payment-webhook', { event });
    
    return res.json({ received: true });
  } catch (err) {
    logger.error(`Webhook Signature verification failed: ${err.message}`);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }
};
