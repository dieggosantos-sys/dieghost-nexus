import {
  createQuest,
  getQuestProgress,
  getVisibleObjectives,
  validateQuest
} from "./quest-engine.js";
import { listCampaignsForUser, ensureOwnerMembership } from "../campaigns/campaign-firestore.js";
import { app, db, firebaseConfigReady, CLOUD_FUNCTIONS_ENABLED } from "../firebase/config.js";
import { emitAutomationEvent } from "../automation/automation.js";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  getFunctions,
  httpsCallable
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";

const functions = CLOUD_FUNCTIONS_ENABLED ? getFunctions(app, "us-central1") : null;
const startQuestCallable = functions ? httpsCallable(functions, "startCampaignQuest") : null;
const updateObjectiveCallable = functions ? httpsCallable(functions, "updateQuestObjectiveProgress") : null;
const claimRewardsCallable = functions ? httpsCallable(functions, "claimQuestRewards") : null;
const updateQuestDefinitionCallable = functions ? httpsCallable(functions, "updateCampaignQuestDefinition") : null;

const STATUS_LABELS = {
  available: "Disponível",
  active: "Em andamento",
  completed: "Concluída",
  failed: "Falhou",
  abandoned: "Abandonada",
  archived: "Arquivada",
  locked: "Bloqueada"
};

const OBJECTIVE_EXAMPLE = [
  {
    id: "find-clue",
    title: "Encontrar uma pista",
    type: "checkbox",
    target: 1,
    dependencies: [],
    required: true,
    hidden: false
  },
  {
    id: "search-archive",
    title: "Investigar o arquivo",
    type: "counter",
    target: 3,
    dependencies: ["find-clue"],
    required: true,
    hidden: false
  }
];

const REWARD_EXAMPLE = [
  { type: "xp", amount: 200, name: "Experiência", description: "Recompensa pela missão." },
  { type: "currency", amount: 50, name: "Moedas", description: "Pagamento do contratante." }
];

const CSS = `
.dn-quests{display:grid;gap:15px;color:#f5f3ff}
.dn-quests *{box-sizing:border-box}
.dn-q-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.dn-q-head h2{margin:0 0 6px;font-size:21px}
.dn-q-muted{color:#a5a2bb;font-size:12px;line-height:1.6}
.dn-q-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-q-toolbar{display:flex;align-items:end;gap:10px;flex-wrap:wrap}
.dn-q-toolbar label{display:grid;gap:6px;flex:1;min-width:180px}
.dn-q-toolbar label span,.dn-q-field label{font-size:10px;font-weight:800;color:#c9c4dd}
.dn-quests input,.dn-quests textarea,.dn-quests select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-quests textarea{min-height:85px;resize:vertical;line-height:1.5}
.dn-q-button{padding:10px 13px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:11px;font-weight:800;cursor:pointer}
.dn-q-button.primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4)}
.dn-q-button.danger{color:#ff9caa;border-color:#ff9caa55}
.dn-q-button:disabled{opacity:.45;cursor:not-allowed}
.dn-q-message{font-size:12px;line-height:1.6}
.dn-q-message.error{color:#ff9caa}
.dn-q-message.success{color:#8ee4b0}
.dn-q-list{display:grid;gap:11px}
.dn-q-card{padding:14px;border:1px solid #ffffff18;border-radius:11px;background:linear-gradient(145deg,#222238,#191927)}
.dn-q-card-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.dn-q-card h3{font-size:15px;margin:0 0 5px;overflow-wrap:anywhere}
.dn-q-badges{display:flex;gap:6px;flex-wrap:wrap}
.dn-q-badge{padding:4px 7px;border-radius:20px;background:#ffffff10;color:#d5caff;font-size:9px;font-weight:800}
.dn-q-badge.gm{color:#ffcf8a;background:#ffcf8a14}
.dn-q-badge.status{color:#9ed6ff}
.dn-q-meter{height:7px;border-radius:20px;background:#ffffff14;overflow:hidden;margin:10px 0}
.dn-q-meter span{display:block;height:100%;background:linear-gradient(90deg,#8059db,#507fe4)}
.dn-q-objectives{display:grid;gap:8px;margin-top:12px}
.dn-q-objective{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:9px;align-items:center;padding:9px 10px;border:1px solid #ffffff12;border-radius:8px;background:#ffffff05}
.dn-q-objective strong{display:block;font-size:11px;overflow-wrap:anywhere}
.dn-q-objective small{display:block;margin-top:4px;font-size:10px;color:#a5a2bb;line-height:1.4}
.dn-q-objective.completed{border-color:#6fd8a444}
.dn-q-objective.locked{opacity:.55}
.dn-q-objective-actions{display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end}
.dn-q-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}
.dn-q-form{display:grid;gap:12px}
.dn-q-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-q-field{display:grid;gap:6px;min-width:0}
.dn-q-field.full{grid-column:1/-1}
.dn-q-hint{font-size:10px;color:#a5a2bb;line-height:1.5}
.dn-q-empty{padding:22px;border:1px dashed #ffffff24;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px;line-height:1.7}
.dn-q-rewards{padding:9px 10px;border-radius:8px;background:#ffffff06;font-size:11px;line-height:1.6}
.dn-q-dirty{color:#ffd38a;font-size:10px;font-weight:800}
@media(max-width:620px){.dn-q-grid{grid-template-columns:1fr}.dn-q-field.full{grid-column:auto}.dn-q-objective{grid-template-columns:1fr}.dn-q-objective-actions{justify-content:flex-start}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-quests-style")) return;
  const style = document.createElement("style");
  style.id = "dn-quests-style";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function makeId() {
  const value = globalThis.crypto?.randomUUID?.();
  if (!value) throw new Error("O navegador não oferece identificadores seguros.");
  return value;
}

function jsonText(value) {
  return JSON.stringify(value, null, 2);
}

function parseJSONField(value, label, fallback) {
  const raw = String(value ?? "").trim();
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`O campo "${label}" precisa conter JSON válido.`);
  }
}

function isManager(campaign) {
  return ["owner", "gm", "co_gm"].includes(campaign?.membershipRole);
}

function canParticipate(campaign) {
  return ["owner", "gm", "co_gm", "player"].includes(campaign?.membershipRole);
}

function roleText(role) {
  return ({
    owner: "Proprietário",
    gm: "Mestre",
    co_gm: "Co-mestre",
    player: "Jogador",
    spectator: "Espectador"
  })[role] || "Participante";
}

function progressPercent(quest, progress) {
  const objectives = quest.objectives.filter(item => item.required !== false);
  if (!objectives.length) return 0;
  const completed = new Set(progress?.completedObjectives || []);
  return Math.round(objectives.filter(item => completed.has(item.id)).length / objectives.length * 100);
}

export function mountQuestUI({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Missões: container ou usuário inválido.");
  }
  injectStyles();

  let campaigns = [];
  let selectedCampaignId = "";
  let quests = [];
  let progressByQuest = new Map();
  let progressionProfiles = [];
  let selectedAutomationProfileId = "";
  let editingId = "";
  let searchTerm = "";
  let busy = false;
  let saving = false;
  let destroyed = false;
  let message = "";
  let messageType = "";
  let requestToken = 0;

  const $ = selector => container.querySelector(selector);
  const currentCampaign = () =>
    campaigns.find(item => item.id === selectedCampaignId) || null;
  const manager = () => isManager(currentCampaign());
  const campaignRef = () => currentCampaign();

  function setMessage(value, type = "") {
    message = value;
    messageType = type;
    const element = $("#dnQuestMessage");
    if (element) {
      element.textContent = value;
      element.className = `dn-q-message ${type}`;
    }
  }

  function visibleQuests() {
    const term = searchTerm.trim().toLocaleLowerCase("pt-BR");
    return quests.filter(quest => {
      if (!term) return true;
      return [
        quest.title, quest.description, quest.giver, quest.location,
        quest.category, quest.status
      ].join(" ").toLocaleLowerCase("pt-BR").includes(term);
    }).sort((a, b) =>
      (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
    );
  }

  function objectiveStatus(objective, progress) {
    const completed = new Set(progress?.completedObjectives || []);
    if (completed.has(objective.id)) return "completed";
    const dependencies = Array.isArray(objective.dependencies) ? objective.dependencies : [];
    if (dependencies.some(id => !completed.has(id))) return "locked";
    return "available";
  }

  function objectiveRow(quest, objective, progress) {
    const status = objectiveStatus(objective, progress);
    const amount = Number(progress?.objectiveProgress?.[objective.id] ?? objective.progress ?? 0);
    const target = Number(objective.target || 1);
    const editable = Boolean(progress && progress.status === "active" &&
      canParticipate(currentCampaign()) && status === "available");
    const isCounter = !["checkbox", "custom"].includes(objective.type);
    return `
      <div class="dn-q-objective ${status}">
        <div>
          <strong>${escapeHTML(objective.title)}</strong>
          ${objective.description ? `<small>${escapeHTML(objective.description)}</small>` : ""}
          <small>${escapeHTML(STATUS_LABELS[status] || status)} · ${Math.min(target, amount)}/${target}</small>
        </div>
        <div class="dn-q-objective-actions">
          ${editable ? (isCounter
            ? `<button class="dn-q-button" type="button" data-action="advance" data-quest="${escapeHTML(quest.id)}" data-objective="${escapeHTML(objective.id)}">+1</button>
              <button class="dn-q-button" type="button" data-action="complete-objective" data-quest="${escapeHTML(quest.id)}" data-objective="${escapeHTML(objective.id)}">Concluir</button>`
            : `<button class="dn-q-button primary" type="button" data-action="complete-objective" data-quest="${escapeHTML(quest.id)}" data-objective="${escapeHTML(objective.id)}">Concluir objetivo</button>`)
            : ""}
        </div>
      </div>
    `;
  }

  function renderQuest(quest) {
    const current = currentCampaign();
    const progress = progressByQuest.get(quest.id) || null;
    const status = progress?.status || quest.status || "available";
    const percent = progress ? progressPercent(quest, progress) : 0;
    const canSeeHidden = manager();
    const objectives = getVisibleObjectives(quest, { role: current?.membershipRole });
    const allRewarded = progress?.rewardClaimed === true;
    const rewards = Array.isArray(quest.rewards) ? quest.rewards : [];
    return `
      <article class="dn-q-card">
        <div class="dn-q-card-head">
          <div>
            <h3>${escapeHTML(quest.title)}</h3>
            <div class="dn-q-muted">${escapeHTML(quest.category || "Principal")} · ${escapeHTML(quest.giver || "Sem contratante")}</div>
          </div>
          <div class="dn-q-badges">
            <span class="dn-q-badge status">${escapeHTML(STATUS_LABELS[status] || status)}</span>
            <span class="dn-q-badge ${quest.visibility === "gm" ? "gm" : ""}">${quest.visibility === "gm" ? "Somente mestres" : "Campanha"}</span>
          </div>
        </div>
        ${quest.description ? `<p class="dn-q-muted">${escapeHTML(quest.description)}</p>` : ""}
        ${quest.location ? `<div class="dn-q-muted">Local: ${escapeHTML(quest.location)}</div>` : ""}
        ${progress ? `
          <div class="dn-q-meter"><span style="width:${percent}%"></span></div>
          <div class="dn-q-muted">Seu progresso: ${percent}% · ${progress.completedObjectives?.length || 0}/${quest.objectives.length} objetivos</div>
        ` : ""}
        <div class="dn-q-objectives">
          ${objectives.map(objective => objectiveRow(quest, objective, progress)).join("")}
          ${!objectives.length ? '<div class="dn-q-empty">Os objetivos desta missão estão ocultos.</div>' : ""}
        </div>
        ${rewards.length ? `
          <div class="dn-q-rewards" style="margin-top:10px">
            <strong>Recompensas</strong>
            <div>${rewards.map(reward => `${escapeHTML(reward.name || reward.type)}: ${Number(reward.amount || 0)} ${escapeHTML(reward.description || "")}`).join(" · ")}</div>
            ${allRewarded ? '<small>Resgatadas e registradas na campanha.</small>' : ""}
          </div>
        ` : ""}
        <div class="dn-q-actions">
          ${!progress && canParticipate(current) && quest.status === "available"
            ? `<button class="dn-q-button primary" type="button" data-action="start" data-quest="${escapeHTML(quest.id)}">Iniciar missão</button>`
            : ""}
          ${progress?.status === "completed" && rewards.length && !allRewarded
            ? `<button class="dn-q-button primary" type="button" data-action="claim" data-quest="${escapeHTML(quest.id)}">Resgatar recompensas</button>`
            : ""}
          ${progress?.status === "completed" && allRewarded
            ? '<span class="dn-q-badge">Recompensas resgatadas</span>' : ""}
          ${manager() ? `
            <button class="dn-q-button" type="button" data-action="edit" data-quest="${escapeHTML(quest.id)}">Editar</button>
            <button class="dn-q-button danger" type="button" data-action="delete" data-quest="${escapeHTML(quest.id)}">Excluir</button>
          ` : ""}
        </div>
      </article>
    `;
  }

  function renderEditor() {
    if (!manager()) return "";
    const quest = quests.find(item => item.id === editingId) || null;
    const objectives = quest
      ? quest.objectives.map(item => ({
          id: item.id,
          title: item.title,
          description: item.description,
          type: item.type,
          target: item.target,
          progress: item.progress,
          dependencies: item.dependencies || [],
          required: item.required !== false,
          hidden: Boolean(item.hidden),
          visibility: item.visibility || "campaign"
        }))
      : OBJECTIVE_EXAMPLE;
    const rewards = quest?.rewards || REWARD_EXAMPLE;
    return `
      <section class="dn-q-panel">
        <div class="dn-q-head"><div><h3>${editingId ? "Editar missão" : "Criar missão"}</h3><p class="dn-q-muted">Defina objetivos, dependências, recompensas e visibilidade.</p></div>
          ${editingId ? '<button class="dn-q-button" type="button" data-action="cancel-edit">Cancelar edição</button>' : ""}
        </div>
        <form id="dnQuestForm" class="dn-q-form">
          <div class="dn-q-grid">
            <div class="dn-q-field"><label>Título</label><input name="title" maxlength="100" required value="${escapeHTML(quest?.title || "")}"></div>
            <div class="dn-q-field"><label>Categoria</label><select name="category">
              ${["main","side","personal","faction","exploration","event","custom"].map(key => `<option value="${key}" ${(quest?.category || "main") === key ? "selected" : ""}>${key}</option>`).join("")}
            </select></div>
            <div class="dn-q-field"><label>Contratante</label><input name="giver" maxlength="100" value="${escapeHTML(quest?.giver || "")}"></div>
            <div class="dn-q-field"><label>Local</label><input name="location" maxlength="100" value="${escapeHTML(quest?.location || "")}"></div>
            <div class="dn-q-field"><label>Visibilidade</label><select name="visibility">
              <option value="campaign" ${quest?.visibility !== "gm" ? "selected" : ""}>Todos os membros</option>
              <option value="gm" ${quest?.visibility === "gm" ? "selected" : ""}>Somente mestres</option>
            </select></div>
            <div class="dn-q-field"><label>Pré-requisitos (IDs separados por vírgula)</label><input name="prerequisites" maxlength="2000" value="${escapeHTML((quest?.prerequisites || []).join(", "))}" placeholder="quest-id-1, quest-id-2"></div>
            <div class="dn-q-field full"><label>Descrição</label><textarea name="description" maxlength="2000">${escapeHTML(quest?.description || "")}</textarea></div>
            <div class="dn-q-field full">
              <label>Objetivos (JSON)</label>
              <textarea name="objectives" required spellcheck="false">${escapeHTML(jsonText(objectives))}</textarea>
              <span class="dn-q-hint">Cada objetivo precisa de um ID único. Use dependencies para bloquear um objetivo até a conclusão dos anteriores. hidden:true reserva o objetivo aos mestres.</span>
            </div>
            <div class="dn-q-field full">
              <label>Recompensas (JSON)</label>
              <textarea name="rewards" spellcheck="false">${escapeHTML(jsonText(rewards))}</textarea>
              <span class="dn-q-hint">Tipos suportados: xp, currency, item, rank e custom. O resgate é registrado uma única vez.</span>
            </div>
          </div>
          <div class="dn-q-actions">
            <button class="dn-q-button primary" type="submit">${editingId ? "Salvar alterações" : "Criar missão"}</button>
            ${editingId ? '<button class="dn-q-button" type="button" data-action="cancel-edit">Cancelar</button>' : ""}
          </div>
        </form>
      </section>
    `;
  }

  function render() {
    if (destroyed) return;
    const campaign = currentCampaign();
    const visible = visibleQuests();
    container.innerHTML = `
      <section class="dn-quests">
        <header class="dn-q-head">
          <div>
            <h2>Missões e objetivos</h2>
            <p class="dn-q-muted">Missões por campanha, objetivos em etapas, dependências, progresso individual e recompensas de resgate único.</p>
          </div>
          <div class="dn-q-badges"><span class="dn-q-badge">${roleText(campaign?.membershipRole || "")}</span></div>
        </header>
        <section class="dn-q-panel">
          <div class="dn-q-toolbar">
            <label><span>Campanha</span><select id="dnQuestCampaign" ${campaigns.length ? "" : "disabled"}>
              ${campaigns.map(item => `<option value="${escapeHTML(item.id)}" ${item.id === selectedCampaignId ? "selected" : ""}>${escapeHTML(item.name)} · ${escapeHTML(roleText(item.membershipRole))}</option>`).join("")}
            </select></label>
            ${progressionProfiles.length ? `<label><span>Personagem para automações</span><select id="dnQuestAutomationProfile">
              <option value="">Sem personagem selecionado</option>
              ${progressionProfiles.map(profile => `<option value="${escapeHTML(profile.id)}" ${profile.id === selectedAutomationProfileId ? "selected" : ""}>${escapeHTML(profile.characterName || "Personagem")} · Nível ${Number(profile.level) || 1}</option>`).join("")}
            </select></label>` : ""}
            <label><span>Buscar missão</span><input id="dnQuestSearch" type="search" value="${escapeHTML(searchTerm)}" placeholder="Título, descrição ou contratante"></label>
            ${manager() ? '<button class="dn-q-button primary" type="button" data-action="new">＋ Nova missão</button>' : ""}
          </div>
          <div id="dnQuestMessage" class="dn-q-message ${messageType}" style="margin-top:10px">${escapeHTML(message)}</div>
        </section>
        ${renderEditor()}
        <section class="dn-q-panel">
          <div class="dn-q-head"><div><h3>Quadro de missões</h3><p class="dn-q-muted">${visible.length} missão(ões) nesta campanha.</p></div></div>
          <div class="dn-q-list" id="dnQuestList" style="margin-top:12px">
            ${busy ? '<div class="dn-q-empty">Carregando missões...</div>' : visible.length ? visible.map(renderQuest).join("") : '<div class="dn-q-empty">Nenhuma missão encontrada nesta campanha.</div>'}
          </div>
        </section>
      </section>
    `;
    const profileSelect = $("#dnQuestAutomationProfile");
    if (profileSelect) {
      profileSelect.addEventListener("change", event => {
        selectedAutomationProfileId = event.target.value;
      });
    }
  }

  async function loadCampaign(campaignId) {
    selectedCampaignId = campaignId;
    editingId = "";
    const request = ++requestToken;
    busy = true;
    quests = [];
    progressByQuest = new Map();
    progressionProfiles = [];
    render();
    try {
      if (!firebaseConfigReady) {
        throw new Error("Configure o Firebase para carregar missões da campanha.");
      }
      const campaign = currentCampaign();
      if (!campaign) throw new Error("Campanha não encontrada.");
      const visibility = isManager(campaign) ? ["campaign", "gm"] : ["campaign"];
      const snapshot = await getDocs(query(
        collection(db, "quests"),
        where("campaignId", "==", campaignId),
        where("visibility", "in", visibility)
      ));
      if (destroyed || request !== requestToken) return;
      quests = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
        .filter(item => item.campaignId === campaignId
          && item.ownerId === campaign.ownerId
          && item.status !== "archived");
      const progressEntries = await Promise.all(quests.map(async quest => {
        const progressSnapshot = await getDoc(doc(db, "quests", quest.id, "participants", user.uid));
        return [quest.id, progressSnapshot.exists() ? progressSnapshot.data() : null];
      }));
      if (destroyed || request !== requestToken) return;
      progressByQuest = new Map(progressEntries);

      const profileSnapshot = await getDocs(query(
        collection(db, "progressionProfiles"),
        where("ownerId", "==", user.uid)
      ));
      if (destroyed || request !== requestToken) return;
      progressionProfiles = profileSnapshot.docs
        .map(item => ({ id: item.id, ...item.data() }))
        .filter(profile => profile.campaignId === campaignId);
      if (!progressionProfiles.some(profile => profile.id === selectedAutomationProfileId)) {
        selectedAutomationProfileId = progressionProfiles.length === 1
          ? progressionProfiles[0].id
          : "";
      }
    } catch (error) {
      if (!destroyed && request === requestToken) {
        setMessage(error.message || "Não foi possível carregar as missões.", "error");
      }
    } finally {
      if (!destroyed && request === requestToken) {
        busy = false;
        render();
      }
    }
  }

  async function submitQuest(event) {
    const form = event.target;
    if (form?.id !== "dnQuestForm") return;
    event.preventDefault();
    if (!manager()) {
      setMessage("Somente gestores podem criar ou editar missões.", "error");
      return;
    }
    const campaign = currentCampaign();
    const data = Object.fromEntries(new FormData(form).entries());
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const objectives = parseJSONField(data.objectives, "Objetivos", []);
      const rewards = parseJSONField(data.rewards, "Recompensas", []);
      if (!Array.isArray(objectives) || !Array.isArray(rewards)) {
        throw new Error("Objetivos e recompensas precisam ser listas JSON.");
      }
      const prerequisites = String(data.prerequisites || "")
        .split(",").map(item => item.trim()).filter(Boolean);
      if (prerequisites.length > 50) throw new Error("Use no máximo 50 pré-requisitos.");
      const previous = quests.find(item => item.id === editingId) || null;
      const questId = editingId || makeId();
      const record = createQuest({
        ...(previous || {}),
        id: questId,
        campaignId: campaign.id,
        ownerId: campaign.ownerId,
        createdBy: previous?.createdBy || user.uid,
        title: data.title,
        description: data.description,
        giver: data.giver,
        location: data.location,
        category: data.category,
        visibility: data.visibility,
        prerequisites,
        objectives,
        rewards
      });
      const validation = validateQuest(record);
      if (!validation.valid) throw new Error(validation.errors.join(" "));
      const target = doc(db, "quests", questId);
      if (previous) {
        if (!updateQuestDefinitionCallable) throw new Error("Editar uma missão existente exige Cloud Functions e está desativado no plano gratuito.");
        await updateQuestDefinitionCallable({
          campaignId: campaign.id,
          questId,
          definition: {
            title: record.title,
            description: record.description,
            giver: record.giver,
            location: record.location,
            category: record.category,
            visibility: record.visibility,
            prerequisites: record.prerequisites,
            objectives: record.objectives,
            rewards: record.rewards
          }
        });
        setMessage("Missão atualizada.", "success");
      } else {
        await setDoc(target, {
          ...record,
          status: "available",
          rewardClaimed: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        setMessage("Missão criada na campanha.", "success");
      }
      editingId = "";
      await loadCampaign(selectedCampaignId);
    } catch (error) {
      button.disabled = false;
      setMessage(error.message || "Não foi possível salvar a missão.", "error");
    }
  }

  async function startQuest(questId) {
    if (!canParticipate(currentCampaign())) return;
    if (!startQuestCallable) { setMessage("Iniciar missões com progresso individual exige Cloud Functions e está desativado no plano gratuito.", "error"); return; }
    try {
      const result = await startQuestCallable({
        campaignId: selectedCampaignId,
        questId
      });
      setMessage("Missão iniciada. Seu progresso é individual.", "success");
      await loadCampaign(selectedCampaignId);
      return result.data;
    } catch (error) {
      setMessage(error.message || "Não foi possível iniciar a missão.", "error");
    }
  }

  async function updateObjective(questId, objectiveId, mode) {
    if (!updateObjectiveCallable) { setMessage("Atualizar progresso individual exige Cloud Functions e está desativado no plano gratuito.", "error"); return; }
    try {
      const previousProgress = progressByQuest.get(questId) || null;
      const response = await updateObjectiveCallable({
        campaignId: selectedCampaignId,
        questId,
        objectiveId,
        mode,
        amount: 1
      });
      const result = response.data || {};
      const quest = quests.find(item => item.id === questId) || null;

      let automationWarning = "";
      if (result.status === "completed" && previousProgress?.status !== "completed") {
        const selectedProfile = progressionProfiles.find(
          profile => profile.id === selectedAutomationProfileId
        );
        const character = selectedProfile ? {
          ...selectedProfile,
          attributes: { ...(selectedProfile.attributes || {}) },
          rewards: [...(selectedProfile.rewards || [])],
          milestones: [...(selectedProfile.milestones || [])],
          history: [...(selectedProfile.history || [])],
          config: {
            ...(selectedProfile.config || {}),
            ranks: [...(selectedProfile.config?.ranks || [])]
          }
        } : null;

        const detail = emitAutomationEvent("quest_completed", {
          campaignId: selectedCampaignId,
          questId,
          state: {
            quest: quest ? { ...quest } : { id: questId },
            questProgress: { ...result },
            ...(character ? { character } : {})
          },
          event: {
            questId,
            questTitle: quest?.title || "Missão concluída",
            objectiveId,
            status: result.status,
            completedObjectives: Array.isArray(result.completedObjectives)
              ? result.completedObjectives.length
              : 0,
            totalObjectives: Array.isArray(quest?.objectives)
              ? quest.objectives.length
              : 0,
            characterId: selectedProfile?.characterId || null
          }
        });

        if (selectedProfile && detail.context.state.character) {
          const changed = detail.context.state.character;
          const persistedFields = [
            "level", "xp", "totalXP", "rank", "attributes",
            "rewards", "milestones", "health", "maxHealth",
            "energy", "maxEnergy", "statuses", "history", "config"
          ];
          const payload = Object.fromEntries(
            persistedFields
              .filter(field => changed[field] !== undefined)
              .map(field => [field, changed[field]])
          );
          try {
            await updateDoc(doc(db, "progressionProfiles", selectedProfile.id), {
              ...payload,
              updatedAt: serverTimestamp()
            });
            progressionProfiles = progressionProfiles.map(profile =>
              profile.id === selectedProfile.id
                ? { ...profile, ...payload }
                : profile
            );
          } catch (error) {
            automationWarning = error.message || "Não foi possível salvar as alterações da automação.";
          }
        }
      }

      setMessage(
        automationWarning
          ? `Missão concluída, mas uma alteração de automação não pôde ser salva: ${automationWarning}`
          : "Progresso do objetivo atualizado.",
        automationWarning ? "error" : "success"
      );
      await loadCampaign(selectedCampaignId);
    } catch (error) {
      setMessage(error.message || "Não foi possível atualizar o objetivo.", "error");
    }
  }

  async function claimRewards(questId) {
    if (!claimRewardsCallable) { setMessage("Resgatar recompensas com proteção contra duplicidade exige Cloud Functions e está desativado no plano gratuito.", "error"); return; }
    try {
      const response = await claimRewardsCallable({
        campaignId: selectedCampaignId,
        questId
      });
      const count = response.data?.rewards?.length || 0;
      setMessage(`Resgate registrado. ${count} recompensa(s) foram enviadas para a fila de recompensas da campanha.`, "success");
      await loadCampaign(selectedCampaignId);
    } catch (error) {
      setMessage(error.message || "Não foi possível resgatar as recompensas.", "error");
    }
  }

  async function removeQuest(questId) {
    if (!manager()) return;
    if (!window.confirm("Arquivar esta missão? O histórico individual de progresso será preservado.")) return;
    try {
      await updateDoc(doc(db, "quests", questId), {
        status: "archived",
        updatedAt: serverTimestamp()
      });
      await loadCampaign(selectedCampaignId);
      setMessage("Missão arquivada. O histórico foi preservado.", "success");
    } catch (error) {
      setMessage(error.message || "Não foi possível excluir a missão.", "error");
    }
  }

  function onClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button || !container.contains(button)) return;
    const action = button.dataset.action;
    const questId = button.dataset.quest;
    if (action === "new") {
      editingId = "";
      render();
    } else if (action === "cancel-edit") {
      editingId = "";
      render();
    } else if (action === "start") {
      startQuest(questId);
    } else if (action === "advance") {
      updateObjective(questId, button.dataset.objective, "increment");
    } else if (action === "complete-objective") {
      updateObjective(questId, button.dataset.objective, "complete");
    } else if (action === "claim") {
      claimRewards(questId);
    } else if (action === "edit" && manager()) {
      editingId = questId;
      render();
    } else if (action === "delete" && manager()) {
      removeQuest(questId);
    }
  }

  function onChange(event) {
    if (event.target?.id === "dnQuestCampaign") {
      loadCampaign(event.target.value);
    }
  }

  function onInput(event) {
    if (event.target?.id !== "dnQuestSearch") return;
    searchTerm = event.target.value;
    const list = $("#dnQuestList");
    if (!list) return;
    const visible = visibleQuests();
    list.innerHTML = visible.length
      ? visible.map(renderQuest).join("")
      : '<div class="dn-q-empty">Nenhuma missão corresponde à busca.</div>';
  }

  async function initialize() {
    if (!firebaseConfigReady) {
      setMessage("Configure o Firebase para ativar o quadro de missões.", "error");
      render();
      return;
    }
    try {
      campaigns = await listCampaignsForUser(user.uid);
      for (const campaign of campaigns.filter(item => item.ownerId === user.uid)) {
        await ensureOwnerMembership(campaign.id, user.uid);
      }
      campaigns = await listCampaignsForUser(user.uid);
      if (destroyed) return;
      selectedCampaignId = campaigns[0]?.id || "";
      render();
      if (selectedCampaignId) await loadCampaign(selectedCampaignId);
    } catch (error) {
      setMessage(error.message || "Não foi possível carregar campanhas.", "error");
      render();
    }
  }

  container.addEventListener("submit", submitQuest);
  container.addEventListener("click", onClick);
  container.addEventListener("change", onChange);
  container.addEventListener("input", onInput);
  render();
  initialize();

  return {
    refresh: () => loadCampaign(selectedCampaignId),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      requestToken++;
      container.removeEventListener("submit", submitQuest);
      container.removeEventListener("click", onClick);
      container.removeEventListener("change", onChange);
      container.removeEventListener("input", onInput);
      container.replaceChildren();
    }
  };
}
