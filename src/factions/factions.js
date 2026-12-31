/**
 * DieGhost Nexus
 * Factions & Reputation Engine
 * Version: 1.0.0
 *
 * Facções, membros, influência, reputação e relações diplomáticas.
 */

const clean = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clone = value => structuredClone(value);
const makeId = prefix => globalThis.crypto?.randomUUID?.() ||
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

export function createFaction(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("faction"),
    name: clean(data.name, 140) || "Nova facção",
    description: clean(data.description, 5000),
    category: clean(data.category, 80) || "organization",
    alignment: clean(data.alignment, 80),
    headquarters: clean(data.headquarters, 160),
    influence: clamp(finite(data.influence, 0), 0, 100),
    resources: data.resources && typeof data.resources === "object" &&
      !Array.isArray(data.resources) ? clone(data.resources) : {},
    members: Array.isArray(data.members) ? data.members.map(member => ({
      id: clean(member?.id, 160) || makeId("member"),
      name: clean(member?.name, 120) || "Membro",
      role: clean(member?.role, 80) || "member",
      characterId: clean(member?.characterId, 160),
      joinedAt: finite(member?.joinedAt, Date.now())
    })) : [],
    tags: Array.isArray(data.tags)
      ? [...new Set(data.tags.map(tag => clean(tag, 40)).filter(Boolean))].slice(0, 40)
      : [],
    createdAt: finite(data.createdAt, Date.now()),
    updatedAt: Date.now()
  };
}

export function createFactionNetwork(data = {}) {
  return {
    id: clean(data.id, 160) || makeId("faction-network"),
    campaignId: clean(data.campaignId, 160),
    factions: Array.isArray(data.factions) ? data.factions.map(createFaction) : [],
    relations: Array.isArray(data.relations) ? data.relations.map(relation => ({
      id: clean(relation?.id, 160) || makeId("relation"),
      fromId: clean(relation?.fromId, 160),
      toId: clean(relation?.toId, 160),
      value: clamp(finite(relation?.value, 0), -100, 100),
      note: clean(relation?.note, 1000),
      updatedAt: finite(relation?.updatedAt, Date.now())
    })) : [],
    updatedAt: Date.now()
  };
}

export function getFactionStanding(value) {
  const score = clamp(finite(value, 0), -100, 100);
  if (score <= -51) return "hostile";
  if (score <= -11) return "unfriendly";
  if (score <= 10) return "neutral";
  if (score <= 50) return "friendly";
  return "allied";
}

export function setFactionRelation(network, fromId, toId, value, note = "") {
  if (!network || !Array.isArray(network.factions) || !Array.isArray(network.relations)) {
    throw new TypeError("Rede de facções inválida.");
  }
  if (fromId === toId) throw new Error("Uma facção não pode definir relação consigo mesma.");
  const factionIds = new Set(network.factions.map(faction => faction.id));
  if (!factionIds.has(fromId) || !factionIds.has(toId)) {
    throw new Error("Facção de origem ou destino não encontrada.");
  }
  const result = clone(network);
  const existing = result.relations.find(item => item.fromId === fromId && item.toId === toId);
  if (existing) {
    existing.value = clamp(finite(value, 0), -100, 100);
    existing.note = clean(note, 1000);
    existing.updatedAt = Date.now();
  } else {
    result.relations.push({
      id: makeId("relation"), fromId, toId,
      value: clamp(finite(value, 0), -100, 100),
      note: clean(note, 1000), updatedAt: Date.now()
    });
  }
  result.updatedAt = Date.now();
  return result;
}

export function adjustFactionRelation(network, fromId, toId, amount, note = "") {
  const current = network.relations.find(item =>
    item.fromId === fromId && item.toId === toId
  )?.value || 0;
  return setFactionRelation(network, fromId, toId, current + finite(amount, 0), note);
}

export function getFactionRelation(network, fromId, toId) {
  const relation = network?.relations?.find(item =>
    item.fromId === fromId && item.toId === toId
  );
  return relation ? {
    value: relation.value,
    standing: getFactionStanding(relation.value),
    note: relation.note
  } : { value: 0, standing: "neutral", note: "" };
}

export function addFactionMember(network, factionId, memberData = {}) {
  const result = clone(network);
  const faction = result.factions.find(item => item.id === factionId);
  if (!faction) throw new Error("Facção não encontrada.");
  const member = {
    id: clean(memberData.id, 160) || makeId("member"),
    name: clean(memberData.name, 120) || "Membro",
    role: clean(memberData.role, 80) || "member",
    characterId: clean(memberData.characterId, 160),
    joinedAt: Date.now()
  };
  if (faction.members.some(item => item.id === member.id ||
      (member.characterId && item.characterId === member.characterId))) {
    throw new Error("Membro já pertence à facção.");
  }
  faction.members.push(member);
  faction.updatedAt = Date.now();
  result.updatedAt = Date.now();
  return result;
}

export function removeFactionMember(network, factionId, memberId) {
  const result = clone(network);
  const faction = result.factions.find(item => item.id === factionId);
  if (!faction) throw new Error("Facção não encontrada.");
  faction.members = faction.members.filter(member => member.id !== memberId);
  faction.updatedAt = Date.now();
  result.updatedAt = Date.now();
  return result;
}

export function changeFactionInfluence(network, factionId, amount) {
  const result = clone(network);
  const faction = result.factions.find(item => item.id === factionId);
  if (!faction) throw new Error("Facção não encontrada.");
  faction.influence = clamp(faction.influence + finite(amount, 0), 0, 100);
  faction.updatedAt = Date.now();
  result.updatedAt = Date.now();
  return result;
}

export function validateFactionNetwork(network) {
  const errors = [];
  if (!network || typeof network !== "object") {
    return { valid: false, errors: ["Rede de facções inválida."] };
  }
  if (!Array.isArray(network.factions)) errors.push("Lista de facções inválida.");
  if (!Array.isArray(network.relations)) errors.push("Lista de relações inválida.");
  const ids = new Set();
  for (const faction of network.factions || []) {
    if (!faction?.id || ids.has(faction.id)) errors.push("ID de facção ausente ou duplicado.");
    ids.add(faction?.id);
  }
  for (const relation of network.relations || []) {
    if (!ids.has(relation.fromId) || !ids.has(relation.toId)) {
      errors.push("Relação aponta para uma facção inexistente.");
    }
    if (relation.fromId === relation.toId) errors.push("Relação consigo mesma não é permitida.");
  }
  return { valid: errors.length === 0, errors };
}
