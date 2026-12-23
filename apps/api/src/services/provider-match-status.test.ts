import assert from "node:assert/strict";
import test from "node:test";
import { statusFromProvider } from "./provider-match-status.js";

test("terminal provider flags override a started match", () => {
  assert.equal(
    statusFromProvider({ matchStarted: true, matchEnded: true }),
    "completed",
  );
});

test("recognizes completed-result status text", () => {
  for (const status of [
    "India won by 6 wickets",
    "Match drawn",
    "Match tied",
    "No result",
    "Match finished",
    "Match completed",
    "Match abandoned",
    "Match cancelled",
  ]) {
    assert.equal(
      statusFromProvider({ matchStarted: true, status }),
      "completed",
      status,
    );
  }
});

test("does not classify incomplete as a completed result", () => {
  assert.equal(statusFromProvider({ status: "Match incomplete" }), "scheduled");
});

test("recognizes active innings and batting status", () => {
  for (const status of [
    "Live",
    "In progress",
    "1st innings",
    "Batting",
    "Day 2",
  ]) {
    assert.equal(statusFromProvider({ status }), "live", status);
  }
});

test("leaves unstarted fixtures scheduled", () => {
  assert.equal(statusFromProvider({ status: "Starts tomorrow" }), "scheduled");
});
