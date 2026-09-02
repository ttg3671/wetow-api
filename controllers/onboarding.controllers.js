import dbConnectionPromise from "../config/db.js";
import { asyncHandler, sendSuccess } from '../utils/paginationHelper.js';
import { handleValidationErrors, createError } from "../utils/validationHelper.js";
import Stripe from "stripe";
import logger from "../libs/logger.js";
import {
  BASE_DRIVER_URL,
  STRIPE_SECRET_KEY,
  ONBOARD_ENDPOINT_SECRET
} from "../config/env.js";
const stripe = new Stripe(STRIPE_SECRET_KEY);

import { webhookQueue } from "../libs/queue.js";

export const createOnboardLink = asyncHandler(async (req, res) => {
    handleValidationErrors(req);

    const { providerId, userType } = req.body; // Pass userType (TOW_COMPANY or MECHANIC_SHOP) from frontend
    const db = await dbConnectionPromise;

    // 1. Check if the provider already has a Stripe Account ID to prevent duplicates
    const [[provider]] = await db.query(
        "SELECT stripe_account_id FROM tow_providers WHERE id = ?",
        [providerId]
    );

    let stripeAccountId = provider?.stripe_account_id;
    let businessData = {};

    // 2. Fetch business details based on the user type
    if (userType === 'TOW_COMPANY') {
        const [[tow]] = await db.query(
            "SELECT company_name as name, billing_email as email, business_phone as phone, city, zip_code FROM tow_companies WHERE provider_id = ?",
            [providerId]
        );
        businessData = tow;
    } else if (userType === 'MECHANIC_SHOP') {
        const [[mech]] = await db.query(
            "SELECT business_name as name, email, phone, city, zip_code FROM mechanic_shops WHERE provider_id = ?",
            [providerId]
        );
        businessData = mech;
    }

    if (!businessData) {
        throw createError("Business details not found. Please complete your profile first.", 404);
    }

    // 3. Create Stripe Account only if it doesn't exist yet
    if (!stripeAccountId) {
        const account = await stripe.accounts.create({
            type: 'express',
            email: businessData.email,
            business_type: 'company',
            company: {
                name: businessData.name,
                phone: businessData.phone,
                address: {
                    city: businessData.city,
                    postal_code: businessData.zip_code,
                }
            },
            capabilities: {
                card_payments: { requested: true },
                transfers: { requested: true },
            },
            metadata: { providerId: providerId.toString() }
        });

        stripeAccountId = account.id;

        // Save the new stripe_account_id
        await db.query("UPDATE tow_providers SET stripe_account_id = ? WHERE id = ?", [stripeAccountId, providerId]);
    }

    // 4. Create the Onboarding Link
    // Note: Use a specific refresh_url and return_url that matches your Flutter/React routing
    const accountLink = await stripe.accountLinks.create({
        account: stripeAccountId,
        refresh_url: `${BASE_DRIVER_URL}/account-reauth`, 
        return_url: `${BASE_DRIVER_URL}/account-details`,
        type: 'account_onboarding',
    });

    return sendSuccess(res, accountLink.url);
});

export const fetchStripeAccountDetails = asyncHandler(async (req, res) => {
    handleValidationErrors(req);

    const db = await dbConnectionPromise;
    const userId = req.user.id;

    // Fetch provider details from tow_providers table using user_id
    const [[provider]] = await db.query(
        "SELECT id, user_id, stripe_account_id, stripe_onboarding_complete, is_verified FROM tow_providers WHERE user_id = ? LIMIT 1",
        [userId]
    );

    if (!provider) {
        throw createError("Provider account not found.", 404);
    }

    let stripeAccountDetails = null;
    let stripeOnboardingComplete = provider.stripe_onboarding_complete;

    if (provider.stripe_account_id) {
        try {
            const account = await stripe.accounts.retrieve(provider.stripe_account_id);

            const detailsSubmitted = account.details_submitted ? 1 : 0;

            if (detailsSubmitted !== provider.stripe_onboarding_complete) {
                await db.query(
                    "UPDATE tow_providers SET stripe_onboarding_complete = ? WHERE id = ?",
                    [detailsSubmitted, provider.id]
                );
                stripeOnboardingComplete = detailsSubmitted;
            }

            stripeAccountDetails = {
                id: account?.id,
                email: account?.email,
                country: account?.country,
                chargesEnabled: account?.charges_enabled,
                payoutsEnabled: account?.payouts_enabled,
                requirements: account?.requirements?.alternatives
            };
        } catch (stripeErr) {
            logger.error(`Failed to retrieve Stripe Account ${provider.stripe_account_id}: ${stripeErr.message}`);
        }
    }

    return sendSuccess(res, {
        provider_id: provider.id,
        user_id: provider.user_id,
        stripe_account_id: provider.stripe_account_id,
        stripe_onboarding_complete: !!stripeOnboardingComplete,
        is_verified: !!provider.is_verified,
        stripe_details: stripeAccountDetails
    }, "Stripe account details retrieved successfully.");
});

export const stripeWebhookHandler = asyncHandler(async (req, res) => {
    logger.info("Onboarding Webhook Received");

    const sig = req.headers['stripe-signature'];
    let event;

    if (!req.body || req.body.length === 0) {
        logger.error("Webhook Error: Empty request body");
        return res.status(400).send("Webhook Error: Empty body");
    }

    try {
        // Verify the event came from Stripe
        event = stripe.webhooks.constructEvent(
            req.body, 
            sig, 
            ONBOARD_ENDPOINT_SECRET
        );
        
        logger.info(`Onboarding Webhook Verified: ${event.type}`);

        // Queue the job
        await webhookQueue.add('onboarding-webhook', { event });

        return res.json({ received: true });
    } catch (err) {
        logger.error(`Webhook Signature verification failed: ${err.message}`);
        return res.status(400).send(`Webhook Error: ${err.message}`);
    }
});