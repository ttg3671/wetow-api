import express from "express";
import * as towController from "../controllers/tow.controllers.js";
import * as towValidator from "../validators/tow.validators.js";
import authMiddleware from "../middleware/auth.middleware.js";
import checkRole from "../middleware/role.middleware.js";
import { UserType } from "../utils/enums.js";

const router = express.Router();

// Apply auth middleware to all tow routes
router.use(authMiddleware);

// Restrict to TOW_COMPANY only
router.use(checkRole(UserType.ADMIN, UserType.TOW_COMPANY));

/**
 * Company Profile CRUD
 */
router.post("/company", towValidator.registerTowValidator, towController.registerTowCompany);
router.get("/companies", towValidator.paginationValidator, towController.getTowCompanies);
router.get("/company/:id", towValidator.idParamValidator, towController.getTowCompany);
router.get("/verification-status", towController.getVerificationStatus);
router.put("/company/:id", [...towValidator.idParamValidator, ...towValidator.registerTowValidator], towController.updateTowCompany);
router.delete("/company/:id", towValidator.idParamValidator, towController.deleteTowCompany);

/**
 * Compliance CRUD
 */
router.post("/compliance", towValidator.complianceValidator, towController.createCompliance);
router.get("/compliance/:id", towController.getCompliance);
router.put("/compliance/:id", [...towValidator.idParamValidator, ...towValidator.complianceValidator], towController.updateCompliance);

/**
 * Document Management CRUD
 */
router.post("/documents", towValidator.documentValidator, towController.createDocument);
router.get("/documents/:id", towValidator.idParamValidator, towController.getDocuments);
router.put("/documents", ...towValidator.documentValidator, towController.updateDocument);

/**
 * Service Configuration
 */
router.post("/tow-services", towValidator.serviceValidator, towController.createService);
router.get("/tow-services", towValidator.paginationValidator, towController.getServices);
router.put("/tow-services/:id", [...towValidator.idParamValidator, ...towValidator.serviceValidator], towController.updateService);

/**
 * Configuration & Service Management
 */
router.post("/config", towValidator.configValidator, towController.createConfig);
router.get("/config/:id", towValidator.idParamValidator, towController.getConfig);
router.put("/config/:id", [...towValidator.idParamValidator, ...towValidator.configValidator], towController.updateConfig);

/**
 * Truck Fleet Management CRUD
 */
router.get("/truck-types", towValidator.paginationValidator, towController.getTruckTypes);
router.get("/trucks/active", towValidator.paginationValidator, towController.getAllActiveTrucks);
router.post("/trucks", towValidator.truckValidator, towController.addTruck);
router.get("/trucks/all/:id", [...towValidator.idParamValidator, ...towValidator.paginationValidator], towController.getAllTrucks);
router.get("/trucks/:id", towValidator.idParamValidator, towController.getTruck);
router.put("/trucks/:id", [...towValidator.idParamValidator, ...towValidator.truckValidator], towController.updateTruck);
router.delete("/trucks/:id", towValidator.idParamValidator, towController.deleteTruck);

/**
 * Driver Management CRUD
 */
router.post("/drivers", towValidator.driverValidator, towController.addDriver);
router.get("/drivers/all/:id", [...towValidator.idParamValidator, ...towValidator.paginationValidator], towController.getAllDrivers);
router.get("/drivers/:id", towValidator.idParamValidator, towController.getDriver);
router.put("/drivers/:id", [...towValidator.idParamValidator, ...towValidator.driverValidator], towController.updateDriver);
router.delete("/drivers/:id", towValidator.idParamValidator, towController.deleteDriver);

/**
 * Nearby Requests & Bids
 */
// router.get("/nearby-requests", towValidator.nearbyRequestValidator, towController.getNearbyServiceRequests);
router.get("/bids", towValidator.paginationValidator, towController.getMyBids);
router.get("/bids/:id", towValidator.idParamValidator, towController.getBidById);
router.put("/bids/:id", [...towValidator.idParamValidator, ...towValidator.updateBidValidator], towController.updateBid);
router.delete("/bids/:id", towValidator.idParamValidator, towController.deleteBid);

export default router;
