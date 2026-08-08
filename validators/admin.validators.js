import { body, param, query } from "express-validator";
import { UserType } from "../utils/enums.js";

/**
 * Custom check for HTML/Script tags.
 * This MUST run before .escape() to catch literal < and >.
 */
const noHtmlTags = (value) => {
    if (typeof value === 'string' && /<[^>]*>/g.test(value)) {
        throw new Error("HTML tags or scripts are not allowed");
    }
    return true;
};

export const getUsersValidator = [
    query("user_type").optional().isIn(Object.values(UserType)).withMessage("Invalid user type")
];

export const paginationValidator = [
    query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Limit must be between 1 and 100"),
    query("cursor").optional().isInt().withMessage("Cursor must be an integer"),
    query("truck_limit").optional().isInt({ min: 1, max: 100 }).withMessage("Truck limit must be between 1 and 100"),
    query("truck_cursor").optional().isInt().withMessage("Truck cursor must be an integer"),
    query("driver_limit").optional().isInt({ min: 1, max: 100 }).withMessage("Driver limit must be between 1 and 100"),
    query("driver_cursor").optional().isInt().withMessage("Driver cursor must be an integer"),
    query("service_limit").optional().isInt({ min: 1, max: 100 }).withMessage("Service limit must be between 1 and 100"),
    query("service_cursor").optional().isInt().withMessage("Service cursor must be an integer"),
];

export const getServicesValidator = [
    query("category").optional().isIn(['TOWING', 'MECHANIC']).withMessage("Invalid category")
];

export const toggleStatusValidator = [
    param("id").isInt().withMessage("User ID must be an integer"),
    body("is_active").isBoolean().withMessage("is_active must be a boolean")
];

export const toggleVerificationValidator = [
    param("id").isInt().withMessage("User ID must be an integer"),
    body("is_verified").isBoolean().withMessage("is_verified must be a boolean")
];

export const serviceValidator = [
    body("category").isIn(['TOWING', 'MECHANIC']).withMessage("Invalid category"),
    body("service_name").trim().notEmpty().withMessage("Service name is required").custom(noHtmlTags).escape()
];

export const updateServiceValidator = [
    body("category").optional().isIn(['TOWING', 'MECHANIC']).withMessage("Invalid category"),
    body("service_name").optional().trim().notEmpty().withMessage("Service name cannot be empty").custom(noHtmlTags).escape()
];

export const truckTypeValidator = [
    body("name").trim().notEmpty().withMessage("Truck type name is required").custom(noHtmlTags).escape()
];

export const idParamValidator = [
    param("id").isInt().withMessage("ID must be an integer")
];

export const vehicleMakeValidator = [
    body("name").trim().notEmpty().withMessage("Vehicle make name is required").custom(noHtmlTags).escape()
];

export const vehicleModelValidator = [
    body("make_id").isInt().withMessage("Make ID must be an integer"),
    body("name").trim().notEmpty().withMessage("Vehicle model name is required").custom(noHtmlTags).escape()
];

export const getVehicleModelsValidator = [
    param("make_id").isInt().withMessage("Make ID must be an integer")
];

export const updateVehicleModelValidator = [
    body("make_id").optional().isInt().withMessage("Make ID must be an integer"),
    body("name").optional().trim().notEmpty().withMessage("Vehicle model name cannot be empty").custom(noHtmlTags).escape()
];

