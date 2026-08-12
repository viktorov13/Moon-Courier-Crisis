import test from "node:test";
import assert from "node:assert/strict";
import { calculateMission, gameStatus, resolveMission } from "../src/game.js";

const zone = { risk_factor: 1, speed_factor: 1 };
const rover = { id: 1, capacity: 30, battery: 80, efficiency: 1, status: "available" };
const order = { id: 1, weight: 10, distance: 20, risk: "medium", reward: 400, urgency: "urgent", status: "available" };

test("calculates a valid mission from weight, distance and terrain", () => {
  const result = calculateMission(order, rover, zone);
  assert.equal(result.possible, true);
  assert.equal(result.energyRequired, 26);
  assert.equal(result.projectedBattery, 54);
  assert.ok(result.durationMinutes > 0);
  assert.ok(result.missionRisk >= 18);
});

test("blocks a rover that cannot carry the order", () => {
  const result = calculateMission({ ...order, weight: 42 }, rover, zone);
  assert.equal(result.possible, false);
  assert.match(result.blockers.join(" "), /Перегруз/);
});

test("blocks a rover without enough battery", () => {
  const result = calculateMission(order, { ...rover, battery: 10 }, zone);
  assert.equal(result.possible, false);
  assert.match(result.blockers.join(" "), /Недостаточно энергии/);
});

test("mission resolution is deterministic and explainable", () => {
  const analysis = calculateMission(order, rover, zone);
  assert.deepEqual(resolveMission(order, rover, analysis, 2), resolveMission(order, rover, analysis, 2));
});

test("five-day goal has explicit win and loss states", () => {
  assert.equal(gameStatus({ day: 2, credits: 3000, rating: 90 }).state, "active");
  assert.equal(gameStatus({ day: 6, credits: 5000, rating: 90 }).state, "won");
  assert.equal(gameStatus({ day: 6, credits: 4999, rating: 90 }).state, "lost");
  assert.equal(gameStatus({ day: 3, credits: 6000, rating: 0 }).state, "lost");
});
