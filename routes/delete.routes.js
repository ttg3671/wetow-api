import express from "express";
import { userAccount } from "../controllers/delete.controllers.js";
import authMiddleware from "../middleware/auth.middleware.js";

const router = express.Router();

// Apply auth middleware
router.use(authMiddleware);

/**
 * @route   DELETE /api/v1/delete/account
 * @desc    Delete the authenticated user's account
 * @access  Private
 */
router.delete("/account", userAccount);

export default router;
