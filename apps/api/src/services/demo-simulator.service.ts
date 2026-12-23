import { randomInt, randomUUID } from "node:crypto";
import { AppError } from "../lib/app-error.js";
import { logger } from "../lib/logger.js";
import {
  deliveryInputSchema,
  type BallEvent,
  type DeliveryInput,
} from "@krikbuzz/contracts";
import { MatchModel } from "../models/match.model.js";
import { SimulatorLeaseModel } from "../models/simulator-lease.model.js";
import { publishBall } from "../realtime/hub.js";
import { recordDelivery } from "./match.service.js";
import { scorePredictionsForOver } from "./prediction.service.js";

const SIMULATOR_MATCH_ID = "demo";
const DELIVERY_INTERVAL_MS = 2_000;
const LEASE_DURATION_MS = 30_000;
const LEASE_RENEW_INTERVAL_MS = 8_000;

const batters = [
  "Aarav Sharma",
  "Dev Malhotra",
  "Kabir Singh",
  "Ishaan Verma",
  "Reyansh Patel",
];

const bowlers = ["Arjun Mehta", "Vihaan Rao", "Aditya Nair", "Krish Iyer"];

const leaseOwner = randomUUID();
let timer: ReturnType<typeof setTimeout> | undefined;
let lastLeaseRenewal = 0;
let ownsLease = false;
let isRunning = false;
let activeStep: Promise<BallEvent | null> | undefined;

const choose = <T>(items: readonly T[]): T =>
  items[randomInt(items.length)] as T;

function makeDelivery(innings: number): DeliveryInput {
  const roll = randomInt(100);
  const batter = choose(batters);
  const nonStriker = choose(batters.filter((name) => name !== batter));
  const bowler = choose(bowlers);

  const candidate: DeliveryInput =
    roll < 6
      ? {
          innings,
          batter,
          nonStriker,
          bowler,
          batterRuns: 0,
          extras: { byes: 0, legByes: 0, wides: 1, noBalls: 0, penalty: 0 },
          wicket: null,
        }
      : roll < 10
        ? {
            innings,
            batter,
            nonStriker,
            bowler,
            batterRuns: choose([0, 1, 2, 4]),
            extras: { byes: 0, legByes: 0, wides: 0, noBalls: 1, penalty: 0 },
            wicket: null,
          }
        : roll < 13
          ? {
              innings,
              batter,
              nonStriker,
              bowler,
              batterRuns: 0,
              extras: { byes: 1, legByes: 0, wides: 0, noBalls: 0, penalty: 0 },
              wicket: null,
            }
          : roll < 16
            ? {
                innings,
                batter,
                nonStriker,
                bowler,
                batterRuns: 0,
                extras: {
                  byes: 0,
                  legByes: 1,
                  wides: 0,
                  noBalls: 0,
                  penalty: 0,
                },
                wicket: null,
              }
            : roll < 22
              ? {
                  innings,
                  batter,
                  nonStriker,
                  bowler,
                  batterRuns: 0,
                  extras: {
                    byes: 0,
                    legByes: 0,
                    wides: 0,
                    noBalls: 0,
                    penalty: 0,
                  },
                  wicket: { kind: "bowled", playerOut: batter },
                }
              : {
                  innings,
                  batter,
                  nonStriker,
                  bowler,
                  batterRuns: choose([0, 1, 1, 2, 2, 3, 4, 4, 6]),
                  extras: {
                    byes: 0,
                    legByes: 0,
                    wides: 0,
                    noBalls: 0,
                    penalty: 0,
                  },
                  wicket: null,
                };

  // Keep generated input under the same schema as a user-supplied delivery.
  return deliveryInputSchema.parse(candidate);
}

export function createSimulatedDelivery(innings: number): DeliveryInput {
  return makeDelivery(innings);
}

async function releaseLease(): Promise<void> {
  if (!ownsLease) return;

  await SimulatorLeaseModel.deleteOne({
    _id: SIMULATOR_MATCH_ID,
    ownerId: leaseOwner,
  });

  ownsLease = false;
}

async function acquireLease(): Promise<boolean> {
  const now = new Date();

  try {
    const lease = await SimulatorLeaseModel.findOneAndUpdate(
      {
        _id: SIMULATOR_MATCH_ID,
        $or: [{ leaseExpiresAt: { $lte: now } }, { ownerId: leaseOwner }],
      },
      {
        $set: {
          ownerId: leaseOwner,
          leaseExpiresAt: new Date(now.getTime() + LEASE_DURATION_MS),
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: false },
    );

    ownsLease = lease?.ownerId === leaseOwner;
  } catch (error) {
    // A duplicate key means another API replica currently owns the lease.
    if (!(
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    )) {
      logger.warn(
        {
          message:
            error instanceof Error ? error.message : "Unknown lease error",
        },
        "Demo simulator lease could not be renewed",
      );
    }
    ownsLease = false;
  }

  lastLeaseRenewal = Date.now();
  return ownsLease;
}

async function startNextInningsWhenNeeded(): Promise<void> {
  const match = await MatchModel.findById(SIMULATOR_MATCH_ID);
  if (!match || match.status !== "live") return;

  const inningsFinished =
    match.score.wickets >= 10 || match.score.legalBalls >= 120;
  if (!inningsFinished) return;

  // This also covers a partial over that ends when the tenth wicket falls.
  const finalOver =
    match.score.legalBalls === 0
      ? 0
      : Math.floor((match.score.legalBalls - 1) / 6);
  await scorePredictionsForOver(
    match.id,
    match.cycle,
    match.innings,
    finalOver,
  );

  if (match.innings === 1) {
    match.innings = 2;
  } else {
    match.innings = 1;
    match.cycle += 1;
  }

  match.battingTeamIndex = match.battingTeamIndex === 0 ? 1 : 0;
  match.score = { runs: 0, wickets: 0, legalBalls: 0, extras: 0, runRate: 0 };
  match.startedOverIndex = -1;
  await match.save();
}

async function executeOneDelivery(): Promise<BallEvent | null> {
  await startNextInningsWhenNeeded();

  const match =
    await MatchModel.findById(SIMULATOR_MATCH_ID).select("status innings");
  if (!match || match.status !== "live") return null;

  const ball = await recordDelivery(
    SIMULATOR_MATCH_ID,
    createSimulatedDelivery(match.innings),
  );

  // Fan-out happens only after the MongoDB transaction has committed.
  publishBall(ball);
  return ball;
}

async function runOneDelivery(): Promise<BallEvent | null> {
  if (activeStep) return null;

  const currentStep = executeOneDelivery();
  activeStep = currentStep;

  try {
    return await currentStep;
  } finally {
    if (activeStep === currentStep) {
      activeStep = undefined;
    }
  }
}

async function simulatorTick(): Promise<void> {
  if (!isRunning) return;

  try {
    if (
      !ownsLease ||
      Date.now() - lastLeaseRenewal >= LEASE_RENEW_INTERVAL_MS
    ) {
      await acquireLease();
    }

    // Shutdown may be requested while the database lease call is in flight.
    if (!isRunning) {
      await releaseLease();
      return;
    }

    if (ownsLease) await runOneDelivery();
  } catch (error) {
    logger.error(
      {
        message:
          error instanceof Error ? error.message : "Unknown simulator error",
      },
      "Demo simulator tick failed",
    );
  } finally {
    if (isRunning) {
      timer = setTimeout(() => void simulatorTick(), DELIVERY_INTERVAL_MS);
    }
  }
}

export async function simulateOneDelivery(matchId: string): Promise<BallEvent> {
  if (matchId !== SIMULATOR_MATCH_ID) {
    throw new AppError(
      404,
      "SIMULATOR_NOT_FOUND",
      "Only the demo match simulator is available.",
    );
  }

  if (!(await acquireLease())) {
    throw new AppError(
      409,
      "SIMULATOR_BUSY",
      "Another API instance currently owns the demo simulator.",
    );
  }

  const ball = await runOneDelivery();
  if (!ball) {
    throw new AppError(
      409,
      "SIMULATOR_BUSY",
      "The demo simulator is already processing a delivery.",
    );
  }

  return ball;
}

export function startDemoSimulator(): void {
  if (isRunning) return;

  isRunning = true;
  void simulatorTick();
  logger.info(
    { matchId: SIMULATOR_MATCH_ID, intervalMs: DELIVERY_INTERVAL_MS },
    "Demo simulator started",
  );
}

export async function stopDemoSimulator(): Promise<void> {
  isRunning = false;
  if (timer) clearTimeout(timer);

  // Finish an active transaction before releasing the simulator lease and closing MongoDB.
  if (activeStep) {
    try {
      await activeStep;
    } catch (error) {
      logger.warn(
        {
          message:
            error instanceof Error
              ? error.message
              : "Unknown active delivery error",
        },
        "Active demo delivery did not finish cleanly during shutdown",
      );
    }
  }

  await releaseLease();
  logger.info("Demo simulator stopped");
}
