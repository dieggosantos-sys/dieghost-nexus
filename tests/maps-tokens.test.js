import test from "node:test";
import assert from "node:assert/strict";

import {
  createMap,
  createMapCollection,
  createGrid,
  hexToPixel,
  pixelToHex,
  snapPosition,
  snapCoordinate,
  validateMap
} from "../src/maps/maps.js";

import { addMapElement } from "../src/maps/map-elements.js";

import {
  createToken,
  createTokenCollection,
  moveToken,
  validateToken
} from "../src/tokens/tokens.js";

import {
  loadLocalCollection,
  saveLocalCollection,
  removeLocalCollection
} from "../src/core/local-store.js";

test("map creation produces a valid map with default layers", () => {
  const map = createMap({ name: "Ruínas Antigas" });
  assert.equal(map.name, "Ruínas Antigas");
  assert.equal(map.dimensions.width, 2000);
  assert.equal(map.layers.length, 5);
  assert.equal(validateMap(map).valid, true);
});

test("map grid snapping respects the grid size and offset", () => {
  assert.equal(snapCoordinate(63, 50, 0), 50);
  assert.equal(snapCoordinate(63, 50, 10), 60);
});

test("pointy and flat hex grids round-trip axial coordinates", () => {
  for (const type of ["hex", "hex_vertical"]) {
    const grid = createGrid({ type, size: 60, offsetX: 17, offsetY: -5 });
    const pixel = hexToPixel({ q: 2, r: -1 }, grid);
    assert.deepEqual(pixelToHex(pixel, grid), { q: 2, r: -1 });
    const snapped = snapPosition({ x: pixel.x + 13, y: pixel.y + 9 }, grid);
    assert.deepEqual(pixelToHex(snapped, grid), pixelToHex({ x: pixel.x + 13, y: pixel.y + 9 }, grid));
  }
});
test("map collection persists create, update and delete changes", () => {
  const snapshots = [];
  const collection = createMapCollection([], records => snapshots.push(records));
  const map = collection.create({ name: "Mapa de teste", ownerId: "user-a" });

  assert.equal(collection.getAll({ ownerId: "user-a" }).length, 1);
  collection.update(map.id, { name: "Mapa atualizado" });
  assert.equal(collection.get(map.id).name, "Mapa atualizado");
  assert.equal(collection.delete(map.id), true);
  assert.equal(collection.count(), 0);
  assert.equal(snapshots.length, 3);
  assert.deepEqual(snapshots.at(-1), []);
});

test("token creation produces a valid token with resources", () => {
  const token = createToken({ name: "Guardião", ownerId: "user-a" });
  assert.equal(token.name, "Guardião");
  assert.equal(token.resources.length, 2);
  assert.equal(validateToken(token).valid, true);
});

test("token movement snaps to grid and stays inside the map", () => {
  const map = createMap({
    name: "Arena",
    dimensions: { width: 500, height: 400 },
    grid: { enabled: true, snapToGrid: true, size: 50 }
  });
  const token = createToken({ name: "Herói", position: { x: 25, y: 25 } });
  const moved = moveToken(token, { x: 487, y: 376 }, { map });

  assert.deepEqual(moved.position, { x: 500, y: 400 });
  assert.equal(validateToken(moved).valid, true);
});

test("locked tokens cannot be moved", () => {
  const token = createToken({ name: "Sentinela", locked: true });
  assert.throws(
    () => moveToken(token, { x: 100, y: 100 }),
    /bloqueado/
  );
});

test("token collection persists updates and filters by map", () => {
  const snapshots = [];
  const collection = createTokenCollection([], records => snapshots.push(records));
  const token = collection.create({
    name: "Mago",
    mapId: "map-a",
    ownerId: "user-a"
  });

  assert.equal(collection.getAll({ mapId: "map-a" }).length, 1);
  collection.update(token.id, { name: "Mago Arcano" });
  assert.equal(collection.get(token.id).name, "Mago Arcano");
  assert.equal(collection.delete(token.id), true);
  assert.equal(snapshots.length, 3);
});

test("local collection storage is scoped, serializable and removable", () => {
  const memory = new Map();
  const previousStorage = globalThis.localStorage;

  globalThis.localStorage = {
    getItem: key => memory.has(key) ? memory.get(key) : null,
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: key => memory.delete(key)
  };

  try {
    const records = [{ id: "one", name: "Registro" }];
    assert.equal(saveLocalCollection("test:user-a", records).saved, true);
    assert.deepEqual(loadLocalCollection("test:user-a"), records);
    assert.deepEqual(loadLocalCollection("test:user-b"), []);
    assert.equal(removeLocalCollection("test:user-a"), true);
    assert.deepEqual(loadLocalCollection("test:user-a"), []);
  } finally {
    if (previousStorage === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = previousStorage;
    }
  }
});


test("default map layers keep tokens above the fog overlay", () => {
  const map = createMap({ name: "Camada de teste" });
  const tokensLayer = map.layers.find(layer => layer.type === "tokens");
  const fogLayer = map.layers.find(layer => layer.type === "fog");
  assert.ok(tokensLayer.zIndex > fogLayer.zIndex);
});

test("map collection preserves validated notes and terrain elements on update", () => {
  const base = createMap({ name: "Mapa com elementos", ownerId: "user-a" });
  const withNote = addMapElement(base, { type: "note", name: "Pista", content: "A porta está selada." });
  const withTerrain = addMapElement(withNote, { type: "terrain", name: "Pântano", points: [{ x: 10, y: 10 }, { x: 80, y: 20 }, { x: 50, y: 90 }] });
  const collection = createMapCollection([withTerrain]);
  collection.update(base.id, { description: "Mapa atualizado" });
  const saved = collection.get(base.id);
  assert.equal(saved.elements.length, 2);
  assert.equal(saved.elements[0].content, "A porta está selada.");
  assert.equal(saved.elements[1].type, "terrain");
  assert.equal(validateMap(saved).valid, true);
});

test("map validation rejects malformed freehand terrain data", () => {
  const map = createMap({ name: "Mapa inválido" });
  map.elements = [{ id: "bad", type: "terrain", points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }];
  assert.equal(validateMap(map).valid, false);
});


test("map collection replaces remote snapshots without triggering local writes", () => {
  let writes = 0;
  const collection = createMapCollection([], () => writes++);
  const first = createMap({ name: "Local", ownerId: "user-a" });
  collection.create(first);
  assert.equal(writes, 1);
  const second = createMap({ name: "Cloud", ownerId: "user-a" });
  const replaced = collection.replaceAll([second]);
  assert.equal(writes, 1);
  assert.deepEqual(replaced.map(item => item.id), [second.id]);
  assert.equal(collection.get(first.id), null);
});

test("token collection replaces remote snapshots without triggering local writes", () => {
  let writes = 0;
  const collection = createTokenCollection([], () => writes++);
  const first = createToken({ name: "Local", ownerId: "user-a" });
  collection.create(first);
  assert.equal(writes, 1);
  const second = createToken({ name: "Cloud", ownerId: "user-a" });
  const replaced = collection.replaceAll([second]);
  assert.equal(writes, 1);
  assert.deepEqual(replaced.map(item => item.id), [second.id]);
  assert.equal(collection.get(first.id), null);
});
