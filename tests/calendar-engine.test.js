import test from "node:test";
import assert from "node:assert/strict";
import {
  absoluteMinutesToWorldDate, advanceWorldTime, createWorldCalendar,
  createWorldDate, formatWorldDate, getDaysInWorldMonth,
  getWorldSeason, getWorldWeekday, isLeapWorldYear,
  validateWorldCalendar, worldDateToAbsoluteMinutes
} from "../src/calendar/calendar-engine.js";

function calendar() {
  return createWorldCalendar({
    name: "Aster",
    months: [
      { id: "frost", name: "Frostfall", days: 30 },
      { id: "bloom", name: "Bloomrise", days: 30 },
      { id: "sun", name: "Suncrest", days: 30 }
    ],
    weekdays: ["First", "Second", "Third", "Fourth", "Fifth"],
    seasons: { frost: "Winter", bloom: "Spring", sun: "Summer" },
    leapYearEvery: 4, leapMonthIndex: 1, leapDays: 2,
    hoursPerDay: 24, minutesPerHour: 60
  });
}

test("custom calendars validate months, weekdays and clock rules", () => {
  assert.equal(validateWorldCalendar(calendar()).valid, true);
  assert.equal(validateWorldCalendar(createWorldCalendar()).valid, false);
});

test("leap years add days to the configured month", () => {
  const world = calendar();
  assert.equal(isLeapWorldYear(world, 4), true);
  assert.equal(getDaysInWorldMonth(world, 4, 1), 32);
  assert.equal(getDaysInWorldMonth(world, 3, 1), 30);
});

test("world date converts to and from absolute minutes", () => {
  const world = calendar();
  const date = createWorldDate(world, { year: 4, monthIndex: 1, day: 32, hour: 23, minute: 59 });
  const absolute = worldDateToAbsoluteMinutes(world, date);
  assert.deepEqual(absoluteMinutesToWorldDate(world, absolute), date);
});

test("world clock advances across hours, days, months and leap years", () => {
  const world = calendar();
  const date = createWorldDate(world, { year: 3, monthIndex: 2, day: 30, hour: 23, minute: 50 });
  assert.deepEqual(advanceWorldTime(world, date, 20), {
    year: 4, monthIndex: 0, day: 1, hour: 0, minute: 10
  });
});

test("weekday and season labels follow custom calendar data", () => {
  const world = calendar();
  const date = createWorldDate(world, { year: 1, monthIndex: 1, day: 1 });
  assert.equal(getWorldSeason(world, date), "Spring");
  assert.equal(typeof getWorldWeekday(world, date), "string");
  assert.match(formatWorldDate(world, date), /Bloomrise/);
});

test("invalid day and time values are rejected", () => {
  const world = calendar();
  assert.throws(() => createWorldDate(world, { year: 1, monthIndex: 0, day: 31 }), /Dia fora/);
  assert.throws(() => createWorldDate(world, { year: 1, monthIndex: 0, day: 1, hour: 24 }), /Horário/);
});
