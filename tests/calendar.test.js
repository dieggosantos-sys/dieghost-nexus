import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceWorldTime,
  createCalendar,
  getWorldDateDifference,
  getWorldDateLabel,
  normalizeWorldDate,
  validateCalendar
} from "../src/calendar/calendar.js";

const calendar = {
  name: "Calendar of Aster", months: [
    { id: "m1", name: "First", days: 10, season: "spring" },
    { id: "m2", name: "Second", days: 20, season: "summer" }
  ],
  weekDays: ["Sun", "Moon", "Star", "Storm"], hoursPerDay: 20, minutesPerHour: 50
};

test("custom calendar defaults and validation", () => {
  assert.equal(createCalendar().months.length, 4);
  assert.equal(validateCalendar(calendar).valid, true);
});

test("world date normalizes overflow across hours, days and months", () => {
  const date = normalizeWorldDate({ year: 1, month: 1, day: 10, hour: 20 }, calendar);
  assert.equal(date.month, 2);
  assert.equal(date.day, 1);
  assert.equal(date.hour, 0);
});

test("world time advances in custom units", () => {
  const start = { year: 1, month: 1, day: 10, hour: 19, minute: 49 };
  const next = advanceWorldTime(start, 2, "minutes", calendar);
  assert.equal(next.month, 2);
  assert.equal(next.day, 1);
  assert.equal(next.hour, 0);
  assert.equal(next.minute, 1);
});

test("world date labels include custom names", () => {
  const label = getWorldDateLabel({ year: 3, month: 2, day: 4 }, calendar);
  assert.match(label, /Second/);
  assert.match(label, /Year 3/);
});

test("world date differences use configured day length", () => {
  const diff = getWorldDateDifference(
    { year: 1, month: 1, day: 1 },
    { year: 1, month: 1, day: 2 },
    calendar
  );
  assert.equal(diff.totalMinutes, 1000);
  assert.equal(diff.days, 1);
});

test("invalid time units and invalid amounts are rejected", () => {
  assert.throws(() => advanceWorldTime({}, 1, "weeks", calendar), /Unidade/);
  assert.throws(() => advanceWorldTime({}, "abc", "hours", calendar), /Quantidade/);
});
