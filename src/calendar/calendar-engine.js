/**
 * DieGhost Nexus — Custom world calendar and clock
 * Version: 1.0.0
 */

const clean = (value, max = 100) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clone = value => structuredClone(value);
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  prefix + "_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);

export function createWorldCalendar(data = {}) {
  const months = Array.isArray(data.months) ? data.months.map((month, index) => ({
    id: clean(month.id, 80) || "month_" + (index + 1),
    name: clean(month.name, 80) || "Mês " + (index + 1),
    days: Math.max(1, Math.floor(finite(month.days, 30)))
  })) : [];
  const weekdays = Array.isArray(data.weekdays)
    ? data.weekdays.map(day => clean(day, 40)).filter(Boolean)
    : ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
  const seasons = data.seasons && typeof data.seasons === "object" && !Array.isArray(data.seasons)
    ? Object.fromEntries(Object.entries(data.seasons).map(([key, value]) => [String(key), clean(value, 80)]))
    : {};
  return {
    id: clean(data.id, 160) || makeId("calendar"),
    name: clean(data.name, 140) || "Calendário do mundo",
    epochName: clean(data.epochName, 80) || "Era atual",
    months,
    weekdays,
    seasons,
    leapYearEvery: Math.max(0, Math.floor(finite(data.leapYearEvery, 0))),
    leapMonthIndex: Math.max(0, Math.floor(finite(data.leapMonthIndex, 1))),
    leapDays: Math.max(0, Math.floor(finite(data.leapDays, 1))),
    hoursPerDay: Math.max(1, Math.floor(finite(data.hoursPerDay, 24))),
    minutesPerHour: Math.max(1, Math.floor(finite(data.minutesPerHour, 60))),
    epochWeekday: Math.max(0, Math.floor(finite(data.epochWeekday, 0))),
    updatedAt: Date.now()
  };
}

export function validateWorldCalendar(calendar) {
  const errors = [];
  if (!calendar || typeof calendar !== "object") return { valid: false, errors: ["Calendário inválido."] };
  if (!clean(calendar.name, 140)) errors.push("Nome do calendário obrigatório.");
  if (!Array.isArray(calendar.months) || !calendar.months.length) errors.push("Adicione pelo menos um mês.");
  if (calendar.months?.some(month => !clean(month.name, 80) || !Number.isInteger(month.days) || month.days < 1)) {
    errors.push("Mês ou quantidade de dias inválida.");
  }
  if (!Array.isArray(calendar.weekdays) || !calendar.weekdays.length) errors.push("Adicione os dias da semana.");
  if (calendar.leapYearEvery > 0 && calendar.leapMonthIndex >= calendar.months.length) {
    errors.push("Mês de ano bissexto não existe.");
  }
  if (calendar.hoursPerDay < 1 || calendar.minutesPerHour < 1) errors.push("Configuração de horário inválida.");
  return { valid: errors.length === 0, errors };
}

export function isLeapWorldYear(calendar, year) {
  const every = Math.floor(finite(calendar.leapYearEvery, 0));
  return every > 0 && year > 0 && year % every === 0;
}

export function getDaysInWorldMonth(calendar, year, monthIndex) {
  const month = calendar.months[monthIndex];
  if (!month) throw new RangeError("Mês inexistente.");
  return month.days + (monthIndex === calendar.leapMonthIndex && isLeapWorldYear(calendar, year) ? calendar.leapDays : 0);
}

export function createWorldDate(calendar, data = {}) {
  const year = Math.max(1, Math.floor(finite(data.year, 1)));
  const monthIndex = Math.floor(finite(data.monthIndex, 0));
  const maxDay = getDaysInWorldMonth(calendar, year, monthIndex);
  const day = Math.floor(finite(data.day, 1));
  if (day < 1 || day > maxDay) throw new RangeError("Dia fora dos limites do mês.");
  const hour = Math.floor(finite(data.hour, 0));
  const minute = Math.floor(finite(data.minute, 0));
  if (hour < 0 || hour >= calendar.hoursPerDay || minute < 0 || minute >= calendar.minutesPerHour) {
    throw new RangeError("Horário fora dos limites do calendário.");
  }
  return { year, monthIndex, day, hour, minute };
}

function normalYearDays(calendar) {
  return calendar.months.reduce((sum, month) => sum + month.days, 0);
}

function leapYearsBefore(calendar, year) {
  const every = Math.floor(finite(calendar.leapYearEvery, 0));
  return every > 0 ? Math.floor((year - 1) / every) : 0;
}

function daysBeforeYear(calendar, year) {
  const normal = normalYearDays(calendar);
  return (year - 1) * normal + leapYearsBefore(calendar, year) * calendar.leapDays;
}

export function worldDateToAbsoluteMinutes(calendar, date) {
  const value = createWorldDate(calendar, date);
  let days = daysBeforeYear(calendar, value.year);
  for (let index = 0; index < value.monthIndex; index++) days += getDaysInWorldMonth(calendar, value.year, index);
  days += value.day - 1;
  return ((days * calendar.hoursPerDay) + value.hour) * calendar.minutesPerHour + value.minute;
}

export function absoluteMinutesToWorldDate(calendar, totalMinutes) {
  const total = Math.max(0, Math.floor(finite(totalMinutes, 0)));
  const minutesPerDay = calendar.hoursPerDay * calendar.minutesPerHour;
  const absoluteDay = Math.floor(total / minutesPerDay);
  let low = 1;
  let high = Math.max(2, Math.floor(absoluteDay / Math.max(1, normalYearDays(calendar))) + 3);
  while (daysBeforeYear(calendar, high) <= absoluteDay) high *= 2;
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    if (daysBeforeYear(calendar, mid) <= absoluteDay) low = mid;
    else high = mid;
  }
  const year = low;
  let remaining = absoluteDay - daysBeforeYear(calendar, year);
  let monthIndex = 0;
  while (monthIndex < calendar.months.length - 1 && remaining >= getDaysInWorldMonth(calendar, year, monthIndex)) {
    remaining -= getDaysInWorldMonth(calendar, year, monthIndex);
    monthIndex++;
  }
  const day = remaining + 1;
  const minuteOfDay = total % minutesPerDay;
  return {
    year, monthIndex, day,
    hour: Math.floor(minuteOfDay / calendar.minutesPerHour),
    minute: minuteOfDay % calendar.minutesPerHour
  };
}

export function advanceWorldTime(calendar, date, minutes) {
  const current = worldDateToAbsoluteMinutes(calendar, date);
  return absoluteMinutesToWorldDate(calendar, Math.max(0, current + Math.floor(finite(minutes, 0))));
}

export function getWorldWeekday(calendar, date) {
  const dayIndex = Math.floor(worldDateToAbsoluteMinutes(calendar, { ...date, hour: 0, minute: 0 }) /
    (calendar.hoursPerDay * calendar.minutesPerHour));
  return calendar.weekdays[(dayIndex + calendar.epochWeekday) % calendar.weekdays.length];
}

export function getWorldSeason(calendar, date) {
  const month = calendar.months[date.monthIndex];
  return calendar.seasons[month?.id] || calendar.seasons[String(date.monthIndex)] || "Sem estação definida";
}

export function formatWorldDate(calendar, date) {
  const month = calendar.months[date.monthIndex];
  if (!month) throw new RangeError("Mês inexistente.");
  const hour = String(date.hour).padStart(2, "0");
  const minute = String(date.minute).padStart(2, "0");
  return date.day + " de " + month.name + ", ano " + date.year + " — " + hour + ":" + minute;
}
