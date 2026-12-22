import { Router } from "express";
import { getLiveCricketSnapshot } from "../services/cricket-provider.service.js";

export const cricketRouter = Router();

cricketRouter.get("/live", async (_request, response, next) => {
  try {
    const snapshot = await getLiveCricketSnapshot();
    response.setHeader("Cache-Control", "no-store");
    response.status(200).json(snapshot);
  } catch (error) {
    next(error);
  }
});
