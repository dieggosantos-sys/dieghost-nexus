import test from "node:test";
import assert from "node:assert/strict";
import {
  addEnvironmentHazard,
  createEnvironment,
  getActiveHazards,
  getEnvironmentModifiers,
  removeEnvironmentHazard,
  setEnvironmentWeather,
  validateEnvironment
} from "../src/environment/environment.js";

test("environment defaults and validation", () => {
  const environment = createEnvironment({ name: "Dark Forest" });
  assert.equal(environment.weather, "clear");
  assert.equal(validateEnvironment(environment).valid, true);
});

test("weather and terrain affect travel and visibility", () => {
  const environment = createEnvironment({
    terrain: "mountain", weather: "storm", lighting: "dark"
  });
  const modifiers = getEnvironmentModifiers(environment);
  assert.equal(modifiers.travelSpeedMultiplier, 0.165);
  assert.equal(modifiers.visibility, 28);
});

test("weather can be changed with validation", () => {
  const environment = setEnvironmentWeather(createEnvironment(), "fog");
  assert.equal(environment.weather, "fog");
  assert.throws(() => setEnvironmentWeather(environment, "unknown"), /desconhecida/);
});

test("hazards can be added, listed and removed", () => {
  let environment = addEnvironmentHazard(createEnvironment(), {
    id: "pit", name: "Hidden pit", severity: 8, active: true
  });
  assert.equal(getActiveHazards(environment).length, 1);
  assert.equal(getEnvironmentModifiers(environment).hazardSeverity, 8);
  environment = removeEnvironmentHazard(environment, "pit");
  assert.equal(environment.hazards.length, 0);
});

test("duplicate hazards and invalid visibility are handled", () => {
  const environment = addEnvironmentHazard(createEnvironment(), { id: "fire" });
  assert.throws(() => addEnvironmentHazard(environment, { id: "fire" }), /duplicado/);
  assert.equal(validateEnvironment({ name: "Broken", weather: "storm", terrain: "mountain", baseVisibility: 150 }).valid, false);
});
