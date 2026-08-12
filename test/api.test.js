import test from "node:test";
import assert from "node:assert/strict";
import { MoonRepository } from "../src/db.js";
import { createMoonServer } from "../src/server.js";

async function withServer(run) {
  const repository = new MoonRepository(":memory:");
  const server = createMoonServer({ repository });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try { await run(`http://127.0.0.1:${port}`); }
  finally {
    await new Promise((resolve) => server.close(resolve));
    repository.close();
  }
}

test("health and state endpoints return structured data", () => withServer(async (baseUrl) => {
  const health = await fetch(`${baseUrl}/api/health`).then((response) => response.json());
  const state = await fetch(`${baseUrl}/api/state`).then((response) => response.json());
  assert.deepEqual(health, { ok: true });
  assert.equal(state.base.game.state, "active");
  assert.equal(state.orders[0].zone_name, "Sea of Tranquility");
}));

test("preview explains why a delivery is impossible", () => withServer(async (baseUrl) => {
  const preview = await fetch(`${baseUrl}/api/mission-preview?orderId=5&roverId=2`).then((response) => response.json());
  assert.equal(preview.possible, false);
  assert.match(preview.blockers.join(" "), /Перегруз/);
}));

test("delivery endpoint persists a successful mission", () => withServer(async (baseUrl) => {
  const response = await fetch(`${baseUrl}/api/deliveries`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ orderId: 1, roverId: 1 }),
  });
  const payload = await response.json();
  assert.equal(response.status, 201);
  assert.equal(payload.result.outcome, "delivered");
  assert.equal(payload.state.deliveries.length, 1);
}));

test("delivery endpoint uses a domain error for invalid assignments", () => withServer(async (baseUrl) => {
  const response = await fetch(`${baseUrl}/api/deliveries`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ orderId: 5, roverId: 2 }),
  });
  const payload = await response.json();
  assert.equal(response.status, 422);
  assert.equal(payload.details.possible, false);
}));
