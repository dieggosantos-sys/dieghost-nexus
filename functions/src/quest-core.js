export const QUEST_SERVER_LIMITS = Object.freeze({
  objectives: 50,
  rewards: 30,
  target: 1000000,
  amount: 1000000
});

function validQuestId(value, label = "Missão") {
  if (typeof value !== "string" || !value.trim() ||
      value.trim().length > 128 || /[/.#?\[\]]/.test(value.trim())) {
    throw new TypeError(`${label} inválido.`);
  }
  return value.trim();
}

function normalizeProgress(value, target) {
  const progress = Number(value ?? 0);
  if (!Number.isFinite(progress) || progress < 0 || progress > target) {
    throw new Error("Progresso inválido.");
  }
  return progress;
}

export function initializeParticipantQuestProgress(quest, userId, now = Date.now()) {
  const uid = validQuestId(userId, "Usuário");
  if (!quest || !Array.isArray(quest.objectives) ||
      quest.objectives.length < 1 || quest.objectives.length > QUEST_SERVER_LIMITS.objectives) {
    throw new Error("A missão não possui objetivos válidos.");
  }
  const objectives = new Map();
  for (const objective of quest.objectives) {
    const objectiveId = validQuestId(objective.id, "Objetivo");
    if (objectives.has(objectiveId)) throw new Error("Objetivo duplicado na missão.");
    const target = Number(objective.target ?? 1);
    if (!Number.isInteger(target) || target < 1 || target > QUEST_SERVER_LIMITS.target) {
      throw new Error("Meta de objetivo inválida.");
    }
    const initial = normalizeProgress(objective.progress ?? 0, target);
    objectives.set(objectiveId, { target, progress: Math.min(target, initial) });
  }

  const completed = new Set();
  for (const objective of quest.objectives) {
    const dependencies = Array.isArray(objective.dependencies) ? objective.dependencies : [];
    if (dependencies.some(dependency => !objectives.has(dependency))) {
      throw new Error("A missão possui dependências inválidas.");
    }
    if (dependencies.includes(objective.id)) {
      throw new Error("Um objetivo não pode depender de si mesmo.");
    }
  }
  let changed = true;
  let passes = 0;
  while (changed && passes++ < quest.objectives.length + 1) {
    changed = false;
    for (const objective of quest.objectives) {
      if (completed.has(objective.id)) continue;
      const state = objectives.get(objective.id);
      const dependencies = Array.isArray(objective.dependencies) ? objective.dependencies : [];
      if (dependencies.every(dependency => completed.has(dependency)) &&
          state.progress >= state.target) {
        completed.add(objective.id);
        changed = true;
      }
    }
  }
  const completedObjectives = [...completed];

  return {
    questId: validQuestId(quest.id),
    campaignId: validQuestId(quest.campaignId, "Campanha"),
    userId: uid,
    objectiveProgress: Object.fromEntries(
      [...objectives].map(([id, state]) => [id, state.progress])
    ),
    completedObjectives,
    status: "active",
    rewardClaimed: false,
    startedAt: now,
    updatedAt: now
  };
}

export function applyParticipantQuestProgress(quest, currentProgress, objectiveId, action = {}, now = Date.now()) {
  if (!quest || !Array.isArray(quest.objectives) ||
      !currentProgress || currentProgress.status !== "active") {
    throw new Error("A missão não está ativa para este participante.");
  }
  const id = validQuestId(objectiveId, "Objetivo");
  const objective = quest.objectives.find(item => item.id === id);
  if (!objective) throw new Error("Objetivo não encontrado.");
  const completed = new Set(currentProgress.completedObjectives || []);
  if (completed.has(id)) throw new Error("Este objetivo já foi concluído.");

  const dependencies = Array.isArray(objective.dependencies) ? objective.dependencies : [];
  if (!dependencies.every(dependency => completed.has(dependency))) {
    throw new Error("Este objetivo ainda está bloqueado.");
  }

  const target = Number(objective.target ?? 1);
  if (!Number.isInteger(target) || target < 1 || target > QUEST_SERVER_LIMITS.target) {
    throw new Error("Meta de objetivo inválida.");
  }
  const previous = normalizeProgress(currentProgress.objectiveProgress?.[id] ?? 0, target);
  const mode = action.mode || "increment";
  let next;
  if (mode === "increment") {
    const amount = Number(action.amount ?? 1);
    if (!Number.isFinite(amount) || amount <= 0 || amount > QUEST_SERVER_LIMITS.amount) {
      throw new Error("O avanço deve ser positivo e limitado.");
    }
    next = previous + amount;
  } else if (mode === "set") {
    next = Number(action.value);
    if (!Number.isFinite(next) || next < previous || next > target) {
      throw new Error("O progresso só pode avançar e não ultrapassar a meta.");
    }
  } else if (mode === "complete") {
    next = target;
  } else {
    throw new Error("Ação de progresso desconhecida.");
  }
  next = Math.min(target, next);
  const objectiveProgress = {
    ...(currentProgress.objectiveProgress || {}),
    [id]: next
  };
  const completedObjectives = [...completed];
  if (next >= target) completedObjectives.push(id);

  // Dependencies can unlock already-progressed objectives only when their prerequisites finish.
  const completedSet = new Set(completedObjectives);
  let changed = true;
  let passes = 0;
  while (changed && passes++ < quest.objectives.length + 1) {
    changed = false;
    for (const item of quest.objectives) {
      if (completedSet.has(item.id)) continue;
      const deps = Array.isArray(item.dependencies) ? item.dependencies : [];
      if (!deps.every(dependency => completedSet.has(dependency))) continue;
      const itemTarget = Number(item.target ?? 1);
      if (Number(objectiveProgress[item.id] ?? 0) >= itemTarget) {
        completedSet.add(item.id);
        completedObjectives.push(item.id);
        changed = true;
      }
    }
  }

  const required = quest.objectives.filter(item => item.required !== false);
  const allRequiredComplete = required.length > 0 &&
    required.every(item => completedSet.has(item.id));
  return {
    ...currentProgress,
    objectiveProgress,
    completedObjectives: [...completedSet],
    status: allRequiredComplete ? "completed" : "active",
    updatedAt: now,
    ...(allRequiredComplete ? { completedAt: now } : {})
  };
}

export function validateQuestRewardClaim(quest, progress) {
  if (!quest || !progress) throw new Error("Missão ou progresso não encontrado.");
  if (progress.status !== "completed") {
    throw new Error("Conclua os objetivos obrigatórios antes de resgatar recompensas.");
  }
  if (progress.rewardClaimed === true) {
    throw new Error("As recompensas já foram reivindicadas.");
  }
  const rewards = Array.isArray(quest.rewards) ? quest.rewards : [];
  if (rewards.length > QUEST_SERVER_LIMITS.rewards) {
    throw new Error("A missão possui recompensas demais.");
  }
  return rewards.map(reward => {
    const amount = Number(reward.amount ?? 0);
    if (!Number.isFinite(amount) || amount < 0 || amount > QUEST_SERVER_LIMITS.target) {
      throw new Error("Uma recompensa possui valor inválido.");
    }
    return {
      type: ["xp", "currency", "item", "rank", "custom"].includes(reward.type)
        ? reward.type : "custom",
      amount,
      name: String(reward.name || "").slice(0, 80),
      description: String(reward.description || "").slice(0, 300)
    };
  });
}


export function validateQuestDefinition(input = {}, questId) {
  const title = String(input.title ?? "").normalize("NFKC").trim();
  if (!title || title.length > 100) throw new Error("O título da missão deve ter entre 1 e 100 caracteres.");
  const description = String(input.description ?? "").trim();
  if (description.length > 2000) throw new Error("A descrição ultrapassou 2.000 caracteres.");
  const category = String(input.category || "main").trim().slice(0, 80);
  const giver = String(input.giver || "").trim().slice(0, 100);
  const location = String(input.location || "").trim().slice(0, 100);
  const visibility = ["campaign", "gm"].includes(input.visibility) ? input.visibility : "campaign";

  if (!Array.isArray(input.objectives) ||
      input.objectives.length < 1 ||
      input.objectives.length > QUEST_SERVER_LIMITS.objectives) {
    throw new Error("A missão precisa ter de 1 a 50 objetivos.");
  }
  const ids = new Set();
  const objectives = input.objectives.map(objective => {
    const objectiveId = validQuestId(objective?.id, "Objetivo");
    if (ids.has(objectiveId)) throw new Error("Existem IDs de objetivo duplicados.");
    ids.add(objectiveId);
    const target = Number(objective.target ?? 1);
    if (!Number.isInteger(target) || target < 1 || target > QUEST_SERVER_LIMITS.target) {
      throw new Error("Meta de objetivo inválida.");
    }
    const type = ["checkbox", "counter", "collect", "defeat", "custom"].includes(objective.type)
      ? objective.type : "checkbox";
    const dependencies = Array.isArray(objective.dependencies)
      ? [...new Set(objective.dependencies.map(value => validQuestId(value, "Dependência")))]
      : [];
    if (dependencies.includes(objectiveId)) throw new Error("Um objetivo não pode depender de si mesmo.");
    return {
      id: objectiveId,
      title: String(objective.title ?? "").trim().slice(0, 100),
      description: String(objective.description ?? "").trim().slice(0, 500),
      type,
      target: type === "checkbox" ? 1 : target,
      progress: 0,
      dependencies,
      required: objective.required !== false,
      hidden: objective.hidden === true,
      visibility: objective.visibility === "gm" ? "gm" : "campaign"
    };
  });
  for (const objective of objectives) {
    if (objective.dependencies.some(dependency => !ids.has(dependency))) {
      throw new Error("A missão contém uma dependência inexistente.");
    }
  }
  const graph = new Map(objectives.map(objective => [objective.id, objective.dependencies]));
  const visiting = new Set();
  const visited = new Set();
  function visit(node) {
    if (visiting.has(node)) return false;
    if (visited.has(node)) return true;
    visiting.add(node);
    for (const dependency of graph.get(node) || []) {
      if (!visit(dependency)) return false;
    }
    visiting.delete(node);
    visited.add(node);
    return true;
  }
  if (![...ids].every(visit)) throw new Error("As dependências dos objetivos possuem um ciclo.");

  if (!Array.isArray(input.rewards) || input.rewards.length > QUEST_SERVER_LIMITS.rewards) {
    throw new Error("A missão pode ter no máximo 30 recompensas.");
  }
  const rewards = input.rewards.map(reward => {
    const amount = Number(reward?.amount ?? 0);
    if (!Number.isFinite(amount) || amount < 0 || amount > QUEST_SERVER_LIMITS.target) {
      throw new Error("Valor de recompensa inválido.");
    }
    return {
      type: ["xp", "currency", "item", "rank", "custom"].includes(reward?.type)
        ? reward.type : "custom",
      amount,
      name: String(reward?.name ?? "").trim().slice(0, 80),
      description: String(reward?.description ?? "").trim().slice(0, 300)
    };
  });
  const prerequisites = Array.isArray(input.prerequisites)
    ? [...new Set(input.prerequisites.map(value => validQuestId(value, "Pré-requisito")))]
    : [];
  if (prerequisites.length > 50 || prerequisites.includes(questId)) {
    throw new Error("Pré-requisitos inválidos.");
  }
  return { title, description, category, giver, location, visibility, prerequisites, objectives, rewards };
}

export function questDefinitionChangesProgression(current, next) {
  return JSON.stringify(current.objectives || []) !== JSON.stringify(next.objectives || []) ||
    JSON.stringify(current.prerequisites || []) !== JSON.stringify(next.prerequisites || []) ||
    JSON.stringify(current.rewards || []) !== JSON.stringify(next.rewards || []);
}
