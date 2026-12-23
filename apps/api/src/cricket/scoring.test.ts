import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateDelivery, calculateRunRate, formatOvers } from "./scoring.js";
import { deliveryInputSchema, type DeliveryInput } from "@krikbuzz/contracts";

const delivery = (overrides: Partial<DeliveryInput> = {}): DeliveryInput => ({
  innings: 1,
  batter: "Batter",
  nonStriker: "Partner",
  bowler: "Bowler",
  batterRuns: 0,
  extras: { byes: 0, legByes: 0, wides: 0, noBalls: 0, penalty: 0 },
  wicket: null,
  ...overrides,
});

describe("cricket scoring rules", () => {
  it("counts a normal dot ball as a legal delivery", () => {
    const result = calculateDelivery(delivery());
    assert.equal(result.totalRuns, 0);
    assert.equal(result.isLegalDelivery, true);
  });

  it("does not count wides toward the six legal balls", () => {
    const result = calculateDelivery(
      delivery({
        extras: { byes: 0, legByes: 0, wides: 1, noBalls: 0, penalty: 0 },
      }),
    );
    assert.equal(result.extraRuns, 1);
    assert.equal(result.isLegalDelivery, false);
  });

  it("adds batter runs and the no-ball penalty to the team total", () => {
    const result = calculateDelivery(
      delivery({
        batterRuns: 2,
        extras: { byes: 0, legByes: 0, wides: 0, noBalls: 1, penalty: 0 },
      }),
    );
    assert.equal(result.totalRuns, 3);
    assert.equal(result.isLegalDelivery, false);
  });

  it("does not count retired hurt as a wicket", () => {
    const result = calculateDelivery(
      delivery({
        wicket: { kind: "retired_hurt", playerOut: "Batter" },
      }),
    );
    assert.equal(result.countsAsWicket, false);
  });

  it("formats overs using legal balls only", () => {
    assert.equal(formatOvers(0), "0.0");
    assert.equal(formatOvers(5), "0.5");
    assert.equal(formatOvers(6), "1.0");
    assert.equal(formatOvers(19), "3.1");
  });

  it("calculates run rate from legal balls", () => {
    assert.equal(calculateRunRate(30, 12), 15);
    assert.equal(calculateRunRate(0, 0), 0);
  });

  it("accepts a stumping from a wide delivery", () => {
    const result = deliveryInputSchema.safeParse({
      innings: 1,
      batter: "Batter",
      nonStriker: "Partner",
      bowler: "Bowler",
      batterRuns: 0,
      extras: { wides: 1 },
      wicket: { kind: "stumped", playerOut: "Batter" },
    });
    assert.equal(result.success, true);
  });

  it("rejects impossible combinations of delivery extras", () => {
    const result = deliveryInputSchema.safeParse({
      innings: 1,
      batter: "Batter",
      nonStriker: "Partner",
      bowler: "Bowler",
      batterRuns: 1,
      extras: { wides: 1, byes: 1 },
      wicket: null,
    });
    assert.equal(result.success, false);
  });

  it("rejects a delivery with extras outside the supported scoring range", () => {
    const result = deliveryInputSchema.safeParse({
      innings: 1,
      batter: "Batter",
      nonStriker: "Partner",
      bowler: "Bowler",
      batterRuns: 6,
      extras: { byes: 20, penalty: 1 },
      wicket: null,
    });
    assert.equal(result.success, false);
  });
});
