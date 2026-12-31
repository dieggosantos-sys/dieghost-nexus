import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/virtual-table/board.js", import.meta.url), "utf8");

test("board uses the same per-user local map and token collections", () => {
  assert.match(source, /maps:"? \+ user\.uid/);
  assert.match(source, /tokens:"? \+ user\.uid/);
  assert.match(source, /createMapCollection/);
  assert.match(source, /createTokenCollection/);
});

test("board renders map background, grid and token positions", () => {
  assert.match(source, /dn-board-background/);
  assert.match(source, /dn-board-grid/);
  assert.match(source, /data-token/);
  assert.match(source, /map\.dimensions\.width/);
});

test("token movement is clamped and can snap to the configured grid", () => {
  assert.match(source, /snapPosition\(position, grid\)/);
  assert.match(source, /clampPosition\(map, position\)/);
  assert.match(source, /tokens\.update\(element\.dataset\.token, \{ position: drag\.position \}\)/);
});

test("locked tokens cannot be dragged and can be unlocked", () => {
  assert.match(source, /!map\.settings\?\.allowMovement \|\| token\.locked/);
  assert.match(source, /tokens\.update\(token\.id, \{ locked: !token\.locked \}\)/);
});


test("board exposes persistent layer visibility controls", () => {
  assert.match(source, /dn-board-layers/);
  assert.match(source, /data-layer-toggle/);
  assert.match(source, /maps\.update\(map\.id, \{ layers: nextLayers \}\)/);
  assert.match(source, /isLayerVisible\("background"\)/);
  assert.match(source, /isLayerVisible\("tokens"\)/);
  assert.match(source, /isLayerVisible\("terrain"\)/);
  assert.match(source, /map\.settings\?\.showGrid !== false/);
});

test("board preserves an explicit zero token opacity as the minimum visible opacity", () => {
  assert.match(source, /Number\.isFinite\(Number\(token\.appearance\?\.opacity\)\)/);
  assert.match(source, /Math\.max\(0\.15, Math\.min\(1,/);
});


test("board supports keyboard token movement with grid snapping and map bounds", () => {
  assert.match(source, /addEventListener\("keydown"/);
  assert.match(source, /ArrowUp/);
  assert.match(source, /ArrowDown/);
  assert.match(source, /ArrowLeft/);
  assert.match(source, /ArrowRight/);
  assert.match(source, /snapPosition\(position, grid\)/);
  assert.match(source, /clampPosition\(map, position\)/);
  assert.match(source, /token\.locked\) return/);
});

test("board integrates persistent fog of war reveal and hide tools", () => {
  assert.match(source, /from "\.\/fog-of-war\.js"/);
  assert.match(source, /dnFogEnabled/);
  assert.match(source, /dnFogMode/);
  assert.match(source, /dnFogRadius/);
  assert.match(source, /dnFogRevealAll/);
  assert.match(source, /dnFogReset/);
  assert.match(source, /data-fog-cell/);
  assert.match(source, /metadata: \{ \.*\(currentMap\?\.metadata \|\| \{\}\), fogState: nextFog \}/);
  assert.match(source, /revealFogArea/);
  assert.match(source, /hideFogArea/);
  assert.match(source, /setFogCell/);
});


test("board renders saved map regions and points of interest", () => {
  assert.match(source, /regionMarkup/);
  assert.match(source, /pointMarkup/);
  assert.match(source, /dn-board-region/);
  assert.match(source, /dn-board-point/);
  assert.match(source, /map\.regions/);
  assert.match(source, /map\.points/);
});

test("board can create, edit and remove points of interest", () => {
  assert.match(source, /dnBoardAddPoint/);
  assert.match(source, /createPoint/);
  assert.match(source, /data-map-point/);
  assert.match(source, /contextmenu/);
  assert.match(source, /maps\.update\(map\.id, \{ points \}\)/);
});

test("board can create positioned map regions", () => {
  assert.match(source, /dnBoardAddRegion/);
  assert.match(source, /createRegion/);
  assert.match(source, /regions: \[\.\.\.\(current\.regions \|\| \[\]\), region\]/);
});


test("map points can be repositioned by pointer dragging", () => {
  assert.match(source, /data-map-point/);
  assert.match(source, /setPointerCapture/);
  assert.match(source, /pointermove/);
  assert.match(source, /finished\.position/);
  assert.match(source, /clampPosition\(map, \{/);
});

test("map regions expose edit and delete controls", () => {
  assert.match(source, /data-map-region/);
  assert.match(source, /Nome da região:/);
  assert.match(source, /Excluir esta região\?/);
  assert.match(source, /regions: \(current\.regions \|\| \[\]\)\.filter/);
});


test("map regions can be repositioned by pointer dragging", () => {
  assert.match(source, /data-map-region/);
  assert.match(source, /let regionDrag = null/);
  assert.match(source, /finishRegionDrag/);
  assert.match(source, /position: finished\.position \|\| finished\.origin/);
  assert.match(source, /Math\.max\(0, Math\.min\(maxX/);
});

test("board exposes a complete map layer manager", () => {
  assert.match(source, /dnLayerAdd/);
  assert.match(source, /data-layer-edit/);
  assert.match(source, /data-layer-delete/);
  assert.match(source, /data-layer-up/);
  assert.match(source, /data-layer-down/);
  assert.match(source, /updateMapLayer/);
  assert.match(source, /addMapLayer/);
  assert.match(source, /removeMapLayer/);
  assert.match(source, /reorderMapLayers/);
});

test("fog of war supports drag painting and commits a single draft", () => {
  assert.match(source, /let fogDraft = null/);
  assert.match(source, /addEventListener\("pointerdown"/);
  assert.match(source, /addEventListener\("pointerenter"/);
  assert.match(source, /finishFogPaint/);
  assert.match(source, /fogDraft\.state/);
});


test("map layer opacity and z-index are applied to rendered board elements", () => {
  assert.match(source, /const layerOpacity = type/);
  assert.match(source, /const layerZIndex = \(type, fallback\)/);
  assert.match(source, /layerOpacity\("background"\)/);
  assert.match(source, /layerOpacity\("terrain"\)/);
  assert.match(source, /layerOpacity\("objects"\)/);
  assert.match(source, /layerOpacity\("tokens"\)/);
  assert.match(source, /layerOpacity\("fog"\)/);
  assert.match(source, /layerZIndex\("tokens", 4\)/);
  assert.match(source, /layerZIndex\("fog", 3\)/);
});

test("hiding the objects layer also hides map regions and points", () => {
  assert.match(source, /isLayerVisible\("objects"\) \? \(map\.regions/);
  assert.match(source, /isLayerVisible\("objects"\) \? \(map\.points/);
});


test("board applies configured grid opacity, line width and offsets", () => {
  assert.match(source, /const gridLineWidth = Math\.max\(0\.1/);
  assert.match(source, /const gridOpacity = Math\.max\(0/);
  assert.match(source, /background-position:" \+ gridOffsetX/);
  assert.match(source, /gridOpacity \* layerOpacity\("terrain"\)/);
  assert.match(source, /gridLine \+ ",transparent " \+ gridLine/);
});

test("board supports all configured background image fit modes", () => {
  assert.match(source, /\["contain","cover","fill"\]\.includes\(map\.background\?\.fit\)/);
});


test("board honors movement permission and displays live map coordinates", () => {
  assert.match(source, /!map\.settings\?\.allowMovement/);
  assert.match(source, /dnBoardCoordinates/);
  assert.match(source, /map\.settings\?\.showCoordinates/);
  assert.match(source, /coordinateLabel\.textContent = "X: " \+ Math\.round\(x\)/);
});

test("board supports freehand terrain areas and independent map annotations", () => {
  assert.match(source, /dnBoardDrawTerrain/);
  assert.match(source, /addMapElement\(current, \{ type: "terrain"/);
  assert.match(source, /<polygon points=/);
  assert.match(source, /dnBoardAddNote/);
  assert.match(source, /dnBoardAddObject/);
  assert.match(source, /data-map-element/);
  assert.match(source, /elementLayerVisible/);
});

test("independent map objects can be moved and persist their coordinates", () => {
  assert.match(source, /finishElementDrag/);
  assert.match(source, /updateMapElement\(current, button\.dataset\.mapElement, \{ position: completed\.position \}\)/);
  assert.match(source, /data-map-element/);
});
