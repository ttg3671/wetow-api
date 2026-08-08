import { body } from "express-validator";

export const bidPaymentValidator = [
  body("bidId").isInt().withMessage("Valid bid ID is required")
];

export const payoutValidator = [
  body("amountInCents").isInt({ min: 100 }).withMessage("Amount must be at least 100 cents ($1.00)"),
  body("providerId").optional().isInt().withMessage("Invalid provider ID")
];
