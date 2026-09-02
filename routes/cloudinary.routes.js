import express from "express";
import { getSignature, deleteAsset } from "../controllers/cloudinary.controller.js";
import authMiddleware from "../middleware/auth.middleware.js";
import checkRole from "../middleware/role.middleware.js";
import { UserType } from "../utils/enums.js";
import * as cloudinaryValidators from "../validators/cloudinary.validators.js";

const router = express.Router();

router.use(authMiddleware);

// Ensure only ADMIN users can access these routes
router.use(checkRole(UserType.ADMIN, UserType.TOW_COMPANY, UserType.MECHANIC_SHOP, UserType.CUSTOMER));

/**
 * Route to generate a signed Cloudinary upload signature.
 */
router.post('/signature', cloudinaryValidators.getSignatureValidator, getSignature);

/**
 * Route to delete an asset from Cloudinary.
 */
router.post('/delete', cloudinaryValidators.deleteAssetValidator, deleteAsset);

export default router;