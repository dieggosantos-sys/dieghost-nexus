export const NPC_LIMITS = Object.freeze({
  name: 80,
  role: 80,
  species: 60,
  biography: 2000,
  text: 500,
  list: 20,
  memories: 100,
  relationships: 100
});

const VISIBILITY = new Set(["campaign", "gm", "private"]);
const STATUSES = new Set(["alive", "missing", "dead", "unknown"]);

function cleanText(value, max) {
  return String(value ?? "").normalize("NFKC").trim().slice(0, max);
}

function cleanList(values, maxItems = NPC_LIMITS.list) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map(value => cleanText(value, NPC_LIMITS.text)).filter(Boolean))]
    .slice(0, maxItems);
}

function safeId(value, field) {
  if (typeof value !== "string" || !value.trim() || value.length > 128 ||
      /[/.#?\[\]]/.test(value)) {
    throw new TypeError(`${field} inválido.`);
  }
  return value.trim();
}

export function normalizeNPCRelationship(input = {}) {
  const affinity = Number(input.affinity ?? 0);
  const trust = Number(input.trust ?? 0);
  if (!Number.isFinite(affinity) || affinity < -100 || affinity > 100) {
    throw new RangeError("Afinidade deve ficar entre -100 e 100.");
  }
  if (!Number.isFinite(trust) || trust < 0 || trust > 100) {
    throw new RangeError("Confiança deve ficar entre 0 e 100.");
  }
  return {
    targetId: safeId(input.targetId, "Alvo da relação"),
    targetName: cleanText(input.targetName, NPC_LIMITS.name),
    relation: cleanText(input.relation || "conhecido", 40),
    affinity: Math.round(affinity),
    trust: Math.round(trust),
    notes: cleanText(input.notes, NPC_LIMITS.text)
  };
}

export function normalizeNPCMemory(input = {}) {
  const category = ["event", "conversation", "secret", "goal", "relationship"].includes(input.category)
    ? input.category
    : "event";
  const visibility = ["campaign", "gm", "private"].includes(input.visibility)
    ? input.visibility
    : (category === "secret" ? "gm" : "campaign");
  return {
    id: input.id ? safeId(input.id, "Memória") : null,
    summary: cleanText(input.summary, NPC_LIMITS.text),
    category,
    significance: Math.max(1, Math.min(5,
      Number.isFinite(Number(input.significance)) ? Number(input.significance) : 1
    )),
    visibility,
    source: cleanText(input.source || "manual", 80),
    createdAt: input.createdAt ?? null
  };
}

export function createNPCRecord(input = {}) {
  const userId = safeId(input.createdBy || input.ownerId, "Criador");
  const ownerId = safeId(input.ownerId || userId, "Proprietário");
  const rawName = String(input.name ?? "").normalize("NFKC").trim();
  if (!rawName) throw new Error("O NPC precisa de um nome.");
  if (rawName.length > NPC_LIMITS.name) {
    throw new RangeError(`O nome do NPC deve ter no máximo ${NPC_LIMITS.name} caracteres.`);
  }
  const visibility = VISIBILITY.has(input.visibility) ? input.visibility : "campaign";
  const status = STATUSES.has(input.status) ? input.status : "alive";
  const relationships = Array.isArray(input.relationships)
    ? input.relationships.slice(0, NPC_LIMITS.relationships).map(normalizeNPCRelationship)
    : [];
  const allMemories = Array.isArray(input.memories)
    ? input.memories.slice(-NPC_LIMITS.memories).map(normalizeNPCMemory)
    : [];
  if (allMemories.some(memory => memory.visibility !== "campaign")) {
    throw new Error("Memórias privadas devem ser armazenadas em registros separados do NPC.");
  }
  const memories = allMemories;
  const secrets = cleanList(input.secrets);
  if (visibility === "campaign" && secrets.length) {
    throw new Error("Segredos de um NPC visível devem ser armazenados em notas privadas separadas.");
  }
  const uniqueRelationships = new Map(relationships.map(item => [item.targetId, item]));
  return {
    id: input.id ? safeId(input.id, "NPC") : null,
    ownerId,
    campaignId: input.campaignId ? safeId(input.campaignId, "Campanha") : null,
    createdBy: userId,
    name: cleanText(rawName, NPC_LIMITS.name),
    role: cleanText(input.role, NPC_LIMITS.role),
    species: cleanText(input.species, NPC_LIMITS.species),
    archetype: cleanText(input.archetype, NPC_LIMITS.role),
    alignment: cleanText(input.alignment, 60),
    biography: cleanText(input.biography, NPC_LIMITS.biography),
    personality: cleanList(input.personality),
    motivations: cleanList(input.motivations),
    fears: cleanList(input.fears),
    ...(visibility !== "campaign" ? { secrets } : {}),
    speechStyle: cleanText(input.speechStyle, NPC_LIMITS.text),
    location: cleanText(input.location, NPC_LIMITS.role),
    status,
    visibility,
    relationships: [...uniqueRelationships.values()],
    memories,
    createdAt: input.createdAt ?? null,
    updatedAt: input.updatedAt ?? null
  };
}

export function updateNPCRecord(existing, updates = {}) {
  if (!existing || !existing.id || !existing.ownerId || !existing.createdBy) {
    throw new TypeError("NPC existente inválido.");
  }
  const next = createNPCRecord({
    ...existing,
    ...updates,
    id: existing.id,
    ownerId: existing.ownerId,
    createdBy: existing.createdBy,
    campaignId: existing.campaignId,
    createdAt: existing.createdAt
  });
  return next;
}

export function addNPCMemory(existing, memory, options = {}) {
  if (!existing || !Array.isArray(existing.memories)) {
    throw new TypeError("Registro de memórias do NPC inválido.");
  }
  const next = normalizeNPCMemory(memory);
  if (!next.summary) throw new Error("A memória precisa de um resumo.");
  if (next.visibility !== "campaign" && options.canWriteSecrets !== true) {
    throw new Error("Somente mestres ou o criador podem registrar memórias privadas.");
  }
  const now = options.now ?? null;
  const id = next.id || options.id;
  if (id) next.id = safeId(id, "Memória");
  next.createdAt = now;
  const memories = [...existing.memories, next].slice(-NPC_LIMITS.memories);
  return { ...existing, memories, updatedAt: now };
}

export function createNPCMemoryRecord({
  npc,
  createdBy,
  memory,
  now = null,
  canWriteSecrets = false
} = {}) {
  if (!npc?.id || !npc?.ownerId) throw new TypeError("NPC inválido para nova memória.");
  const normalized = normalizeNPCMemory(memory);
  if (!normalized.summary) throw new Error("A memória precisa de um resumo.");
  if (normalized.visibility !== "campaign" && !canWriteSecrets) {
    throw new Error("Somente mestres ou o criador podem registrar memórias privadas.");
  }
  return {
    npcId: safeId(npc.id, "NPC"),
    campaignId: npc.campaignId || null,
    ownerId: safeId(npc.ownerId, "Proprietário"),
    createdBy: safeId(createdBy, "Criador da memória"),
    ...normalized,
    createdAt: now
  };
}

export function updateNPCRelationship(existing, relationship) {
  if (!existing || !Array.isArray(existing.relationships)) {
    throw new TypeError("Relações do NPC inválidas.");
  }
  const next = normalizeNPCRelationship(relationship);
  const relationships = existing.relationships.filter(item => item.targetId !== next.targetId);
  relationships.push(next);
  return {
    ...existing,
    relationships: relationships.slice(-NPC_LIMITS.relationships)
  };
}

export function buildNPCContext(npc, {
  canReadSecrets = false,
  memories: externalMemories = [],
  maxMemories = 20
} = {}) {
  if (!npc || typeof npc !== "object") throw new TypeError("NPC inválido.");
  const memories = [
    ...(Array.isArray(npc.memories) ? npc.memories : []),
    ...(Array.isArray(externalMemories) ? externalMemories : [])
  ]
    .filter(memory =>
      memory.visibility === "campaign" ||
      (canReadSecrets && ["gm", "private"].includes(memory.visibility))
    )
    .slice(-Math.max(0, Math.min(50, Number(maxMemories) || 20)));
  const context = {
    name: cleanText(npc.name, NPC_LIMITS.name),
    role: cleanText(npc.role, NPC_LIMITS.role),
    species: cleanText(npc.species, NPC_LIMITS.species),
    archetype: cleanText(npc.archetype, NPC_LIMITS.role),
    personality: cleanList(npc.personality),
    motivations: cleanList(npc.motivations),
    fears: cleanList(npc.fears),
    speechStyle: cleanText(npc.speechStyle, NPC_LIMITS.text),
    biography: cleanText(npc.biography, NPC_LIMITS.biography),
    memories: memories.map(memory => ({
      summary: cleanText(memory.summary, NPC_LIMITS.text),
      category: memory.category,
      significance: memory.significance
    })),
    ...(canReadSecrets && Array.isArray(npc.secrets) ? { secrets: cleanList(npc.secrets) } : {}),
    relationships: (Array.isArray(npc.relationships) ? npc.relationships : []).map(item => ({
      target: cleanText(item.targetName, NPC_LIMITS.name),
      relation: cleanText(item.relation, 40),
      affinity: Math.max(-100, Math.min(100, Number(item.affinity) || 0)),
      trust: Math.max(0, Math.min(100, Number(item.trust) || 0))
    }))
  };
  return JSON.stringify(context, null, 2);
}
