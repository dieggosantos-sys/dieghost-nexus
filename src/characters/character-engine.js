/**
 * DieGhost Nexus — Character data engine
 * Pure validation and normalization shared by UI and future sync adapters.
 */

export const CHARACTER_LIMITS = Object.freeze({
  name: 70,
  concept: 100,
  race: 70,
  className: 70,
  description: 3000,
  level: 999,
  sheetDataDepth: 8,
  sheetDataEntries: 500
});

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function text(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function sanitizeValue(value, depth, budget) {
  if (depth > CHARACTER_LIMITS.sheetDataDepth) {
    throw new TypeError("Dados da ficha excedem a profundidade permitida.");
  }

  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return typeof value === "string" ? value.slice(0, 10000) : value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("A ficha contém um número inválido.");
    return value;
  }

  if (Array.isArray(value)) {
    if (value.length > CHARACTER_LIMITS.sheetDataEntries) {
      throw new TypeError("A ficha contém elementos demais.");
    }
    return value.map(item => {
      budget.count += 1;
      if (budget.count > CHARACTER_LIMITS.sheetDataEntries) {
        throw new TypeError("A ficha contém elementos demais.");
      }
      return sanitizeValue(item, depth + 1, budget);
    });
  }

  if (!isPlainObject(value)) {
    throw new TypeError("A ficha contém um tipo de dado não permitido.");
  }

  const entries = Object.entries(value);
  const result = {};

  for (const [key, item] of entries) {
    budget.count += 1;
    if (budget.count > CHARACTER_LIMITS.sheetDataEntries) {
      throw new TypeError("A ficha contém elementos demais.");
    }
    if (FORBIDDEN_KEYS.has(key)) {
      throw new TypeError("A ficha contém uma propriedade não permitida.");
    }
    if (key.length > 100) throw new TypeError("Nome de campo muito longo.");
    result[key] = sanitizeValue(item, depth + 1, budget);
  }

  return result;
}

export function sanitizeSheetData(value = {}) {
  if (!isPlainObject(value)) {
    throw new TypeError("Os dados da ficha precisam ser um objeto.");
  }
  return sanitizeValue(value, 0, { count: 0 });
}

export function normalizeCharacterInput(input = {}) {
  if (!isPlainObject(input)) {
    throw new TypeError("Os dados do personagem precisam ser um objeto.");
  }

  const level = input.level === "" || input.level == null ? 1 : Number(input.level);
  if (!Number.isInteger(level) || level < 1 || level > CHARACTER_LIMITS.level) {
    throw new RangeError(`O nível deve ser um número inteiro entre 1 e ${CHARACTER_LIMITS.level}.`);
  }

  const maxHealth = Math.max(0, Number.isFinite(Number(input.maxHealth))
    ? Number(input.maxHealth) : 100);
  const maxEnergy = Math.max(0, Number.isFinite(Number(input.maxEnergy))
    ? Number(input.maxEnergy) : 100);
  const numberField = (value, fallback = 0) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, number) : fallback;
  };
  const attributes = sanitizeSheetData(input.attributes ?? {});
  const statuses = Array.isArray(input.statuses)
    ? sanitizeValue(input.statuses.slice(0, 100), 0, { count: 0 })
    : [];

  return {
    name: text(input.name, CHARACTER_LIMITS.name),
    concept: text(input.concept, CHARACTER_LIMITS.concept),
    race: text(input.race, CHARACTER_LIMITS.race),
    className: text(input.className, CHARACTER_LIMITS.className),
    level,
    xp: numberField(input.xp),
    totalXP: numberField(input.totalXP),
    rank: text(input.rank || "E", 40),
    attributes,
    health: Math.min(maxHealth, numberField(input.health, maxHealth)),
    maxHealth,
    energy: Math.min(maxEnergy, numberField(input.energy, maxEnergy)),
    maxEnergy,
    statuses,
    campaignId: text(input.campaignId, 128),
    description: text(input.description, CHARACTER_LIMITS.description),
    sheetData: sanitizeSheetData(input.sheetData ?? {})
  };
}

export function validateCharacterInput(input, { ownerId, campaigns = [] } = {}) {
  const errors = [];
  if (typeof ownerId !== "string" || !ownerId.trim()) {
    errors.push("É necessário identificar o proprietário do personagem.");
  }

  let normalized;
  try {
    normalized = normalizeCharacterInput(input);
  } catch (error) {
    errors.push(error.message);
    return { valid: false, errors, value: null };
  }

  if (normalized.name.length < 2) {
    errors.push("O nome precisa ter pelo menos 2 caracteres.");
  }

  if (normalized.campaignId) {
    const campaign = campaigns.find(item => item?.id === normalized.campaignId);
    if (!campaign) {
      errors.push("A campanha selecionada não está disponível para esta conta.");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    value: errors.length === 0 ? normalized : null
  };
}

export function createCharacterRecord(input, {
  ownerId,
  campaigns = [],
  now = new Date().toISOString()
} = {}) {
  const validation = validateCharacterInput(input, { ownerId, campaigns });
  if (!validation.valid) {
    throw new TypeError(validation.errors.join(" "));
  }

  const campaign = validation.value.campaignId
    ? campaigns.find(item => item.id === validation.value.campaignId)
    : null;

  return {
    ...validation.value,
    campaignName: campaign ? text(campaign.name, 120) : "",
    ownerId,
    createdAt: now,
    updatedAt: now
  };
}

export function updateCharacterRecord(existing, input, {
  ownerId,
  campaigns = [],
  now = new Date().toISOString()
} = {}) {
  if (!isPlainObject(existing) || existing.ownerId !== ownerId) {
    throw new TypeError("O personagem não pertence a esta conta.");
  }

  const validation = validateCharacterInput({
    ...input,
    name: input.name ?? existing.name,
    concept: input.concept ?? existing.concept ?? "",
    race: input.race ?? existing.race ?? "",
    className: input.className ?? existing.className ?? "",
    level: input.level ?? existing.level ?? 1,
    campaignId: input.campaignId ?? existing.campaignId ?? "",
    description: input.description ?? existing.description ?? "",
    xp: input.xp ?? existing.xp ?? 0,
    totalXP: input.totalXP ?? existing.totalXP ?? 0,
    rank: input.rank ?? existing.rank ?? "E",
    attributes: input.attributes ?? existing.attributes ?? {},
    health: input.health ?? existing.health ?? existing.maxHealth ?? 100,
    maxHealth: input.maxHealth ?? existing.maxHealth ?? 100,
    energy: input.energy ?? existing.energy ?? existing.maxEnergy ?? 100,
    maxEnergy: input.maxEnergy ?? existing.maxEnergy ?? 100,
    statuses: input.statuses ?? existing.statuses ?? [],
    sheetData: input.sheetData ?? existing.sheetData ?? {}
  }, { ownerId, campaigns });
  if (!validation.valid) {
    throw new TypeError(validation.errors.join(" "));
  }

  const campaign = validation.value.campaignId
    ? campaigns.find(item => item.id === validation.value.campaignId)
    : null;

  return {
    ...validation.value,
    campaignName: campaign ? text(campaign.name, 120) : "",
    ownerId: existing.ownerId,
    createdAt: existing.createdAt ?? now,
    updatedAt: now
  };
}

/**
 * Filters a character collection without mutating the original array.
 * Search is accent-insensitive and includes profile and campaign metadata.
 */
export function filterCharacters(characters = [], {
  query = "",
  campaignId = ""
} = {}) {
  if (!Array.isArray(characters)) return [];

  const normalize = value => String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();

  const term = normalize(query);

  return characters.filter(character => {
    if (!character || typeof character !== "object") return false;
    if (campaignId && character.campaignId !== campaignId) return false;
    if (!term) return true;

    const searchable = [
      character.name,
      character.concept,
      character.race,
      character.className,
      character.description,
      character.campaignName
    ].map(normalize).join(" ");

    return searchable.includes(term);
  });
}
