import nodemailer from "nodemailer";
import { MAIL_USER, MAIL_PASSWORD } from "../config/env.js";
import logger from "../libs/logger.js";

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: MAIL_USER,
    pass: MAIL_PASSWORD,
  },
});

/**
 * Send OTP Email
 * @param {string} to - Recipient email
 * @param {string} otp - OTP code
 */
export const sendOTPEmail = async (to, otp) => {
  try {
    const mailOptions = {
      from: `"WeTow Support" <${MAIL_USER}>`,
      to,
      subject: "Your WeTow Verification Code",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; border: 1px solid #ddd; padding: 20px; border-radius: 10px;">
          <h2 style="color: #333; text-align: center;">WeTow Verification</h2>
          <p>Hello,</p>
          <p>You requested a verification code. Please use the following OTP to complete your request:</p>
          <div style="text-align: center; margin: 30px 0;">
            <span style="font-size: 32px; font-weight: bold; letter-spacing: 5px; color: #007bff; border: 2px dashed #007bff; padding: 10px 20px; border-radius: 5px;">${otp}</span>
          </div>
          <p>This code will expire in 10 minutes.</p>
          <p>If you didn't request this, please ignore this email.</p>
          <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
          <p style="font-size: 12px; color: #777; text-align: center;">&copy; 2026 WeTow API. All rights reserved.</p>
        </div>
      `,
    };

    await transporter.sendMail(mailOptions);
    logger.info(`OTP email sent to ${to}`);
    return true;
  } catch (error) {
    logger.error(`Error sending email to ${to}:`, error);
    return false;
  }
};
