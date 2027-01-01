/**
 * DieGhost Nexus
 * Character & NPC Relationship Engine
 * Version: 1.0.0
 *
 * Relações sociais direcionais entre personagens, NPCs e facções.
 */

const clean = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clone = value => structuredClone(value);
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

export function createRelationship(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("relationship"),
    fromId: clean(data.fromId, 160),
    toId: clean(data.toId, 160),
    fromName: clean(data.fromName, 120),
    toName: clean(data.toName, 120),
    type: clean(data.type, 60) || "personal",
    trust: clamp(finite(data.trust, 0), -100, 100),
    affection: clamp(finite(data.affection, 0), -100, 100),
    fear: clamp(finite(data.fear, 0), 0, 100),
    respect: clamp(finite(data.respect, 0), -100, 100),
    label: clean(data.label, 100),
    notes: clean(data.notes, 3000),
    publicKnowledge: Boolean(data.publicKnowledge),
    updatedAt: finite(data.updatedAt, Date.now())
  };
}

export function createRelationshipNetwork(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("relationship-network"),
    campaignId: clean(data.campaignId, 160),
    relationships: Array.isArray(data.relationships)
      ? data.relationships.map(createRelationship) : [],
    updatedAt: Date.now()
  };
}

export function setRelationship(network, relationshipData = {}) {
  if (!network || !Array.isArray(network.relationships)) {
    throw new TypeError("Rede de relações inválida.");
  }
  const relationship = createRelationship(relationshipData);
  if (!relationship.fromId || !relationship.toId) {
    throw new TypeError("Origem e destino da relação são obrigatórios.");
  }
  if (relationship.fromId === relationship.toId) {
    throw new Error("Um personagem não pode ter relação consigo mesmo.");
  }
  const result = clone(network);
  const index = result.relationships.findIndex(item =>
    item.fromId === relationship.fromId &&
    item.toId === relationship.toId &&
    item.type === relationship.type
  );
  if (index >= 0) {
    result.relationships[index] = {
      ...relationship,
      id: result.relationships[index].id,
      updatedAt: Date.now()
    };
  } else {
    result.relationships.push(relationship);
  }
  result.updatedAt = Date.now();
  return result;
}

export function adjustRelationship(network, fromId, toId, changes = {}, type = "personal") {
  const current = network.relationships.find(item =>
    item.fromId === fromId && item.toId === toId && item.type === type
  ) || createRelationship({ fromId, toId, type });
  return setRelationship(network, {
    ...current,
    trust: current.trust + finite(changes.trust, 0),
    affection: current.affection + finite(changes.affection, 0),
    fear: current.fear + finite(changes.fear, 0),
    respect: current.respect + finite(changes.respect, 0)
  });
}

export function getRelationship(network, fromId, toId, type = "personal") {
  return network?.relationships?.find(item =>
    item.fromId === fromId && item.toId === toId && item.type === type
  ) || null;
}

export function getRelationshipSummary(relationship) {
  if (!relationship) return { status: "unknown", score: 0 };
  const score = Math.round(
    relationship.trust * 0.35 +
    relationship.affection * 0.25 +
    relationship.respect * 0.4 -
    relationship.fear * 0.15
  );
  let status = "neutral";
  if (score <= -60) status = "hostile";
  else if (score <= -20) status = "distrustful";
  else if (score >= 60) status = "devoted";
  else if (score >= 20) status = "friendly";
  return { status, score: clamp(score, -100, 100) };
}

export function getRelationshipsFor(network, entityId, direction = "both") {
  return (network?.relationships || []).filter(relationship => {
    if (direction === "outgoing") return relationship.fromId === entityId;
    if (direction === "incoming") return relationship.toId === entityId;
    return relationship.fromId === entityId || relationship.toId === entityId;
  });
}

export function removeRelationship(network, relationshipId) {
  if (!network || !Array.isArray(network.relationships)) {
    throw new TypeError("Rede de relações inválida.");
  }
  const result = clone(network);
  result.relationships = result.relationships.filter(item => item.id !== relationshipId);
  result.updatedAt = Date.now();
  return result;
}

export function validateRelationshipNetwork(network) {
  const errors = [];
  if (!network || typeof network !== "object" || !Array.isArray(network.relationships)) {
    return { valid: false, errors: ["Rede de relações inválida."] };
  }
  const keys = new Set();
  for (const relation of network.relationships) {
    if (!relation.fromId || !relation.toId || relation.fromId === relation.toId) {
      errors.push("Relação precisa ter origem e destino diferentes.");
    }
    const key = `${relation.fromId}:${relation.toId}:${relation.type}`;
    if (keys.has(key)) errors.push("Relação duplicada.");
    keys.add(key);
    if (relation.trust < -100 || relation.trust > 100 ||
        relation.affection < -100 || relation.affection > 100 ||
        relation.fear < 0 || relation.fear > 100 ||
        relation.respect < -100 || relation.respect > 100) {
      errors.push("Valor de relação fora dos limites.");
    }
  }
  return { valid: errors.length === 0, errors };
}
