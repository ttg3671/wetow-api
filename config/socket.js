import { createRequire } from "module";

import logger from "../libs/logger.js";

const require = createRequire(import.meta.url);

import { corsOptions } from "./corsOptions.js";

let io;

const socketIO = {
    init: httpServer => {
        io = require('socket.io')(httpServer, {
            cors: {
                ...corsOptions
            }
        });
        
        // Connection listener
        io.on('connection', async (socket) => {
            const userId = socket.handshake.query.userId;
            
            if (userId) {
                socket.join(userId.toString());
                logger.info(`User ${userId} joined room. Socket: ${socket.id}`);
            } else {
                logger.info(`Anonymous client connected: ${socket.id}`);
            }

            socket.on('disconnect', () => {
                logger.info(`Client disconnected: ${socket.id}`);
            });
        });
        
        return io;
    },
    getIO: () => {
        if (!io) {
            throw new Error("Socket.io not initialized!");
        }
        return io;
    }
};

export default socketIO;