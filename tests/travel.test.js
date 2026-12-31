import test from "node:test";
import assert from "node:assert/strict";
import {
  addJourneyEvent,
  advanceJourney,
  createJourney,
  estimateTravelHours,
  getJourneyProgress,
  pauseJourney,
  resumeJourney,
  startJourney,
  validateJourney
} from "../src/travel/travel.js";

test("journey defaults and validation", () => {
  const journey = createJourney({ name: "To the capital", distance: 100 });
  assert.equal(journey.status, "planned");
  assert.equal(validateJourney(journey).valid, true);
});

test("travel duration uses configured speed", () => {
  assert.equal(estimateTravelHours(100, 20), 5);
  assert.throws(() => estimateTravelHours(10, 0), /velocidade/);
});

test("journey lifecycle can pause and resume", () => {
  let journey = startJourney(createJourney({ distance: 100 }), 100);
  journey = pauseJourney(journey);
  assert.equal(journey.status, "paused");
  journey = resumeJourney(journey);
  assert.equal(journey.status, "traveling");
});

test("journey progress consumes supplies atomically", () => {
  let journey = startJourney(createJourney({
    distance: 100, speedPerHour: 10,
    supplies: { food: 10, water: 10 },
    consumptionPerHour: { food: 1, water: 2 }
  }));
  const result = advanceJourney(journey, 20);
  assert.equal(result.success, true);
  assert.equal(result.journey.supplies.food, 8);
  assert.equal(result.journey.supplies.water, 6);
  assert.equal(result.journey.traveled, 20);
  assert.equal(journey.supplies.food, 10);
});

test("insufficient supplies do not advance the journey", () => {
  const journey = startJourney(createJourney({
    distance: 100, speedPerHour: 10,
    supplies: { food: 1 }, consumptionPerHour: { food: 2 }
  }));
  const result = advanceJourney(journey, 20);
  assert.equal(result.success, false);
  assert.equal(result.journey.traveled, 0);
});

test("journey arrives when total distance is reached", () => {
  let journey = startJourney(createJourney({ distance: 25 }));
  const result = advanceJourney(journey, 30);
  assert.equal(result.journey.status, "arrived");
  assert.equal(getJourneyProgress(result.journey).percentage, 100);
});

test("arrival consumes supplies only for the remaining distance", () => {
  const journey = startJourney(createJourney({
    distance: 25, speedPerHour: 10,
    supplies: { food: 5 }, consumptionPerHour: { food: 1 }
  }));
  const result = advanceJourney(journey, 40);
  assert.equal(result.journey.supplies.food, 2.5);
  assert.match(result.journey.events[0].description, /25 unidades/);
});

test("journey events are recorded", () => {
  const journey = addJourneyEvent(createJourney(), {
    type: "encounter", description: "A storm blocks the road"
  });
  assert.equal(journey.events[0].type, "encounter");
});
