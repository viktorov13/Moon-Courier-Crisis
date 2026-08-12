export const RISK_LABELS = {
  low: 8,
  medium: 18,
  high: 30,
  extreme: 44,
};

export function calculateMission(order, rover, zone) {
  const capacityRatio = order.weight / rover.capacity;
  const terrainEnergy = 1 + zone.risk_factor * 0.28;
  const energyRequired = Math.ceil(
    (order.distance * 0.68 + order.weight * 0.62) * terrainEnergy * rover.efficiency,
  );
  const durationMinutes = Math.ceil(
    (order.distance / (8.5 * zone.speed_factor) + order.weight * 0.12) * 60,
  );
  const missionRisk = Math.min(
    82,
    Math.round(RISK_LABELS[order.risk] + zone.risk_factor * 12 + Math.max(0, capacityRatio - 0.72) * 24),
  );

  const blockers = [];
  if (order.status !== "available") blockers.push("Заказ уже недоступен");
  if (rover.status !== "available") blockers.push("Ровер сейчас занят");
  if (order.weight > rover.capacity) {
    blockers.push(`Перегруз: нужно ${order.weight} кг, максимум ${rover.capacity} кг`);
  }
  if (energyRequired > rover.battery) {
    blockers.push(`Недостаточно энергии: нужно ${energyRequired}%, доступно ${rover.battery}%`);
  }

  return {
    possible: blockers.length === 0,
    blockers,
    energyRequired,
    durationMinutes,
    missionRisk,
    capacityUsed: Math.round(capacityRatio * 100),
    projectedBattery: Math.max(0, rover.battery - energyRequired),
  };
}

export function resolveMission(order, rover, analysis, day) {
  // A deterministic roll makes the simulation reproducible and easy to test.
  const riskRoll = (order.id * 19 + rover.id * 31 + day * 13) % 100;
  const incident = riskRoll < analysis.missionRisk;

  if (incident) {
    return {
      outcome: "incident",
      reward: Math.round(order.reward * 0.35),
      score: Math.round(order.reward * 0.12),
      ratingDelta: -3,
      message: "Пылевой фронт повредил груз. Часть пайков спасена, но рейтинг базы снизился.",
      riskRoll,
    };
  }

  const precisionBonus = analysis.projectedBattery >= 25 ? 45 : 0;
  return {
    outcome: "delivered",
    reward: order.reward + precisionBonus,
    score: order.reward + Math.round((100 - analysis.missionRisk) * 2.2),
    ratingDelta: order.urgency === "critical" ? 3 : 2,
    message: precisionBonus
      ? "Груз доставлен с энергетическим резервом. Начислен бонус за точное планирование."
      : "Груз доставлен. Ровер вернулся на резервной мощности.",
    riskRoll,
  };
}

export function gameStatus(base) {
  if (base.rating <= 0) return { state: "lost", label: "База потеряла доверие колоний" };
  if (base.day > 5) {
    return base.credits >= 5000
      ? { state: "won", label: "Контракт выполнен: 5 000 ₡ заработано" }
      : { state: "lost", label: "Смена окончена: финансовая цель не достигнута" };
  }
  return { state: "active", label: `Смена ${base.day}/5 · цель 5 000 ₡` };
}
