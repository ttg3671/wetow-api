import http from 'http';
import io from './config/socket.js';
import app from './app.js';
import db from './config/db.js';
import logger from './libs/logger.js';
import {
  PORT,
  BASE_URL,
  NODE_ENV
} from './config/env.js';

let server;

// const alphabetArray = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z"];
// let str1 = "";
// for (let i=0; i<=5; i++) {
//   str1 += alphabetArray[Math.floor(Math.random() * alphabetArray.length)];
// }
// console.log(str1);

try {
  server = http.createServer(app);

  // Initialize Socket.IO with the server
  io.init(server);

  // Start server
  server.listen(PORT, '0.0.0.0', () => {
    logger.info(`Server running on ${BASE_URL || 'http://localhost'}:${PORT} [${NODE_ENV}]`);
  });

} catch (error) {
  logger.error("Error starting server:", error);
  process.exit(1);
}

// Graceful shutdown
const shutdown = (signal) => {
  logger.info(`${signal} signal received. Closing server...`);
  if (server) {
    server.close(async () => {
      logger.info('HTTP server closed');
      try {
        if (db.end) await db.end();
        logger.info('MySQL pool closed');
      } catch (err) {
        logger.error('Error closing DB:', err);
      }
      if (io.close) io.close();
      process.exit(0);
    });
  }
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Global error handlers
process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
});
process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', err);
  process.exit(1);
});
