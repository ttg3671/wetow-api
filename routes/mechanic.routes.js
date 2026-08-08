import express from "express";
import * as mechanicController from "../controllers/mechanic.controllers.js";
import * as mechanicValidator from "../validators/mechanic.validators.js";
import authMiddleware from "../middleware/auth.middleware.js";
import checkRole from "../middleware/role.middleware.js";
import { UserType } from "../utils/enums.js";

const router = express.Router();

// Apply auth middleware
router.use(authMiddleware);

// Restrict to MECHANIC_SHOP only
router.use(checkRole(UserType.ADMIN, UserType.MECHANIC_SHOP));

/**
 * Mechanic Shop Profile CRUD
 */
router.post("/shop", mechanicValidator.registerMechanicValidator, mechanicController.registerMechanicShop);
router.get("/shops", mechanicValidator.paginationValidator, mechanicController.getMechanicShops);
router.get("/shop/:id", mechanicValidator.idParamValidator, mechanicController.getMechanicShop);
router.get("/verification-status", mechanicController.getVerificationStatus);
router.put("/shop/:id", [...mechanicValidator.idParamValidator, ...mechanicValidator.registerMechanicValidator], mechanicController.updateMechanicShop);
router.delete("/shop/:id", mechanicValidator.idParamValidator, mechanicController.deleteMechanicShop);

/**
 * Global Service List (Admin only can create/edit, both can view)
 */
router.post("/mechanical-services", mechanicValidator.serviceValidator, mechanicController.createService);
router.get("/mechanical-services", mechanicValidator.paginationValidator, mechanicController.getServices);
router.put("/mechanical-services/:id", [...mechanicValidator.idParamValidator, ...mechanicValidator.serviceValidator], mechanicController.updateService);
router.delete("/mechanical-services/:id", mechanicValidator.idParamValidator, mechanicController.deleteService);

/**
 * Configuration & Service Management
 */
router.post("/config", mechanicValidator.configValidator, mechanicController.createConfig);
router.get("/config/:id", mechanicValidator.idParamValidator, mechanicController.getConfig);
router.put("/config/:id", [...mechanicValidator.idParamValidator, ...mechanicValidator.configValidator], mechanicController.updateConfig);

/**
 * Compliance & Docs CRUD
 */
router.post("/compliance", mechanicValidator.mechanicComplianceValidator, mechanicController.createMechanicCompliance);
router.get("/compliance/:id", mechanicValidator.idParamValidator, mechanicController.getMechanicCompliance);
router.put("/compliance/:id", [...mechanicValidator.idParamValidator, ...mechanicValidator.mechanicComplianceValidator], mechanicController.updateMechanicCompliance);

/**
 * Nearby Requests & Bids
 */
// router.get("/nearby-requests", mechanicValidator.nearbyRequestValidator, mechanicController.getNearbyServiceRequests);
router.get("/bids", mechanicValidator.paginationValidator, mechanicController.getMyBids);
router.get("/bids/:id", mechanicValidator.idParamValidator, mechanicController.getBidById);
router.put("/bids/:id", [...mechanicValidator.idParamValidator, ...mechanicValidator.updateBidValidator], mechanicController.updateBid);
router.delete("/bids/:id", mechanicValidator.idParamValidator, mechanicController.deleteBid);

export default router;
