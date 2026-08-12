import test from "node:test";
import assert from "node:assert/strict";
import { MoonRepository } from "../src/db.js";

test("seeds all required domain entities", () => {
  const repository = new MoonRepository(":memory:");
  const state = repository.state();
  assert.equal(state.rovers.length, 3);
  assert.equal(state.orders.length, 6);
  assert.equal(state.zones.length, 4);
  assert.equal(state.deliveries.length, 0);
  assert.equal(state.events.length, 1);
  repository.close();
});

test("dispatch atomically updates order, rover, base and audit log", () => {
  const repository = new MoonRepository(":memory:");
  const before = repository.state();
  const response = repository.dispatch(1, 1);
  const after = response.state;

  assert.equal(after.orders.find((item) => item.id === 1).status, "delivered");
  assert.ok(after.rovers.find((item) => item.id === 1).battery < before.rovers.find((item) => item.id === 1).battery);
  assert.ok(after.base.credits > before.base.credits);
  assert.equal(after.deliveries.length, 1);
  assert.equal(after.events[0].type, "success");
  repository.close();
});

test("impossible heavy order is rejected without partial writes", () => {
  const repository = new MoonRepository(":memory:");
  const before = repository.state();
  assert.throws(() => repository.dispatch(5, 2), /Перегруз/);
  const after = repository.state();
  assert.deepEqual(after.base, before.base);
  assert.equal(after.deliveries.length, 0);
  assert.equal(after.orders.find((item) => item.id === 5).status, "available");
  repository.close();
});

test("advancing a day applies maintenance, penalties and recharge", () => {
  const repository = new MoonRepository(":memory:");
  repository.dispatch(1, 1);
  const before = repository.state();
  const after = repository.advanceDay();
  assert.equal(after.base.day, 2);
  assert.equal(after.base.credits, before.base.credits - 90);
  assert.ok(after.rovers[0].battery > before.rovers[0].battery);
  assert.equal(after.orders.find((item) => item.id === 1).status, "available");
  assert.ok(after.events.some((event) => event.title.includes("лунные сутки 2")));
  repository.close();
});

test("a depleted rover can recover across multiple service days", () => {
  const repository = new MoonRepository(":memory:");
  repository.db.prepare("UPDATE rovers SET battery = 12 WHERE id = 2").run();
  assert.equal(repository.preview(4, 2).possible, false);
  repository.advanceDay();
  assert.equal(repository.getRover(2).battery, 46);
  assert.equal(repository.preview(4, 2).possible, false);
  repository.advanceDay();
  assert.equal(repository.getRover(2).battery, 80);
  assert.equal(repository.preview(4, 2).possible, true);
  repository.close();
});

test("reset restores the original scenario", () => {
  const repository = new MoonRepository(":memory:");
  repository.dispatch(1, 1);
  const reset = repository.reset();
  assert.equal(reset.base.credits, 1250);
  assert.equal(reset.base.day, 1);
  assert.equal(reset.deliveries.length, 0);
  assert.equal(reset.orders.every((order) => order.status === "available"), true);
  repository.close();
});
