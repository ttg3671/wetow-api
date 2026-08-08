import { body } from "express-validator";
import { UserType } from "../utils/enums.js";

const noHtmlTags = (value) => {
    if (typeof value === 'string' && /<[^>]*>/g.test(value)) {
        throw new Error("HTML tags or scripts are not allowed");
    }
    return true;
};

export const signUpValidator = [
  body("email")
    .trim()
    .toLowerCase()
    .notEmpty().withMessage("Email is required")
    .bail().isEmail().withMessage("Invalid email format")
    .normalizeEmail(),

  body("user_type").trim().toUpperCase()
    .notEmpty().withMessage("User type is required").bail()
    .isIn(Object.values(UserType)).withMessage("Invalid user type"),
  
  body("password")
    .if((value, { req }) => req.body.user_type.toUpperCase() !== UserType.CUSTOMER.toUpperCase())
    .notEmpty().withMessage("Password is required").bail()
    .isLength({ min: 6 }).withMessage("Password must be at least 6 characters long").bail()
    .custom(noHtmlTags),

  body("cpassword")
    .if((value, { req }) => req.body.user_type.toUpperCase() !== UserType.CUSTOMER.toUpperCase())
	  .notEmpty()
	  .withMessage("Confirm password is required")
    .bail()
	  .custom((value, { req }) => {
	    if (value !== req.body.password) {
	      throw new Error("Passwords do not match");
	    }
	    return true;
	  }).bail()
    .custom(noHtmlTags),

  body("device_id")
    .trim()
    .notEmpty()
    .withMessage("Device ID is required")
    .bail()
    .isLength({ max: 10 })
    .withMessage("Device ID must not exceed 10 characters")
    .bail()
    .matches(/^[A-Za-z0-9-]+$/)
    .withMessage("Device ID contains invalid characters"),

  body("fcm_token")
    .optional({ nullable: true, checkFalsy: true }),

  body("device_type")
    .trim()
    .notEmpty()
    .withMessage("Device Type is required")
    .bail()
    .toUpperCase()
    .isIn(['ANDROID', 'IOS', 'WEB'])
    .withMessage("Invalid device type")
];

export const signInValidator = [
  body("email")
    .trim().toLowerCase()
    .notEmpty().withMessage("Email is required")
    .bail().isEmail().withMessage("Invalid email format")
    .normalizeEmail(),
  
  body("password")
    .if((value, { req }) => req.body.user_type.toUpperCase() !== UserType.CUSTOMER.toUpperCase())
    .notEmpty().withMessage("Password is required").bail()
    .custom(noHtmlTags),

  body("device_id")
    .trim()
    .notEmpty()
    .withMessage("Device ID is required")
    .bail()
    .isLength({ max: 10 })
    .withMessage("Device ID must not exceed 10 characters")
    .bail()
    .matches(/^[A-Za-z0-9-]+$/)
    .withMessage("Device ID contains invalid characters"),

  body("fcm_token")
    .optional({ nullable: true, checkFalsy: true }),
  
  body("device_type")
    .trim()
    .notEmpty()
    .withMessage("Device Type is required").bail()
    .toUpperCase()
    .isIn(['ANDROID', 'IOS', 'WEB'])
    .withMessage("Invalid device type")
];

export const sendOTPValidator = [
  body("email")
    .trim().toLowerCase()
    .notEmpty().withMessage("Email is required")
    .bail().isEmail().withMessage("Invalid email format")
    .normalizeEmail()
];
