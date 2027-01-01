
/**
 * DieGhost Nexus
 * Automation Engine
 * Version: 1.0.0
 *
 * Motor universal de automações para RPG.
 * Permite criar gatilhos, condições e ações.
 */

const MAX_RULES = 500;
const MAX_ACTIONS = 100;
const MAX_EXECUTION_DEPTH = 10;

const TRIGGERS = [
  "manual",
  "combat_start",
  "combat_end",
  "turn_start",
  "turn_end",
  "level_up",
  "xp_gained",
  "damage_received",
  "healing_received",
  "status_applied",
  "status_removed",
  "item_used",
  "item_acquired",
  "quest_completed",
  "character_created",
  "custom_event"
];

const OPERATORS = [
  "equals",
  "not_equals",
  "greater",
  "greater_equal",
  "less",
  "less_equal",
  "contains",
  "not_contains",
  "exists",
  "not_exists",
  "includes"
];

const ACTIONS = [
  "add_xp",
  "remove_xp",
  "set_level",
  "apply_damage",
  "heal",
  "add_energy",
  "remove_energy",
  "apply_status",
  "remove_status",
  "add_item",
  "remove_item",
  "set_attribute",
  "modify_attribute",
  "send_message",
  "emit_event"
];

/* =====================================================
   UTILITÁRIOS
===================================================== */

function createId() {
  return globalThis.crypto?.randomUUID?.() ||
    `auto_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function clone(value) {
  return structuredClone(value);
}

function getPath(object, path) {
  if (typeof path !== "string" || !path.trim()) return undefined;

  const parts = path.split(".");
  if (parts.length > 30 || parts.some(key =>
    !key || ["__proto__", "prototype", "constructor"].includes(key)
  )) return undefined;

  return parts.reduce((current, key) => {
    if (current == null || (typeof current !== "object" && typeof current !== "function")) {
      return undefined;
    }
    return Object.hasOwn(current, key) ? current[key] : undefined;
  }, object);
}

function validatePropertyName(name) {
  const value = String(name ?? "").trim();
  if (!value || value.length > 100 ||
      ["__proto__", "prototype", "constructor"].includes(value)) {
    throw new Error("Nome de propriedade inválido.");
  }
  return value;
}

function setPath(object, path, value) {
  const parts = path.split(".");
  let current = object;

  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];

    if (
      key === "__proto__" ||
      key === "constructor" ||
      key === "prototype"
    ) {
      throw new Error("Caminho de propriedade inválido.");
    }

    if (!current[key] || typeof current[key] !== "object") {
      current[key] = {};
    }

    current = current[key];
  }

  const finalKey = parts.at(-1);

  if (
    !finalKey ||
    ["__proto__", "constructor", "prototype"].includes(finalKey)
  ) {
    throw new Error("Propriedade inválida.");
  }

  current[finalKey] = value;
}

function ensureFinite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

const AUTOMATION_EVENT_NAME = "dieghost:automation-trigger";

export function emitAutomationEvent(trigger, context = {}) {
  if (!TRIGGERS.includes(trigger)) {
    throw new Error(`Gatilho de automação inválido: ${trigger}`);
  }

  if (!context || typeof context !== "object" || Array.isArray(context)) {
    throw new TypeError("O contexto do evento precisa ser um objeto.");
  }

  const detail = {
    trigger,
    context,
    occurredAt: Date.now()
  };

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function"
      && typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent(AUTOMATION_EVENT_NAME, { detail }));
  }

  return detail;
}

export const AUTOMATION_EVENT = AUTOMATION_EVENT_NAME;

function getInventoryItems(state) {
  if (Array.isArray(state.inventory)) return state.inventory;

  if (!state.inventory || typeof state.inventory !== "object") {
    state.inventory = {};
  }

  if (!Array.isArray(state.inventory.items)) {
    state.inventory.items = [];
  }

  return state.inventory.items;
}

/* =====================================================
   CONDIÇÕES
===================================================== */

export function evaluateCondition(condition, context = {}) {
  if (!condition || typeof condition !== "object") return false;

  const actual = getPath(context, condition.path);
  const expected = condition.value;

  switch (condition.operator) {
    case "equals":
      return actual === expected;

    case "not_equals":
      return actual !== expected;

    case "greater":
      return Number(actual) > Number(expected);

    case "greater_equal":
      return Number(actual) >= Number(expected);

    case "less":
      return Number(actual) < Number(expected);

    case "less_equal":
      return Number(actual) <= Number(expected);

    case "contains":
      return typeof actual === "string" &&
        actual.includes(String(expected));

    case "not_contains":
      return typeof actual === "string" &&
        !actual.includes(String(expected));

    case "exists":
      return actual !== undefined && actual !== null;

    case "not_exists":
      return actual === undefined || actual === null;

    case "includes":
      return Array.isArray(actual) && actual.includes(expected);

    default:
      return false;
  }
}

export function evaluateConditions(conditions = [], context = {}, mode = "all") {
  if (!conditions.length) return true;

  const results = conditions.map(condition =>
    evaluateCondition(condition, context)
  );

  return mode === "any"
    ? results.some(Boolean)
    : results.every(Boolean);
}

/* =====================================================
   CRIAÇÃO E CONFIGURAÇÃO
===================================================== */

export function createAutomation(data = {}) {
  const trigger = TRIGGERS.includes(data.trigger)
    ? data.trigger
    : "manual";

  return {
    id: data.id || createId(),
    name: String(data.name || "Nova automação").slice(0, 100),
    description: String(data.description || "").slice(0, 1000),

    enabled: data.enabled !== false,
    trigger,

    conditions: Array.isArray(data.conditions)
      ? data.conditions.slice(0, 50)
      : [],

    conditionMode: data.conditionMode === "any" ? "any" : "all",

    actions: Array.isArray(data.actions)
      ? data.actions.slice(0, MAX_ACTIONS)
      : [],

    priority: ensureFinite(data.priority, 0),
    cooldown: Math.max(0, ensureFinite(data.cooldown, 0)),
    executionCount: Math.max(0, ensureFinite(data.executionCount, 0)),
    lastExecutedAt: Math.max(0, ensureFinite(data.lastExecutedAt, 0)),

    createdAt: data.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

export function createCondition(path, operator, value) {
  if (!OPERATORS.includes(operator)) {
    throw new Error("Operador de condição inválido.");
  }

  if (typeof path !== "string" || !path.trim() || path.length > 300 ||
      path.split(".").some(key =>
        !key || ["__proto__", "prototype", "constructor"].includes(key)
      )) {
    throw new Error("Caminho de condição inválido.");
  }

  return {
    id: createId(),
    path: path.trim(),
    operator,
    value
  };
}

export function createAction(type, params = {}) {
  if (!ACTIONS.includes(type)) {
    throw new Error("Tipo de ação inválido.");
  }

  return {
    id: createId(),
    type,
    params: clone(params)
  };
}

/* =====================================================
   EXECUÇÃO DAS AÇÕES
===================================================== */

export function executeAction(action, context = {}) {
  const state = context.state || context;
  const params = action.params || {};
  const characterActions = new Set([
    "add_xp", "remove_xp", "set_level", "apply_damage", "heal",
    "add_energy", "remove_energy", "apply_status", "remove_status",
    "set_attribute", "modify_attribute"
  ]);

  if (characterActions.has(action.type) &&
      (!state.character || typeof state.character !== "object" || Array.isArray(state.character))) {
    throw new Error("Esta ação de automação precisa de um personagem no contexto.");
  }

  switch (action.type) {
    case "add_xp": {
      const amount = Math.max(0, ensureFinite(params.amount));
      const character = state.character;
      const previousLevel = Math.max(1, Math.floor(ensureFinite(character.level, 1)));
      const config = character.config || {};
      const maxLevel = Math.max(1, Math.floor(ensureFinite(config.maxLevel, 100)));
      const baseXP = Math.max(1, ensureFinite(config.baseXP, 100));
      const xpPerLevel = Math.max(0, ensureFinite(config.xpPerLevel, 50));

      character.xp = Math.max(0, ensureFinite(character.xp)) + amount;
      character.totalXP = Math.max(0, ensureFinite(character.totalXP)) + amount;
      character.level = previousLevel;

      let levelsGained = 0;
      while (character.level < maxLevel) {
        const required = baseXP + Math.max(0, character.level - 1) * xpPerLevel;
        if (character.xp < required) break;
        character.xp -= required;
        character.level += 1;
        levelsGained += 1;
      }
      if (character.level >= maxLevel) character.xp = 0;

      const ranks = Array.isArray(config.ranks) ? config.ranks : [];
      if (ranks.length) {
        const eligible = ranks
          .filter(rank => Number.isFinite(Number(rank.minLevel)) &&
            character.level >= Number(rank.minLevel))
          .sort((a, b) => Number(a.minLevel) - Number(b.minLevel));
        if (eligible.length) character.rank = eligible.at(-1).name;
      }

      return {
        success: true,
        result: character.xp,
        totalXP: character.totalXP,
        level: character.level,
        levelsGained
      };
    }

    case "remove_xp": {
      const amount = ensureFinite(params.amount);
      state.character ||= {};
      state.character.xp = Math.max(
        0,
        ensureFinite(state.character.xp) - amount
      );
      return { success: true, result: state.character.xp };
    }

    case "set_level": {
      const character = state.character;
      const config = character.config || {};
      const maximum = Math.max(1, Math.floor(ensureFinite(config.maxLevel, 999)));
      character.level = Math.min(maximum, Math.max(1, Math.floor(ensureFinite(params.level, 1))));
      const ranks = Array.isArray(config.ranks) ? config.ranks : [];
      const eligible = ranks
        .filter(rank => Number.isFinite(Number(rank.minLevel)) &&
          character.level >= Number(rank.minLevel))
        .sort((a, b) => Number(a.minLevel) - Number(b.minLevel));
      if (eligible.length) character.rank = eligible.at(-1).name;
      return { success: true, result: character.level };
    }

    case "apply_damage": {
      const amount = Math.max(0, ensureFinite(params.amount));
      state.character ||= {};
      state.character.health = Math.max(
        0,
        ensureFinite(state.character.health) - amount
      );
      return { success: true, result: state.character.health };
    }

    case "heal": {
      const amount = Math.max(0, ensureFinite(params.amount));
      state.character ||= {};

      const maximum = ensureFinite(
        state.character.maxHealth,
        Infinity
      );

      state.character.health = Math.min(
        maximum,
        ensureFinite(state.character.health) + amount
      );

      return { success: true, result: state.character.health };
    }

    case "add_energy": {
      const amount = Math.max(0, ensureFinite(params.amount));
      state.character ||= {};

      state.character.energy = Math.min(
        ensureFinite(state.character.maxEnergy, Infinity),
        ensureFinite(state.character.energy) + amount
      );

      return { success: true, result: state.character.energy };
    }

    case "remove_energy": {
      const amount = Math.max(0, ensureFinite(params.amount));
      state.character ||= {};

      state.character.energy = Math.max(
        0,
        ensureFinite(state.character.energy) - amount
      );

      return { success: true, result: state.character.energy };
    }

    case "apply_status": {
      state.character ||= {};
      state.character.statuses ||= [];

      state.character.statuses.push({
        name: params.name || "Personalizado",
        duration: ensureFinite(params.duration, 1),
        data: params.data || {}
      });

      return { success: true };
    }

    case "remove_status": {
      state.character ||= {};
      state.character.statuses ||= [];

      const before = state.character.statuses.length;

      state.character.statuses = state.character.statuses.filter(
        status => status.name !== params.name
      );

      return {
        success: true,
        removed: before - state.character.statuses.length
      };
    }

    case "add_item": {
      const inventory = getInventoryItems(state);
      const name = String(params.name || "Item").trim().slice(0, 120);
      if (!name) throw new Error("Nome de item inválido.");

      const quantity = Math.max(1, Math.floor(ensureFinite(params.quantity, 1)));
      const existing = inventory.find(item =>
        item && String(item.name || "").toLowerCase() === name.toLowerCase()
      );

      if (existing) {
        existing.quantity = Math.max(0, Math.floor(ensureFinite(existing.quantity, 0))) + quantity;
      } else {
        inventory.push({
          id: createId(),
          itemId: params.itemId ? String(params.itemId).slice(0, 128) : undefined,
          name,
          quantity
        });
      }

      return { success: true, result: existing || inventory.at(-1) };
    }

    case "remove_item": {
      const inventory = getInventoryItems(state);
      const name = String(params.name || "").trim();
      if (!name) throw new Error("Nome do item obrigatório.");

      const index = inventory.findIndex(item =>
        item && (
          String(item.name || "").toLowerCase() === name.toLowerCase()
          || (params.itemId && item.itemId === params.itemId)
        )
      );

      if (index === -1) {
        return { success: false, reason: "Item não encontrado." };
      }

      const quantity = Math.max(1, Math.floor(ensureFinite(params.quantity, 1)));
      const currentQuantity = Math.max(0, Math.floor(ensureFinite(inventory[index].quantity, 1)));

      if (currentQuantity > quantity) {
        inventory[index].quantity = currentQuantity - quantity;
      } else {
        inventory.splice(index, 1);
      }

      return { success: true, removed: Math.min(currentQuantity, quantity) };
    }

    case "set_attribute": {
      state.character ||= {};
      state.character.attributes ||= {};

      const attributeName = validatePropertyName(params.name);
      state.character.attributes[attributeName] = params.value;

      return { success: true };
    }

    case "modify_attribute": {
      state.character ||= {};
      state.character.attributes ||= {};

      const attributeName = validatePropertyName(params.name);
      const current = ensureFinite(
        state.character.attributes[attributeName]
      );

      state.character.attributes[attributeName] =
        current + ensureFinite(params.amount);

      return {
        success: true,
        result: state.character.attributes[attributeName]
      };
    }

    case "send_message": {
      const message = {
        id: createId(),
        text: String(params.message || ""),
        createdAt: new Date().toISOString(),
        type: "automation"
      };

      context.messages ||= [];
      context.messages.push(message);

      return { success: true, result: message };
    }

    case "emit_event": {
      const event = {
        id: createId(),
        name: String(params.eventName || "custom_event"),
        payload: clone(params.payload || {}),
        createdAt: new Date().toISOString()
      };

      context.events ||= [];
      context.events.push(event);

      return { success: true, result: event };
    }

    default:
      throw new Error(`Ação não suportada: ${action.type}`);
  }
}

/* =====================================================
   MOTOR DE AUTOMAÇÃO
===================================================== */

export function runAutomation(automation, context = {}) {
  const validation = validateAutomation(automation);
  if (!validation.valid) {
    throw new Error(validation.errors.join(" "));
  }

  const rule = createAutomation(automation);

  if (!rule.enabled) {
    return { executed: false, reason: "Automação desativada." };
  }

  const trigger = context.trigger || "manual";

  if (rule.trigger !== trigger) {
    return { executed: false, reason: "Gatilho incompatível." };
  }

  const now = ensureFinite(context.now, Date.now());
  const cooldownUntil = rule.lastExecutedAt + rule.cooldown * 1000;
  if (rule.cooldown > 0 && rule.lastExecutedAt > 0 && now < cooldownUntil) {
    return {
      executed: false,
      reason: "Tempo de espera ativo.",
      retryAfterMs: cooldownUntil - now,
      automation: rule
    };
  }

  if (!evaluateConditions(
    rule.conditions,
    context,
    rule.conditionMode
  )) {
    return { executed: false, reason: "Condições não atendidas." };
  }

  if (rule.actions.length > MAX_ACTIONS) {
    throw new Error("Limite de ações excedido.");
  }

  const results = [];

  for (const action of rule.actions) {
    results.push(executeAction(action, context));
  }

  rule.executionCount++;
  rule.lastExecutedAt = now;

  return {
    executed: true,
    automationId: rule.id,
    results,
    context,
    automation: rule
  };
}

export function runAutomations(automations = [], context = {}) {
  if (!Array.isArray(automations)) {
    throw new Error("Lista de automações inválida.");
  }

  if (automations.length > MAX_RULES) {
    throw new Error("Limite de automações excedido.");
  }

  const ordered = [...automations]
    .filter(rule => rule?.enabled !== false)
    .sort((a, b) =>
      ensureFinite(b.priority) - ensureFinite(a.priority)
    );

  const results = [];

  for (const automation of ordered) {
    results.push(runAutomation(automation, context));
  }

  return results;
}

export function validateAutomation(automation) {
  const errors = [];

  if (!automation?.name?.trim()) {
    errors.push("Nome obrigatório.");
  }

  if (!TRIGGERS.includes(automation?.trigger)) {
    errors.push("Gatilho inválido.");
  }

  if (!Array.isArray(automation?.actions) ||
      automation.actions.length === 0) {
    errors.push("Adicione pelo menos uma ação.");
  }

  for (const condition of automation?.conditions || []) {
    if (!condition.path) errors.push("Condição sem caminho.");
    if (!OPERATORS.includes(condition.operator)) {
      errors.push("Operador de condição inválido.");
    }
  }

  for (const action of automation?.actions || []) {
    if (!ACTIONS.includes(action.type)) {
      errors.push(`Ação inválida: ${action.type}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

export const AutomationEngine = {
  triggers: TRIGGERS,
  operators: OPERATORS,
  actions: ACTIONS,
  create: createAutomation,
  createCondition,
  createAction,
  evaluateCondition,
  evaluateConditions,
  executeAction,
  run: runAutomation,
  runAll: runAutomations,
  validate: validateAutomation
};
