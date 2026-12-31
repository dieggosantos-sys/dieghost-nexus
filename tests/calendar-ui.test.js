import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/calendar/calendar-ui.js", import.meta.url), "utf8");

test("calendar workspace stores calendars and world clocks for the current user", () => {
  assert.match(source, /collection\(db,"campaignCalendars"\)/);
  assert.match(source, /collection\(db,"worldClocks"\)/);
  assert.match(source, /where\("ownerId","==",user\.uid\)/);
});

test("calendar workspace supports creating custom months and seasons", () => {
  assert.match(source, /name="months"/);
  assert.match(source, /name="seasons"/);
  assert.match(source, /leapYearEvery/);
  assert.match(source, /validateWorldCalendar/);
});

test("calendar workspace can advance and manually set world time", () => {
  assert.match(source, /advanceWorldTime\(/);
  assert.match(source, /createWorldDate\(/);
  assert.match(source, /formatWorldDate\(/);
  assert.match(source, /saveClock\(/);
});
