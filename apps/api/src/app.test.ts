import assert from "node:assert/strict";
import { describe, it } from "node:test";
import request from "supertest";
import { app } from "./app.js";

describe("API foundation and request guards", () => {
  it("returns the exact required liveness contract", async () => {
    const response = await request(app).get("/api/health");
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { status: "ok" });
  });

  it("keeps readiness separate from liveness", async () => {
    const response = await request(app).get("/api/ready");
    assert.ok(response.status === 200 || response.status === 503);
    assert.ok(["ok", "unavailable"].includes(response.body.status));
  });

  it("returns a stable response for unknown routes", async () => {
    const response = await request(app).get("/api/this-route-does-not-exist");
    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, "NOT_FOUND");
  });

  it("rejects signup payloads that attempt to assign their own role", async () => {
    const response = await request(app).post("/api/auth/signup").send({
      email: "fan@example.com",
      name: "Cricket Fan",
      password: "a-long-enough-password",
      role: "admin",
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "VALIDATION_ERROR");
  });

  it("requires a Bearer token for the current-user endpoint", async () => {
    const response = await request(app).get("/api/auth/me");
    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, "AUTHENTICATION_REQUIRED");
  });

  it("does not grant fan access to the admin simulator endpoint", async () => {
    const response = await request(app).post("/api/matches/demo/simulate");
    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, "AUTHENTICATION_REQUIRED");
  });

  it("requires authentication before accepting Ask the Match questions", async () => {
    const response = await request(app).post("/api/matches/demo/ask").send({
      question: "What happened in the last over?",
    });
    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, "AUTHENTICATION_REQUIRED");
  });

  it("does not grant CORS access to untrusted browser origins", async () => {
    const response = await request(app)
      .get("/api/health")
      .set("Origin", "https://untrusted.example");

    assert.equal(response.headers["access-control-allow-origin"], undefined);
    assert.equal(response.status, 403);
  });
});
