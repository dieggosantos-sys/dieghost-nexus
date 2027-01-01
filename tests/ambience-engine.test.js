import test from "node:test";
import assert from "node:assert/strict";
import {
  AMBIENCE_PRESETS,
  getAmbienceDisplayName,
  normalizeAmbienceSettings
} from "../src/audio/ambience-engine.js";

test("ambience presets include varied tabletop environments", () => {
  for (const name of ["rain", "forest", "wind", "fire", "ocean", "space", "dungeon", "tavern"]) {
    assert.ok(AMBIENCE_PRESETS[name]);
    assert.ok(getAmbienceDisplayName(name));
  }
});

test("ambience settings clamp volume and playback rate", () => {
  assert.deepEqual(normalizeAmbienceSettings({
    preset: "forest", volume: 1.8, rate: 0.1, muted: true
  }), {
    preset: "forest", volume: 1, rate: 0.5, muted: true
  });
  assert.equal(normalizeAmbienceSettings({ preset: "unknown" }).preset, "rain");
});
