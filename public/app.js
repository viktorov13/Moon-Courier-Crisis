const $ = (selector) => document.querySelector(selector);
const state = { data: null, selectedOrderId: null, selectedRoverId: null, preview: null, sound: true };

const urgencyLabels = { standard: "обычный", urgent: "срочный", critical: "критический" };
const riskLabels = { low: "низкий риск", medium: "средний риск", high: "высокий риск", extreme: "экстрим" };
const riskColors = { low: "#dff76b", medium: "#dfd5b5", high: "#fb976c", extreme: "#ff725f" };
const statusLabels = { available: "готов", busy: "в пути", service: "обслуживание" };

async function api(path, options) {
  const response = await fetch(path, { headers: { "content-type": "application/json" }, ...options });
  const payload = await response.json();
  if (!response.ok) throw Object.assign(new Error(payload.error), { details: payload.details });
  return payload;
}

const format = new Intl.NumberFormat("ru-RU");
const pad = (value) => String(value).padStart(3, "0");

function beep(frequency = 440, duration = 0.07) {
  if (!state.sound) return;
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.025, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(); oscillator.stop(context.currentTime + duration);
  } catch { /* Audio is purely decorative. */ }
}

function toast(title, detail, type = "success") {
  const item = document.createElement("div");
  item.className = `toast ${type}`;
  item.innerHTML = `<strong>${title}</strong><p>${detail}</p>`;
  $("#toast-region").append(item);
  setTimeout(() => item.remove(), 4300);
}

function selectedOrder() { return state.data?.orders.find((order) => order.id === state.selectedOrderId); }

function renderMetrics() {
  const { base } = state.data;
  $("#credits").textContent = `${format.format(base.credits)} ₡`;
  $("#rating").textContent = `${base.rating}%`;
  $("#score").textContent = format.format(base.score);
  $("#rating-bar").style.width = `${base.rating}%`;
  $("#game-status").textContent = base.game.label.toUpperCase();
  $("#next-day").disabled = base.game.state !== "active";
  if (base.game.state !== "active") toast(base.game.state === "won" ? "Контракт выполнен" : "Смена завершена", base.game.label, base.game.state === "won" ? "success" : "error");
}

function renderMap() {
  const active = state.data.orders.filter((order) => order.status === "available");
  $("#available-count").textContent = `${active.length} заявок доступно`;
  $("#map-orders").innerHTML = state.data.orders.map((order) => `
    <button class="map-order ${order.id === state.selectedOrderId ? "active" : ""} ${order.status !== "available" ? "done" : ""}"
      data-order="${order.id}" style="left:${order.x}%;top:${order.y}%;--marker-color:${riskColors[order.risk]}"
      aria-label="${order.destination}, ${order.weight} кг" ${order.status !== "available" ? "disabled" : ""}></button>
    <span class="map-label" style="left:${order.x}%;top:${order.y}%">${order.destination}<small>${order.distance} KM · ${order.weight} KG</small></span>
  `).join("");
  document.querySelectorAll(".map-order:not(:disabled)").forEach((button) => button.addEventListener("click", () => selectOrder(Number(button.dataset.order))));
  drawRoute();
}

function drawRoute() {
  const order = selectedOrder();
  $("#active-route").setAttribute("d", order ? `M 48 49 Q ${(48 + order.x) / 2 + 8} ${(49 + order.y) / 2 - 7} ${order.x} ${order.y}` : "");
}

function renderOrders() {
  const active = state.data.orders.filter((order) => order.status === "available");
  $("#orders-badge").textContent = active.length;
  $("#order-list").innerHTML = state.data.orders.map((order) => `
    <div class="order-row ${order.status !== "available" ? "done" : ""}" data-order="${order.id}">
      <span class="order-index">${pad(order.id)}</span>
      <div><strong>${order.destination}</strong><p>${order.weight} KG · ${order.distance} KM · ${order.zone_subtitle}</p></div>
      <span class="urgency" style="color:${riskColors[order.risk]}">${order.status === "available" ? urgencyLabels[order.urgency] : order.status}</span>
      <span class="reward">+${order.reward} ₡</span>
    </div>
  `).join("");
  document.querySelectorAll(".order-row:not(.done)").forEach((row) => row.addEventListener("click", () => selectOrder(Number(row.dataset.order))));
}

function renderFleet() {
  $("#fleet-list").innerHTML = state.data.rovers.map((rover) => `
    <button class="fleet-row ${rover.id === state.selectedRoverId ? "active" : ""}" data-rover="${rover.id}" style="--rover-color:${rover.color}" type="button">
      <div class="fleet-top">
        <div class="rover-name"><span class="rover-glyph"></span><div><strong>${rover.name}</strong><small>${rover.model} · ${statusLabels[rover.status] || rover.status}</small></div></div>
        <span class="battery-value">${rover.battery}%</span>
      </div>
      <div class="battery-track"><i style="width:${rover.battery}%"></i></div>
      <div class="fleet-meta"><span>батарея</span><span>грузоподъёмность ${rover.capacity} кг</span></div>
    </button>
  `).join("");
  document.querySelectorAll(".fleet-row").forEach((button) => button.addEventListener("click", () => {
    if (!selectedOrder()) {
      toast("Сначала выберите заказ", "Нажмите на точку доставки на карте или на строку в очереди.", "error");
      return;
    }
    selectRover(Number(button.dataset.rover));
    $(".mission-card").scrollIntoView({ behavior: "smooth", block: "start" });
  }));
}

function renderEvents() {
  $("#event-list").innerHTML = state.data.events.map((event) => `
    <div class="event-row"><i class="event-dot ${event.type}"></i><div><strong>${event.title}</strong><p>${event.detail}</p></div><time>DAY ${event.day}</time></div>
  `).join("");
}

function renderRoverOptions() {
  const order = selectedOrder();
  $("#rover-options").innerHTML = state.data.rovers.map((rover) => {
    const overloaded = order.weight > rover.capacity;
    return `<button class="rover-option ${rover.id === state.selectedRoverId ? "active" : ""}" data-rover="${rover.id}" style="--rover-color:${rover.color}">
      <strong>${rover.name}</strong><span>${rover.capacity} KG · ${rover.battery}%</span><div class="mini-battery"><i style="width:${rover.battery}%"></i></div>
      ${overloaded ? '<span style="color:#ff725f">ПЕРЕГРУЗ</span>' : ""}
    </button>`;
  }).join("");
  document.querySelectorAll(".rover-option").forEach((button) => button.addEventListener("click", () => selectRover(Number(button.dataset.rover))));
}

function renderMission() {
  const order = selectedOrder();
  $("#mission-empty").classList.toggle("hidden", Boolean(order));
  $("#mission-content").classList.toggle("hidden", !order);
  if (!order) return;
  $("#order-code").textContent = `MISSION MC-${pad(order.id)}`;
  $("#order-risk").textContent = riskLabels[order.risk];
  $("#order-risk").style.color = riskColors[order.risk];
  $("#order-destination").textContent = order.destination;
  $("#order-cargo").textContent = order.cargo;
  $("#order-weight").textContent = `${order.weight} KG`;
  $("#order-reward").textContent = `${order.reward} ₡`;
  $("#order-distance").textContent = `${order.distance} KM`;
  renderRoverOptions();
  renderPreview();
}

function renderPreview() {
  const preview = state.preview;
  $("#energy-required").textContent = preview ? `${preview.energyRequired}%` : "—";
  $("#duration").textContent = preview ? `${Math.floor(preview.durationMinutes / 60)}H ${preview.durationMinutes % 60}M` : "—";
  $("#mission-risk").textContent = preview ? `${preview.missionRisk}%` : "—";
  const blockers = $("#blockers");
  blockers.className = `blockers ${preview?.possible ? "ok" : ""}`;
  blockers.textContent = !state.selectedRoverId ? "Выберите ровер для анализа" : preview?.possible ? `✓ Маршрут допустим · заряд после миссии ${preview.projectedBattery}%` : preview?.blockers.join(" · ");
  const selectedRover = state.data?.rovers.find((rover) => rover.id === state.selectedRoverId);
  const needsEnergy = Boolean(preview?.blockers.some((blocker) => blocker.startsWith("Недостаточно энергии")));
  $("#energy-recovery").classList.toggle("hidden", !needsEnergy);
  if (needsEnergy && selectedRover) {
    const afterService = Math.min(100, selectedRover.battery + 34);
    $("#recovery-projection").textContent = `${selectedRover.name}: ${selectedRover.battery}% → ${afterService}%`;
  }
  $("#launch-button").disabled = !preview?.possible;
}

function renderAll() { renderMetrics(); renderMap(); renderOrders(); renderFleet(); renderEvents(); renderMission(); }

function selectOrder(id) {
  state.selectedOrderId = id;
  state.selectedRoverId = null;
  state.preview = null;
  beep(510);
  renderMap(); renderMission();
  if (innerWidth < 1100) $(".mission-card").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function selectRover(id) {
  state.selectedRoverId = id;
  state.preview = null;
  renderRoverOptions(); renderPreview();
  try {
    state.preview = await api(`/api/mission-preview?orderId=${state.selectedOrderId}&roverId=${id}`);
    beep(state.preview.possible ? 620 : 180);
    if (!state.preview.possible) {
      toast("Ровер выбран, но маршрут невозможен", state.preview.blockers.join(" · "), "error");
    }
  } catch (error) { toast("Ошибка анализа", error.message, "error"); }
  renderFleet(); renderPreview();
}

async function launch() {
  if (!state.preview?.possible) return;
  const overlay = $("#mission-overlay");
  overlay.classList.remove("hidden"); overlay.setAttribute("aria-hidden", "false");
  let progress = 0;
  const timer = setInterval(() => { progress = Math.min(94, progress + 13); $("#launch-progress").textContent = `${String(progress).padStart(2,"0")}%`; }, 90);
  try {
    const payload = await api("/api/deliveries", { method: "POST", body: JSON.stringify({ orderId: state.selectedOrderId, roverId: state.selectedRoverId }) });
    await new Promise((resolve) => setTimeout(resolve, 700));
    $("#launch-progress").textContent = "100%";
    state.data = payload.state;
    state.selectedOrderId = null; state.selectedRoverId = null; state.preview = null;
    toast(payload.result.outcome === "delivered" ? "Доставка завершена" : "Зафиксирован инцидент", `${payload.result.message} Награда: ${payload.result.reward} ₡`, payload.result.outcome === "delivered" ? "success" : "error");
    beep(payload.result.outcome === "delivered" ? 760 : 140, .16);
    renderAll();
  } catch (error) { toast("Запуск отменён", error.message, "error"); }
  finally { clearInterval(timer); setTimeout(() => { overlay.classList.add("hidden"); overlay.setAttribute("aria-hidden", "true"); }, 250); }
}

async function advanceDay({ keepSelection = false } = {}) {
  const orderId = keepSelection ? state.selectedOrderId : null;
  const roverId = keepSelection ? state.selectedRoverId : null;
  try {
    state.data = await api("/api/advance-day", { method: "POST" });
    state.selectedOrderId = orderId;
    state.selectedRoverId = roverId;
    state.preview = null;
    toast("Новые лунные сутки", "Роверы восстановили 34% заряда. Обслуживание базы: −90 ₡.");
    renderAll();
    if (orderId && roverId) await selectRover(roverId);
  } catch (error) {
    toast("Не удалось завершить сутки", error.message, "error");
  }
}

async function load() {
  try { state.data = await api("/api/state"); renderAll(); }
  catch (error) { toast("Нет связи с базой", error.message, "error"); }
}

$("#launch-button").addEventListener("click", launch);
$("#next-day").addEventListener("click", () => advanceDay());
$("#recover-energy").addEventListener("click", () => advanceDay({ keepSelection: true }));
$("#reset-button").addEventListener("click", async () => {
  if (!confirm("Сбросить весь прогресс и начать новую смену?")) return;
  state.data = await api("/api/reset", { method: "POST" }); state.selectedOrderId = null; state.selectedRoverId = null; state.preview = null; renderAll(); toast("Смена перезапущена", "Исходные данные восстановлены.");
});
$("#sound-toggle").addEventListener("click", (event) => { state.sound = !state.sound; event.currentTarget.textContent = state.sound ? "◖" : "×"; event.currentTarget.setAttribute("aria-label", state.sound ? "Отключить звук" : "Включить звук"); });

load();
