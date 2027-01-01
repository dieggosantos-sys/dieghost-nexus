
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

import { db } from "../firebase/config.js";
import { rollStandard } from "../dice/dice.js";
import { emitAutomationEvent } from "../automation/automation.js";

const COLLECTION = "combatSessions";
const MAX_PARTICIPANTS = 100;
const MAX_LOG = 200;

const STATUS_TYPES = [
  "veneno",
  "queimadura",
  "congelamento",
  "atordoamento",
  "sangramento",
  "regeneração",
  "proteção",
  "personalizado"
];

function makeId() {
  return crypto.randomUUID();
}

function emitCombatAutomation(trigger, combat, participant = null, event = {}) {
  emitAutomationEvent(trigger, {
    campaignId: combat.campaignId || null,
    combatId: combat.id || null,
    state: {
      combat,
      character: participant || {},
      inventory: participant?.inventory || { items: [] }
    },
    participant: participant || null,
    event: {
      combatId: combat.id || null,
      round: combat.round || 0,
      participantId: participant?.id || null,
      participantName: participant?.name || null,
      ...event
    }
  });
}

function cleanText(value, max = 100) {
  return String(value ?? "").trim().slice(0, max);
}

function validNumber(value, fallback = 0, min = 0, max = 999999) {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.min(max, Math.max(min, number))
    : fallback;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function addLog(combat, message) {
  combat.log ??= [];
  combat.log.unshift({
    id: makeId(),
    message: cleanText(message, 500),
    timestamp: Date.now()
  });

  combat.log = combat.log.slice(0, MAX_LOG);
}

function createParticipant(data = {}) {
  const maxHealth = validNumber(data.maxHealth, 20, 1);
  const maxEnergy = validNumber(data.maxEnergy, 10);

  return {
    id: makeId(),
    name: cleanText(data.name, 70) || "Participante",
    team: ["ally", "enemy", "neutral"].includes(data.team)
      ? data.team
      : "ally",
    isPlayer: Boolean(data.isPlayer),
    initiative: validNumber(data.initiative, 0, -9999, 9999),
    health: validNumber(data.health, maxHealth, 0, maxHealth),
    maxHealth,
    energy: validNumber(data.energy, maxEnergy, 0, maxEnergy),
    maxEnergy,
    defense: validNumber(data.defense, 0),
    active: data.active !== false,
    defeated: false,
    statuses: [],
    notes: cleanText(data.notes, 1000)
  };
}

export function createCombat(data = {}) {
  const name = cleanText(data.name, 100);

  if (name.length < 2) {
    throw new Error("O combate precisa ter um nome.");
  }

  return {
    id: makeId(),
    name,
    campaignId: cleanText(data.campaignId, 150),
    description: cleanText(data.description, 1500),
    status: "preparing",
    round: 0,
    currentTurn: 0,
    participants: [],
    log: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
}

export function addParticipant(combat, data) {
  if (combat.status !== "preparing") {
    throw new Error("Só é possível adicionar participantes antes do combate.");
  }

  if (combat.participants.length >= MAX_PARTICIPANTS) {
    throw new Error("Limite de participantes atingido.");
  }

  const participant = createParticipant(data);
  combat.participants.push(participant);

  addLog(combat, `${participant.name} entrou no combate.`);
  return participant;
}

export function removeParticipant(combat, participantId) {
  if (combat.status !== "preparing") {
    throw new Error("Não é possível remover participantes durante o combate.");
  }

  const index = combat.participants.findIndex(
    item => item.id === participantId
  );

  if (index < 0) throw new Error("Participante não encontrado.");

  const [removed] = combat.participants.splice(index, 1);
  addLog(combat, `${removed.name} foi removido do combate.`);
}

export function rollInitiative(combat, participantId, modifier = 0) {
  const participant = combat.participants.find(
    item => item.id === participantId
  );

  if (!participant) throw new Error("Participante não encontrado.");

  const roll = rollStandard(20);
  participant.initiative = Number(roll.result) + validNumber(
    modifier, 0, -9999, 9999
  );

  addLog(
    combat,
    `${participant.name} obteve iniciativa ${participant.initiative}.`
  );

  return participant.initiative;
}

export function rollAllInitiatives(combat) {
  if (combat.status !== "preparing") {
    throw new Error("A iniciativa deve ser definida antes do combate.");
  }

  combat.participants.forEach(participant => {
    rollInitiative(combat, participant.id);
  });

  combat.participants.sort((a, b) => b.initiative - a.initiative);

  return combat.participants;
}

export function startCombat(combat) {
  if (combat.status !== "preparing") {
    throw new Error("Este combate já foi iniciado.");
  }

  const active = combat.participants.filter(
    item => item.active && !item.defeated
  );

  if (active.length < 2) {
    throw new Error("Adicione pelo menos dois participantes ativos.");
  }

  combat.participants.sort((a, b) => b.initiative - a.initiative);
  combat.status = "active";
  combat.round = 1;
  combat.currentTurn = 0;

  addLog(combat, "O combate começou. Rodada 1.");
  emitCombatAutomation("combat_start", combat, getCurrentParticipant(combat), { round: combat.round });
  return combat;
}

export function getCurrentParticipant(combat) {
  if (combat.status !== "active") return null;

  const active = combat.participants.filter(
    item => item.active && !item.defeated
  );

  if (!active.length) return null;

  return active[combat.currentTurn] || active[0];
}

export function nextTurn(combat) {
  if (combat.status !== "active") {
    throw new Error("Não existe combate ativo.");
  }

  const active = combat.participants.filter(
    item => item.active && !item.defeated
  );

  if (!active.length) {
    combat.status = "finished";
    return null;
  }

  const previousParticipant = getCurrentParticipant(combat);
  if (previousParticipant) {
    emitCombatAutomation("turn_end", combat, previousParticipant, { round: combat.round });
  }

  combat.currentTurn++;

  if (combat.currentTurn >= active.length) {
    combat.currentTurn = 0;
    combat.round++;
    addLog(combat, `Começou a rodada ${combat.round}.`);
    processRoundEffects(combat);
  }

  const current = getCurrentParticipant(combat);

  addLog(combat, `Turno de ${current?.name || "participante"}.`);

  checkCombatEnd(combat);
  if (current && combat.status === "active") {
    emitCombatAutomation("turn_start", combat, current, { round: combat.round });
  }
  return current;
}

export function applyDamage(combat, participantId, amount, options = {}) {
  const participant = findParticipant(combat, participantId);
  const damage = validNumber(amount, 0, 0);

  if (!damage) return 0;

  const defense = options.ignoreDefense
    ? 0
    : participant.defense;

  const finalDamage = Math.max(0, damage - defense);

  participant.health = Math.max(0, participant.health - finalDamage);

  if (participant.health <= 0) {
    participant.defeated = true;
    addLog(combat, `${participant.name} foi derrotado.`);
  } else {
    addLog(
      combat,
      `${participant.name} recebeu ${finalDamage} de dano.`
    );
  }

  checkCombatEnd(combat);
  emitCombatAutomation("damage_received", combat, participant, {
    damage: finalDamage,
    requestedDamage: damage,
    health: participant.health,
    defeated: participant.defeated
  });
  return finalDamage;
}

export function healParticipant(combat, participantId, amount) {
  const participant = findParticipant(combat, participantId);

  if (participant.defeated) {
    throw new Error("Um participante derrotado não pode ser curado.");
  }

  const healing = validNumber(amount, 0, 0);
  const previous = participant.health;

  participant.health = Math.min(
    participant.maxHealth,
    participant.health + healing
  );

  const restored = participant.health - previous;

  addLog(combat, `${participant.name} recuperou ${restored} de vida.`);
  if (restored > 0) {
    emitCombatAutomation("healing_received", combat, participant, {
      healing: restored,
      health: participant.health
    });
  }
  return restored;
}

export function changeEnergy(combat, participantId, amount) {
  const participant = findParticipant(combat, participantId);
  const value = Number(amount);

  if (!Number.isFinite(value)) {
    throw new Error("Quantidade de energia inválida.");
  }

  const previous = participant.energy;

  participant.energy = Math.min(
    participant.maxEnergy,
    Math.max(0, participant.energy + value)
  );

  return participant.energy - previous;
}

export function applyStatus(combat, participantId, statusData) {
  const participant = findParticipant(combat, participantId);

  const type = STATUS_TYPES.includes(statusData.type)
    ? statusData.type
    : "personalizado";

  const duration = validNumber(statusData.duration, 1, 1, 999);

  const status = {
    id: makeId(),
    name: cleanText(statusData.name, 70) || type,
    type,
    description: cleanText(statusData.description, 300),
    duration,
    damagePerRound: validNumber(statusData.damagePerRound, 0),
    healingPerRound: validNumber(statusData.healingPerRound, 0),
    defenseModifier: validNumber(
      statusData.defenseModifier, 0, -9999, 9999
    ),
    expiresAtRound: combat.round + duration
  };

  participant.statuses.push(status);

  addLog(
    combat,
    `${status.name} aplicado em ${participant.name}.`
  );
  emitCombatAutomation("status_applied", combat, participant, { status });

  return status;
}

export function removeStatus(combat, participantId, statusId) {
  const participant = findParticipant(combat, participantId);

  const previous = participant.statuses.length;

  participant.statuses = participant.statuses.filter(
    item => item.id !== statusId
  );

  if (previous === participant.statuses.length) {
    throw new Error("Condição não encontrada.");
  }

  addLog(combat, `Uma condição foi removida de ${participant.name}.`);
  emitCombatAutomation("status_removed", combat, participant, { statusId });
}

export function performAction(combat, data) {
  if (combat.status !== "active") {
    throw new Error("Não existe combate ativo.");
  }

  const actor = findParticipant(combat, data.actorId);
  const target = data.targetId
    ? findParticipant(combat, data.targetId)
    : null;

  if (actor.defeated || !actor.active) {
    throw new Error("Este participante não pode agir.");
  }

  const action = cleanText(data.name, 70) || "Ação personalizada";
  const cost = validNumber(data.energyCost, 0);

  if (actor.energy < cost) {
    throw new Error("Energia insuficiente.");
  }

  actor.energy -= cost;

  let outcome = {
    action,
    actor: actor.name,
    target: target?.name || null
  };

  if (data.type === "attack") {
    if (!target) throw new Error("Escolha um alvo.");

    const damage = applyDamage(
      combat,
      target.id,
      validNumber(data.damage, 0),
      { ignoreDefense: Boolean(data.ignoreDefense) }
    );

    outcome.damage = damage;
  } else if (data.type === "heal") {
    if (!target) throw new Error("Escolha um alvo.");

    outcome.healing = healParticipant(
      combat,
      target.id,
      validNumber(data.healing, 0)
    );
  } else if (data.type === "custom") {
    if (target && data.status) {
      outcome.status = applyStatus(combat, target.id, data.status);
    }
  } else {
    throw new Error("Tipo de ação desconhecido.");
  }

  addLog(
    combat,
    `${actor.name} realizou ${action}${target ? ` em ${target.name}` : ""}.`
  );

  return outcome;
}

function findParticipant(combat, participantId) {
  const participant = combat.participants.find(
    item => item.id === participantId
  );

  if (!participant) {
    throw new Error("Participante não encontrado.");
  }

  return participant;
}

function processRoundEffects(combat) {
  combat.participants.forEach(participant => {
    if (participant.defeated || !participant.active) return;

    participant.statuses = participant.statuses.filter(status => {
      if (status.damagePerRound > 0) {
        applyDamage(
          combat,
          participant.id,
          status.damagePerRound,
          { ignoreDefense: true }
        );
      }

      if (status.healingPerRound > 0 && !participant.defeated) {
        healParticipant(
          combat,
          participant.id,
          status.healingPerRound
        );
      }

      return combat.round < status.expiresAtRound;
    });
  });
}

export function checkCombatEnd(combat) {
  if (combat.status !== "active") return false;

  const teams = ["ally", "enemy"].map(team =>
    combat.participants.some(
      item => item.team === team && item.active && !item.defeated
    )
  );

  if (!teams[0] || !teams[1]) {
    combat.status = "finished";
    addLog(combat, "O combate foi encerrado.");
    emitCombatAutomation("combat_end", combat, null, { reason: "allies_or_enemies_defeated" });
    return true;
  }

  return false;
}

export function finishCombat(combat) {
  if (combat.status === "finished") return combat;

  combat.status = "finished";
  addLog(combat, "Combate finalizado manualmente.");
  emitCombatAutomation("combat_end", combat, null, { reason: "manual" });

  return combat;
}

export function getCombatSummary(combat) {
  return {
    name: combat.name,
    status: combat.status,
    round: combat.round,
    totalParticipants: combat.participants.length,
    activeParticipants: combat.participants.filter(
      item => item.active && !item.defeated
    ).length,
    defeatedParticipants: combat.participants.filter(
      item => item.defeated
    ).length,
    currentParticipant: getCurrentParticipant(combat)?.name || null
  };
}

export const CombatEngine = {
  createCombat,
  addParticipant,
  removeParticipant,
  rollInitiative,
  rollAllInitiatives,
  startCombat,
  getCurrentParticipant,
  nextTurn,
  applyDamage,
  healParticipant,
  changeEnergy,
  applyStatus,
  removeStatus,
  performAction,
  checkCombatEnd,
  finishCombat,
  getCombatSummary
};

// Persistência de combates no Firestore.

export async function saveCombat(userId, combat) {
  if (!userId) throw new Error("Usuário não autenticado.");

  const data = clone(combat);

  delete data.id;
  delete data.createdAt;
  delete data.updatedAt;

  const reference = await addDoc(
    collection(db, COLLECTION),
    {
      ...data,
      ownerId: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }
  );

  return reference.id;
}

export async function updateCombat(userId, combatId, combat) {
  if (!userId || !combatId) {
    throw new Error("Dados de atualização inválidos.");
  }

  const data = clone(combat);

  delete data.id;
  delete data.ownerId;
  delete data.createdAt;
  delete data.updatedAt;

  await updateDoc(doc(db, COLLECTION, combatId), {
    ...data,
    updatedAt: serverTimestamp()
  });
}

export async function getCombats(userId) {
  if (!userId) throw new Error("Usuário não autenticado.");

  const reference = query(
    collection(db, COLLECTION),
    where("ownerId", "==", userId)
  );

  const snapshot = await getDocs(reference);

  return snapshot.docs.map(item => ({
    id: item.id,
    ...item.data()
  }));
}

export async function getCombat(userId, combatId) {
  if (!userId || !combatId) {
    throw new Error("Dados de consulta inválidos.");
  }

  const snapshot = await getDoc(doc(db, COLLECTION, combatId));

  if (!snapshot.exists()) return null;

  const data = snapshot.data();

  if (data.ownerId !== userId) {
    throw new Error("Você não tem permissão para acessar este combate.");
  }

  return {
    id: snapshot.id,
    ...data
  };
}

export async function deleteCombat(userId, combatId) {
  if (!userId || !combatId) {
    throw new Error("Dados de exclusão inválidos.");
  }

  const reference = doc(db, COLLECTION, combatId);
  const snapshot = await getDoc(reference);

  if (!snapshot.exists()) return;

  if (snapshot.data().ownerId !== userId) {
    throw new Error("Você não tem permissão para excluir este combate.");
  }

  await deleteDoc(reference);
}

// Interface inicial do módulo.

export function mountCombat({ container, user }) {
  if (!container) throw new Error("Container não informado.");

  if (!user?.uid) {
    container.textContent = "Faça login para acessar os combates.";
    return { destroy() {} };
  }

  let sessions = [];
  let destroyed = false;

  const style = document.createElement("style");
  style.textContent = `
    .dn-combat { color:#e8eaf2; font-family:inherit; }
    .dn-combat * { box-sizing:border-box; }
    .dn-combat-panel {
      background:#171a27;
      border:1px solid #30354a;
      border-radius:12px;
      padding:16px;
      margin:14px 0;
    }
    .dn-combat input,.dn-combat textarea {
      display:block;
      width:100%;
      padding:10px;
      margin:8px 0;
      background:#10131e;
      border:1px solid #363c52;
      color:white;
      border-radius:8px;
    }
    .dn-combat button {
      background:#5947ba;
      color:white;
      border:0;
      border-radius:8px;
      padding:10px 13px;
      margin:4px;
      cursor:pointer;
    }
    .dn-combat button.danger { background:#823744; }
    .dn-combat-card {
      background:#171a27;
      border:1px solid #30354a;
      border-radius:10px;
      padding:13px;
      margin:10px 0;
    }
    .dn-combat-muted { color:#a5adbf; font-size:13px; }
    .dn-combat-message { color:#b8e9c5; margin:10px 0; }
  `;

  const root = document.createElement("section");
  root.className = "dn-combat";

  container.replaceChildren(style, root);

  root.innerHTML = `
    <h2>Central de Combate</h2>
    <p class="dn-combat-muted">
      Gerencie encontros, participantes, turnos e resultados.
    </p>

    <div class="dn-combat-panel">
      <h3>Novo combate</h3>
      <form id="dnCombatCreate">
        <input id="dnCombatName" required maxlength="100"
          placeholder="Nome do combate">
        <textarea id="dnCombatDescription" maxlength="1500"
          placeholder="Descrição do encontro"></textarea>
        <button type="submit">Criar combate</button>
      </form>
    </div>

    <div id="dnCombatMessage" class="dn-combat-message"
      role="status" aria-live="polite"></div>

    <div id="dnCombatList"></div>
  `;

  const $ = selector => root.querySelector(selector);
  const list = $("#dnCombatList");
  const message = $("#dnCombatMessage");

  function showMessage(value, error = false) {
    message.textContent = value;
    message.style.color = error ? "#ff8995" : "#b8e9c5";
  }

  function render() {
    list.innerHTML = sessions.length
      ? sessions.map(combat => `
          <article class="dn-combat-card">
            <h3>${cleanText(combat.name, 100)}</h3>
            <p class="dn-combat-muted">
              Estado: ${cleanText(combat.status)}
              · Rodada: ${Number(combat.round) || 0}
              · Participantes: ${combat.participants?.length || 0}
            </p>
            <button data-open="${combat.id}">Abrir combate</button>
            <button class="danger" data-delete="${combat.id}">
              Excluir
            </button>
          </article>
        `).join("")
      : "<p>Nenhum combate cadastrado.</p>";
  }

  async function refresh() {
    try {
      sessions = await getCombats(user.uid);
      if (!destroyed) render();
    } catch (error) {
      console.error(error);
      list.textContent = "Não foi possível carregar os combates.";
    }
  }

  async function handleCreate(event) {
    event.preventDefault();

    try {
      const combat = createCombat({
        name: $("#dnCombatName").value,
        description: $("#dnCombatDescription").value
      });

      await saveCombat(user.uid, combat);

      $("#dnCombatCreate").reset();
      showMessage("Combate criado com sucesso!");
      await refresh();
    } catch (error) {
      showMessage(error.message, true);
    }
  }

  async function handleListClick(event) {
    const openButton = event.target.closest("[data-open]");
    const deleteButton = event.target.closest("[data-delete]");

    if (openButton) {
      try {
        const combat = await getCombat(user.uid, openButton.dataset.open);
        if (!combat) return;

        showMessage(
          `${combat.name}: ${combat.participants.length} participantes. ` +
          "A sessão foi carregada com sucesso."
        );
      } catch (error) {
        showMessage(error.message, true);
      }
    }

    if (deleteButton) {
      const id = deleteButton.dataset.delete;
      const combat = sessions.find(item => item.id === id);

      if (!combat || !confirm(`Excluir o combate "${combat.name}"?`)) {
        return;
      }

      try {
        await deleteCombat(user.uid, id);
        showMessage("Combate excluído.");
        await refresh();
      } catch (error) {
        showMessage(error.message, true);
      }
    }
  }

  $("#dnCombatCreate").addEventListener("submit", handleCreate);
  list.addEventListener("click", handleListClick);

  refresh();

  return {
    refresh,

    destroy() {
      destroyed = true;
      $("#dnCombatCreate").removeEventListener("submit", handleCreate);
      list.removeEventListener("click", handleListClick);
      container.replaceChildren();
    }
  };
}
