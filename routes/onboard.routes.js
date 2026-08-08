import express from "express";
import { createOnboardLink, fetchStripeAccountDetails, stripeWebhookHandler } from "../controllers/onboarding.controllers.js";
import { onboardValidator } from "../validators/onboarding.validators.js";
import authMiddleware from "../middleware/auth.middleware.js";
import checkRole from "../middleware/role.middleware.js";
import { UserType } from "../utils/enums.js";

const router = express.Router();

router.post("/webhook", stripeWebhookHandler);

router.post("/onboard-provider", authMiddleware, checkRole(UserType.TOW_COMPANY, UserType.MECHANIC_SHOP), onboardValidator, createOnboardLink);

router.get("/account-details", authMiddleware, checkRole(UserType.TOW_COMPANY, UserType.MECHANIC_SHOP), fetchStripeAccountDetails);

export default router;