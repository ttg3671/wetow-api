import express from "express";
import authMiddleware from "../middleware/auth.middleware.js";
import checkRole from "../middleware/role.middleware.js";
import { UserType } from "../utils/enums.js";
import {
  addCustomerDetails,
  getCustomerDetails,
  updateCustomerDetails,
  createServiceRequest,
  getServiceRequest,
  updateServiceRequest,
  findNearbyProviders,
  getRequestBids,
  acceptBid,
  deleteServiceRequest,
  getVehicleMakes,
  getVehicleModels
} from "../controllers/customer.controllers.js";
import {
  addCustomerDetailsValidator,
  createServiceRequestValidator,
  idParamValidator,
  getBidsValidator,
  paginationValidator,
  getVehicleModelsValidator
} from "../validators/customer.validators.js";

const router = express.Router();

/**
 * Customer Profile CRUD
 */
router.post("/details", authMiddleware, checkRole(UserType.CUSTOMER), addCustomerDetailsValidator, addCustomerDetails);
router.get("/details", authMiddleware, checkRole(UserType.CUSTOMER), getCustomerDetails);
router.put("/details", authMiddleware, checkRole(UserType.CUSTOMER), addCustomerDetailsValidator, updateCustomerDetails);

/**
 * Service Request CRUD (No Delete)
 */

router.post("/service-requests", authMiddleware, checkRole(UserType.CUSTOMER), createServiceRequestValidator, createServiceRequest);

router.get("/service-requests/:id", authMiddleware, checkRole(UserType.CUSTOMER), idParamValidator, getServiceRequest);

/**
 * @route   PATCH /api/customer/service-requests/:id
 * @desc    Update a service request (e.g., status cancel)
 * @access  Private (Customer)
 */
router.put("/service-requests/:id", authMiddleware, checkRole(UserType.CUSTOMER), [ ...idParamValidator, ...createServiceRequestValidator ], updateServiceRequest);

/**
 * @route   GET /api/customer/service-requests/:id/nearby
 * @desc    Find providers within 50 miles of a specific service request
 * @access  Private (Customer)
 */
router.get("/service-requests/:id/nearby", authMiddleware, checkRole(UserType.CUSTOMER), [ ...idParamValidator, ...paginationValidator ], findNearbyProviders);

/**
 * @route   GET /api/customer/service-requests/:id/bids
 * @desc    Get all bids for a specific service request
 * @access  Private (Customer)
 * @query   filter (best_value, fastest_eta, budget, recommended)
 */
 router.get("/service-requests/:id/bids", authMiddleware, checkRole(UserType.CUSTOMER), [ ...idParamValidator, ...getBidsValidator, ...paginationValidator ], getRequestBids);

/**
 * @route   POST /api/customer/service-requests/:id/bids/:bidId/accept
 * @desc    Accept a specific bid and delete all other bids for that request
 * @access  Private (Customer)
 */
router.post("/service-requests/:id/bids/:bidId/accept", authMiddleware, checkRole(UserType.CUSTOMER), acceptBid);
router.post("/service-requests/:id/accept-bid", authMiddleware, checkRole(UserType.CUSTOMER), acceptBid);

router.delete("/service-requests/:id", authMiddleware, checkRole(UserType.CUSTOMER), idParamValidator, deleteServiceRequest);

/** 
 * Vehicle make and model route
 */
router.get("/vehicle-makes", authMiddleware, checkRole(UserType.CUSTOMER), paginationValidator, getVehicleMakes);
router.get("/vehicle-models/:make_id", authMiddleware, checkRole(UserType.CUSTOMER), getVehicleModelsValidator, getVehicleModels);

export default router;
