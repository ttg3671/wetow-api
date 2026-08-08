import redisClient from "../config/redis.js"; 
import logger from "../libs/logger.js";

export const getOrSetCache = async (key, cb, ttl = 3600) => {
  try {
    const cachedData = await redisClient.get(key);
    if (cachedData) return JSON.parse(cachedData);

    const freshData = await cb();
    if (freshData) {
      // ioredis syntax: .set(key, value, 'EX', seconds)
      await redisClient.set(key, JSON.stringify(freshData), 'EX', ttl);
    }
    return freshData;
  } catch (error) {
    logger.error("Cache Get/Set Error:", error);
    return await cb();
  }
};

export const clearCache = async (pattern) => {
  try {
    let cursor = '0';
    let count = 0;
    
    // ioredis uses a stream or manual scan for patterns
    do {
      const [newCursor, keys] = await redisClient.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
      cursor = newCursor;
      if (keys.length > 0) {
        await redisClient.del(...keys);
        count += keys.length;
      }
    } while (cursor !== '0');

    if (count > 0) logger.info(`Invalidated ${count} keys for: ${pattern}`);
  } catch (error) {
    logger.error("Cache Invalidation Error:", error);
  }
};