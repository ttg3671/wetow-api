import express from "express";
import authMiddleware from "../middleware/auth.middleware.js";
import checkRole from "../middleware/role.middleware.js";
import { UserType } from "../utils/enums.js";
import {
  sendNotificationToAll,
  sendNotificationToSelectedIds
} from "../controllers/notification.controllers.js";

const router = express.Router();

router.post("/send-to-all", authMiddleware, checkRole(UserType.ADMIN), sendNotificationToAll);
router.post("/send-to-selected", authMiddleware, checkRole(UserType.ADMIN), sendNotificationToSelectedIds);

export default router;
