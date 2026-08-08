import { body, query, param } from "express-validator";

/**
 * Custom check for HTML/Script tags.
 * This MUST run before escape() to catch literal < and >.
 */
const noHtmlTags = (value) => {
  if (typeof value === 'string' && /<[^>]*>/g.test(value)) {
    throw new Error("HTML tags or scripts are not allowed");
  }
  return true;
};

export const registerMechanicValidator = [
  body("business_name").trim().notEmpty().withMessage("Business name is required").custom(noHtmlTags),
  body("dba").optional({ checkFalsy: true }).trim().custom(noHtmlTags),
  body("tax_id_pin").trim().notEmpty().withMessage("Tax ID/PIN is required").matches(/^[0-9-]+$/).withMessage("Tax ID can only contain numbers and hyphens").custom(noHtmlTags),
  body("business_address").trim().notEmpty().withMessage("Business address is required").custom(noHtmlTags),
  body("city").trim().notEmpty().withMessage("City is required").custom(noHtmlTags),
  body("state").trim().notEmpty().withMessage("State is required").custom(noHtmlTags),
  body("zip_code").trim().notEmpty().withMessage("Zip code is required").custom(noHtmlTags),
  body("phone")
    .trim()
    .notEmpty().withMessage("Phone is required")
    .matches(/^[0-9-]+$/).withMessage("Phone can only contain numbers and hyphens")
    .custom(noHtmlTags),
  body("email").optional({ checkFalsy: true }).isEmail().withMessage("Valid email is required").normalizeEmail(),
  body("website").optional({ checkFalsy: true }).isURL().withMessage("Valid website URL is required").trim(),
    body("logo")
      .optional({ checkFalsy: true })
      .isLength({ max: 255 }).withMessage("Logo must be under 255 characters")
      .matches(/^[a-zA-Z0-9/_-]+$/)
    .withMessage("Invalid logo format")
];

export const mechanicComplianceValidator = [
  body("mechanic_shop_id").trim().notEmpty().withMessage("ID is required").isInt().withMessage("ID is required"),
  body("license_number").trim().notEmpty().withMessage("License number is required").matches(/^[a-zA-Z0-9-]+$/).withMessage("License number can only contain letters, numbers, hyphens, and spaces").custom(noHtmlTags),
  body("license_expiry").isDate().withMessage("Valid license expiry date is required"),
  body("license_doc_url")
    .trim()
    .notEmpty()
    .withMessage("Valid license document URL is required")
    .matches(/^[a-zA-Z0-9/_-]+$/)
    .withMessage("Invalid image format"),
  body("insurance_provider").trim().notEmpty().withMessage("Insurance provider is required").custom(noHtmlTags),
  body("policy_number").trim().notEmpty().withMessage("Policy number is required").matches(/^[a-zA-Z0-9-]+$/).withMessage("Policy number can only contain letters, numbers, hyphens, and spaces").custom(noHtmlTags),
  body("insurance_cert_url").trim()
    .notEmpty()
    .withMessage("Valid insurance certificate URL is required")
    .matches(/^[a-zA-Z0-9/_-]+$/)
    .withMessage("Invalid iamge format")
];

export const idParamValidator = [
  param("id").isInt().withMessage("ID must be an integer")
];

export const paginationValidator = [
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Limit must be between 1 and 100"),
  query("cursor").optional().isInt().withMessage("Cursor must be an integer")
];

export const serviceValidator = [
  body("category").isIn(['MECHANIC']).withMessage("Invalid category"),
  body("service_name").trim().notEmpty().withMessage("Service name is required").custom(noHtmlTags)
];

export const getServicesValidator = [
    query("category").optional().isIn(['MECHANIC']).withMessage("Invalid category")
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

export const configValidator = [
  body("mechanic_shop_id").trim().notEmpty().isInt().withMessage("Valid Shop ID is required"),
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

