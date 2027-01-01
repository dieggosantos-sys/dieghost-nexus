
/**
 * DieGhost Nexus
 * Progression System
 * Version: 1.0.0
 *
 * Sistema universal de progressão de personagens.
 * Suporta XP, níveis, ranks, recompensas e evolução.
 */

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

import { db } from "../firebase/config.js";
import { emitAutomationEvent } from "../automation/automation.js";

const COLLECTION = "progressionProfiles";

const DEFAULT_CONFIG = {
  maxLevel: 100,
  initialLevel: 1,
  initialXP: 0,
  baseXP: 100,
  xpPerLevel: 50,

  ranks: [
    { name: "E", minLevel: 1 },
    { name: "D", minLevel: 5 },
    { name: "C", minLevel: 10 },
    { name: "B", minLevel: 20 },
    { name: "A", minLevel: 35 },
    { name: "S", minLevel: 50 },
    { name: "SS", minLevel: 75 },
    { name: "SSS", minLevel: 100 }
  ]
};

/* =====================================================
   UTILITÁRIOS
===================================================== */

function createId() {
  if (globalThis.crypto?.randomUUID) {
    return crypto.randomUUID();
  }

  return `progression_${Date.now()}_${Math.random()
    .toString(36).slice(2)}`;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function validateNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeConfig(config = {}) {
  const ranks = Array.isArray(config.ranks)
    ? config.ranks
        .filter(rank =>
          rank &&
          typeof rank.name === "string" &&
          Number.isFinite(Number(rank.minLevel))
        )
        .map(rank => ({
          name: rank.name,
          minLevel: Math.max(1, Number(rank.minLevel))
        }))
        .sort((a, b) => a.minLevel - b.minLevel)
    : DEFAULT_CONFIG.ranks;

  return {
    maxLevel: Math.max(
      1,
      Math.floor(validateNumber(config.maxLevel, DEFAULT_CONFIG.maxLevel))
    ),
    initialLevel: Math.max(
      1,
      Math.floor(validateNumber(config.initialLevel, 1))
    ),
    initialXP: Math.max(0, validateNumber(config.initialXP, 0)),
    baseXP: Math.max(1, validateNumber(config.baseXP, 100)),
    xpPerLevel: Math.max(0, validateNumber(config.xpPerLevel, 50)),
    ranks
  };
}

/* =====================================================
   MOTOR DE PROGRESSÃO
===================================================== */

export function createProgression(data = {}) {
  const config = normalizeConfig(data.config);

  const level = Math.min(
    config.maxLevel,
    Math.max(1, Math.floor(validateNumber(
      data.level,
      config.initialLevel
    )))
  );

  return {
    id: data.id || createId(),
    characterId: data.characterId || "",
    characterName: data.characterName || "Personagem",
    campaignId: data.campaignId || "",
    campaignName: data.campaignName || "",

    level,
    xp: Math.max(0, validateNumber(data.xp, config.initialXP)),
    totalXP: Math.max(0, validateNumber(data.totalXP, 0)),

    rank: data.rank || getRank(level, config),

    attributes: data.attributes && typeof data.attributes === "object"
      ? { ...data.attributes } : {},
    rewards: Array.isArray(data.rewards) ? data.rewards : [],
    milestones: Array.isArray(data.milestones)
      ? data.milestones
      : [],
    health: Math.max(0, validateNumber(data.health, 100)),
    maxHealth: Math.max(0, validateNumber(data.maxHealth, 100)),
    energy: Math.max(0, validateNumber(data.energy, 100)),
    maxEnergy: Math.max(0, validateNumber(data.maxEnergy, 100)),
    statuses: Array.isArray(data.statuses) ? [...data.statuses] : [],

    history: Array.isArray(data.history) ? data.history : [],
    config,

    createdAt: data.createdAt || null,
    updatedAt: data.updatedAt || null
  };
}

export function getXPRequired(level, config = DEFAULT_CONFIG) {
  const normalized = normalizeConfig(config);

  if (level >= normalized.maxLevel) return 0;

  return normalized.baseXP +
    Math.max(0, level - 1) * normalized.xpPerLevel;
}

export function getRank(level, config = DEFAULT_CONFIG) {
  const normalized = normalizeConfig(config);

  let rank = normalized.ranks[0]?.name || "E";

  for (const entry of normalized.ranks) {
    if (level >= entry.minLevel) {
      rank = entry.name;
    }
  }

  return rank;
}

export function getProgressionStatus(progression) {
  const profile = createProgression(progression);
  const required = getXPRequired(profile.level, profile.config);

  const percentage = required > 0
    ? Math.min(100, (profile.xp / required) * 100)
    : 100;

  return {
    level: profile.level,
    rank: getRank(profile.level, profile.config),
    currentXP: profile.xp,
    requiredXP: required,
    remainingXP: Math.max(0, required - profile.xp),
    percentage: Math.round(percentage),
    maxLevel: profile.level >= profile.config.maxLevel,
    totalXP: profile.totalXP
  };
}

export function addXP(progression, amount, reason = "Experiência recebida") {
  const profile = createProgression(progression);
  const value = Number(amount);

  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("A quantidade de XP precisa ser maior que zero.");
  }

  if (profile.level >= profile.config.maxLevel) {
    return {
      progression: profile,
      levelsGained: 0,
      rankChanged: false
    };
  }

  const oldRank = getRank(profile.level, profile.config);
  const previousLevel = profile.level;

  profile.xp += value;
  profile.totalXP += value;

  profile.history.push({
    id: createId(),
    type: "xp",
    amount: value,
    reason,
    date: new Date().toISOString()
  });

  let levelsGained = 0;

  while (profile.level < profile.config.maxLevel) {
    const required = getXPRequired(profile.level, profile.config);

    if (profile.xp < required) break;

    profile.xp -= required;
    profile.level++;
    levelsGained++;

    profile.history.push({
      id: createId(),
      type: "level_up",
      level: profile.level,
      date: new Date().toISOString()
    });
  }

  if (profile.level >= profile.config.maxLevel) {
    profile.xp = 0;
  }

  profile.rank = getRank(profile.level, profile.config);

  const eventContext = {
    campaignId: profile.campaignId || null,
    characterId: profile.characterId || profile.id || null,
    state: { character: profile, progression: profile },
    event: {
      amount: value,
      reason,
      previousLevel,
      level: profile.level,
      levelsGained,
      rank: profile.rank
    }
  };
  emitAutomationEvent("xp_gained", eventContext);
  if (levelsGained > 0) {
    emitAutomationEvent("level_up", eventContext);
  }

  return {
    progression: profile,
    levelsGained,
    rankChanged: oldRank !== profile.rank
  };
}

export function removeXP(progression, amount, reason = "XP removido") {
  const profile = createProgression(progression);
  const value = Number(amount);

  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("A quantidade precisa ser maior que zero.");
  }

  let remaining = value;

  while (remaining > 0 && profile.level > 1) {
    if (profile.xp >= remaining) {
      profile.xp -= remaining;
      remaining = 0;
    } else {
      remaining -= profile.xp;
      profile.level--;
      profile.xp = getXPRequired(profile.level, profile.config);
    }
  }

  if (remaining > 0) {
    profile.xp = Math.max(0, profile.xp - remaining);
  }

  profile.totalXP = Math.max(0, profile.totalXP - value);
  profile.rank = getRank(profile.level, profile.config);

  profile.history.push({
    id: createId(),
    type: "xp_removed",
    amount: value,
    reason,
    date: new Date().toISOString()
  });

  return profile;
}

export function setLevel(progression, level, reason = "Nível alterado") {
  const profile = createProgression(progression);
  const target = Math.floor(Number(level));

  if (!Number.isFinite(target) ||
      target < 1 ||
      target > profile.config.maxLevel) {
    throw new Error("Nível inválido.");
  }

  const previousLevel = profile.level;

  profile.level = target;
  profile.xp = 0;
  profile.rank = getRank(target, profile.config);

  profile.history.push({
    id: createId(),
    type: "level_changed",
    previousLevel,
    newLevel: target,
    reason,
    date: new Date().toISOString()
  });

  emitAutomationEvent("level_up", {
    campaignId: profile.campaignId || null,
    characterId: profile.characterId || profile.id || null,
    state: { character: profile, progression: profile },
    event: {
      previousLevel,
      level: target,
      levelsGained: Math.max(0, target - previousLevel),
      reason,
      rank: profile.rank,
      manual: true
    }
  });

  return profile;
}

export function addReward(progression, reward) {
  const profile = createProgression(progression);

  if (!reward?.name?.trim()) {
    throw new Error("A recompensa precisa ter um nome.");
  }

  profile.rewards.push({
    id: createId(),
    name: reward.name.trim(),
    description: reward.description || "",
    type: reward.type || "custom",
    date: new Date().toISOString()
  });

  return profile;
}

export function addMilestone(progression, milestone) {
  const profile = createProgression(progression);

  if (!milestone?.name?.trim()) {
    throw new Error("O marco precisa ter um nome.");
  }

  profile.milestones.push({
    id: createId(),
    name: milestone.name.trim(),
    description: milestone.description || "",
    completed: Boolean(milestone.completed),
    date: new Date().toISOString()
  });

  return profile;
}

export function updateAttribute(progression, name, value) {
  const profile = createProgression(progression);

  const attributeName = String(name ?? "").trim();
  if (!attributeName || attributeName.length > 100 ||
      ["__proto__", "prototype", "constructor"].includes(attributeName)) {
    throw new Error("Nome do atributo inválido.");
  }

  profile.attributes[attributeName] = value;

  return profile;
}

export const ProgressionEngine = {
  create: createProgression,
  getXPRequired,
  getRank,
  getStatus: getProgressionStatus,
  addXP,
  removeXP,
  setLevel,
  addReward,
  addMilestone,
  updateAttribute
};

/* =====================================================
   FIRESTORE
===================================================== */

export async function saveProgression(userId, data) {
  if (!userId) throw new Error("Usuário não autenticado.");

  const profile = createProgression(data);

  const payload = {
    ...profile,
    ownerId: userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  delete payload.id;

  const reference = await addDoc(
    collection(db, COLLECTION),
    payload
  );

  return { ...profile, id: reference.id };
}

export async function getProgressions(userId) {
  if (!userId) throw new Error("Usuário não autenticado.");

  const request = query(
    collection(db, COLLECTION),
    where("ownerId", "==", userId)
  );

  const snapshot = await getDocs(request);

  return snapshot.docs.map(item => ({
    id: item.id,
    ...item.data()
  }));
}

export async function updateProgression(userId, progressionId, data) {
  if (!userId || !progressionId) {
    throw new Error("Dados insuficientes para atualizar.");
  }

  const profile = createProgression(data);

  const payload = { ...profile };
  delete payload.id;
  delete payload.createdAt;

  await updateDoc(
    doc(db, COLLECTION, progressionId),
    {
      ...payload,
      updatedAt: serverTimestamp()
    }
  );

  return { ...profile, id: progressionId };
}

export async function deleteProgression(userId, progressionId) {
  if (!userId || !progressionId) {
    throw new Error("Dados insuficientes para excluir.");
  }

  const profiles = await getProgressions(userId);
  const owned = profiles.some(profile => profile.id === progressionId);

  if (!owned) {
    throw new Error("Progressão não encontrada ou sem permissão.");
  }

  await deleteDoc(doc(db, COLLECTION, progressionId));

  return true;
}

/* =====================================================
   INTERFACE
===================================================== */

export function mountProgression({ container, user }) {
  if (!container || !user?.uid) {
    throw new Error("Container e usuário autenticado são necessários.");
  }

  let profiles = [];
  let loading = false;

  container.innerHTML = `
    <section class="nexus-progression">
      <style>
        .nexus-progression {
          color: #e8e8f0;
          font-family: inherit;
        }

        .progress-header {
          display:flex;
          justify-content:space-between;
          align-items:center;
          flex-wrap:wrap;
          gap:12px;
          margin-bottom:22px;
        }

        .progress-header h2 {
          margin:0;
          font-size:23px;
        }

        .progress-button {
          background:#7655dc;
          color:white;
          border:0;
          border-radius:9px;
          padding:11px 16px;
          cursor:pointer;
          font-weight:600;
        }

        .progress-button:hover {
          filter:brightness(1.15);
        }

        .progress-list {
          display:grid;
          grid-template-columns:repeat(auto-fill,minmax(260px,1fr));
          gap:14px;
        }

        .progress-card {
          background:#171722;
          border:1px solid #303044;
          border-radius:13px;
          padding:17px;
        }

        .progress-card h3 {
          margin:0 0 7px;
        }

        .progress-muted {
          color:#9292a8;
          font-size:13px;
        }

        .progress-track {
          height:9px;
          background:#303044;
          border-radius:20px;
          overflow:hidden;
          margin:13px 0 7px;
        }

        .progress-fill {
          height:100%;
          background:linear-gradient(90deg,#7655dc,#b46be8);
          border-radius:20px;
        }

        .progress-actions {
          display:flex;
          flex-wrap:wrap;
          gap:8px;
          margin-top:14px;
        }

        .progress-actions button {
          border:1px solid #44445a;
          background:#252536;
          color:#eee;
          border-radius:7px;
          padding:8px 10px;
          cursor:pointer;
        }

        .progress-form {
          display:grid;
          gap:11px;
          background:#171722;
          border:1px solid #303044;
          border-radius:13px;
          padding:17px;
          margin-bottom:18px;
        }

        .progress-form input,
        .progress-form select {
          width:100%;
          box-sizing:border-box;
          padding:11px;
          border-radius:8px;
          border:1px solid #39394d;
          background:#101019;
          color:#eee;
        }

        .progress-empty {
          padding:30px;
          text-align:center;
          color:#9292a8;
          background:#171722;
          border:1px dashed #39394d;
          border-radius:12px;
        }

        .progress-message {
          margin:10px 0;
          color:#b9a5ff;
          font-size:13px;
        }
      </style>

      <div class="progress-header">
        <div>
          <h2>Progressão</h2>
          <p class="progress-muted">
            Gerencie níveis, experiência e evolução dos personagens.
          </p>
        </div>

        <button class="progress-button" id="createProgression">
          + Nova progressão
        </button>
      </div>

      <div id="progressMessage" class="progress-message"></div>
      <div id="progressFormArea"></div>
      <div id="progressList" class="progress-list"></div>
    </section>
  `;

  const list = container.querySelector("#progressList");
  const formArea = container.querySelector("#progressFormArea");
  const message = container.querySelector("#progressMessage");

  function notify(text) {
    message.textContent = text;
  }

  function render() {
    if (loading) {
      list.innerHTML = `<div class="progress-empty">Carregando...</div>`;
      return;
    }

    if (!profiles.length) {
      list.innerHTML = `
        <div class="progress-empty">
          Nenhuma progressão cadastrada.<br>
          Crie uma para começar a evolução dos personagens.
        </div>
      `;
      return;
    }

    list.innerHTML = profiles.map(profile => {
      const status = getProgressionStatus(profile);

      return `
        <article class="progress-card">
          <h3>${escapeHTML(profile.characterName)}</h3>

          <div class="progress-muted">
            ${escapeHTML(profile.campaignName || "Sem campanha")}
          </div>

          <p>
            Nível <strong>${status.level}</strong>
            · Rank <strong>${escapeHTML(status.rank)}</strong>
          </p>

          <div class="progress-track">
            <div class="progress-fill"
              style="width:${status.percentage}%"></div>
          </div>

          <div class="progress-muted">
            ${status.currentXP} / ${status.requiredXP} XP
          </div>

          <div class="progress-muted">
            XP total: ${status.totalXP}
          </div>

          <div class="progress-actions">
            <button data-action="xp" data-id="${escapeHTML(profile.id)}">
              Adicionar XP
            </button>

            <button data-action="level" data-id="${escapeHTML(profile.id)}">
              Alterar nível
            </button>

            <button data-action="delete" data-id="${escapeHTML(profile.id)}">
              Excluir
            </button>
          </div>
        </article>
      `;
    }).join("");
  }

  function showForm() {
    formArea.innerHTML = `
      <form class="progress-form" id="newProgressionForm">
        <strong>Nova progressão</strong>

        <input name="characterName"
          placeholder="Nome do personagem"
          minlength="2"
          maxlength="70"
          required>

        <input name="campaignName"
          placeholder="Nome da campanha (opcional)"
          maxlength="70">

        <input name="level"
          type="number"
          min="1"
          max="100"
          value="1"
          placeholder="Nível inicial">

        <input name="baseXP"
          type="number"
          min="1"
          value="100"
          placeholder="XP necessário para o primeiro nível">

        <input name="xpPerLevel"
          type="number"
          min="0"
          value="50"
          placeholder="Aumento de XP por nível">

        <div class="progress-actions">
          <button class="progress-button" type="submit">
            Criar progressão
          </button>

          <button type="button" id="cancelProgression">
            Cancelar
          </button>
        </div>
      </form>
    `;

    formArea.querySelector("#cancelProgression")
      .addEventListener("click", () => {
        formArea.innerHTML = "";
      });

    formArea.querySelector("#newProgressionForm")
      .addEventListener("submit", async event => {
        event.preventDefault();

        const form = new FormData(event.currentTarget);

        try {
          const profile = createProgression({
            characterName: String(form.get("characterName")).trim(),
            campaignName: String(form.get("campaignName")).trim(),
            level: Number(form.get("level")),
            config: {
              ...DEFAULT_CONFIG,
              baseXP: Number(form.get("baseXP")),
              xpPerLevel: Number(form.get("xpPerLevel"))
            }
          });

          await saveProgression(user.uid, profile);

          formArea.innerHTML = "";
          notify("Progressão criada com sucesso!");
          await refresh();
        } catch (error) {
          notify(error.message || "Erro ao criar progressão.");
        }
      });
  }

  async function handleAction(action, id) {
    const profile = profiles.find(item => item.id === id);
    if (!profile) return;

    try {
      if (action === "delete") {
        if (!confirm(`Excluir a progressão de ${profile.characterName}?`)) {
          return;
        }

        await deleteProgression(user.uid, id);
        notify("Progressão excluída.");
      }

      if (action === "xp") {
        const amount = Number(prompt("Quantidade de XP para adicionar:"));

        if (!Number.isFinite(amount) || amount <= 0) return;

        const result = addXP(profile, amount);
        await updateProgression(user.uid, id, result.progression);

        notify(
          result.levelsGained > 0
            ? `XP adicionado! ${result.levelsGained} nível(is) conquistado(s).`
            : "XP adicionado com sucesso!"
        );
      }

      if (action === "level") {
        const level = Number(prompt(
          `Novo nível (1 a ${profile.config.maxLevel}):`,
          profile.level
        ));

        if (!Number.isFinite(level)) return;

        const updated = setLevel(profile, level);
        await updateProgression(user.uid, id, updated);

        notify("Nível atualizado com sucesso!");
      }

      await refresh();
    } catch (error) {
      notify(error.message || "Não foi possível realizar a operação.");
    }
  }

  async function refresh() {
    loading = true;
    render();

    try {
      profiles = await getProgressions(user.uid);
    } catch (error) {
      notify(error.message || "Erro ao carregar progressões.");
      profiles = [];
    } finally {
      loading = false;
      render();
    }
  }

  container.querySelector("#createProgression")
    .addEventListener("click", showForm);

  list.addEventListener("click", event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    handleAction(
      button.dataset.action,
      button.dataset.id
    );
  });

  refresh();

  return {
    refresh,

    destroy() {
      container.innerHTML = "";
    }
  };
}
