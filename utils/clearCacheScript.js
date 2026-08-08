import redisClient from "../config/redis.js";
import logger from "../libs/logger.js";

async function clearRedis() {
  try {
    // Check if client is already connected or wait for it
    if (redisClient.status !== 'ready') {
      logger.info(`Redis status: ${redisClient.status}. Waiting for ready...`);
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Redis connection timeout')), 5000);
        redisClient.once('ready', () => {
          clearTimeout(timeout);
          resolve();
        });
        redisClient.once('error', (err) => {
          clearTimeout(timeout);
          reject(err);
        });
      });
    }

    logger.info("Starting Redis cache flush...");
    // ioredis uses flushall() (lowercase) or flushdb()
    await redisClient.flushall();
    logger.info("✅ All Redis cache cleared successfully.");
    
    await redisClient.quit();
    process.exit(0);
  } catch (error) {
    logger.error("❌ Failed to clear Redis cache:", error);
    process.exit(1);
  }
}

clearRedis();
