import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bucketRuns,
  getNextOverNumber,
  isPredictionOpen,
  scorePrediction,
} from "./prediction.service.js";

describe("over prediction scoring", () => {
  it("maps actual over totals to the required buckets", () => {
    assert.equal(bucketRuns(0), "0-5");
    assert.equal(bucketRuns(5), "0-5");
    assert.equal(bucketRuns(6), "6-10");
    assert.equal(bucketRuns(10), "6-10");
    assert.equal(bucketRuns(11), "11+");
  });

  it("awards ten points for an exact bucket", () => {
    assert.equal(scorePrediction("6-10", "6-10"), 10);
  });

  it("awards three points for the neighbouring bucket", () => {
    assert.equal(scorePrediction("0-5", "6-10"), 3);
    assert.equal(scorePrediction("11+", "6-10"), 3);
  });

  it("awards zero points for a non-neighbouring bucket", () => {
    assert.equal(scorePrediction("0-5", "11+"), 0);
  });

  it("uses one-based cricket over numbers at each six legal balls", () => {
    assert.equal(getNextOverNumber(0), 1);
    assert.equal(getNextOverNumber(5), 1);
    assert.equal(getNextOverNumber(6), 2);
    assert.equal(getNextOverNumber(19), 4);
  });

  it("keeps a prediction open before the first delivery of the over", () => {
    assert.equal(isPredictionOpen(0, -1, 1), true);
    assert.equal(isPredictionOpen(6, 0, 2), true);
  });

  it("locks a prediction as soon as the first delivery starts the over", () => {
    assert.equal(isPredictionOpen(0, 0, 1), false);
    assert.equal(isPredictionOpen(6, 1, 2), false);
  });
});
