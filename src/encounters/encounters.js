/**
 * DieGhost Nexus
 * Encounter Preparation & Initiative Engine
 * Version: 1.0.0
 *
 * Preparação de encontros, participantes, iniciativa e turnos.
 * Não substitui o motor de combate: fornece estado de encontro reutilizável.
 */

const clean = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clone = value => structuredClone(value);
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

export function createCombatant(data = {}) {
  const maxHealth = Math.max(1, finite(data.maxHealth, 10));
  return {
    id: clean(data.id, 160) || makeId("combatant"),
    entityId: clean(data.entityId, 160),
    name: clean(data.name, 120) || "Combatente",
    team: ["ally", "enemy", "neutral"].includes(data.team) ? data.team : "ally",
    initiative: finite(data.initiative, 0),
    dexterity: finite(data.dexterity, 0),
    level: Math.max(0, finite(data.level, 1)),
    health: clamp(finite(data.health, maxHealth), 0, maxHealth),
    maxHealth,
    defeated: Boolean(data.defeated) || finite(data.health, maxHealth) <= 0,
    active: data.active !== false,
    tags: Array.isArray(data.tags)
      ? [...new Set(data.tags.map(tag => clean(tag, 40)).filter(Boolean))].slice(0, 30)
      : [],
    metadata: data.metadata && typeof data.metadata === "object" &&
      !Array.isArray(data.metadata) ? clone(data.metadata) : {}
  };
}

export function createEncounter(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("encounter"),
    campaignId: clean(data.campaignId, 160),
    name: clean(data.name, 160) || "Novo encontro",
    description: clean(data.description, 5000),
    status: ["draft", "ready", "active", "completed", "cancelled"].includes(data.status)
      ? data.status : "draft",
    round: Math.max(0, Math.floor(finite(data.round, 0))),
    turnIndex: Math.max(0, Math.floor(finite(data.turnIndex, 0))),
    combatants: Array.isArray(data.combatants) ? data.combatants.map(createCombatant) : [],
    environment: {
      name: clean(data.environment?.name, 120),
      terrain: clean(data.environment?.terrain, 120),
      hazards: Array.isArray(data.environment?.hazards)
        ? data.environment.hazards.map(item => clean(item, 160)).filter(Boolean).slice(0, 50) : [],
      notes: clean(data.environment?.notes, 3000)
    },
    rewards: Array.isArray(data.rewards) ? data.rewards.slice(0, 100).map(item => ({
      type: clean(item?.type, 60),
      description: clean(item?.description, 500),
      amount: finite(item?.amount, 0)
    })) : [],
    createdAt: finite(data.createdAt, Date.now()),
    updatedAt: Date.now()
  };
}

export function addCombatant(encounter, combatantData) {
  if (!encounter || !Array.isArray(encounter.combatants)) throw new TypeError("Encontro inválido.");
  if (encounter.status === "active" || encounter.status === "completed") {
    throw new Error("Não é possível adicionar combatentes neste estado.");
  }
  const result = clone(encounter);
  const combatant = createCombatant(combatantData);
  if (result.combatants.some(item => item.id === combatant.id)) {
    throw new Error("Combatente duplicado.");
  }
  result.combatants.push(combatant);
  result.updatedAt = Date.now();
  return result;
}

export function removeCombatant(encounter, combatantId) {
  if (!encounter || !Array.isArray(encounter.combatants)) throw new TypeError("Encontro inválido.");
  if (encounter.status === "active") throw new Error("Não remova combatentes durante o encontro ativo.");
  const result = clone(encounter);
  result.combatants = result.combatants.filter(item => item.id !== combatantId);
  result.turnIndex = Math.min(result.turnIndex, Math.max(0, result.combatants.length - 1));
  result.updatedAt = Date.now();
  return result;
}

export function rollInitiative(encounter, random = Math.random, dieSize = 20) {
  if (!encounter || !Array.isArray(encounter.combatants)) throw new TypeError("Encontro inválido.");
  const size = Math.max(2, Math.floor(finite(dieSize, 20)));
  const result = clone(encounter);
  result.combatants = result.combatants.map(combatant => {
    const sample = Number(random());
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
      throw new RangeError("Gerador aleatório inválido.");
    }
    return {
      ...combatant,
      initiative: Math.floor(sample * size) + 1 + combatant.dexterity
    };
  }).sort((a, b) => b.initiative - a.initiative || b.dexterity - a.dexterity || a.name.localeCompare(b.name));
  result.turnIndex = 0;
  result.updatedAt = Date.now();
  return result;
}

export function startEncounter(encounter, now = Date.now()) {
  if (!encounter || !Array.isArray(encounter.combatants)) throw new TypeError("Encontro inválido.");
  if (encounter.status !== "draft" && encounter.status !== "ready") {
    throw new Error("O encontro não pode ser iniciado.");
  }
  const active = encounter.combatants.filter(item => item.active && !item.defeated);
  if (!active.length) throw new Error("Adicione pelo menos um combatente ativo.");
  return {
    ...clone(encounter),
    status: "active",
    round: Math.max(1, encounter.round || 0),
    turnIndex: 0,
    startedAt: finite(now, Date.now()),
    updatedAt: finite(now, Date.now())
  };
}

export function getCurrentCombatant(encounter) {
  const active = (encounter?.combatants || []).filter(item => item.active && !item.defeated);
  if (!active.length) return null;
  return active[clamp(encounter.turnIndex || 0, 0, active.length - 1)] || null;
}

export function advanceEncounterTurn(encounter) {
  if (!encounter || encounter.status !== "active") throw new Error("Encontro não está ativo.");
  const result = clone(encounter);
  const active = result.combatants.filter(item => item.active && !item.defeated);
  if (!active.length) {
    result.status = "completed";
    result.endedAt = Date.now();
    return result;
  }

  if (result.turnIndex + 1 >= active.length) {
    result.round += 1;
    result.turnIndex = 0;
  } else {
    result.turnIndex += 1;
  }
  result.updatedAt = Date.now();
  return result;
}

export function updateCombatantHealth(encounter, combatantId, amount) {
  if (!encounter || !Array.isArray(encounter.combatants)) throw new TypeError("Encontro inválido.");
  const result = clone(encounter);
  const currentId = getCurrentCombatant(result)?.id || null;
  const previousTurnIndex = result.turnIndex || 0;
  const combatant = result.combatants.find(item => item.id === combatantId);
  if (!combatant) throw new Error("Combatente não encontrado.");
  combatant.health = clamp(combatant.health + finite(amount, 0), 0, combatant.maxHealth);
  combatant.defeated = combatant.health <= 0;
  result.updatedAt = Date.now();

  const active = result.combatants.filter(item => item.active && !item.defeated);
  if (result.status === "active") {
    if (!active.some(item => item.team === "ally") ||
        !active.some(item => item.team === "enemy")) {
      result.status = "completed";
      result.endedAt = Date.now();
    } else {
      const preservedIndex = active.findIndex(item => item.id === currentId);
      result.turnIndex = preservedIndex >= 0
        ? preservedIndex
        : clamp(previousTurnIndex, 0, active.length - 1);
    }
  }
  return result;
}

export function getEncounterSummary(encounter) {
  const combatants = encounter?.combatants || [];
  const active = combatants.filter(item => item.active && !item.defeated);
  return {
    total: combatants.length,
    active: active.length,
    defeated: combatants.filter(item => item.defeated).length,
    allies: active.filter(item => item.team === "ally").length,
    enemies: active.filter(item => item.team === "enemy").length,
    neutrals: active.filter(item => item.team === "neutral").length,
    round: encounter?.round || 0,
    current: getCurrentCombatant(encounter)?.name || null
  };
}

export function validateEncounter(encounter) {
  const errors = [];
  if (!encounter || typeof encounter !== "object") {
    return { valid: false, errors: ["Encontro inválido."] };
  }
  if (!clean(encounter.name, 160)) errors.push("Nome obrigatório.");
  if (!Array.isArray(encounter.combatants)) errors.push("Combatentes inválidos.");
  const ids = new Set();
  for (const combatant of encounter.combatants || []) {
    if (!combatant?.id || ids.has(combatant.id)) errors.push("ID de combatente ausente ou duplicado.");
    ids.add(combatant?.id);
    if (combatant.health < 0 || combatant.health > combatant.maxHealth) {
      errors.push("Vida do combatente fora dos limites.");
    }
  }
  return { valid: errors.length === 0, errors };
}
