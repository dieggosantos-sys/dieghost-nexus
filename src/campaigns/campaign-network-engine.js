export const CAMPAIGN_NETWORK_LIMITS = Object.freeze({
  maxBytes: 900 * 1024,
  maxDepth: 12,
  maxEntries: 25000,
  maxString: 50000,
  maxKeyLength: 120
});

export const CAMPAIGN_NETWORK_MANAGER_ROLES = Object.freeze([
  "owner", "gm", "co_gm"
]);

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

export function isCampaignNetworkManager(role) {
  return CAMPAIGN_NETWORK_MANAGER_ROLES.includes(role);
}

export function sanitizeCampaignNetworkPayload(value) {
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError("O conteúdo não pode ser convertido para JSON.");
  }
  if (typeof serialized !== "string") {
    throw new TypeError("O conteúdo precisa ser um objeto JSON.");
  }
  if (new TextEncoder().encode(serialized).length > CAMPAIGN_NETWORK_LIMITS.maxBytes) {
    throw new RangeError("O conteúdo ultrapassa o limite de 900 KB.");
  }

  let parsed;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new TypeError("O conteúdo JSON é inválido.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TypeError("A rede precisa ser um objeto JSON.");
  }

  let entries = 0;
  function visit(item, depth = 0) {
    if (depth > CAMPAIGN_NETWORK_LIMITS.maxDepth) {
      throw new RangeError("O conteúdo é profundo demais.");
    }
    entries++;
    if (entries > CAMPAIGN_NETWORK_LIMITS.maxEntries) {
      throw new RangeError("O conteúdo possui entradas demais.");
    }
    if (item === null || typeof item === "boolean") return item;
    if (typeof item === "number") {
      if (!Number.isFinite(item)) throw new TypeError("O conteúdo contém número inválido.");
      return item;
    }
    if (typeof item === "string") {
      if (item.length > CAMPAIGN_NETWORK_LIMITS.maxString) {
        throw new RangeError("Um texto ultrapassou o limite permitido.");
      }
      return item;
    }
    if (Array.isArray(item)) {
      return item.map(child => visit(child, depth + 1));
    }
    if (typeof item !== "object") throw new TypeError("Tipo de dado não permitido.");
    const result = {};
    for (const [key, child] of Object.entries(item)) {
      if (FORBIDDEN_KEYS.has(key)) throw new TypeError("O conteúdo contém uma chave insegura.");
      if (key.length > CAMPAIGN_NETWORK_LIMITS.maxKeyLength) {
        throw new RangeError("Uma chave ultrapassou o limite permitido.");
      }
      result[key] = visit(child, depth + 1);
    }
    return result;
  }
  return visit(parsed);
}

export function validateCampaignNetworkAccess(role, { write = false } = {}) {
  const manager = isCampaignNetworkManager(role);
  if (write && !manager) {
    return { allowed: false, reason: "Somente gestores podem alterar a rede da campanha." };
  }
  if (!["owner", "gm", "co_gm", "player", "spectator"].includes(role)) {
    return { allowed: false, reason: "Cargo de campanha inválido." };
  }
  return { allowed: true, manager };
}
