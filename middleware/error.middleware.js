import logger from "../libs/logger.js";
import { NODE_ENV } from "../config/env.js";

const errorMiddleware = (err, req, res, next) => {
    try {
      let statusCode = err.statusCode || 500;
  
      // console.log(err);
  
      const response = {
        isSuccess: false,
        message: err.message || 'Internal Server Error',
      };
  
      // Optionally include old input (e.g., for form resubmission)
      if (err.oldInput) response.oldInput = err.oldInput;
  
      // Include validation errors or any additional metadata
      if (err.data) response.data = err.data;
  
      // Only log full errors in development
      if (NODE_ENV !== 'production') {
        response.stack = err.stack;
      }
  
      res.status(statusCode).json(response);
    } 
  
    catch (error) {
      logger.error('Error in error handler:', error);
      res.status(500).json({
        isSuccess: false,
        message: 'Unexpected error occurred in error handler',
      });
    }
};
  
export default errorMiddleware;