import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deliveryInputSchema } from "@krikbuzz/contracts";
import { createSimulatedDelivery } from "./demo-simulator.service.js";

describe("demo ball generator", () => {
  it("always returns a valid delivery input", () => {
    for (let index = 0; index < 500; index += 1) {
      const input = createSimulatedDelivery((index % 2) + 1);
      assert.equal(deliveryInputSchema.safeParse(input).success, true);
    }
  });

  it("uses only the two supported innings identifiers", () => {
    const input = createSimulatedDelivery(1);
    assert.ok(input.innings === 1 || input.innings === 2);
  });
});
