import { body, param, query } from "express-validator";
import { DocumentType, Status } from "../utils/enums.js";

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

export const registerTowValidator = [
  body("company_name").trim().notEmpty().withMessage("Company name is required").custom(noHtmlTags),
  body("dba").optional().trim().custom(noHtmlTags),
  body("business_phone")
    .trim()
    .notEmpty().withMessage("Business phone is required")
    .matches(/^[0-9-]+$/).withMessage("Phone can only contain numbers and hyphens")
    .custom(noHtmlTags),
  body("dispatch_phone")
    .trim()
    .notEmpty().withMessage("Dispatch phone is required")
    .matches(/^[0-9-]+$/).withMessage("Phone can only contain numbers and hyphens")
    .custom(noHtmlTags),
  body("billing_email").isEmail().withMessage("Valid billing email is required").normalizeEmail(),
  body("business_address").trim().notEmpty().withMessage("Business address is required").custom(noHtmlTags),
  body("city").trim().notEmpty().withMessage("City is required").custom(noHtmlTags),
  body("zip_code").trim().notEmpty().withMessage("Zip code is required").custom(noHtmlTags),
  body("logo")
    .optional({ checkFalsy: true })
    .isLength({ max: 255 }).withMessage("Logo must be under 255 characters")
    .matches(/^[a-zA-Z0-9/_-]+$/)
    .withMessage("Invalid logo format")
];

export const complianceValidator = [
  body("usdot_number")
    .trim()
    .notEmpty().withMessage("USDOT number is required")
    .isAlphanumeric().withMessage("USDOT number must be alphanumeric (no special characters)")
    .custom(noHtmlTags),
  body("mc_number")
    .trim()
    .notEmpty().withMessage("MC number is required")
    .isAlphanumeric().withMessage("MC number must be alphanumeric (no special characters)")
    .custom(noHtmlTags),
  body("company_id").trim().notEmpty().withMessage("Company ID is required").isInt().withMessage("Company ID must be an integer")
];

export const documentValidator = [
  body("company_id").trim().notEmpty().isInt().withMessage("Valid company ID is required"),
  body("documents").isArray({ min: 1 }).withMessage("At least one document is required"),
  body("documents.*.doc_type")
    .isIn(Object.values(DocumentType))
    .withMessage("Invalid document type"),
  body("documents.*.image_url")
    .trim()
    .notEmpty()
    .withMessage("Valid image URL is required")
    .matches(/^[a-zA-Z0-9/_-]+$/)
    .withMessage("Invalid image format")
];

export const configValidator = [
  body("company_id").trim().notEmpty().isInt().withMessage("Valid company ID is required"),
  body("service_radius_km").isInt({ min: 1 }).withMessage("Radius must be at least 1km"),
  body("availability_hours").isInt({ min: 1, max: 24 }).withMessage("Hours must be between 1 and 24"),
  // body("service_ids").isArray({ min: 1 }).withMessage("At least one service must be selected"),
  body("service_ids").isArray({ min: 1 }).withMessage("service_ids must be a non-empty array"),
  body("service_ids.*").isInt().withMessage("Each service ID must be an integer"),
  // Locations Array Validation
  body("locations").isArray({ min: 1 }).withMessage("At least one location is required"),
  
  // Validate each object INSIDE the locations array
  body("locations.*.latitude")
    .isDecimal()
    .withMessage("Each location must have a valid decimal latitude"),
    
  body("locations.*.longitude")
    .isDecimal()
    .withMessage("Each location must have a valid decimal longitude"),
    
  body("locations.*.state")
    .trim()
    .notEmpty()
    .withMessage("State is required for all locations")
    .custom(noHtmlTags)
    ,
    
  body("locations.*.country")
    .trim()
    .notEmpty()
    .withMessage("Country is required for all locations")
    .custom(noHtmlTags)
    
];

// export const shopServicesValidator = [
//   body("tow_company_id").trim().notEmpty().isInt().withMessage("Valid Tow Company ID is required"),
//   body("service_ids").isArray({ min: 1 }).withMessage("service_ids must be a non-empty array"),
//   body("service_ids.*").isInt().withMessage("Each service ID must be an integer")
// ];

// export const updateShopServicesValidator = [
//   body("service_ids").isArray().withMessage("service_ids must be an array"),
//   body("service_ids.*").isInt().withMessage("Each service ID must be an integer")
// ];


export const truckValidator = [
  body("unit_id").trim().notEmpty().withMessage("Unit ID is required").custom(noHtmlTags),
  body("truck_type_id").isInt().withMessage("Valid truck type ID is required"),
  body("capacity_tons").isDecimal().withMessage("Capacity in tons is required"),
  body("status").optional().isIn(Object.values(Status)).withMessage("Invalid status")
];

export const driverValidator = [
  body("full_name").trim().notEmpty().withMessage("Full name is required").custom(noHtmlTags),
  body("phone")
    .trim()
    .notEmpty().withMessage("Phone is required")
    .matches(/^[0-9-]+$/).withMessage("Phone can only contain numbers and hyphens")
    .custom(noHtmlTags),
  body("license_number").trim().notEmpty().withMessage("License number is required").custom(noHtmlTags),
  body("license_expiry").isDate().withMessage("Valid license expiry date is required"),
  body("assigned_truck_id").isInt().withMessage("Valid truck ID is required"),
  body("status").optional().isIn(Object.values(Status)).withMessage("Invalid status")
];

export const serviceValidator = [
  body("category").isIn(['TOWING']).withMessage("Invalid category"),
  body("service_name").trim().notEmpty().withMessage("Service name is required").custom(noHtmlTags)
];

export const idParamValidator = [
  param("id").isInt().withMessage("ID must be an integer")
];

export const paginationValidator = [
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Limit must be between 1 and 100"),
  query("cursor").optional().isInt().withMessage("Cursor must be an integer")
];

export const getServicesValidator = [
    query("category").optional().isIn(['TOWING']).withMessage("Invalid category")
];

export const nearbyRequestValidator = [
  query("latitude").isDecimal().withMessage("Valid latitude is required"),
  query("longitude").isDecimal().withMessage("Valid longitude is required"),
  query("zip_code").optional().trim().custom(noHtmlTags),
  query("state").optional().trim().custom(noHtmlTags),
  ...paginationValidator
];

export const updateBidValidator = [
  body("amount").isDecimal().withMessage("Valid amount is required"),
  body("estimated_arrival_time").isInt({ min: 1 }).withMessage("Arrival time must be at least 1 minute"),
  body("provider_notes").optional().trim().custom(noHtmlTags)
];

