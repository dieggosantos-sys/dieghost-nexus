/**
 * DieGhost Nexus
 * Quest & Objective Engine
 * Version: 1.0.0
 *
 * Missões, pré-requisitos, objetivos, progresso e recompensas.
 * As recompensas são descrições; a aplicação depende dos módulos de destino.
 */

export const QUEST_STATUSES = Object.freeze([
  "locked", "available", "active", "completed", "failed", "abandoned"
]);

const clean = (value, max = 180) => String(value ?? "").trim().slice(0, max);
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const id = prefix => globalThis.crypto?.randomUUID?.() ||
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
const clone = value => structuredClone(value);

export function createQuestObjective(data = {}) {
  const target = Math.max(1, finite(data.target, 1));
  return {
    id: clean(data.id, 160) || id("objective"),
    title: clean(data.title, 160) || "Novo objetivo",
    description: clean(data.description, 2000),
    type: clean(data.type, 60) || "custom",
    target,
    progress: Math.min(target, Math.max(0, finite(data.progress, 0))),
    optional: Boolean(data.optional),
    completed: Boolean(data.completed) || finite(data.progress, 0) >= target,
    hidden: Boolean(data.hidden),
    metadata: data.metadata && typeof data.metadata === "object" &&
      !Array.isArray(data.metadata) ? clone(data.metadata) : {}
  };
}

export function createQuest(data = {}) {
  const objectives = Array.isArray(data.objectives)
    ? data.objectives.map(createQuestObjective) : [];
  return {
    id: clean(data.id, 160) || id("quest"),
    campaignId: clean(data.campaignId, 160),
    title: clean(data.title, 180) || "Nova missão",
    description: clean(data.description, 10000),
    status: QUEST_STATUSES.includes(data.status) ? data.status : "available",
    category: clean(data.category, 80) || "main",
    priority: finite(data.priority, 0),
    giverId: clean(data.giverId, 160),
    giverName: clean(data.giverName, 120),
    prerequisites: Array.isArray(data.prerequisites)
      ? [...new Set(data.prerequisites.map(value => clean(value, 160)).filter(Boolean))]
      : [],
    objectives,
    rewards: Array.isArray(data.rewards) ? data.rewards.slice(0, 100).map(reward => ({
      type: clean(reward?.type, 60),
      itemId: clean(reward?.itemId, 160),
      amount: finite(reward?.amount, 0),
      description: clean(reward?.description, 500)
    })) : [],
    repeatable: Boolean(data.repeatable),
    hidden: Boolean(data.hidden),
    startedAt: data.startedAt ?? null,
    completedAt: data.completedAt ?? null,
    createdAt: finite(data.createdAt, Date.now()),
    updatedAt: Date.now()
  };
}

export function getQuestProgress(quest) {
  const required = (quest?.objectives || []).filter(objective => !objective.optional);
  const completed = required.filter(objective => objective.completed);
  return {
    total: required.length,
    completed: completed.length,
    remaining: Math.max(0, required.length - completed.length),
    percentage: required.length ? Math.round(completed.length / required.length * 100) : 0,
    readyToComplete: required.length > 0 && completed.length === required.length
  };
}

export function canStartQuest(quest, completedQuestIds = []) {
  if (!quest || quest.status !== "available") return false;
  const completed = new Set(completedQuestIds);
  return (quest.prerequisites || []).every(requiredId => completed.has(requiredId));
}

export function startQuest(quest, completedQuestIds = [], now = Date.now()) {
  if (!canStartQuest(quest, completedQuestIds)) {
    throw new Error("Missão indisponível ou pré-requisitos não cumpridos.");
  }
  return { ...clone(quest), status: "active", startedAt: finite(now, Date.now()), updatedAt: finite(now, Date.now()) };
}

export function updateObjectiveProgress(quest, objectiveId, amount = 1) {
  if (!quest || quest.status !== "active") throw new Error("A missão não está ativa.");
  const result = clone(quest);
  const objective = result.objectives.find(item => item.id === objectiveId);
  if (!objective) throw new Error("Objetivo não encontrado.");
  if (objective.completed) return result;

  objective.progress = Math.min(objective.target, Math.max(0, objective.progress + finite(amount, 0)));
  objective.completed = objective.progress >= objective.target;
  result.updatedAt = Date.now();
  return result;
}

export function setObjectiveProgress(quest, objectiveId, value) {
  if (!quest || quest.status !== "active") throw new Error("A missão não está ativa.");
  const result = clone(quest);
  const objective = result.objectives.find(item => item.id === objectiveId);
  if (!objective) throw new Error("Objetivo não encontrado.");
  objective.progress = Math.min(objective.target, Math.max(0, finite(value, 0)));
  objective.completed = objective.progress >= objective.target;
  result.updatedAt = Date.now();
  return result;
}

export function completeQuest(quest, now = Date.now(), force = false) {
  if (!quest || quest.status !== "active") throw new Error("A missão não está ativa.");
  if (!force && !getQuestProgress(quest).readyToComplete) {
    throw new Error("Ainda existem objetivos obrigatórios pendentes.");
  }
  return {
    ...clone(quest),
    status: "completed",
    completedAt: finite(now, Date.now()),
    updatedAt: finite(now, Date.now())
  };
}

export function failQuest(quest, reason = "", now = Date.now()) {
  if (!quest || !["available", "active"].includes(quest.status)) {
    throw new Error("Esta missão não pode ser marcada como falha.");
  }
  return {
    ...clone(quest),
    status: "failed",
    failureReason: clean(reason, 1000),
    updatedAt: finite(now, Date.now())
  };
}

export function abandonQuest(quest, now = Date.now()) {
  if (!quest || quest.status !== "active") throw new Error("Apenas missões ativas podem ser abandonadas.");
  return { ...clone(quest), status: "abandoned", updatedAt: finite(now, Date.now()) };
}

export function getVisibleObjectives(quest, viewer = {}) {
  const isGM = viewer.role === "gm" || viewer.role === "owner";
  return (quest?.objectives || []).filter(objective => !objective.hidden || isGM);
}

export function validateQuest(quest) {
  const errors = [];
  if (!quest || typeof quest !== "object") {
    return { valid: false, errors: ["Missão inválida."] };
  }
  if (!clean(quest.title, 180)) errors.push("Título obrigatório.");
  if (!QUEST_STATUSES.includes(quest.status)) errors.push("Estado inválido.");
  if (!Array.isArray(quest.objectives)) errors.push("Objetivos inválidos.");
  const ids = new Set();
  for (const objective of quest.objectives || []) {
    if (!objective?.id || ids.has(objective.id)) errors.push("Objetivo com ID ausente ou duplicado.");
    ids.add(objective?.id);
    if (finite(objective?.target, 0) <= 0) errors.push("Meta de objetivo deve ser maior que zero.");
  }
  return { valid: errors.length === 0, errors };
}
