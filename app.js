import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import compression from 'compression';
import helmet from 'helmet';

import authRouter from "./routes/auth.routes.js";
import towRouter from "./routes/tow.routes.js";
import mechanicRouter from "./routes/mechanic.routes.js";
import adminRouter from "./routes/admin.routes.js";
import refreshRouter from "./routes/refresh.routes.js";
import cloudinaryRouter from "./routes/cloudinary.routes.js";
import onboardRouter from "./routes/onboard.routes.js";
import paymentRouter from "./routes/payment.routes.js";
import deleteRouter from "./routes/delete.routes.js";
import customerRouter from "./routes/customer.routes.js";
import notificationRouter from "./routes/notification.routes.js";
import logoutRouter from "./routes/logout.routes.js";

import errorMiddleware from "./middleware/error.middleware.js";

import { corsOptions } from "./config/corsOptions.js";
import pinoLogger from 'pino-http';

const app = express();

app.set('trust proxy', true);

app.use(helmet());
app.use(compression());
app.use(cors(corsOptions));
app.use(cookieParser());

// Raw body for webhooks must be before express.json()
app.use("/api/v1/onboard/webhook", express.raw({ type: 'application/json' }));
app.use("/api/v1/payments/webhook", express.raw({ type: 'application/json' }));

// Middleware to skip express.json() for webhooks
app.use((req, res, next) => {
  if (req.originalUrl.includes('/webhook')) {
    return next();
  }
  express.json()(req, res, next);
});

app.use(express.urlencoded({ extended: false }));

app.use(pinoLogger());


app.get('/health', (_req, res) => res.json({ ok: true }));

app.use("/api/v1/auth", authRouter);
app.use("/api/v1/tow", towRouter);
app.use("/api/v1/mechanic", mechanicRouter);
app.use("/api/v1/refresh", refreshRouter);
app.use("/api/v1/admin", adminRouter);
app.use("/api/v1/cloudinary", cloudinaryRouter);
app.use("/api/v1/logout", logoutRouter);
app.use("/api/v1/onboard", onboardRouter);
app.use("/api/v1/payments", paymentRouter);
app.use("/api/v1/customers", customerRouter);
app.use("/api/v1/notifications", notificationRouter);
app.use("/api/v1/delete", deleteRouter);

app.use((_req, res) => {
  return res.sendStatus(404);
});

app.use(errorMiddleware);

export default app;