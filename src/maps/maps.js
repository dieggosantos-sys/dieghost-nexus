import { loadLocalCollection, saveLocalCollection } from "../core/local-store.js";


/**
 * DieGhost Nexus
 * Maps Engine
 * Version: 1.0.0
 *
 * Sistema universal de gerenciamento de mapas.
 *
 * Recursos:
 * - Criação e edição de mapas.
 * - Dimensões e coordenadas.
 * - Grid configurável.
 * - Escala e unidades de medida.
 * - Regiões e pontos de interesse.
 * - Camadas e configurações visuais.
 * - Preparação para tokens e Fog of War.
 * - Exportação e importação JSON.
 *
 * Persistência no Firestore será integrada
 * durante a consolidação dos módulos.
 */

const ENGINE_VERSION = "1.0.0";
const MAX_MAPS = 500;
const MAX_REGIONS = 1000;
const MAX_DIMENSION = 100000;

export const MAP_TYPES = [
  "world",
  "continent",
  "region",
  "city",
  "dungeon",
  "battle",
  "building",
  "interior",
  "space",
  "custom"
];

export const GRID_TYPES = [
  "none",
  "square",
  "hex",
  "hex_vertical"
];

export const GRID_UNITS = [
  "meters",
  "kilometers",
  "feet",
  "miles",
  "tiles",
  "custom"
];

export const MAP_VISIBILITIES = [
  "private",
  "gm",
  "campaign",
  "public"
];

export const MAP_LAYER_TYPES = [
  "background",
  "terrain",
  "objects",
  "tokens",
  "fog",
  "effects",
  "custom"
];

const now = () => Date.now();

const makeId = (prefix = "map") =>
  `${prefix}_${globalThis.crypto?.randomUUID?.() ||
    `${now()}_${Math.random().toString(36).slice(2, 10)}`}`;

const clone = value => {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }

  return JSON.parse(JSON.stringify(value));
};

const isObject = value =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value);

const number = (value, fallback = 0) => {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
};

const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, value));

const validText = (value, max = 200) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= max;

/* ======================================================
   GRID
====================================================== */

export function createGrid(data = {}) {
  const type = GRID_TYPES.includes(data.type)
    ? data.type
    : "square";

  return {
    enabled: data.enabled !== false,
    type,
    size: clamp(number(data.size, 50), 1, 10000),
    color: String(data.color || "#ffffff"),
    opacity: clamp(number(data.opacity, 0.25), 0, 1),
    lineWidth: clamp(number(data.lineWidth, 1), 0.1, 10),
    offsetX: number(data.offsetX, 0),
    offsetY: number(data.offsetY, 0),
    snapToGrid: data.snapToGrid !== false
  };
}

export function updateGrid(grid, changes = {}) {
  return createGrid({
    ...grid,
    ...changes
  });
}

export function snapCoordinate(value, gridSize, offset = 0) {
  const size = number(gridSize, 1);

  if (size <= 0) return number(value, 0);

  return Math.round(
    (number(value, 0) - offset) / size
  ) * size + offset;
}

export function pixelToHex(position, grid) {
  const size = Math.max(1, number(grid?.size, 50));
  const x = number(position.x) - number(grid?.offsetX);
  const y = number(position.y) - number(grid?.offsetY);
  const flat = grid?.type === "hex_vertical";
  const q = flat ? (2 / 3 * x) / size : (Math.sqrt(3) / 3 * x - y / 3) / size;
  const r = flat ? (-x / 3 + Math.sqrt(3) / 3 * y) / size : (2 / 3 * y) / size;
  let cubeX = q;
  let cubeZ = r;
  let cubeY = -cubeX - cubeZ;
  let roundedX = Math.round(cubeX);
  let roundedY = Math.round(cubeY);
  let roundedZ = Math.round(cubeZ);
  const diffX = Math.abs(roundedX - cubeX);
  const diffY = Math.abs(roundedY - cubeY);
  const diffZ = Math.abs(roundedZ - cubeZ);
  if (diffX > diffY && diffX > diffZ) roundedX = -roundedY - roundedZ;
  else if (diffY > diffZ) roundedY = -roundedX - roundedZ;
  else roundedZ = -roundedX - roundedY;
  return { q: roundedX, r: roundedZ };
}

export function hexToPixel(hex, grid) {
  const size = Math.max(1, number(grid?.size, 50));
  const q = number(hex.q);
  const r = number(hex.r);
  const flat = grid?.type === "hex_vertical";
  return {
    x: (flat ? size * 1.5 * q : size * Math.sqrt(3) * (q + r / 2)) + number(grid?.offsetX),
    y: (flat ? size * Math.sqrt(3) * (r + q / 2) : size * 1.5 * r) + number(grid?.offsetY)
  };
}

export function snapPosition(position, grid) {
  if (!grid?.enabled || !grid.snapToGrid) {
    return { x: number(position.x), y: number(position.y) };
  }
  if (grid.type === "square") {
    return {
      x: snapCoordinate(position.x, grid.size, grid.offsetX),
      y: snapCoordinate(position.y, grid.size, grid.offsetY)
    };
  }
  if (grid.type === "hex" || grid.type === "hex_vertical") {
    return hexToPixel(pixelToHex(position, grid), grid);
  }
  return { x: number(position.x), y: number(position.y) };
}

export function pixelToGrid(position, grid) {
  const size = Math.max(1, number(grid?.size, 50));

  return {
    x: Math.floor(
      (number(position.x) - number(grid?.offsetX)) / size
    ),
    y: Math.floor(
      (number(position.y) - number(grid?.offsetY)) / size
    )
  };
}

export function gridToPixel(position, grid) {
  const size = Math.max(1, number(grid?.size, 50));

  return {
    x: number(position.x) * size + number(grid?.offsetX),
    y: number(position.y) * size + number(grid?.offsetY)
  };
}

/* ======================================================
   MAP DIMENSIONS
====================================================== */

export function createDimensions(data = {}) {
  return {
    width: clamp(number(data.width, 2000), 1, MAX_DIMENSION),
    height: clamp(number(data.height, 2000), 1, MAX_DIMENSION),
    unit: GRID_UNITS.includes(data.unit)
      ? data.unit
      : "tiles",
    scale: Math.max(0.0001, number(data.scale, 1))
  };
}

export function resizeMap(map, width, height) {
  const result = clone(map);

  result.dimensions = createDimensions({
    ...result.dimensions,
    width,
    height
  });

  result.updatedAt = now();

  return result;
}

export function isInsideMap(map, position) {
  return (
    position.x >= 0 &&
    position.y >= 0 &&
    position.x <= map.dimensions.width &&
    position.y <= map.dimensions.height
  );
}

export function clampPosition(map, position) {
  return {
    x: clamp(number(position.x), 0, map.dimensions.width),
    y: clamp(number(position.y), 0, map.dimensions.height)
  };
}

/* ======================================================
   MAP REGIONS
====================================================== */

export function createRegion(data = {}) {
  return {
    id: data.id || makeId("region"),
    name: String(data.name || "Nova região"),
    description: String(data.description || ""),
    type: String(data.type || "custom"),

    position: {
      x: number(data.position?.x),
      y: number(data.position?.y)
    },

    width: Math.max(1, number(data.width, 100)),
    height: Math.max(1, number(data.height, 100)),

    color: String(data.color || "#6c63ff"),
    opacity: clamp(number(data.opacity, 0.2), 0, 1),

    visible: data.visible !== false,
    locked: data.locked === true,

    metadata: isObject(data.metadata)
      ? clone(data.metadata)
      : {},

    createdAt: data.createdAt || now(),
    updatedAt: now()
  };
}

export function addRegion(map, data = {}) {
  const result = clone(map);

  if (result.regions.length >= MAX_REGIONS) {
    throw new Error("Limite de regiões atingido.");
  }

  const region = createRegion(data);

  if (result.regions.some(item => item.id === region.id)) {
    throw new Error("Já existe uma região com esse ID.");
  }

  result.regions.push(region);
  result.updatedAt = now();

  return result;
}

export function updateRegion(map, regionId, changes = {}) {
  const result = clone(map);

  const index = result.regions.findIndex(
    region => region.id === regionId
  );

  if (index === -1) {
    throw new Error("Região não encontrada.");
  }

  const previous = result.regions[index];

  result.regions[index] = createRegion({
    ...previous,
    ...changes,
    position: {
      ...previous.position,
      ...(changes.position || {})
    },
    metadata: {
      ...previous.metadata,
      ...(changes.metadata || {})
    },
    id: previous.id,
    createdAt: previous.createdAt,
    updatedAt: now()
  });

  result.updatedAt = now();

  return result;
}

export function removeRegion(map, regionId) {
  const result = clone(map);

  result.regions = result.regions.filter(
    region => region.id !== regionId
  );

  result.updatedAt = now();

  return result;
}

export function getRegionAtPosition(map, position) {
  return map.regions.find(region => {
    if (!region.visible) return false;

    return (
      position.x >= region.position.x &&
      position.x <= region.position.x + region.width &&
      position.y >= region.position.y &&
      position.y <= region.position.y + region.height
    );
  }) || null;
}

/* ======================================================
   POINTS OF INTEREST
====================================================== */

export function createPoint(data = {}) {
  return {
    id: data.id || makeId("point"),
    name: String(data.name || "Novo ponto"),
    description: String(data.description || ""),
    category: String(data.category || "custom"),

    position: {
      x: number(data.position?.x),
      y: number(data.position?.y)
    },

    icon: String(data.icon || "📍"),
    color: String(data.color || "#ffffff"),

    visible: data.visible !== false,
    discovered: data.discovered === true,

    metadata: isObject(data.metadata)
      ? clone(data.metadata)
      : {},

    createdAt: data.createdAt || now(),
    updatedAt: now()
  };
}

export function addPoint(map, data = {}) {
  const result = clone(map);

  const point = createPoint(data);

  if (result.points.some(item => item.id === point.id)) {
    throw new Error("Ponto de interesse duplicado.");
  }

  result.points.push(point);
  result.updatedAt = now();

  return result;
}

export function updatePoint(map, pointId, changes = {}) {
  const result = clone(map);

  const index = result.points.findIndex(
    point => point.id === pointId
  );

  if (index === -1) {
    throw new Error("Ponto não encontrado.");
  }

  const previous = result.points[index];

  result.points[index] = createPoint({
    ...previous,
    ...changes,
    position: {
      ...previous.position,
      ...(changes.position || {})
    },
    metadata: {
      ...previous.metadata,
      ...(changes.metadata || {})
    },
    id: previous.id,
    createdAt: previous.createdAt,
    updatedAt: now()
  });

  result.updatedAt = now();

  return result;
}

export function removePoint(map, pointId) {
  const result = clone(map);

  result.points = result.points.filter(
    point => point.id !== pointId
  );

  result.updatedAt = now();

  return result;
}

/* ======================================================
   MAP LAYERS
====================================================== */

export function createMapLayer(data = {}) {
  return {
    id: data.id || makeId("layer"),
    name: String(data.name || "Nova camada"),

    type: MAP_LAYER_TYPES.includes(data.type)
      ? data.type
      : "custom",

    visible: data.visible !== false,
    locked: data.locked === true,

    opacity: clamp(number(data.opacity, 1), 0, 1),
    zIndex: number(data.zIndex, 0),

    metadata: isObject(data.metadata)
      ? clone(data.metadata)
      : {}
  };
}

export function addMapLayer(map, data = {}) {
  const result = clone(map);
  const layer = createMapLayer(data);

  if (result.layers.some(item => item.id === layer.id)) {
    throw new Error("Camada duplicada.");
  }

  result.layers.push(layer);
  result.updatedAt = now();

  return result;
}

export function updateMapLayer(map, layerId, changes = {}) {
  const result = clone(map);

  const index = result.layers.findIndex(
    layer => layer.id === layerId
  );

  if (index === -1) {
    throw new Error("Camada não encontrada.");
  }

  result.layers[index] = createMapLayer({
    ...result.layers[index],
    ...changes,
    id: layerId
  });

  result.updatedAt = now();

  return result;
}

export function removeMapLayer(map, layerId) {
  const result = clone(map);

  result.layers = result.layers.filter(
    layer => layer.id !== layerId
  );

  result.updatedAt = now();

  return result;
}

export function reorderMapLayers(map, orderedIds = []) {
  const result = clone(map);

  const order = new Map(
    orderedIds.map((id, index) => [id, index])
  );

  result.layers.sort((a, b) =>
    (order.get(a.id) ?? Infinity) -
    (order.get(b.id) ?? Infinity)
  );

  result.layers.forEach((layer, index) => {
    layer.zIndex = index;
  });

  result.updatedAt = now();

  return result;
}

/* ======================================================
   MAP CREATION
====================================================== */

export function createMap(data = {}) {
  const type = MAP_TYPES.includes(data.type)
    ? data.type
    : "custom";

  return {
    id: data.id || makeId("map"),

    name: String(data.name || "Novo mapa"),
    description: String(data.description || ""),

    type,

    visibility: MAP_VISIBILITIES.includes(data.visibility)
      ? data.visibility
      : "private",

    campaignId: data.campaignId || null,
    ownerId: data.ownerId || null,
    createdBy: data.createdBy || data.ownerId || null,

    dimensions: createDimensions(data.dimensions),

    grid: createGrid(data.grid),

    background: {
      imageUrl: String(data.background?.imageUrl || ""),
      color: String(data.background?.color || "#171923"),
      fit: ["cover", "contain", "fill"].includes(
        data.background?.fit
      )
        ? data.background.fit
        : "contain"
    },

    regions: Array.isArray(data.regions)
      ? data.regions.map(createRegion)
      : [],

    points: Array.isArray(data.points)
      ? data.points.map(createPoint)
      : [],

    elements: Array.isArray(data.elements)
      ? clone(data.elements)
      : [],

    layers: Array.isArray(data.layers)
      ? data.layers.map(createMapLayer)
      : [
          createMapLayer({
            id: "layer_background",
            name: "Plano de fundo",
            type: "background",
            zIndex: 0
          }),
          createMapLayer({
            id: "layer_terrain",
            name: "Terreno",
            type: "terrain",
            zIndex: 1
          }),
          createMapLayer({
            id: "layer_objects",
            name: "Objetos",
            type: "objects",
            zIndex: 2
          }),
          createMapLayer({
            id: "layer_tokens",
            name: "Tokens",
            type: "tokens",
            zIndex: 4
          }),
          createMapLayer({
            id: "layer_fog",
            name: "Fog of War",
            type: "fog",
            zIndex: 3
          })
        ],

    settings: {
      showCoordinates: data.settings?.showCoordinates !== false,
      showGrid: data.settings?.showGrid !== false,
      allowMovement: data.settings?.allowMovement !== false,
      fogEnabled: data.settings?.fogEnabled === true,
      ...clone(data.settings || {})
    },

    metadata: isObject(data.metadata)
      ? clone(data.metadata)
      : {},

    createdAt: data.createdAt || now(),
    updatedAt: now(),

    engineVersion: ENGINE_VERSION
  };
}

/* ======================================================
   MAP MANAGEMENT
====================================================== */

export function updateMap(map, changes = {}) {
  return createMap({
    ...map,
    ...changes,

    dimensions: {
      ...map.dimensions,
      ...(changes.dimensions || {})
    },

    grid: {
      ...map.grid,
      ...(changes.grid || {})
    },

    background: {
      ...map.background,
      ...(changes.background || {})
    },

    settings: {
      ...map.settings,
      ...(changes.settings || {})
    },

    metadata: {
      ...map.metadata,
      ...(changes.metadata || {})
    },

    regions: changes.regions ?? map.regions,
    points: changes.points ?? map.points,
    elements: changes.elements ?? map.elements ?? [],
    layers: changes.layers ?? map.layers,

    id: map.id,
    ownerId: map.ownerId,
    campaignId: map.campaignId,
    createdBy: map.createdBy,
    createdAt: map.createdAt,
    updatedAt: now()
  });
}

export function duplicateMap(map, newName) {
  const copy = clone(map);

  copy.id = makeId("map");
  copy.name = newName || `${map.name} (Cópia)`;

  copy.regions = copy.regions.map(region => ({
    ...region,
    id: makeId("region")
  }));

  copy.points = copy.points.map(point => ({
    ...point,
    id: makeId("point")
  }));

  copy.elements = (copy.elements || []).map(element => ({ ...element, id: makeId("element") }));

  copy.layers = copy.layers.map(layer => ({
    ...layer,
    id: makeId("layer")
  }));

  copy.createdAt = now();
  copy.updatedAt = now();

  return copy;
}

export function createMapCollection(initialMaps = [], onChange = () => {}) {
  let maps = Array.isArray(initialMaps)
    ? initialMaps.filter(map => validateMap(map).valid).map(clone)
    : [];

  const persist = () => {
    try {
      onChange(maps.map(clone));
    } catch (error) {
      console.error("Maps: não foi possível persistir a coleção.", error);
    }
  };

  return {
    create(data = {}) {
      if (maps.length >= MAX_MAPS) {
        throw new Error("Limite de mapas atingido.");
      }

      const map = createMap(data);
      const validation = validateMap(map);
      if (!validation.valid) throw new Error(validation.errors.join("; "));
      maps.push(map);
      persist();
      return clone(map);
    },

    get(id) {
      const map = maps.find(item => item.id === id);
      return map ? clone(map) : null;
    },

    getAll(filters = {}) {
      return maps
        .filter(map => !filters.ownerId || map.ownerId === filters.ownerId)
        .filter(map => !filters.campaignId || map.campaignId === filters.campaignId)
        .filter(map => !filters.type || map.type === filters.type)
        .map(clone);
    },

    update(id, changes) {
      const index = maps.findIndex(map => map.id === id);
      if (index === -1) throw new Error("Mapa não encontrado.");

      const updated = updateMap(maps[index], changes);
      const validation = validateMap(updated);
      if (!validation.valid) throw new Error(validation.errors.join("; "));

      maps[index] = updated;
      persist();
      return clone(updated);
    },

    delete(id) {
      const previousLength = maps.length;
      maps = maps.filter(map => map.id !== id);
      const deleted = maps.length < previousLength;
      if (deleted) persist();
      return deleted;
    },

    replaceAll(records, options = {}) {
      if (!Array.isArray(records)) {
        throw new TypeError("A coleção de mapas precisa ser uma lista.");
      }
      if (records.length > MAX_MAPS) {
        throw new RangeError("A coleção excede o limite de mapas.");
      }
      const next = records.filter(map => validateMap(map).valid).map(clone);
      const ids = new Set();
      for (const map of next) {
        if (ids.has(map.id)) throw new Error("Existem mapas com identificadores duplicados.");
        ids.add(map.id);
      }
      maps = next;
      if (options.persist === true) persist();
      return maps.map(clone);
    },

    clear() {
      maps = [];
      persist();
    },

    count() {
      return maps.length;
    }
  };
}

/* ======================================================
   VIEWPORT
====================================================== */

export function createViewport(data = {}) {
  return {
    x: number(data.x),
    y: number(data.y),
    zoom: clamp(number(data.zoom, 1), 0.1, 5),
    minZoom: 0.1,
    maxZoom: 5
  };
}

export function zoomViewport(viewport, amount) {
  return {
    ...viewport,
    zoom: clamp(
      viewport.zoom + amount,
      viewport.minZoom,
      viewport.maxZoom
    )
  };
}

export function moveViewport(viewport, dx, dy) {
  return {
    ...viewport,
    x: viewport.x + number(dx),
    y: viewport.y + number(dy)
  };
}

export function resetViewport() {
  return createViewport();
}

/* ======================================================
   VALIDATION
====================================================== */

export function validateMap(map) {
  const errors = [];
  const warnings = [];

  if (!isObject(map)) {
    return {
      valid: false,
      errors: ["Mapa inválido."],
      warnings
    };
  }

  if (!validText(map.name, 100)) {
    errors.push("O nome do mapa é obrigatório.");
  }

  if (!MAP_TYPES.includes(map.type)) {
    errors.push("Tipo de mapa inválido.");
  }

  if (!MAP_VISIBILITIES.includes(map.visibility)) {
    errors.push("Visibilidade inválida.");
  }

  if (!isObject(map.dimensions)) {
    errors.push("Dimensões inválidas.");
  } else {
    if (
      number(map.dimensions.width) <= 0 ||
      number(map.dimensions.height) <= 0
    ) {
      errors.push("As dimensões precisam ser maiores que zero.");
    }

    if (
      number(map.dimensions.width) > MAX_DIMENSION ||
      number(map.dimensions.height) > MAX_DIMENSION
    ) {
      errors.push("Dimensões acima do limite permitido.");
    }
  }

  for (const field of ["regions", "points", "layers"]) {
    if (!Array.isArray(map[field])) {
      errors.push(`A propriedade ${field} precisa ser uma lista.`);
    }
  }

  if (map.regions?.length > MAX_REGIONS) {
    errors.push("O mapa possui regiões demais.");
  }

  if (map.grid && !GRID_TYPES.includes(map.grid.type)) {
    errors.push("Tipo de grid inválido.");
  }

  if (map.points?.some(point => !isObject(point))) {
    errors.push("Existem pontos de interesse inválidos.");
  }

  if (map.regions?.some(region => !isObject(region))) {
    errors.push("Existem regiões inválidas.");
  }

  if (map.elements !== undefined && !Array.isArray(map.elements)) {
    errors.push("A propriedade elements precisa ser uma lista.");
  }
  if ((map.elements?.length || 0) > 5000) errors.push("O mapa possui elementos demais.");
  const elementIds = new Set();
  for (const element of map.elements || []) {
    if (!isObject(element) || !["terrain", "note", "object"].includes(element.type)) {
      errors.push("Existe um elemento de mapa inválido.");
      continue;
    }
    if (!validText(element.id, 100) || elementIds.has(element.id)) errors.push("ID de elemento ausente ou duplicado.");
    elementIds.add(element.id);
    if (String(element.content || "").length > 2000) errors.push("O conteúdo de um elemento excede o limite.");
    if (element.type === "terrain" && (!Array.isArray(element.points) || element.points.length < 3 || element.points.length > 2000)) errors.push("Um desenho de terreno possui pontos inválidos.");
  }

  if (map.layers?.some(layer => !isObject(layer))) {
    errors.push("Existem camadas inválidas.");
  }

  if (!map.background?.imageUrl) {
    warnings.push("O mapa ainda não possui uma imagem de fundo.");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

/* ======================================================
   IMPORT / EXPORT
====================================================== */

export function exportMap(map, pretty = true) {
  const validation = validateMap(map);

  if (!validation.valid) {
    throw new Error(validation.errors.join("; "));
  }

  return JSON.stringify({
    format: "DieGhostNexus.Map",
    formatVersion: ENGINE_VERSION,
    exportedAt: now(),
    data: map
  }, null, pretty ? 2 : 0);
}

export function importMap(json) {
  if (typeof json !== "string") {
    throw new Error("O arquivo precisa ser um texto JSON.");
  }

  if (json.length > 10_000_000) {
    throw new Error("O arquivo é muito grande.");
  }

  let parsed;

  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("O arquivo JSON é inválido.");
  }

  if (
    parsed.format !== "DieGhostNexus.Map" ||
    !isObject(parsed.data)
  ) {
    throw new Error("Formato de mapa incompatível.");
  }

  const map = createMap(parsed.data);
  const validation = validateMap(map);

  if (!validation.valid) {
    throw new Error(validation.errors.join("; "));
  }

  return map;
}

/* ======================================================
   USER INTERFACE
====================================================== */

export function mountMaps({ container, user = null, onSelectMap = null, initialSelectedMapId = null }) {
  if (!container) {
    throw new Error("Container não encontrado.");
  }

  const storageKey = `maps:${user?.uid || "guest"}`;
  let cloudSync = null;
  const campaignSyncs = new Map();
  let campaigns = [];
  let selectedCampaignId = "";
  let destroyed = false;
  const collection = createMapCollection(
    loadLocalCollection(storageKey),
    records => {
      saveLocalCollection(storageKey, records);
      cloudSync?.sync(records).catch(error => {
        console.warn("DieGhost Nexus: sincronização pessoal de mapas pendente.", error);
      });
      for (const sync of campaignSyncs.values()) {
        sync.sync(records).catch(error => {
          console.warn("DieGhost Nexus: sincronização de campanha pendente.", error);
        });
      }
    }
  );

  let selectedMapId = null;

  const escapeHTML = value =>
    String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);

  container.innerHTML = `
    <section class="nexus-maps">
      <header class="maps-header">
        <h2>Mapas</h2>
        <p>Gerencie os mundos e cenários das suas campanhas.</p>
      </header>

      <div class="maps-toolbar">
        <label class="maps-campaign-scope">
          Campanha
          <select id="maps-campaign">
            <option value="">Meus mapas pessoais</option>
          </select>
        </label>
        <button id="maps-create">+ Criar mapa</button>
        <button id="maps-import">Importar mapa</button>
        <input id="maps-file" type="file"
          accept=".json,application/json" hidden>
      </div>

      <div class="maps-layout">
        <aside id="maps-list"></aside>

        <main id="maps-editor">
          <div class="maps-empty">
            <h3>Nenhum mapa selecionado</h3>
            <p>Crie um mapa para começar.</p>
          </div>
        </main>
      </div>

      <div id="maps-message" role="status"></div>
    </section>
  `;

  const $ = selector => container.querySelector(selector);

  function notify(text, error = false) {
    $("#maps-message").textContent = text;
    $("#maps-message").style.color = error
      ? "#ff7777"
      : "#8ee6b0";
  }

  function currentCampaign() {
    return campaigns.find(item => item.id === selectedCampaignId) || null;
  }

  function canEditMap(map) {
    if (!map?.campaignId) return map?.ownerId === user?.uid;
    const campaign = campaigns.find(item => item.id === map.campaignId);
    return ["owner", "gm", "co_gm"].includes(campaign?.membershipRole)
      || map.createdBy === user?.uid;
  }

  function canDeleteMap(map) {
    return canEditMap(map);
  }

  function visibleMaps() {
    return selectedCampaignId
      ? collection.getAll().filter(map => map.campaignId === selectedCampaignId)
      : collection.getAll().filter(map => !map.campaignId && map.ownerId === user?.uid);
  }

  function renderList() {
    const maps = visibleMaps();

    $("#maps-list").innerHTML = `
      <h3>${selectedCampaignId ? "Mapas da campanha" : "Seus mapas pessoais"}</h3>

      ${maps.length
        ? maps.map(map => `
          <button class="maps-list-item"
            data-select="${escapeHTML(map.id)}">
            <strong>${escapeHTML(map.name)}</strong>
            <small>
              ${escapeHTML(map.type)}
              · ${map.dimensions.width} × ${map.dimensions.height}
            </small>
          </button>
        `).join("")
        : "<p>Você ainda não criou mapas.</p>"
      }
    `;
  }

  function renderEditor() {
    const map = collection.get(selectedMapId);

    if (!map || !visibleMaps().some(item => item.id === map.id)) {
      $("#maps-editor").innerHTML = `
        <div class="maps-empty">
          <h3>Nenhum mapa selecionado</h3>
          <p>Crie ou selecione um mapa.</p>
        </div>
      `;
      return;
    }

    $("#maps-editor").innerHTML = `
      <div class="maps-editor-header">
        <h3>${escapeHTML(map.name)}</h3>
        <p>${escapeHTML(map.description)}</p>
      </div>

      <div class="maps-preview"
        style="
          aspect-ratio: ${map.dimensions.width}/${map.dimensions.height};
          background-color: ${escapeHTML(map.background.color)};
          background-image: ${map.background.imageUrl
            ? `url("${escapeHTML(map.background.imageUrl)}")`
            : "none"};
          background-size: ${escapeHTML(map.background.fit)};
          background-position: center;
          background-repeat: no-repeat;
        ">
        <span>Prévia do mapa</span>
      </div>

      <div class="maps-properties">
        <label>
          Nome
          <input id="maps-name"
            maxlength="100"
            value="${escapeHTML(map.name)}">
        </label>

        <label>
          Descrição
          <input id="maps-description" maxlength="1000"
            value="${escapeHTML(map.description)}">
        </label>

        <label>
          Visibilidade
          <select id="maps-visibility">
            ${MAP_VISIBILITIES.filter(value => !map.campaignId || ['owner', 'gm', 'co_gm'].includes(campaigns.find(item => item.id === map.campaignId)?.membershipRole) || ['campaign', 'public'].includes(value)).map(value => `
              <option value="${value}" ${map.visibility === value ? "selected" : ""}>${value}</option>
            `).join("")}
          </select>
        </label>

        <label>
          Tipo
          <select id="maps-type">
            ${MAP_TYPES.map(type => `
              <option value="${type}"
                ${map.type === type ? "selected" : ""}>
                ${type}
              </option>
            `).join("")}
          </select>
        </label>

        <label>
          Largura
          <input id="maps-width" type="number"
            min="1" max="${MAX_DIMENSION}"
            value="${map.dimensions.width}">
        </label>

        <label>
          Altura
          <input id="maps-height" type="number"
            min="1" max="${MAX_DIMENSION}"
            value="${map.dimensions.height}">
        </label>

        <label>
          Grid
          <select id="maps-grid-type">
            ${GRID_TYPES.map(type => `
              <option value="${type}"
                ${map.grid.type === type ? "selected" : ""}>
                ${type}
              </option>
            `).join("")}
          </select>
        </label>

        <label>
          Tamanho do grid
          <input id="maps-grid-size" type="number"
            min="1" max="10000"
            value="${map.grid.size}">
        </label>

        <label>
          Cor do grid
          <input id="maps-grid-color" type="color"
            value="${escapeHTML(map.grid.color)}">
        </label>

        <label>
          Opacidade do grid (%)
          <input id="maps-grid-opacity" type="number" min="0" max="100"
            value="${Math.round(map.grid.opacity * 100)}">
        </label>

        <label>
          Espessura das linhas
          <input id="maps-grid-line-width" type="number" min="0.1" max="10" step="0.1"
            value="${map.grid.lineWidth}">
        </label>

        <label>
          Deslocamento horizontal
          <input id="maps-grid-offset-x" type="number" step="1"
            value="${map.grid.offsetX}">
        </label>

        <label>
          Deslocamento vertical
          <input id="maps-grid-offset-y" type="number" step="1"
            value="${map.grid.offsetY}">
        </label>

        <label>
          Imagem de fundo (URL)
          <input id="maps-image"
            type="url"
            value="${escapeHTML(map.background.imageUrl)}"
            placeholder="https://...">
        </label>

        <label>
          Cor de fundo
          <input id="maps-background-color" type="color"
            value="${escapeHTML(map.background.color)}">
        </label>

        <label>
          Ajuste da imagem
          <select id="maps-background-fit">
            <option value="contain" ${map.background.fit === "contain" ? "selected" : ""}>Conter</option>
            <option value="cover" ${map.background.fit === "cover" ? "selected" : ""}>Preencher</option>
            <option value="fill" ${map.background.fit === "fill" ? "selected" : ""}>Esticar</option>
          </select>
        </label>
      </div>

      <div class="maps-options">
        <label>
          <input id="maps-grid-enabled" type="checkbox"
            ${map.grid.enabled ? "checked" : ""}>
          Ativar grid
        </label>

        <label>
          <input id="maps-snap" type="checkbox"
            ${map.grid.snapToGrid ? "checked" : ""}>
          Ajustar ao grid
        </label>

        <label>
          <input id="maps-show-grid" type="checkbox"
            ${map.settings.showGrid ? "checked" : ""}>
          Exibir grid no tabuleiro
        </label>

        <label>
          <input id="maps-show-coordinates" type="checkbox"
            ${map.settings.showCoordinates ? "checked" : ""}>
          Exibir coordenadas
        </label>

        <label>
          <input id="maps-allow-movement" type="checkbox"
            ${map.settings.allowMovement ? "checked" : ""}>
          Permitir movimentação
        </label>
      </div>

      <div class="maps-actions">
        <button id="maps-save" ${canEditMap(map) ? "" : "disabled"}>Salvar alterações</button>
        <button id="maps-export">Exportar mapa</button>
        <button id="maps-duplicate" ${canEditMap(map) ? "" : "disabled"}>Duplicar</button>
        <button id="maps-delete" ${canDeleteMap(map) ? "" : "disabled"}>Excluir mapa</button>
      </div>

      <div class="maps-details">
        <p><strong>Regiões:</strong> ${map.regions.length}</p>
        <p><strong>Pontos de interesse:</strong> ${map.points.length}</p>
        <p><strong>Camadas:</strong> ${map.layers.length}</p>
      </div>
    `;
  }

  function render() {
    renderList();
    renderEditor();
  }

  $("#maps-create").addEventListener("click", () => {
    const name = prompt("Nome do mapa:");

    if (!name?.trim()) return;

    try {
      const campaign = currentCampaign();
      const map = collection.create({
        name: name.trim(),
        campaignId: campaign?.id || null,
        ownerId: campaign?.ownerId || user?.uid || null,
        createdBy: user?.uid || null,
        visibility: campaign ? "campaign" : "private"
      });

      selectedMapId = map.id;
      onSelectMap?.(collection.get(selectedMapId));

      render();
      notify("Mapa criado com sucesso.");
    } catch (error) {
      notify(error.message, true);
    }
  });

  $("#maps-list").addEventListener("click", event => {
    const button = event.target.closest("[data-select]");

    if (!button) return;

    selectedMapId = button.dataset.select;
    onSelectMap?.(collection.get(selectedMapId));
    renderEditor();
  });

  $("#maps-editor").addEventListener("click", event => {
    const action = event.target.id;

    if (action === "maps-save") {
      try {
        const current = collection.get(selectedMapId);
        if (!current || !canEditMap(current)) {
          throw new Error("Você não tem permissão para editar este mapa.");
        }
        const width = Number($("#maps-width").value);
        const height = Number($("#maps-height").value);

        if (
          !Number.isInteger(width) ||
          !Number.isInteger(height) ||
          width < 1 ||
          height < 1 ||
          width > MAX_DIMENSION ||
          height > MAX_DIMENSION
        ) {
          throw new Error("Dimensões inválidas.");
        }

        const imageUrl = $("#maps-image").value.trim();

        if (imageUrl) {
          const parsedUrl = new URL(imageUrl);

          if (!["http:", "https:"].includes(parsedUrl.protocol)) {
            throw new Error("A imagem precisa usar uma URL HTTP ou HTTPS.");
          }
        }

        const updatedMap = collection.update(selectedMapId, {
          name: $("#maps-name").value.trim(),
          description: $("#maps-description").value.trim(),
          type: $("#maps-type").value,
          visibility: $("#maps-visibility").value,

          dimensions: {
            width,
            height
          },

          grid: {
            type: $("#maps-grid-type").value,
            size: Number($("#maps-grid-size").value),
            color: $("#maps-grid-color").value,
            opacity: Number($("#maps-grid-opacity").value) / 100,
            lineWidth: Number($("#maps-grid-line-width").value),
            offsetX: Number($("#maps-grid-offset-x").value),
            offsetY: Number($("#maps-grid-offset-y").value),
            enabled: $("#maps-grid-enabled").checked,
            snapToGrid: $("#maps-snap").checked
          },

          background: {
            imageUrl,
            color: $("#maps-background-color").value,
            fit: $("#maps-background-fit").value
          },

          settings: {
            showGrid: $("#maps-show-grid").checked,
            showCoordinates: $("#maps-show-coordinates").checked,
            allowMovement: $("#maps-allow-movement").checked
          }
        });

        onSelectMap?.(updatedMap);
        render();
        notify("Mapa atualizado.");
      } catch (error) {
        notify(error.message, true);
      }
    }

    if (action === "maps-export") {
      try {
        const map = collection.get(selectedMapId);
        const json = exportMap(map);

        const blob = new Blob([json], {
          type: "application/json"
        });

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;
        link.download = `${map.name.replace(/[^a-z0-9-_]/gi, "_")}.json`;
        link.click();

        URL.revokeObjectURL(url);
        notify("Mapa exportado.");
      } catch (error) {
        notify(error.message, true);
      }
    }

    if (action === "maps-duplicate") {
      const map = collection.get(selectedMapId);

      if (!map) return;

      try {
        const copy = collection.create({
          ...duplicateMap(map),
          createdBy: user?.uid || null
        });

        selectedMapId = copy.id;
        onSelectMap?.(copy);

        render();
        notify("Mapa duplicado.");
      } catch (error) {
        notify(error.message, true);
      }
    }

    if (action === "maps-delete") {
      const current = collection.get(selectedMapId);
      if (!current || !canDeleteMap(current)) {
        notify("Você não tem permissão para excluir este mapa.", true);
        return;
      }
      if (!confirm("Deseja excluir este mapa?")) return;

      collection.delete(selectedMapId);
      selectedMapId = null;
      onSelectMap?.(null);

      render();
      notify("Mapa excluído.");
    }
  });

  $("#maps-import").addEventListener("click", () => {
    $("#maps-file").click();
  });

  $("#maps-file").addEventListener("change", async event => {
    const file = event.target.files?.[0];

    if (!file) return;

    try {
      if (file.size > 10_000_000) {
        throw new Error("Arquivo muito grande.");
      }

      const imported = importMap(await file.text());

      const campaign = currentCampaign();
      const map = collection.create({
        ...imported,
        id: makeId("map"),
        campaignId: campaign?.id || null,
        ownerId: campaign?.ownerId || user?.uid || null,
        createdBy: user?.uid || null,
        visibility: campaign ? (imported.visibility === "gm" ? "gm" : "campaign") : "private"
      });

      selectedMapId = map.id;
      onSelectMap?.(map);

      render();
      notify("Mapa importado com sucesso.");
    } catch (error) {
      notify(error.message, true);
    }

    event.target.value = "";
  });

  render();

  async function startCloudSync() {
    if (!user?.uid || destroyed) return;
    try {
      const [{ connectFirestoreCollection, connectCampaignCollection }, campaignApi, firebase] =
        await Promise.all([
          import("../core/firestore-collection-sync.js"),
          import("../campaigns/campaign-firestore.js"),
          import("../firebase/config.js")
        ]);
      if (destroyed) return;
      if (!firebase.firebaseConfigReady) {
        notify("Mapas pessoais continuam disponíveis. Configure o Firebase para compartilhar campanhas.");
        return;
      }

      campaigns = await campaignApi.listCampaignsForUser(user.uid);
      if (destroyed) return;
      const selector = $("#maps-campaign");
      selector.innerHTML = '<option value="">Meus mapas pessoais</option>' +
        campaigns.map(item => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join("");
      if (!campaigns.some(item => item.id === selectedCampaignId)) selectedCampaignId = "";
      selector.value = selectedCampaignId;
      selector.addEventListener("change", () => {
        selectedCampaignId = selector.value;
        selectedMapId = null;
        render();
      });
      render();

      cloudSync = await connectFirestoreCollection({
        collectionName: "maps",
        user,
        initialRecords: collection.getAll(),
        onRecords(records) {
          if (destroyed) return;
          const campaignRecords = collection.getAll().filter(map => map.campaignId);
          collection.replaceAll([
            ...campaignRecords,
            ...records.filter(map => !map.campaignId)
          ]);
          saveLocalCollection(storageKey, collection.getAll());
          if (selectedMapId && !visibleMaps().some(map => map.id === selectedMapId)) selectedMapId = null;
          render();
        },
        onError(error) {
          if (!destroyed) notify("A sincronização pessoal de mapas falhou; os dados locais foram preservados.", true);
          console.warn("Mapas: sincronização pessoal.", error);
        }
      });

      for (const campaign of campaigns) {
        if (destroyed) break;
        const isManager = ["owner", "gm", "co_gm"].includes(campaign.membershipRole);
        try {
          const sync = await connectCampaignCollection({
            collectionName: "maps",
            campaignId: campaign.id,
            ownerId: campaign.ownerId,
            user,
            visibilityValues: isManager
              ? ["campaign", "public", "gm", "private"]
              : ["campaign", "public"],
            initialRecords: collection.getAll().filter(map => map.campaignId === campaign.id),
            onRecords(records) {
              if (destroyed) return;
              const others = collection.getAll().filter(map => map.campaignId !== campaign.id);
              collection.replaceAll([...others, ...records]);
              saveLocalCollection(storageKey, collection.getAll());
              if (selectedMapId && !visibleMaps().some(map => map.id === selectedMapId)) selectedMapId = null;
              render();
            },
            onError(error) {
              if (!destroyed) notify(`Falha ao sincronizar mapas de ${campaign.name}: ${error.message}`, true);
            }
          });
          if (destroyed) {
            sync.close();
            break;
          }
          campaignSyncs.set(campaign.id, sync);
        } catch (error) {
          console.warn("Mapas: sincronização da campanha indisponível.", campaign.id, error);
          if (!destroyed) notify(`Não foi possível sincronizar os mapas de ${campaign.name}.`, true);
        }
      }
      render();
    } catch (error) {
      if (!destroyed) notify(
        error.message || "Mapas em modo local; verifique a configuração do Firebase.",
        true
      );
    }
  }
  if (initialSelectedMapId) {
    const initialMap = collection.get(initialSelectedMapId);
    if (initialMap && (!user?.uid || initialMap.ownerId === user.uid || initialMap.campaignId)) {
      selectedMapId = initialMap.id;
      onSelectMap?.(initialMap);
      render();
    }
  }

  startCloudSync();

  return {
    getMaps: () => visibleMaps(),
    getAllMaps: () => collection.getAll(),

    getMap: id => collection.get(id),

    createMap: data => {
      const campaign = campaigns.find(item => item.id === data.campaignId);
      const map = collection.create({
        ...data,
        ownerId: campaign?.ownerId || data.ownerId || user?.uid || null,
        createdBy: user?.uid || null
      });

      render();
      return map;
    },

    updateMap: (id, changes) => {
      const map = collection.update(id, changes);
      render();
      return map;
    },

    deleteMap: id => {
      const deleted = collection.delete(id);

      if (selectedMapId === id) {
        selectedMapId = null;
      }

      render();
      return deleted;
    },

    destroy() {
      destroyed = true;
      cloudSync?.close?.();
      cloudSync = null;
      for (const sync of campaignSyncs.values()) sync.close?.();
      campaignSyncs.clear();
      container.innerHTML = "";
    }
  };
}

/* ======================================================
   ENGINE FACADE
====================================================== */

export const MapsEngine = {
  createMap,
  updateMap,
  resizeMap,
  duplicateMap,
  createMapCollection,

  createDimensions,
  isInsideMap,
  clampPosition,

  createGrid,
  updateGrid,
  snapCoordinate,
  snapPosition,
  pixelToGrid,
  gridToPixel,

  createRegion,
  addRegion,
  updateRegion,
  removeRegion,
  getRegionAtPosition,

  createPoint,
  addPoint,
  updatePoint,
  removePoint,

  createMapLayer,
  addMapLayer,
  updateMapLayer,
  removeMapLayer,
  reorderMapLayers,

  createViewport,
  zoomViewport,
  moveViewport,
  resetViewport,

  validateMap,
  exportMap,
  importMap,

  mountMaps
};
