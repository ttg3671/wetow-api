import express from "express";
import * as adminController from "../controllers/admin.controllers.js";
import * as adminValidator from "../validators/admin.validators.js";
import authMiddleware from "../middleware/auth.middleware.js";
import checkRole from "../middleware/role.middleware.js";
import { UserType } from "../utils/enums.js";

const router = express.Router();

// Apply auth middleware to all admin routes
router.use(authMiddleware);

// Ensure only ADMIN users can access these routes
router.use(checkRole(UserType.ADMIN));

/**
 * User Management
 */
router.get("/users", [...adminValidator.paginationValidator, ...adminValidator.getUsersValidator], adminController.getUsers);
router.get("/users/:id", adminValidator.idParamValidator, adminController.getUserDetails);
router.get("/users/:id/companies", [...adminValidator.idParamValidator, ...adminValidator.paginationValidator], adminController.getUserCompanies);
router.get("/users/:id/shops", [...adminValidator.idParamValidator, ...adminValidator.paginationValidator], adminController.getUserShops);
router.get("/users/:id/companies/details", adminValidator.idParamValidator, adminController.getCompaniesDeatils);
router.get("/users/:id/shops/details", adminValidator.idParamValidator, adminController.getShopsDetails);

router.put("/users/:id/status", adminValidator.toggleStatusValidator, adminController.toggleUserStatus);
router.put("/users/:id/verify", adminValidator.toggleVerificationValidator, adminController.toggleVerificationStatus);
router.delete("/users/:id", adminValidator.idParamValidator, adminController.deleteUser);

/**
 * Service List Management
 */
router.post("/services", adminValidator.serviceValidator, adminController.createService);
router.get("/services", [...adminValidator.paginationValidator, ...adminValidator.getServicesValidator], adminController.getServices);
router.put("/services/:id", [...adminValidator.idParamValidator, ...adminValidator.updateServiceValidator], adminController.updateService);
router.delete("/services/:id", adminValidator.idParamValidator, adminController.deleteService);

/**
 * Truck Types Management
 */
router.post("/truck-types", adminValidator.truckTypeValidator, adminController.createTruckType);
router.get("/truck-types", adminValidator.paginationValidator, adminController.getTruckTypes);
router.put("/truck-types/:id", [...adminValidator.idParamValidator, ...adminValidator.truckTypeValidator], adminController.updateTruckType);
router.delete("/truck-types/:id", adminValidator.idParamValidator, adminController.deleteTruckType);

/**
 * Vehicle Makes Management
 */
router.post("/vehicle-makes", adminValidator.vehicleMakeValidator, adminController.createVehicleMake);
router.get("/vehicle-makes", adminValidator.paginationValidator, adminController.getVehicleMakes);
router.put("/vehicle-makes/:id", [...adminValidator.idParamValidator, ...adminValidator.vehicleMakeValidator], adminController.updateVehicleMake);
router.delete("/vehicle-makes/:id", adminValidator.idParamValidator, adminController.deleteVehicleMake);

/**
 * Vehicle Models Management
 */
router.post("/vehicle-models", adminValidator.vehicleModelValidator, adminController.createVehicleModel);
router.get("/vehicle-models/:make_id", [...adminValidator.paginationValidator, ...adminValidator.getVehicleModelsValidator], adminController.getVehicleModels);
router.put("/vehicle-models/:id", [...adminValidator.idParamValidator, ...adminValidator.updateVehicleModelValidator], adminController.updateVehicleModel);
router.delete("/vehicle-models/:id", adminValidator.idParamValidator, adminController.deleteVehicleModel);

export default router;

