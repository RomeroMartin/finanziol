/* Predicciones y estadísticas. Funciones puras: sin DOM ni Firebase (se testean con `npm test`).
   Fechas como "YYYY-MM-DD"; dinero en pesos (se suma en centavos para evitar errores de coma flotante). */

const DAY = 86400000;
export const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const Z80 = 1.2816; // intervalo de confianza del 80 %

export const toStr = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysBetween = (a, b) => Math.round((b - a) / DAY);       // b - a, en días (robusto al cambio de horario)
const weekday = (d) => (d.getDay() + 6) % 7;                   // 0 = lunes
export const mondayOf = (d) => addDays(d, -weekday(d));

/** Map "YYYY-MM-DD" -> centavos ingresados ese día. */
export function dailyCents(entries) {
  const m = new Map();
  for (const e of entries) m.set(e.fecha, (m.get(e.fecha) || 0) + Math.round(e.monto * 100));
  return m;
}

/**
 * Perfil por día de la semana: media y varianza de lo que se ingresa cada lunes, martes, etc.
 * Usa hasta `windowDays` días hacia atrás (sin contar hoy, que está incompleto) y pondera más lo reciente.
 * Devuelve null si hay menos de `minDays` días de historia.
 */
export function buildProfile(entries, today, { windowDays = 84, halfLife = 42, minDays = 14 } = {}) {
  if (!entries.length) return null;
  let first = parse(entries[0].fecha);
  for (const e of entries) { const d = parse(e.fecha); if (d < first) first = d; }
  const yesterday = addDays(today, -1);
  const winStart = addDays(today, -windowDays);
  const start = first > winStart ? first : winStart;
  const n = daysBetween(start, yesterday) + 1;
  if (n < minDays) return null;

  const cents = dailyCents(entries);
  const sw = Array(7).fill(0), sx = Array(7).fill(0), sx2 = Array(7).fill(0);
  for (let d = start; d <= yesterday; d = addDays(d, 1)) {
    const w = Math.pow(0.5, daysBetween(d, yesterday) / halfLife);
    const v = (cents.get(toStr(d)) || 0) / 100;
    const k = weekday(d);
    sw[k] += w; sx[k] += w * v; sx2[k] += w * v * v;
  }
  const mean = sw.map((w, k) => (w ? sx[k] / w : 0));
  const variance = sw.map((w, k) => (w ? Math.max(0, sx2[k] / w - mean[k] ** 2) : 0));
  return { mean, variance, days: n };
}

/** Suma esperada (media y varianza) de los días [from, to). `todayActual` descuenta lo ya ingresado hoy. */
export function sumForecast(profile, from, to, today, todayActual = 0) {
  let mean = 0, variance = 0;
  for (let d = from; d < to; d = addDays(d, 1)) {
    const k = weekday(d);
    mean += d.getTime() === today.getTime() ? Math.max(0, profile.mean[k] - todayActual) : profile.mean[k];
    variance += profile.variance[k];
  }
  return { mean, variance };
}

/**
 * Proyección de un período en curso ([start, end) contiene a hoy).
 * Devuelve { total, mean, sd, low, high, remainingDays } o null si el período no está en curso.
 */
export function projectPeriod(entries, range, today, profile) {
  if (!profile || today < range.start || today >= range.end) return null;
  const cents = dailyCents(entries);
  let totalC = 0;
  for (let d = range.start; d < range.end; d = addDays(d, 1)) totalC += cents.get(toStr(d)) || 0;
  const total = totalC / 100;
  const todayActual = (cents.get(toStr(today)) || 0) / 100;
  const extra = sumForecast(profile, today, range.end, today, todayActual);
  const mean = total + extra.mean;
  const sd = Math.sqrt(extra.variance);
  return {
    total, mean, sd,
    low: Math.max(total, mean - Z80 * sd),
    high: mean + Z80 * sd,
    remainingDays: daysBetween(today, range.end)
  };
}

/** Función de distribución normal estándar (aprox. de Abramowitz-Stegun). */
export function normalCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

/** Probabilidad (0-1) de llegar a la meta dado una proyección. */
export function probReach(proj, goal) {
  if (!proj || !(goal > 0)) return null;
  if (proj.total >= goal) return 1;
  if (proj.sd < 0.01) return proj.mean >= goal ? 1 : 0;
  return 1 - normalCdf((goal - proj.mean) / proj.sd);
}

/** Pronóstico de `days` días a partir de `from`: { mean, low, high } o null sin perfil. */
export function forecastRange(profile, from, days) {
  if (!profile) return null;
  const f = sumForecast(profile, from, addDays(from, days), from);
  const sd = Math.sqrt(f.variance);
  return { mean: f.mean, low: Math.max(0, f.mean - Z80 * sd), high: f.mean + Z80 * sd };
}

/** Día de la semana que más rinde: { dia, mean } o null. */
export function bestWeekday(profile) {
  if (!profile) return null;
  let k = 0;
  profile.mean.forEach((m, i) => { if (m > profile.mean[k]) k = i; });
  return profile.mean[k] > 0 ? { dia: DIAS[k], mean: profile.mean[k] } : null;
}

/** Días seguidos con ingresos, contando desde hoy (o desde ayer si hoy todavía no cargaste nada). */
export function streak(entries, today) {
  const days = new Set(entries.map((e) => e.fecha));
  let d = days.has(toStr(today)) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(toStr(d))) { n++; d = addDays(d, -1); }
  return n;
}
