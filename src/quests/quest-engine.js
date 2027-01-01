export const QUEST_LIMITS = Object.freeze({
  title: 100,
  description: 2000,
  objectives: 50,
  rewards: 30,
  target: 1000000
});

const OBJECTIVE_TYPES = new Set(["checkbox", "counter", "collect", "defeat", "custom"]);

function text(value, max) {
  return String(value ?? "").normalize("NFKC").trim().slice(0, max);
}

function id(value, field) {
  if (typeof value !== "string" || !value.trim() || value.length > 128 ||
      /[/.#?\[\]]/.test(value)) {
    throw new TypeError(`${field} inválido.`);
  }
  return value.trim();
}

function normalizeObjective(input = {}) {
  const objectiveId = id(input.id, "Objetivo");
  const target = Number(input.target ?? 1);
  const progress = Number(input.progress ?? 0);
  if (!Number.isInteger(target) || target < 1 || target > QUEST_LIMITS.target) {
    throw new RangeError("A meta do objetivo deve ser um inteiro positivo.");
  }
  if (!Number.isFinite(progress) || progress < 0 || progress > target) {
    throw new RangeError("O progresso do objetivo está fora do intervalo.");
  }
  const type = OBJECTIVE_TYPES.has(input.type) ? input.type : "checkbox";
  const dependencies = Array.isArray(input.dependencies)
    ? [...new Set(input.dependencies.map(value => id(value, "Dependência")))]
    : [];
  return {
    id: objectiveId,
    title: text(input.title, 100),
    description: text(input.description, 500),
    type,
    target: type === "checkbox" ? 1 : target,
    progress: type === "checkbox" ? (progress >= 1 ? 1 : 0) : progress,
    required: input.required !== false,
    dependencies,
    hidden: input.hidden === true,
    status: "locked",
    visibility: ["campaign", "gm"].includes(input.visibility) ? input.visibility : "campaign"
  };
}

function dependenciesAreValid(objectives) {
  const ids = new Set(objectives.map(item => item.id));
  const graph = new Map(objectives.map(item => [item.id, item.dependencies]));
  for (const objective of objectives) {
    if (objective.dependencies.includes(objective.id) ||
        objective.dependencies.some(dep => !ids.has(dep))) {
      return false;
    }
  }
  const visiting = new Set();
  const visited = new Set();
  function visit(node) {
    if (visiting.has(node)) return false;
    if (visited.has(node)) return true;
    visiting.add(node);
    for (const next of graph.get(node) || []) {
      if (!visit(next)) return false;
    }
    visiting.delete(node);
    visited.add(node);
    return true;
  }
  return [...ids].every(visit);
}

function refreshObjectiveStatuses(objectives) {
  const completed = new Set();
  // Resolve from prerequisites outward. Repeating the pass makes the result
  // independent of the order in which objectives were entered or imported.
  let changed = true;
  let safePasses = 0;
  while (changed && safePasses++ <= objectives.length) {
    changed = false;
    for (const objective of objectives) {
      const unlocked = objective.dependencies.every(dep => completed.has(dep));
      let nextStatus = "locked";
      if (unlocked) {
        nextStatus = objective.progress >= objective.target ? "completed" : "available";
      }
      if (objective.status !== nextStatus) {
        objective.status = nextStatus;
        changed = true;
      }
      if (nextStatus === "completed" && !completed.has(objective.id)) {
        completed.add(objective.id);
        changed = true;
      }
    }
  }
  return objectives;
}

export function createQuest(input = {}) {
  const questId = id(input.id, "Missão");
  const title = text(input.title, QUEST_LIMITS.title);
  if (!title) throw new Error("A missão precisa de um título.");
  if (!Array.isArray(input.objectives) ||
      input.objectives.length < 1 || input.objectives.length > QUEST_LIMITS.objectives) {
    throw new RangeError("A missão precisa ter de 1 a 50 objetivos.");
  }
  const objectives = input.objectives.map(normalizeObjective);
  if (new Set(objectives.map(item => item.id)).size !== objectives.length) {
    throw new Error("Existem identificadores de objetivo duplicados.");
  }
  if (!dependenciesAreValid(objectives)) {
    throw new Error("As dependências possuem referências inválidas ou um ciclo.");
  }
  const rewards = Array.isArray(input.rewards) ? input.rewards.slice(0, QUEST_LIMITS.rewards) : [];
  const safeRewards = rewards.map(reward => {
    const amount = Number(reward.amount);
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > QUEST_LIMITS.target) {
      throw new RangeError("Valor de recompensa inválido.");
    }
    const type = ["xp", "currency", "item", "rank", "custom"].includes(reward.type)
      ? reward.type : "custom";
    const normalized = {
      type,
      amount,
      name: text(reward.name, 80),
      description: text(reward.description, 300)
    };
    if (type === "currency") {
      const currency = text(reward.currency || reward.currencyId || "gold", 40);
      if (!currency || /[/.#?\\[\\]]/.test(currency)) {
        throw new TypeError("Moeda da recompensa inválida.");
      }
      normalized.currency = currency;
    }
    if (type === "item") {
      const itemId = text(reward.itemId || reward.name, 128);
      if (!itemId || /[/.#?\\[\\]]/.test(itemId)) {
        throw new TypeError("Identificador do item da recompensa inválido.");
      }
      normalized.itemId = itemId;
    }
    if (type === "rank") {
      normalized.rank = text(reward.rank || reward.name, 80);
      if (!normalized.rank) throw new TypeError("Nome do rank da recompensa inválido.");
    }
    return normalized;
  });
  refreshObjectiveStatuses(objectives);
  return {
    id: questId,
    campaignId: input.campaignId ? id(input.campaignId, "Campanha") : null,
    ownerId: input.ownerId ? id(input.ownerId, "Proprietário") : null,
    createdBy: input.createdBy ? id(input.createdBy, "Criador") : null,
    title,
    description: text(input.description, QUEST_LIMITS.description),
    giver: text(input.giver, 100),
    location: text(input.location, 100),
    visibility: ["campaign", "gm"].includes(input.visibility)
      ? input.visibility : "campaign",
    prerequisites: Array.isArray(input.prerequisites)
      ? [...new Set(input.prerequisites.map(value => id(value, "Pré-requisito")))].slice(0, 50)
      : [],
    objectives,
    rewards: safeRewards,
    status: "available",
    rewardClaimed: input.rewardClaimed === true,
    createdAt: input.createdAt ?? null,
    updatedAt: input.updatedAt ?? null
  };
}

export function updateQuestObjective(quest, objectiveId, action = {}) {
  if (!quest || !Array.isArray(quest.objectives) ||
      !["available", "active"].includes(quest.status)) {
    throw new Error("Esta missão não aceita progresso no estado atual.");
  }
  const objectives = quest.objectives.map(item => ({ ...item, dependencies: [...item.dependencies] }));
  const objective = objectives.find(item => item.id === objectiveId);
  if (!objective) throw new Error("Objetivo não encontrado.");
  if (objective.status === "locked") throw new Error("Este objetivo ainda está bloqueado.");
  if (objective.status === "completed") throw new Error("Este objetivo já foi concluído.");

  const mode = action.mode || "increment";
  let progress = objective.progress;
  if (mode === "increment") {
    const amount = Number(action.amount ?? 1);
    if (!Number.isFinite(amount) || amount <= 0) throw new TypeError("O avanço deve ser positivo.");
    progress += amount;
  } else if (mode === "set") {
    progress = Number(action.value);
    if (!Number.isFinite(progress) || progress < 0) throw new RangeError("Progresso inválido.");
  } else if (mode === "complete") {
    progress = objective.target;
  } else {
    throw new TypeError("Ação de progresso desconhecida.");
  }
  objective.progress = Math.max(0, Math.min(objective.target, progress));
  refreshObjectiveStatuses(objectives);
  const required = objectives.filter(item => item.required);
  const completed = required.length > 0 && required.every(item => item.status === "completed");
  return {
    ...quest,
    objectives,
    status: completed ? "completed" : "active",
    updatedAt: action.now ?? quest.updatedAt
  };
}

export function failQuest(quest, now = null) {
  if (!quest || ["completed", "failed"].includes(quest.status)) {
    throw new Error("A missão não pode ser encerrada neste estado.");
  }
  return { ...quest, status: "failed", updatedAt: now };
}

export function claimQuestRewards(quest, options = {}) {
  if (!quest || quest.status !== "completed") {
    throw new Error("Conclua a missão antes de reivindicar recompensas.");
  }
  if (quest.rewardClaimed) throw new Error("As recompensas já foram reivindicadas.");
  return {
    quest: {
      ...quest,
      rewardClaimed: true,
      updatedAt: options.now ?? quest.updatedAt
    },
    rewards: quest.rewards.map(reward => ({ ...reward }))
  };
}

export function getVisibleObjectives(quest, viewer = {}) {
  const isManager = ["owner", "gm", "co_gm"].includes(viewer.role);
  return (quest?.objectives || []).filter(objective =>
    isManager || (!objective.hidden && objective.visibility !== "gm")
  );
}
