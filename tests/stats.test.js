import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProfile, projectPeriod, probReach, normalCdf, forecastRange, bestWeekday, streak, parse, toStr, addDays
} from "../public/stats.js";

// Historia sintética: $1000 todos los viernes y $200 todos los lunes, durante 8 semanas.
const today = parse("2026-03-04"); // miércoles
function history() {
  const out = [];
  for (let d = addDays(today, -56); d < today; d = addDays(d, 1)) {
    if (d.getDay() === 5) out.push({ fecha: toStr(d), monto: 1000 });
    if (d.getDay() === 1) out.push({ fecha: toStr(d), monto: 200 });
  }
  return out;
}

test("sin historia suficiente no hay perfil", () => {
  assert.equal(buildProfile([], today), null);
  assert.equal(buildProfile([{ fecha: "2026-03-01", monto: 100 }], today), null);
});

test("el perfil aprende qué día rinde más", () => {
  const p = buildProfile(history(), today);
  assert.ok(p);
  assert.ok(Math.abs(p.mean[4] - 1000) < 1e-6, "viernes ≈ 1000");
  assert.ok(Math.abs(p.mean[0] - 200) < 1e-6, "lunes ≈ 200");
  assert.equal(p.mean[2], 0);
  assert.equal(bestWeekday(p).dia, "Viernes");
});

test("proyección de la semana: total actual + lo esperado de los días que faltan", () => {
  const p = buildProfile(history(), today);
  const start = addDays(today, -2); // lunes 2026-03-02
  const range = { start, end: addDays(start, 7) };
  const proj = projectPeriod(history(), range, today, p);   // el lunes 2 ya cobró 200
  assert.equal(proj.total, 200);
  assert.ok(Math.abs(proj.mean - 1200) < 1e-6, "200 ya cobrado + viernes esperado 1000");
  assert.ok(proj.low >= proj.total && proj.high >= proj.mean);
  assert.equal(proj.remainingDays, 5);
});

test("lo ya ingresado hoy se descuenta de lo esperado de hoy", () => {
  const e = history();
  e.push({ fecha: toStr(today), monto: 50 });   // hoy (miércoles, esperado 0)
  const p = buildProfile(e, today);
  const range = { start: addDays(today, -2), end: addDays(today, 5) };
  const proj = projectPeriod(e, range, today, p);
  assert.equal(proj.total, 250);                              // lunes 200 + hoy 50
  assert.ok(Math.abs(proj.mean - 1250) < 1e-6);               // + viernes esperado 1000; hoy (esperado 0) no suma
});

test("períodos pasados no se proyectan", () => {
  const p = buildProfile(history(), today);
  const range = { start: addDays(today, -30), end: addDays(today, -23) };
  assert.equal(projectPeriod(history(), range, today, p), null);
});

test("probabilidad de llegar a la meta", () => {
  assert.equal(probReach({ total: 500, mean: 800, sd: 100 }, 400), 1);
  assert.equal(probReach({ total: 0, mean: 800, sd: 0 }, 900), 0);
  assert.equal(probReach({ total: 0, mean: 800, sd: 0 }, 700), 1);
  assert.ok(Math.abs(probReach({ total: 0, mean: 800, sd: 100 }, 800) - 0.5) < 0.01);
  assert.ok(probReach({ total: 0, mean: 800, sd: 100 }, 1000) < 0.05);
  assert.equal(probReach({ total: 0, mean: 1, sd: 1 }, 0), null);
});

test("normalCdf", () => {
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(normalCdf(1.96) - 0.975) < 1e-3);
  assert.ok(Math.abs(normalCdf(-1.96) - 0.025) < 1e-3);
});

test("pronóstico a futuro", () => {
  const p = buildProfile(history(), today);
  const nextMonday = addDays(today, 5);                       // 2026-03-09
  const w1 = forecastRange(p, nextMonday, 7);
  assert.ok(Math.abs(w1.mean - 1200) < 1e-6);                 // lunes 200 + viernes 1000
  const w4 = forecastRange(p, nextMonday, 28);
  assert.ok(Math.abs(w4.mean - 4800) < 1e-6);
  assert.ok(w4.low <= w4.mean && w4.high >= w4.mean);
  assert.equal(forecastRange(null, today, 7), null);
});

test("racha de días seguidos", () => {
  const e = ["2026-03-03", "2026-03-02", "2026-03-01", "2026-02-27"].map((f) => ({ fecha: f, monto: 1 }));
  assert.equal(streak(e, today), 3);                        // hoy sin cargar: cuenta desde ayer
  e.push({ fecha: "2026-03-04", monto: 1 });
  assert.equal(streak(e, today), 4);
  assert.equal(streak([], today), 0);
});
