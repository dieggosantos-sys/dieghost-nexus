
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
import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";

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
    level: Math.max(1, Math.floor(validNumber(data.level, 1, 1, 999))),
    xp: validNumber(data.xp, 0),
    totalXP: validNumber(data.totalXP, 0),
    rank: cleanText(data.rank, 40),
    attributes: data.attributes && typeof data.attributes === "object"
      ? clone(data.attributes) : {},
    inventory: data.inventory && typeof data.inventory === "object"
      ? clone(data.inventory) : { items: [] },
    characterId: cleanText(data.characterId, 128),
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
    visibility: cleanText(data.campaignId, 150) ? "gm" : "private",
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

  emitCombatAutomation("damage_received", combat, participant, {
    damage: finalDamage,
    requestedDamage: damage,
    health: participant.health,
    defeated: participant.defeated
  });
  checkCombatEnd(combat);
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
      createdBy: userId,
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
  if (!(container instanceof HTMLElement)) throw new Error("Container não informado.");
  if (!user?.uid) {
    container.textContent = "Faça login para acessar os combates.";
    return { destroy() {} };
  }

  let sessions = [];
  let campaigns = [];
  let selectedCombat = null;
  let destroyed = false;
  let busy = false;
  let requestNumber = 0;

  const style = document.createElement("style");
  style.textContent = `
    .dn-combat{display:grid;gap:15px;color:#e8eaf2}
    .dn-combat *{box-sizing:border-box}
    .dn-combat h2,.dn-combat h3{margin:0 0 7px}
    .dn-combat p{margin:5px 0}
    .dn-combat-panel,.dn-combat-card{background:#171a27;border:1px solid #30354a;border-radius:12px;padding:15px}
    .dn-combat-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .dn-combat-field{display:grid;gap:6px;min-width:0}
    .dn-combat-field.full{grid-column:1/-1}
    .dn-combat-field label{color:#c9c4dd;font-size:11px;font-weight:700}
    .dn-combat input,.dn-combat textarea,.dn-combat select{width:100%;min-width:0;padding:10px;border:1px solid #363c52;border-radius:8px;background:#10131e;color:#fff;font:inherit;font-size:12px}
    .dn-combat textarea{min-height:70px;resize:vertical}
    .dn-combat button{padding:9px 12px;border:1px solid #ffffff20;border-radius:8px;background:#5947ba;color:#fff;font:inherit;font-size:11px;cursor:pointer}
    .dn-combat button.secondary{background:#282a3b}
    .dn-combat button.danger{background:#823744}
    .dn-combat button:disabled{opacity:.45;cursor:not-allowed}
    .dn-combat-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}
    .dn-combat-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .dn-combat-muted{color:#a5adbf;font-size:12px;line-height:1.55}
    .dn-combat-message{min-height:18px;color:#b8e9c5;font-size:12px}
    .dn-combat-message.error{color:#ff8995}
    .dn-combat-participant{padding:12px;border:1px solid #ffffff17;border-radius:10px;background:#202033}
    .dn-combat-participant.current{border-color:#9a82ff;background:#2b2740}
    .dn-combat-meter{height:7px;border-radius:20px;background:#ffffff16;overflow:hidden;margin:7px 0}
    .dn-combat-meter span{display:block;height:100%;background:linear-gradient(90deg,#6d9fff,#a279ff)}
    .dn-combat-badge{display:inline-block;padding:3px 7px;border-radius:20px;background:#ffffff12;color:#d5caff;font-size:9px;font-weight:800;margin:2px}
    .dn-combat-log{display:grid;gap:6px;max-height:250px;overflow:auto}
    .dn-combat-log p{padding:7px 9px;border-radius:7px;background:#10131e;color:#aeb6c8;font-size:11px}
    @media(max-width:680px){.dn-combat-grid,.dn-combat-list{grid-template-columns:1fr}.dn-combat-field.full{grid-column:auto}}
  `;

  const root = document.createElement("section");
  root.className = "dn-combat";
  container.replaceChildren(style, root);

  root.innerHTML = `
    <header>
      <h2>Central de Combate</h2>
      <p class="dn-combat-muted">Prepare encontros, controle iniciativa, turnos, ações, recursos e condições. Cada alteração é salva na sessão.</p>
    </header>
    <div id="dnCombatMessage" class="dn-combat-message" role="status" aria-live="polite"></div>
    <section class="dn-combat-panel">
      <h3>Novo combate</h3>
      <form id="dnCombatCreate" class="dn-combat-grid">
        <div class="dn-combat-field"><label>Nome</label><input id="dnCombatName" required maxlength="100" placeholder="Nome do encontro"></div>
        <div class="dn-combat-field"><label>Campanha (opcional)</label><select id="dnCombatCampaign"><option value="">Combate independente</option></select></div>
        <div class="dn-combat-field full"><label>Descrição</label><textarea id="dnCombatDescription" maxlength="1500" placeholder="Descrição do encontro"></textarea></div>
        <div class="dn-combat-field full"><button type="submit">Criar combate</button></div>
      </form>
    </section>
    <section class="dn-combat-panel">
      <div class="dn-combat-actions" style="justify-content:space-between;align-items:center;margin-top:0">
        <h3>Seus combates</h3>
        <button type="button" class="secondary" data-act="refresh">Atualizar</button>
      </div>
      <div id="dnCombatList" class="dn-combat-list"></div>
    </section>
    <div id="dnCombatWorkspace"></div>
  `;

  const $ = selector => root.querySelector(selector);
  const list = $("#dnCombatList");
  const workspace = $("#dnCombatWorkspace");
  const message = $("#dnCombatMessage");

  function showMessage(value, error = false) {
    message.textContent = value;
    message.classList.toggle("error", error);
  }

  function renderCampaigns() {
    const select = $("#dnCombatCampaign");
    const current = select.value;
    select.innerHTML = '<option value="">Combate independente</option>' +
      campaigns.map(campaign =>
        '<option value="' + escapeHTML(campaign.id) + '">' +
        escapeHTML(campaign.name || "Campanha") + "</option>"
      ).join("");
    if (campaigns.some(campaign => campaign.id === current)) select.value = current;
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
    }[character]));
  }

  function renderList() {
    if (!sessions.length) {
      list.innerHTML = '<div class="dn-combat-muted">Nenhum combate cadastrado.</div>';
      return;
    }
    list.innerHTML = sessions.map(combat => `
      <article class="dn-combat-card">
        <h3>${escapeHTML(combat.name)}</h3>
        <p class="dn-combat-muted">${escapeHTML(combat.status)} · Rodada ${Number(combat.round)||0} · ${combat.participants?.length||0} participante(s)</p>
        <div class="dn-combat-actions">
          <button type="button" data-open="${escapeHTML(combat.id)}">${selectedCombat?.id===combat.id?"Selecionado":"Abrir"}</button>
          <button type="button" class="danger" data-delete="${escapeHTML(combat.id)}">Excluir</button>
        </div>
      </article>
    `).join("");
  }

  function renderParticipant(participant) {
    const current = selectedCombat.status === "active"
      && getCurrentParticipant(selectedCombat)?.id === participant.id;
    const healthPercent = participant.maxHealth > 0
      ? Math.max(0,Math.min(100,participant.health/participant.maxHealth*100))
      : 0;
    const energyPercent = participant.maxEnergy > 0
      ? Math.max(0,Math.min(100,participant.energy/participant.maxEnergy*100))
      : 0;
    return `
      <article class="dn-combat-participant ${current?"current":""}">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
          <strong>${escapeHTML(participant.name)}</strong>
          <span class="dn-combat-badge">${escapeHTML(participant.team)}</span>
        </div>
        <p class="dn-combat-muted">Iniciativa ${Number(participant.initiative)||0} · Defesa ${Number(participant.defense)||0} · Nível ${Number(participant.level)||1}</p>
        <p class="dn-combat-muted">Vida: ${Number(participant.health)||0}/${Number(participant.maxHealth)||0}</p>
        <div class="dn-combat-meter"><span style="width:${healthPercent}%"></span></div>
        <p class="dn-combat-muted">Energia: ${Number(participant.energy)||0}/${Number(participant.maxEnergy)||0}</p>
        <div class="dn-combat-meter"><span style="width:${energyPercent}%"></span></div>
        <div>${(participant.statuses||[]).map(status=>'<span class="dn-combat-badge">'+escapeHTML(status.name)+' ('+Number(status.duration||0)+')</span>').join("")||'<span class="dn-combat-muted">Sem condições</span>'}</div>
        <div class="dn-combat-actions">
          ${selectedCombat.status==="preparing"?'<button type="button" class="secondary" data-roll="'+escapeHTML(participant.id)+'">Rolar iniciativa</button><button type="button" class="danger" data-remove="'+escapeHTML(participant.id)+'">Remover</button>':""}
          ${selectedCombat.status==="active"&&!participant.defeated?'<button type="button" class="secondary" data-energy="'+escapeHTML(participant.id)+'">Ajustar energia</button>':""}
          ${participant.statuses?.map(status=>'<button type="button" class="secondary" data-remove-status="'+escapeHTML(participant.id)+'" data-status="'+escapeHTML(status.id)+'">Remover '+escapeHTML(status.name)+'</button>').join("")||""}
        </div>
      </article>
    `;
  }

  function renderWorkspace() {
    if (!selectedCombat) {
      workspace.innerHTML = "";
      renderList();
      return;
    }
    const combat = selectedCombat;
    const current = getCurrentParticipant(combat);
    workspace.innerHTML = `
      <section class="dn-combat-panel">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
          <div><h3>${escapeHTML(combat.name)}</h3><p class="dn-combat-muted">${escapeHTML(combat.description||"Sem descrição")} · Estado: ${escapeHTML(combat.status)} · Rodada: ${Number(combat.round)||0}</p></div>
          <button type="button" class="secondary" data-act="close">Fechar</button>
        </div>
        ${combat.status==="preparing"?`
          <form id="dnCombatParticipantForm" class="dn-combat-grid">
            <div class="dn-combat-field"><label>Nome do participante</label><input name="name" required maxlength="70"></div>
            <div class="dn-combat-field"><label>Equipe</label><select name="team"><option value="ally">Aliado</option><option value="enemy">Inimigo</option><option value="neutral">Neutro</option></select></div>
            <div class="dn-combat-field"><label>Vida máxima</label><input name="maxHealth" type="number" min="1" value="20"></div>
            <div class="dn-combat-field"><label>Energia máxima</label><input name="maxEnergy" type="number" min="0" value="10"></div>
            <div class="dn-combat-field"><label>Defesa</label><input name="defense" type="number" min="0" value="0"></div>
            <div class="dn-combat-field"><label>Modificador de iniciativa</label><input name="initiative" type="number" value="0"></div>
            <div class="dn-combat-field full"><label>Observações</label><input name="notes" maxlength="1000"></div>
            <div class="dn-combat-field full"><button type="submit">Adicionar participante</button></div>
          </form>
          <div class="dn-combat-actions">
            <button type="button" data-act="roll-all">Rolar todas as iniciativas</button>
            <button type="button" data-act="start" ${combat.participants.filter(item=>item.active&&!item.defeated).length<2?"disabled":""}>Iniciar combate</button>
          </div>
        `: ""}
        ${combat.status==="active"?`
          <div class="dn-combat-actions">
            <span class="dn-combat-badge">Turno: ${escapeHTML(current?.name||"—")}</span>
            <button type="button" data-act="next">Próximo turno</button>
            <button type="button" class="danger" data-act="finish">Finalizar combate</button>
          </div>
          <form id="dnCombatActionForm" class="dn-combat-grid">
            <div class="dn-combat-field"><label>Ator</label><select name="actorId">${combat.participants.filter(item=>item.active&&!item.defeated).map(item=>'<option value="'+escapeHTML(item.id)+'" '+(item.id===current?.id?"selected":"")+'>'+escapeHTML(item.name)+'</option>').join("")}</select></div>
            <div class="dn-combat-field"><label>Alvo</label><select name="targetId">${combat.participants.filter(item=>item.active&&!item.defeated).map(item=>'<option value="'+escapeHTML(item.id)+'">'+escapeHTML(item.name)+'</option>').join("")}</select></div>
            <div class="dn-combat-field"><label>Ação</label><input name="name" maxlength="70" value="Ataque"></div>
            <div class="dn-combat-field"><label>Tipo</label><select name="type"><option value="attack">Ataque</option><option value="heal">Cura</option><option value="custom">Personalizada</option></select></div>
            <div class="dn-combat-field"><label>Dano</label><input name="damage" type="number" min="0" value="5"></div>
            <div class="dn-combat-field"><label>Cura</label><input name="healing" type="number" min="0" value="5"></div>
            <div class="dn-combat-field"><label>Custo de energia</label><input name="energyCost" type="number" min="0" value="0"></div>
            <div class="dn-combat-field"><label>Ignorar defesa</label><select name="ignoreDefense"><option value="false">Não</option><option value="true">Sim</option></select></div>
            <div class="dn-combat-field full"><button type="submit">Executar ação</button></div>
          </form>
          <form id="dnCombatStatusForm" class="dn-combat-grid">
            <div class="dn-combat-field"><label>Participante</label><select name="participantId">${combat.participants.map(item=>'<option value="'+escapeHTML(item.id)+'">'+escapeHTML(item.name)+'</option>').join("")}</select></div>
            <div class="dn-combat-field"><label>Condição</label><input name="name" required maxlength="70" placeholder="Envenenado"></div>
            <div class="dn-combat-field"><label>Tipo</label><select name="type">${STATUS_TYPES.map(type=>'<option value="'+escapeHTML(type)+'">'+escapeHTML(type)+'</option>').join("")}</select></div>
            <div class="dn-combat-field"><label>Duração em rodadas</label><input name="duration" type="number" min="1" value="2"></div>
            <div class="dn-combat-field"><label>Dano por rodada</label><input name="damagePerRound" type="number" min="0" value="0"></div>
            <div class="dn-combat-field"><label>Cura por rodada</label><input name="healingPerRound" type="number" min="0" value="0"></div>
            <div class="dn-combat-field"><label>Modificador de defesa</label><input name="defenseModifier" type="number" value="0"></div>
            <div class="dn-combat-field"><button type="submit">Aplicar condição</button></div>
          </form>
        `: ""}
        ${combat.status==="finished"?'<div class="dn-combat-badge">Combate encerrado</div>':""}
        <h3 style="margin-top:15px">Participantes</h3>
        <div class="dn-combat-list">${combat.participants.map(renderParticipant).join("")||'<p class="dn-combat-muted">Adicione participantes para começar.</p>'}</div>
        <h3 style="margin-top:15px">Registro</h3>
        <div class="dn-combat-log">${(combat.log||[]).slice(0,50).map(item=>'<p>'+escapeHTML(item.message)+' · '+new Date(item.timestamp||Date.now()).toLocaleTimeString("pt-BR")+'</p>').join("")||'<p>Nenhuma ação registrada.</p>'}</div>
      </section>
    `;
  }

  function render() {
    renderList();
    renderWorkspace();
  }

  async function refresh() {
    if (destroyed) return [];
    const request = ++requestNumber;
    try {
      sessions = await getCombats(user.uid);
      if (destroyed || request !== requestNumber) return sessions;
      if (selectedCombat) {
        selectedCombat = sessions.find(item=>item.id===selectedCombat.id) || null;
      }
      render();
      return sessions;
    } catch (error) {
      console.error(error);
      if (!destroyed) showMessage("Não foi possível carregar os combates.",true);
      return sessions;
    }
  }

  async function saveSelected(successMessage) {
    if (!selectedCombat) return;
    selectedCombat.updatedAt = Date.now();
    try {
      await updateCombat(user.uid, selectedCombat.id, selectedCombat);
      sessions = sessions.map(item=>item.id===selectedCombat.id?clone(selectedCombat):item);
      render();
      if (successMessage) showMessage(successMessage);
    } catch (error) {
      showMessage("A alteração não pôde ser salva: "+error.message,true);
      throw error;
    }
  }

  async function mutateSelected(operation, successMessage) {
    if (!selectedCombat || busy) return;
    const snapshot = clone(selectedCombat);
    busy = true;
    try {
      operation(selectedCombat);
      await saveSelected(successMessage);
    } catch (error) {
      selectedCombat = snapshot;
      render();
      showMessage(error.message || "Não foi possível alterar o combate.",true);
    } finally {
      busy = false;
    }
  }

  async function handleCreate(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    try {
      const combat = createCombat({
        name: $("#dnCombatName").value,
        description: $("#dnCombatDescription").value,
        campaignId: $("#dnCombatCampaign").value
      });
      combat.id = await saveCombat(user.uid, combat);
      sessions.unshift(combat);
      selectedCombat = combat;
      $("#dnCombatCreate").reset();
      renderCampaigns();
      render();
      showMessage("Combate criado. Adicione pelo menos dois participantes para iniciar.");
    } catch (error) {
      showMessage(error.message || "Não foi possível criar o combate.",true);
    } finally {
      busy = false;
    }
  }

  async function handleListClick(event) {
    const openButton = event.target.closest("[data-open]");
    const deleteButton = event.target.closest("[data-delete]");
    const actionButton = event.target.closest("button[data-act]");

    if (openButton) {
      try {
        selectedCombat = await getCombat(user.uid, openButton.dataset.open);
        if (selectedCombat) {
          render();
          showMessage("Sessão de combate carregada.");
        }
      } catch (error) {
        showMessage(error.message,true);
      }
      return;
    }

    if (deleteButton) {
      const id = deleteButton.dataset.delete;
      const combat = sessions.find(item => item.id === id);
      if (!combat || !globalThis.confirm(`Excluir o combate "${combat.name}"?`)) return;
      try {
        await deleteCombat(user.uid,id);
        if (selectedCombat?.id===id) selectedCombat=null;
        showMessage("Combate excluído.");
        await refresh();
      } catch (error) {
        showMessage(error.message,true);
      }
      return;
    }

    if (actionButton) {
      const action=actionButton.dataset.act;
      if (action==="refresh") refresh();
      else if (action==="close") { selectedCombat=null; render(); }
      else if (action==="roll-all") mutateSelected(rollAllInitiatives,"Iniciativas definidas.");
      else if (action==="start") mutateSelected(startCombat,"Combate iniciado.");
      else if (action==="next") mutateSelected(nextTurn,"Próximo turno iniciado.");
      else if (action==="finish") mutateSelected(finishCombat,"Combate finalizado.");
    }
  }

  async function handleWorkspaceSubmit(event) {
    const form=event.target;
    if (!form?.id) return;
    event.preventDefault();
    const data=new FormData(form);
    if (form.id==="dnCombatParticipantForm") {
      await mutateSelected(combat=>{
        addParticipant(combat,{
          name:data.get("name"),team:data.get("team"),
          maxHealth:Number(data.get("maxHealth")),maxEnergy:Number(data.get("maxEnergy")),
          defense:Number(data.get("defense")),initiative:Number(data.get("initiative")),
          notes:data.get("notes")
        });
      },"Participante adicionado.");
    } else if (form.id==="dnCombatActionForm") {
      await mutateSelected(combat=>{
        performAction(combat,{
          actorId:data.get("actorId"),targetId:data.get("targetId"),
          name:data.get("name"),type:data.get("type"),
          damage:Number(data.get("damage")),healing:Number(data.get("healing")),
          energyCost:Number(data.get("energyCost")),
          ignoreDefense:data.get("ignoreDefense")==="true"
        });
      },"Ação executada.");
    } else if (form.id==="dnCombatStatusForm") {
      await mutateSelected(combat=>{
        applyStatus(combat,data.get("participantId"),{
          name:data.get("name"),type:data.get("type"),
          duration:Number(data.get("duration")),
          damagePerRound:Number(data.get("damagePerRound")),
          healingPerRound:Number(data.get("healingPerRound")),
          defenseModifier:Number(data.get("defenseModifier"))
        });
      },"Condição aplicada.");
    }
  }

  async function handleWorkspaceClick(event) {
    const button=event.target.closest("button");
    if(!button)return;
    const {roll,remove,energy,removeStatus, status, act}=button.dataset;

    if(act==="close"){
      selectedCombat=null;
      render();
      return;
    }
    if(!selectedCombat)return;
    if(act==="roll-all") await mutateSelected(rollAllInitiatives,"Iniciativas definidas.");
    else if(act==="start") await mutateSelected(startCombat,"Combate iniciado.");
    else if(act==="next") await mutateSelected(nextTurn,"Próximo turno iniciado.");
    else if(act==="finish") await mutateSelected(finishCombat,"Combate finalizado.");
    else if(roll) await mutateSelected(combat=>rollInitiative(combat,roll),"Iniciativa definida.");
    else if(remove){
      await mutateSelected(combat=>removeParticipant(combat,remove),"Participante removido.");
    }else if(energy){
      const amount=Number(globalThis.prompt("Variação de energia (use negativo para gastar):","-1"));
      if(Number.isFinite(amount))await mutateSelected(combat=>changeEnergy(combat,energy,amount),"Energia atualizada.");
    }else if(removeStatus&&status){
      await mutateSelected(combat=>removeStatus(combat,removeStatus,status),"Condição removida.");
    }
  }

  async function initialize() {
    try {
      campaigns = await listCampaignsForUser(user.uid);
      if (destroyed) return;
      renderCampaigns();
    } catch (error) {
      console.warn("Não foi possível carregar as campanhas para associar ao combate.",error);
    }
  }

  $("#dnCombatCreate").addEventListener("submit",handleCreate);
  list.addEventListener("click",handleListClick);
  workspace.addEventListener("submit",handleWorkspaceSubmit);
  workspace.addEventListener("click",handleWorkspaceClick);
  void initialize();
  refresh();

  return {
    refresh,
    destroy() {
      destroyed = true;
      requestNumber++;
      $("#dnCombatCreate")?.removeEventListener("submit",handleCreate);
      list.removeEventListener("click",handleListClick);
      workspace.removeEventListener("submit",handleWorkspaceSubmit);
      workspace.removeEventListener("click",handleWorkspaceClick);
      container.replaceChildren();
    }
  };
}
