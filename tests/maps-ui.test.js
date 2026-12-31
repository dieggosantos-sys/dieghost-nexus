import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/maps/maps.js", import.meta.url), "utf8");

test("map editor exposes advanced grid appearance and positioning settings", () => {
  for (const id of [
    "maps-grid-opacity",
    "maps-grid-line-width",
    "maps-grid-offset-x",
    "maps-grid-offset-y",
    "maps-grid-enabled",
    "maps-snap"
  ]) {
    assert.ok(source.includes('id="' + id + '"'), "missing " + id);
  }
});

test("map editor exposes background fit, description and visibility", () => {
  for (const id of [
    "maps-description",
    "maps-visibility",
    "maps-background-fit"
  ]) {
    assert.ok(source.includes('id="' + id + '"'), "missing " + id);
  }
});

test("map editor saves advanced grid and map display settings", () => {
  assert.match(source, /opacity: Number\(\$\("#maps-grid-opacity"\)\.value\) \/ 100/);
  assert.match(source, /lineWidth: Number\(\$\("#maps-grid-line-width"\)\.value\)/);
  assert.match(source, /offsetX: Number\(\$\("#maps-grid-offset-x"\)\.value\)/);
  assert.match(source, /offsetY: Number\(\$\("#maps-grid-offset-y"\)\.value\)/);
  assert.match(source, /showGrid: \$\("#maps-show-grid"\)\.checked/);
  assert.match(source, /allowMovement: \$\("#maps-allow-movement"\)\.checked/);
  assert.match(source, /fit: \$\("#maps-background-fit"\)\.value/);
});
