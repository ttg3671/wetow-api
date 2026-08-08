import { body } from "express-validator";

export const onboardValidator = [
  body("providerId").isInt().withMessage("Valid provider ID is required"),
  body("userType").isIn(['TOW_COMPANY', 'MECHANIC_SHOP']).withMessage("Invalid user type")
];
