export const COMMUNITY_CATEGORIES = Object.freeze([
  "rules", "sheets", "maps", "dice", "random-tables",
  "npcs", "creatures", "items", "campaigns", "other"
]);

export const COMMUNITY_LIMITS = Object.freeze({
  title: 90,
  description: 1200,
  tags: 12,
  tagLength: 24,
  payloadBytes: 1024 * 1024,
  depth: 12,
  entries: 10000,
  ratingComment: 500
});

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function boundedText(value, max) {
  return String(value ?? "").normalize("NFKC").trim().slice(0, max);
}

export function sanitizeCommunityPayload(value, state = { entries: 0 }, depth = 0) {
  if (depth > COMMUNITY_LIMITS.depth) throw new RangeError("O conteúdo ultrapassa a profundidade permitida.");
  state.entries++;
  if (state.entries > COMMUNITY_LIMITS.entries) throw new RangeError("O conteúdo possui entradas demais.");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("O conteúdo possui um número inválido.");
    return value;
  }
  if (typeof value === "string") {
    if (value.length > 100000) throw new RangeError("Um texto interno ultrapassou o limite permitido.");
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > COMMUNITY_LIMITS.entries) throw new RangeError("A lista possui entradas demais.");
    return value.map(item => sanitizeCommunityPayload(item, state, depth + 1));
  }
  if (typeof value !== "object") throw new TypeError("Tipo de conteúdo não permitido.");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("Somente objetos JSON simples podem ser compartilhados.");
  }
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) throw new TypeError("O conteúdo contém uma chave insegura.");
    if (key.length > 120) throw new RangeError("Uma chave ultrapassou o limite permitido.");
    result[key] = sanitizeCommunityPayload(item, state, depth + 1);
  }
  return result;
}

export function normalizeCommunityTags(values = []) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values
    .map(value => boundedText(value, COMMUNITY_LIMITS.tagLength).toLowerCase())
    .filter(Boolean))].slice(0, COMMUNITY_LIMITS.tags);
}

export function validateCommunityTemplate(input = {}) {
  const errors = [];
  const title = boundedText(input.title, COMMUNITY_LIMITS.title);
  const description = boundedText(input.description, COMMUNITY_LIMITS.description);
  if (!title) errors.push("Informe um título.");
  if (String(input.title ?? "").trim().length > COMMUNITY_LIMITS.title) {
    errors.push("O título deve ter no máximo 90 caracteres.");
  }
  if (!description) errors.push("Informe uma descrição.");
  if (String(input.description ?? "").trim().length > COMMUNITY_LIMITS.description) {
    errors.push("A descrição deve ter no máximo 1.200 caracteres.");
  }
  if (!COMMUNITY_CATEGORIES.includes(input.category)) errors.push("Categoria inválida.");
  if (!input.payload || typeof input.payload !== "object" || Array.isArray(input.payload)) {
    errors.push("O modelo precisa conter um objeto JSON.");
  } else {
    try {
      const safe = sanitizeCommunityPayload(input.payload);
      if (new TextEncoder().encode(JSON.stringify(safe)).length > COMMUNITY_LIMITS.payloadBytes) {
        errors.push("O modelo ultrapassa o limite de 1 MB.");
      }
    } catch (error) {
      errors.push(error.message || "O conteúdo do modelo é inválido.");
    }
  }
  return { valid: errors.length === 0, errors, title, description };
}

export function createCommunityTemplate({
  userId,
  authorName,
  title,
  description,
  category,
  tags = [],
  payload,
  visibility = "public",
  now = null
} = {}) {
  if (typeof userId !== "string" || !userId.trim() || userId.length > 128 ||
      /[/.#?\[\]]/.test(userId)) {
    throw new TypeError("Identificador do autor inválido.");
  }
  const validation = validateCommunityTemplate({ title, description, category, payload });
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  if (visibility !== "public" && visibility !== "unlisted") {
    throw new TypeError("Visibilidade inválida.");
  }
  return {
    ownerId: userId,
    authorId: userId,
    authorName: boundedText(authorName || "Aventureiro", 48),
    title: validation.title,
    description: validation.description,
    category,
    tags: normalizeCommunityTags(tags),
    payload: sanitizeCommunityPayload(payload),
    visibility,
    status: "published",
    ratingAverage: 0,
    ratingCount: 0,
    downloads: 0,
    createdAt: now,
    updatedAt: now
  };
}

export function normalizeCommunityRating(value) {
  const stars = Number(value?.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    throw new TypeError("A avaliação deve ter de 1 a 5 estrelas.");
  }
  const comment = boundedText(value?.comment, COMMUNITY_LIMITS.ratingComment);
  if (String(value?.comment ?? "").trim().length > COMMUNITY_LIMITS.ratingComment) {
    throw new RangeError("O comentário ultrapassa 500 caracteres.");
  }
  return { stars, comment };
}

export function filterCommunityTemplates(records = [], filters = {}) {
  const search = boundedText(filters.query, 120).toLocaleLowerCase();
  const category = filters.category || "all";
  return records.filter(record => {
    if (record.status !== "published" || record.visibility === "private") return false;
    if (category !== "all" && record.category !== category) return false;
    if (!search) return true;
    const haystack = [
      record.title, record.description, record.authorName,
      ...(Array.isArray(record.tags) ? record.tags : [])
    ].join(" ").toLocaleLowerCase();
    return haystack.includes(search);
  });
}
