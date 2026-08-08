import admin from "firebase-admin";
import { readFileSync } from "fs";
import logger from "../libs/logger.js";

// You should place your serviceAccountKey.json in the config folder 
// or provide the path via ENV
const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;

if (serviceAccountPath) {
  try {
    const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, "utf8"));
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
    logger.info("Firebase Admin initialized successfully");
  } catch (error) {
    logger.error("Firebase Admin initialization failed:", error);
  }
} else {
  logger.warn("FIREBASE_SERVICE_ACCOUNT_PATH not found. Push notifications will be disabled.");
}

export default admin;
