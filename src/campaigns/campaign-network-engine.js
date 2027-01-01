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
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("A rede precisa ser um objeto JSON.");
  }

  let entries = 0;
  const activeObjects = new WeakSet();

  function validate(item, depth = 0) {
    if (depth > CAMPAIGN_NETWORK_LIMITS.maxDepth) {
      throw new RangeError("O conteúdo é profundo demais.");
    }
    entries++;
    if (entries > CAMPAIGN_NETWORK_LIMITS.maxEntries) {
      throw new RangeError("O conteúdo possui entradas demais.");
    }

    if (item === null || typeof item === "boolean") return;
    if (typeof item === "number") {
      if (!Number.isFinite(item)) throw new TypeError("O conteúdo contém número inválido.");
      return;
    }
    if (typeof item === "string") {
      if (item.length > CAMPAIGN_NETWORK_LIMITS.maxString) {
        throw new RangeError("Um texto ultrapassou o limite permitido.");
      }
      return;
    }
    if (typeof item !== "object") {
      throw new TypeError("O conteúdo contém um tipo que não pode ser serializado em JSON.");
    }

    if (activeObjects.has(item)) throw new TypeError("O conteúdo contém uma referência circular.");
    activeObjects.add(item);
    if (Array.isArray(item)) {
      if (item.length > CAMPAIGN_NETWORK_LIMITS.maxEntries) {
        throw new RangeError("A lista possui entradas demais.");
      }
      for (const child of item) validate(child, depth + 1);
    } else {
      const prototype = Object.getPrototypeOf(item);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new TypeError("Somente objetos JSON simples podem ser compartilhados.");
      }
      for (const [key, child] of Object.entries(item)) {
        if (FORBIDDEN_KEYS.has(key)) throw new TypeError("O conteúdo contém uma chave insegura.");
        if (key.length > CAMPAIGN_NETWORK_LIMITS.maxKeyLength) {
          throw new RangeError("Uma chave ultrapassou o limite permitido.");
        }
        validate(child, depth + 1);
      }
    }
    activeObjects.delete(item);
  }

  validate(value);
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
  return JSON.parse(serialized);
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
