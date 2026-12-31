/**
 * DieGhost Nexus
 * Custom Campaign Calendar & World Clock
 * Version: 1.0.0
 *
 * Calendários fictícios, passagem de tempo e data de campanha.
 * Usa aritmética de calendário própria, sem depender do calendário real.
 */

const clean = (value, max = 80) => String(value ?? "").trim().slice(0, max);
const integer = (value, fallback, min = 0) =>
  Number.isFinite(Number(value)) ? Math.max(min, Math.floor(Number(value))) : fallback;
const clone = value => structuredClone(value);

export function createCalendar(data = {}) {
  const rawMonths = Array.isArray(data.months) ? data.months : [];
  const months = rawMonths.slice(0, 100).map((month, index) => ({
    id: clean(month?.id, 80) || `month_${index + 1}`,
    name: clean(month?.name, 80) || `Mês ${index + 1}`,
    days: integer(month?.days, 30, 1),
    season: clean(month?.season, 60) || "none"
  }));

  if (!months.length) {
    months.push(
      { id: "month_1", name: "Primavera", days: 30, season: "spring" },
      { id: "month_2", name: "Verão", days: 30, season: "summer" },
      { id: "month_3", name: "Outono", days: 30, season: "autumn" },
      { id: "month_4", name: "Inverno", days: 30, season: "winter" }
    );
  }

  const weekDays = Array.isArray(data.weekDays)
    ? data.weekDays.slice(0, 100).map(day => clean(day, 40)).filter(Boolean)
    : ["Dia 1", "Dia 2", "Dia 3", "Dia 4", "Dia 5", "Dia 6", "Dia 7"];

  return {
    id: clean(data.id, 160) || "world-calendar",
    name: clean(data.name, 120) || "Calendário da campanha",
    months,
    weekDays: weekDays.length ? weekDays : ["Dia"],
    hoursPerDay: integer(data.hoursPerDay, 24, 1),
    minutesPerHour: integer(data.minutesPerHour, 60, 1),
    epochName: clean(data.epochName, 80) || "Era atual",
    yearName: clean(data.yearName, 40) || "Ano",
    startWeekday: integer(data.startWeekday, 0, 0) % Math.max(1, weekDays.length)
  };
}

function daysPerYear(calendar) {
  return calendar.months.reduce((total, month) => total + month.days, 0);
}

function dateToAbsoluteDays(date, calendar) {
  const year = Math.max(1, integer(date.year, 1, 1));
  const month = integer(date.month, 1, 1);
  const day = integer(date.day, 1, 1);
  const priorMonths = calendar.months.slice(0, month - 1)
    .reduce((total, item) => total + item.days, 0);
  return (year - 1) * daysPerYear(calendar) + priorMonths + day - 1;
}

export function normalizeWorldDate(date = {}, calendarData = {}) {
  const calendar = createCalendar(calendarData);
  const year = integer(date.year, 1, 1);
  const month = integer(date.month, 1, 1);
  const day = integer(date.day, 1, 1);
  const hour = integer(date.hour, 0, 0);
  const minute = integer(date.minute, 0, 0);

  const totalMinutes = dateToAbsoluteDays({ year, month, day }, calendar) *
    calendar.hoursPerDay * calendar.minutesPerHour +
    hour * calendar.minutesPerHour + minute;

  return absoluteMinutesToDate(totalMinutes, calendar);
}

function absoluteMinutesToDate(totalMinutes, calendar) {
  const minutesPerDay = calendar.hoursPerDay * calendar.minutesPerHour;
  const absoluteDay = Math.floor(totalMinutes / minutesPerDay);
  let remainingDays = Math.max(0, absoluteDay);
  let year = Math.floor(remainingDays / daysPerYear(calendar)) + 1;
  remainingDays %= daysPerYear(calendar);

  let month = 1;
  for (const entry of calendar.months) {
    if (remainingDays < entry.days) break;
    remainingDays -= entry.days;
    month += 1;
  }
  if (month > calendar.months.length) month = calendar.months.length;

  const withinDay = ((totalMinutes % minutesPerDay) + minutesPerDay) % minutesPerDay;
  const day = remainingDays + 1;
  const hour = Math.floor(withinDay / calendar.minutesPerHour);
  const minute = withinDay % calendar.minutesPerHour;
  const weekdayIndex = (absoluteDay + calendar.startWeekday) % calendar.weekDays.length;

  return {
    year, month, monthName: calendar.months[month - 1].name,
    season: calendar.months[month - 1].season,
    day, hour, minute,
    weekdayIndex,
    weekdayName: calendar.weekDays[weekdayIndex],
    epochName: calendar.epochName
  };
}

export function advanceWorldTime(date, amount, unit = "minutes", calendarData = {}) {
  const calendar = createCalendar(calendarData);
  const normalized = normalizeWorldDate(date, calendar);
  const absolute = dateToAbsoluteDays(normalized, calendar) *
    calendar.hoursPerDay * calendar.minutesPerHour +
    normalized.hour * calendar.minutesPerHour + normalized.minute;

  const multipliers = {
    minutes: 1,
    hours: calendar.minutesPerHour,
    days: calendar.hoursPerDay * calendar.minutesPerHour
  };
  if (!Object.hasOwn(multipliers, unit)) {
    throw new TypeError("Unidade de tempo inválida.");
  }
  const delta = Math.trunc(Number(amount));
  if (!Number.isFinite(delta)) throw new TypeError("Quantidade de tempo inválida.");
  return absoluteMinutesToDate(Math.max(0, absolute + delta * multipliers[unit]), calendar);
}

export function getWorldDateLabel(date, calendarData = {}) {
  const normalized = normalizeWorldDate(date, calendarData);
  const calendar = createCalendar(calendarData);
  const time = `${String(normalized.hour).padStart(2, "0")}:${String(normalized.minute).padStart(2, "0")}`;
  return `${normalized.weekdayName}, ${normalized.day} de ${normalized.monthName}, ${calendar.yearName} ${normalized.year} — ${time} (${normalized.epochName})`;
}

export function getWorldDateDifference(start, end, calendarData = {}) {
  const calendar = createCalendar(calendarData);
  const toMinutes = date => {
    const normalized = normalizeWorldDate(date, calendar);
    return dateToAbsoluteDays(normalized, calendar) *
      calendar.hoursPerDay * calendar.minutesPerHour +
      normalized.hour * calendar.minutesPerHour + normalized.minute;
  };
  const difference = toMinutes(end) - toMinutes(start);
  return {
    totalMinutes: difference,
    days: Math.trunc(difference / (calendar.hoursPerDay * calendar.minutesPerHour)),
    hours: Math.trunc(difference / calendar.minutesPerHour),
    minutes: difference
  };
}

export function validateCalendar(calendarData) {
  const errors = [];
  if (!calendarData || typeof calendarData !== "object") {
    return { valid: false, errors: ["Calendário inválido."] };
  }
  const calendar = createCalendar(calendarData);
  if (!calendar.months.length) errors.push("Adicione pelo menos um mês.");
  if (calendar.months.some(month => month.days < 1)) errors.push("Todos os meses precisam ter dias.");
  if (new Set(calendar.months.map(month => month.id)).size !== calendar.months.length) {
    errors.push("Os IDs dos meses devem ser únicos.");
  }
  if (calendar.hoursPerDay < 1 || calendar.minutesPerHour < 1) {
    errors.push("As unidades de tempo devem ser positivas.");
  }
  return { valid: errors.length === 0, errors };
}
