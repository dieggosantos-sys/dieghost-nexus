/**
 * DieGhost Nexus
 * Dynamic Environment Engine
 * Version: 1.0.0
 *
 * Terreno, clima, iluminação, visibilidade e perigos ambientais.
 */

const clean = (value, max = 120) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clone = value => structuredClone(value);
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

export const WEATHER_PRESETS = Object.freeze({
  clear: { label: "Céu limpo", travel: 1, visibility: 1 },
  cloudy: { label: "Nublado", travel: 1, visibility: 0.95 },
  rain: { label: "Chuva", travel: 0.85, visibility: 0.8 },
  storm: { label: "Tempestade", travel: 0.6, visibility: 0.55 },
  fog: { label: "Nevoeiro", travel: 0.8, visibility: 0.3 },
  snow: { label: "Neve", travel: 0.7, visibility: 0.65 },
  blizzard: { label: "Nevasca", travel: 0.4, visibility: 0.2 },
  heat: { label: "Calor extremo", travel: 0.8, visibility: 0.9 },
  sandstorm: { label: "Tempestade de areia", travel: 0.45, visibility: 0.15 },
  custom: { label: "Personalizado", travel: 1, visibility: 1 }
});

const TERRAIN_MODIFIERS = Object.freeze({
  road: 1, plains: 1, urban: 0.9, forest: 0.8,
  hills: 0.75, desert: 0.7, swamp: 0.6, mountain: 0.55,
  underground: 0.7, water: 0.5, custom: 1
});

export function createHazard(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("hazard"),
    name: clean(data.name, 120) || "Perigo ambiental",
    description: clean(data.description, 2000),
    severity: clamp(finite(data.severity, 1), 1, 10),
    active: data.active !== false,
    damage: Math.max(0, finite(data.damage, 0)),
    damageType: clean(data.damageType, 60),
    avoidable: data.avoidable !== false
  };
}

export function createEnvironment(data = {}) {
  const weather = Object.hasOwn(WEATHER_PRESETS, data.weather)
    ? data.weather : "clear";
  const terrain = Object.hasOwn(TERRAIN_MODIFIERS, data.terrain)
    ? data.terrain : "custom";
  return {
    id: clean(data.id, 160) || makeId("environment"),
    name: clean(data.name, 140) || "Novo ambiente",
    biome: clean(data.biome, 100),
    terrain,
    weather,
    temperature: finite(data.temperature, 20),
    windSpeed: Math.max(0, finite(data.windSpeed, 0)),
    baseVisibility: clamp(finite(data.baseVisibility, 100), 0, 100),
    lighting: ["bright", "normal", "dim", "dark", "magical"].includes(data.lighting)
      ? data.lighting : "normal",
    movementMultiplier: clamp(finite(data.movementMultiplier, 1), 0.05, 5),
    hazards: Array.isArray(data.hazards) ? data.hazards.map(createHazard) : [],
    notes: clean(data.notes, 5000),
    updatedAt: Date.now()
  };
}

export function setEnvironmentWeather(environment, weather, overrides = {}) {
  if (!Object.hasOwn(WEATHER_PRESETS, weather)) {
    throw new TypeError("Condição climática desconhecida.");
  }
  const result = createEnvironment({ ...environment, ...overrides, weather });
  result.updatedAt = Date.now();
  return result;
}

export function addEnvironmentHazard(environment, hazardData = {}) {
  const result = createEnvironment(environment);
  const hazard = createHazard(hazardData);
  if (result.hazards.some(item => item.id === hazard.id)) {
    throw new Error("Perigo duplicado.");
  }
  result.hazards.push(hazard);
  result.updatedAt = Date.now();
  return result;
}

export function removeEnvironmentHazard(environment, hazardId) {
  const result = createEnvironment(environment);
  result.hazards = result.hazards.filter(item => item.id !== hazardId);
  result.updatedAt = Date.now();
  return result;
}

export function getEnvironmentModifiers(environment) {
  const state = createEnvironment(environment);
  const weather = WEATHER_PRESETS[state.weather];
  const terrain = TERRAIN_MODIFIERS[state.terrain];
  const lighting = {
    bright: 1, normal: 1, dim: 0.8, dark: 0.5, magical: 1
  }[state.lighting];

  return {
    travelSpeedMultiplier: Number((weather.travel * terrain * state.movementMultiplier).toFixed(3)),
    visibility: Math.round(state.baseVisibility * weather.visibility * lighting),
    activeHazards: state.hazards.filter(hazard => hazard.active).length,
    hazardSeverity: state.hazards.filter(hazard => hazard.active)
      .reduce((total, hazard) => total + hazard.severity, 0),
    lighting: state.lighting,
    weather: state.weather,
    terrain: state.terrain
  };
}

export function getActiveHazards(environment) {
  return (environment?.hazards || []).filter(hazard => hazard.active);
}

export function validateEnvironment(environment) {
  const errors = [];
  if (!environment || typeof environment !== "object") {
    return { valid: false, errors: ["Ambiente inválido."] };
  }
  if (!clean(environment.name, 140)) errors.push("Nome obrigatório.");
  if (!Object.hasOwn(WEATHER_PRESETS, environment.weather)) errors.push("Clima inválido.");
  if (!Object.hasOwn(TERRAIN_MODIFIERS, environment.terrain)) errors.push("Terreno inválido.");
  if (environment.baseVisibility < 0 || environment.baseVisibility > 100) {
    errors.push("Visibilidade fora dos limites.");
  }
  return { valid: errors.length === 0, errors };
}
