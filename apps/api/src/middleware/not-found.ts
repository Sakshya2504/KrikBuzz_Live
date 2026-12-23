import type { RequestHandler } from "express";

// Return one predictable response shape for routes that do not exist.
export const notFoundHandler: RequestHandler = (_request, response) => {
  response.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "The requested resource was not found.",
    },
  });
};
