import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { calculateMission, gameStatus, resolveMission } from "./game.js";

const DEFAULT_DB = resolve("data/moon-courier.sqlite");

const ZONES = [
  [1, "Sea of Tranquility", "Спокойный коридор", 0.45, 1.15, "#9fc4d3"],
  [2, "Copernicus Rim", "Кратерный пояс", 1.35, 0.72, "#ec8d68"],
  [3, "Shackleton Ridge", "Полярная тень", 1.8, 0.58, "#c9a6ff"],
  [4, "Mare Imbrium", "Пыльное море", 0.9, 0.88, "#dfd5b5"],
];

const ROVERS = [
  [1, "LUNA-7", "Scout", 24, 92, 0.78, "available", "#dff76b"],
  [2, "ORBIT-2", "Hauler", 42, 68, 1.08, "available", "#fb976c"],
  [3, "PIXEL-9", "Sprinter", 14, 100, 0.69, "available", "#77d9ff"],
];

const ORDERS = [
  [1, "Aster Habitat", 1, 8, 280, "standard", "low", 16, 30, 63, "available", "Вода и медицинские фильтры"],
  [2, "Copernicus Lab", 2, 22, 520, "urgent", "high", 31, 73, 30, "available", "Криоконтейнер с биообразцами"],
  [3, "Shackleton Array", 3, 12, 740, "critical", "extreme", 39, 82, 77, "available", "Аварийный блок питания"],
  [4, "Imbrium Mine", 4, 34, 610, "urgent", "medium", 26, 26, 25, "available", "Сменные кассеты реголита"],
  [5, "Farpoint Relay", 3, 58, 980, "critical", "extreme", 46, 91, 61, "available", "Монолитный модуль связи"],
  [6, "Tranquility Camp", 1, 6, 230, "standard", "low", 11, 39, 71, "available", "Пайки и смена скафандров"],
];

export class MoonRepository {
  constructor(filename = DEFAULT_DB) {
    if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true });
    this.db = new DatabaseSync(filename);
    this.db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
    this.migrate();
    this.seed();
  }

  close() {
    this.db.close();
  }

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS base_state (
        id INTEGER PRIMARY KEY CHECK (id = 1), day INTEGER NOT NULL,
        credits INTEGER NOT NULL, score INTEGER NOT NULL, rating INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS zones (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, subtitle TEXT NOT NULL,
        risk_factor REAL NOT NULL, speed_factor REAL NOT NULL, color TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rovers (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, model TEXT NOT NULL,
        capacity INTEGER NOT NULL, battery INTEGER NOT NULL,
        efficiency REAL NOT NULL, status TEXT NOT NULL, color TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY, destination TEXT NOT NULL,
        zone_id INTEGER NOT NULL REFERENCES zones(id), weight INTEGER NOT NULL,
        reward INTEGER NOT NULL, urgency TEXT NOT NULL, risk TEXT NOT NULL,
        distance INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL,
        status TEXT NOT NULL, cargo TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES orders(id),
        rover_id INTEGER NOT NULL REFERENCES rovers(id),
        day INTEGER NOT NULL, status TEXT NOT NULL, energy_used INTEGER NOT NULL,
        mission_risk INTEGER NOT NULL, reward INTEGER NOT NULL,
        score INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, day INTEGER NOT NULL,
        type TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
  }

  seed(force = false) {
    if (force) {
      this.db.exec("DELETE FROM events; DELETE FROM deliveries; DELETE FROM orders; DELETE FROM rovers; DELETE FROM zones; DELETE FROM base_state;");
    }
    if (this.db.prepare("SELECT COUNT(*) AS count FROM base_state").get().count) return;

    this.db.exec("BEGIN");
    try {
      this.db.prepare("INSERT INTO base_state VALUES (1, 1, 1250, 0, 92)").run();
      const insertZone = this.db.prepare("INSERT INTO zones VALUES (?, ?, ?, ?, ?, ?)");
      const insertRover = this.db.prepare("INSERT INTO rovers VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      const insertOrder = this.db.prepare("INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      ZONES.forEach((row) => insertZone.run(...row));
      ROVERS.forEach((row) => insertRover.run(...row));
      ORDERS.forEach((row) => insertOrder.run(...row));
      this.addEvent(1, "system", "Центр управления в сети", "Пять лунных суток. Цель — 5 000 ₡ и положительный рейтинг базы.");
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  addEvent(day, type, title, detail) {
    this.db.prepare("INSERT INTO events (day, type, title, detail) VALUES (?, ?, ?, ?)").run(day, type, title, detail);
  }

  base() {
    return { ...this.db.prepare("SELECT day, credits, score, rating FROM base_state WHERE id = 1").get() };
  }

  getOrder(id) {
    return this.db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
  }

  getRover(id) {
    return this.db.prepare("SELECT * FROM rovers WHERE id = ?").get(id);
  }

  getZone(id) {
    return this.db.prepare("SELECT * FROM zones WHERE id = ?").get(id);
  }

  preview(orderId, roverId) {
    const order = this.getOrder(orderId);
    const rover = this.getRover(roverId);
    if (!order || !rover) throw Object.assign(new Error("Заказ или ровер не найден"), { status: 404 });
    const zone = this.getZone(order.zone_id);
    return { orderId, roverId, ...calculateMission(order, rover, zone) };
  }

  state() {
    const base = this.base();
    const zones = this.db.prepare("SELECT * FROM zones ORDER BY id").all().map((row) => ({ ...row }));
    const rovers = this.db.prepare("SELECT * FROM rovers ORDER BY id").all().map((row) => ({ ...row }));
    const orders = this.db.prepare(`
      SELECT orders.*, zones.name AS zone_name, zones.subtitle AS zone_subtitle, zones.color AS zone_color
      FROM orders JOIN zones ON zones.id = orders.zone_id ORDER BY orders.id
    `).all().map((row) => ({ ...row }));
    const events = this.db.prepare("SELECT * FROM events ORDER BY id DESC LIMIT 12").all().map((row) => ({ ...row }));
    const deliveries = this.db.prepare(`
      SELECT deliveries.*, orders.destination, rovers.name AS rover_name
      FROM deliveries JOIN orders ON orders.id = deliveries.order_id
      JOIN rovers ON rovers.id = deliveries.rover_id ORDER BY deliveries.id DESC LIMIT 8
    `).all().map((row) => ({ ...row }));
    return { base: { ...base, game: gameStatus(base) }, zones, rovers, orders, events, deliveries };
  }

  dispatch(orderId, roverId) {
    const base = this.base();
    if (gameStatus(base).state !== "active") {
      throw Object.assign(new Error("Смена завершена. Начните новую симуляцию."), { status: 409 });
    }
    const order = this.getOrder(orderId);
    const rover = this.getRover(roverId);
    if (!order || !rover) throw Object.assign(new Error("Заказ или ровер не найден"), { status: 404 });
    const analysis = calculateMission(order, rover, this.getZone(order.zone_id));
    if (!analysis.possible) {
      const error = new Error(analysis.blockers.join(" · "));
      error.status = 422;
      error.details = analysis;
      throw error;
    }

    const result = resolveMission(order, rover, analysis, base.day);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("UPDATE rovers SET battery = ?, status = 'available' WHERE id = ?").run(analysis.projectedBattery, roverId);
      this.db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(result.outcome, orderId);
      this.db.prepare("UPDATE base_state SET credits = credits + ?, score = score + ?, rating = MIN(100, MAX(0, rating + ?)) WHERE id = 1")
        .run(result.reward, result.score, result.ratingDelta);
      const inserted = this.db.prepare(`
        INSERT INTO deliveries (order_id, rover_id, day, status, energy_used, mission_risk, reward, score)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(orderId, roverId, base.day, result.outcome, analysis.energyRequired, analysis.missionRisk, result.reward, result.score);
      this.addEvent(
        base.day,
        result.outcome === "delivered" ? "success" : "danger",
        result.outcome === "delivered" ? `${order.destination}: доставка завершена` : `${order.destination}: инцидент`,
        `${rover.name} · ${result.message} +${result.reward} ₡`,
      );
      this.db.exec("COMMIT");
      return { id: Number(inserted.lastInsertRowid), analysis, result, state: this.state() };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  advanceDay() {
    const base = this.base();
    if (gameStatus(base).state !== "active") {
      throw Object.assign(new Error("Смена уже завершена"), { status: 409 });
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const nextDay = base.day + 1;
      const expired = this.db.prepare("SELECT COUNT(*) AS count FROM orders WHERE status = 'available' AND urgency = 'critical'").get().count;
      const ratingPenalty = expired * 2;
      this.db.prepare("UPDATE base_state SET day = ?, credits = MAX(0, credits - 90), rating = MAX(0, rating - ?) WHERE id = 1")
        .run(nextDay, ratingPenalty);
      this.db.prepare("UPDATE rovers SET battery = MIN(100, battery + 34), status = 'available'").run();
      const refreshedOrders = this.db.prepare("UPDATE orders SET status = 'available' WHERE status IN ('delivered', 'incident')").run().changes;
      this.addEvent(
        nextDay,
        "system",
        `Начались лунные сутки ${nextDay}`,
        `Техническое обслуживание −90 ₡. Роверы восстановили 34% заряда. Новых регулярных поставок: ${refreshedOrders}.`,
      );
      if (expired) this.addEvent(nextDay, "danger", "Просрочены критические заявки", `Рейтинг снижен на ${ratingPenalty}: критические заказы не закрыты.`);
      this.db.exec("COMMIT");
      return this.state();
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  reset() {
    this.seed(true);
    return this.state();
  }
}
