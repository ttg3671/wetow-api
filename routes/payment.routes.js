import express from "express";
import { createBidPaymentSession, stripe_webhook, getPaymentHistory, getPayoutHistory, requestInstantPayout } from "../controllers/payment.controllers.js";
import { bidPaymentValidator, payoutValidator } from "../validators/payment.validators.js";
import authMiddleware from "../middleware/auth.middleware.js";
import checkRole from "../middleware/role.middleware.js";
import { UserType } from "../utils/enums.js";

const router = express.Router();

/**
 * @route   POST /api/v1/payments/create-bid-session
 * @desc    Create a Stripe Checkout Session for a bid
 * @access  Private (Customer)
 */
router.post("/create-bid-session", authMiddleware, checkRole(UserType.CUSTOMER), bidPaymentValidator, createBidPaymentSession);

/**
 * @route   GET /api/v1/payments/history
 * @desc    Get payment history for customer
 * @access  Private (Customer)
 */
router.get("/history", authMiddleware, checkRole(UserType.CUSTOMER), getPaymentHistory);

/**
 * @route   GET /api/v1/payments/payouts
 * @desc    Get payout history for provider
 * @access  Private (TOW_COMPANY, MECHANIC_SHOP)
 */
router.get("/payouts", authMiddleware, checkRole(UserType.TOW_COMPANY, UserType.MECHANIC_SHOP), getPayoutHistory);

/**
 * @route   POST /api/v1/payments/request-instant-payout
 * @desc    Request an instant payout to bank/card
 * @access  Private (Admin, Provider)
 */
router.post("/request-instant-payout", authMiddleware, checkRole(UserType.ADMIN, UserType.TOW_COMPANY, UserType.MECHANIC_SHOP), payoutValidator, requestInstantPayout);

/**
 * @route   POST /api/v1/payments/webhook
 * @desc    Webhook for handling direct bid payments
 */
router.post("/webhook", stripe_webhook);

export default router;
