import assert from "node:assert/strict";
import { describe, it } from "node:test";
import request from "supertest";
import { app } from "./app.js";

describe("API foundation", () => {
  it("returns the required health contract", async () => {
    const response = await request(app).get("/api/health");
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { status: "ok" });
  });

  it("returns a stable response for unknown routes", async () => {
    const response = await request(app).get("/api/this-route-does-not-exist");
    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, "NOT_FOUND");
  });

  it("does not grant CORS access to untrusted browser origins", async () => {
    const response = await request(app)
      .get("/api/health")
      .set("Origin", "https://untrusted.example");

    assert.equal(response.headers["access-control-allow-origin"], undefined);
  });
});
