import express from "express";
import { signUp, signIn, sendOTP } from "../controllers/auth.controllers.js";
import { signUpValidator, signInValidator, sendOTPValidator } from "../validators/auth.validator.js";

const router = express.Router();

router.post("/signup", signUpValidator, signUp);
router.post("/signin", signInValidator, signIn);
router.post("/send-otp", sendOTPValidator, sendOTP);

export default router;
