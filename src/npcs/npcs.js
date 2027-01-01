import { db, firebaseConfigReady } from "../firebase/config.js";
import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  getDocs,
  writeBatch
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  addNPCMemory,
  buildNPCContext,
  createNPCMemoryRecord,
  createNPCRecord,
  normalizeNPCMemory,
  updateNPCRecord,
  updateNPCRelationship
} from "./npc-engine.js";

const LOCAL_PREFIX = "dieghost-nexus:v1:npcs:";
const CSS = `
.dn-npcs{display:grid;gap:15px;color:#f5f3ff}
.dn-npcs *{box-sizing:border-box}
.dn-npcs-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dn-npcs-head h2{margin:0 0 6px;font-size:21px}
.dn-npcs-muted{font-size:12px;color:#a5a2bb;line-height:1.6}
.dn-npcs-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-npcs-toolbar{display:grid;grid-template-columns:minmax(0,1fr) 220px;gap:9px}
.dn-npcs input,.dn-npcs textarea,.dn-npcs select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-npcs textarea{min-height:78px;resize:vertical;line-height:1.55}
.dn-npcs label{display:grid;gap:6px;font-size:10px;font-weight:800;color:#c9c4dd}
.dn-npcs-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-npcs-field.full{grid-column:1/-1}
.dn-npcs button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-npcs button.primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4)}
.dn-npcs button.danger{color:#ff9caa;border-color:#ff9caa44}
.dn-npcs button:disabled{opacity:.5;cursor:not-allowed}
.dn-npcs-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(245px,1fr));gap:10px}
.dn-npc-card{display:flex;flex-direction:column;gap:8px;padding:13px;border:1px solid #ffffff18;border-radius:10px;background:#ffffff05}
.dn-npc-card h3{margin:0;font-size:14px;overflow-wrap:anywhere}
.dn-npc-tags{display:flex;gap:5px;flex-wrap:wrap}
.dn-npc-tag{padding:4px 7px;border-radius:20px;background:#ffffff0c;color:#c9c4dd;font-size:9px}
.dn-npc-bio{font-size:11px;line-height:1.6;color:#c9c4dd}
.dn-npc-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:auto}
.dn-npcs-msg{font-size:12px;line-height:1.6;margin-top:8px}
.dn-npcs-msg.error{color:#ff9caa}
.dn-npcs-msg.success{color:#8ee4b0}
.dn-npcs-empty{padding:24px;border:1px dashed #ffffff24;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px;line-height:1.6}
.dn-npcs-memory{padding:10px;border:1px solid #ffffff16;border-radius:8px;background:#ffffff05;margin-top:8px}
.dn-npcs-memory strong{display:block;font-size:11px}
.dn-npcs-memory p{margin:5px 0 0;color:#c9c4dd;font-size:11px;line-height:1.55}
.dn-npcs-rel{padding:9px;border:1px solid #ffffff16;border-radius:8px;background:#ffffff05;font-size:11px;margin-top:7px}
@media(max-width:620px){.dn-npcs-toolbar,.dn-npcs-form{grid-template-columns:1fr}.dn-npcs-field.full{grid-column:auto}.dn-npcs-panel{padding:12px}}
`;

function injectStyles() {
  if (document.getElementById("dn-npcs-style")) return;
  const style = document.createElement("style");
  style.id = "dn-npcs-style";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function localRead(uid) {
  try { return JSON.parse(localStorage.getItem(LOCAL_PREFIX + uid) || "[]"); }
  catch { return []; }
}

function localWrite(uid, rows) {
  try { localStorage.setItem(LOCAL_PREFIX + uid, JSON.stringify(rows)); } catch {}
}

function listInput(value) {
  return String(value || "").split(",").map(item => item.trim()).filter(Boolean);
}

export function mountNPCs({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("NPCs: container ou usuário inválido.");
  }
  injectStyles();

  let campaigns = [];
  let selectedCampaignId = "";
  let rows = localRead(user.uid);
  let selectedNPC = null;
  let memories = [];
  let loading = false;
  let destroyed = false;
  let npcUnsubscribe = null;
  let memoryUnsubscribers = [];
  let currentRole = "player";

  container.innerHTML = `
    <section class="dn-npcs">
      <header class="dn-npcs-head">
        <div>
          <h2>Estúdio de NPCs</h2>
          <p class="dn-npcs-muted">Personagens não jogadores com personalidade, objetivos, relações e memórias persistentes. Segredos ficam em registros privados separados.</p>
        </div>
        <span class="dn-npcs-muted" id="dnNpcsSync">Carregando...</span>
      </header>
      <section class="dn-npcs-panel">
        <div class="dn-npcs-toolbar">
          <input id="dnNpcsSearch" type="search" placeholder="Buscar NPC por nome, função ou espécie...">
          <select id="dnNpcsCampaign"><option value="">NPCs pessoais</option></select>
        </div>
      </section>
      <section class="dn-npcs-panel">
        <h3 style="margin:0 0 10px;font-size:15px" id="dnNpcsFormTitle">Criar NPC</h3>
        <form id="dnNpcsForm" class="dn-npcs-form">
          <label>Nome<input id="npcName" maxlength="80" required></label>
          <label>Função<input id="npcRole" maxlength="80" placeholder="Ferreiro, informante, governante..."></label>
          <label>Espécie<input id="npcSpecies" maxlength="60"></label>
          <label>Arquétipo<input id="npcArchetype" maxlength="80" placeholder="Mentor, rival, mercador..."></label>
          <label>Alinhamento<input id="npcAlignment" maxlength="60"></label>
          <label>Localização<input id="npcLocation" maxlength="80"></label>
          <label>Status
            <select id="npcStatus">
              <option value="alive">Vivo</option>
              <option value="missing">Desaparecido</option>
              <option value="dead">Morto</option>
              <option value="unknown">Desconhecido</option>
            </select>
          </label>
          <label>Visibilidade
            <select id="npcVisibility">
              <option value="campaign">Campanha</option>
              <option value="gm">Somente mestres</option>
              <option value="private">Privado</option>
            </select>
          </label>
          <label class="dn-npcs-field full">Personalidade (separada por vírgulas)<input id="npcPersonality" maxlength="1000" placeholder="Leal, desconfiado, impulsivo..."></label>
          <label class="dn-npcs-field full">Motivações<input id="npcMotivations" maxlength="1000" placeholder="Proteger a família, descobrir a verdade..."></label>
          <label class="dn-npcs-field full">Medos<input id="npcFears" maxlength="1000"></label>
          <label class="dn-npcs-field full">Estilo de fala<textarea id="npcSpeech" maxlength="500" placeholder="Vocabulário, ritmo, expressões e postura..."></textarea></label>
          <label class="dn-npcs-field full">Biografia<textarea id="npcBio" maxlength="2000"></textarea></label>
        </form>
        <div class="dn-npcs-actions" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button class="primary" id="npcSave" type="button">Salvar NPC</button>
          <button id="npcCancel" type="button" hidden>Cancelar edição</button>
        </div>
        <div class="dn-npcs-msg" id="dnNpcsMessage" role="status"></div>
      </section>
      <section class="dn-npcs-list" id="dnNpcsList">
        <div class="dn-npcs-empty">Carregando NPCs...</div>
      </section>
      <section class="dn-npcs-panel" id="dnNpcsDetail" hidden>
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div><h3 id="dnNpcsDetailName" style="margin:0 0 5px;font-size:15px"></h3><p id="dnNpcsDetailMeta" class="dn-npcs-muted" style="margin:0"></p></div>
          <button id="npcContext" type="button">Exportar contexto JSON</button>
        </div>
        <div id="dnNpcsDetailBody"></div>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:15px">
          <label>Nova memória<textarea id="npcMemoryText" maxlength="500" placeholder="O que este NPC aprendeu ou presenciou?"></textarea></label>
          <label>Visibilidade da memória
            <select id="npcMemoryVisibility">
              <option value="campaign">Visível à campanha</option>
              <option value="gm">Somente mestres</option>
              <option value="private">Privada do criador</option>
            </select>
          </label>
        </div>
        <button id="npcAddMemory" class="primary" type="button" style="margin-top:9px">Registrar memória</button>
        <div id="dnNpcsMemories"></div>
        <div style="margin-top:15px;padding-top:14px;border-top:1px solid #ffffff16">
          <h4 style="margin:0 0 8px;font-size:12px">Adicionar relação</h4>
          <div class="dn-npcs-form">
            <label>Identificador do alvo<input id="npcRelationId" maxlength="128"></label>
            <label>Nome do alvo<input id="npcRelationName" maxlength="80"></label>
            <label>Relação<input id="npcRelationType" maxlength="40" placeholder="Aliado, rival, família..."></label>
            <label>Afinidade (-100 a 100)<input id="npcRelationAffinity" type="number" min="-100" max="100" value="0"></label>
            <label>Confiança (0 a 100)<input id="npcRelationTrust" type="number" min="0" max="100" value="0"></label>
            <label>Observações<input id="npcRelationNotes" maxlength="500"></label>
          </div>
          <button id="npcSaveRelation" type="button" style="margin-top:9px">Salvar relação</button>
        </div>
      </section>
    </section>
  `;

  const $ = selector => container.querySelector(selector);
  const search = $("#dnNpcsSearch");
  const campaignSelect = $("#dnNpcsCampaign");

  function message(value, type = "") {
    $("#dnNpcsMessage").textContent = value;
    $("#dnNpcsMessage").className = `dn-npcs-msg ${type}`;
  }

  function visibleRows() {
    const term = search.value.trim().toLocaleLowerCase();
    return rows.filter(row => {
      if (selectedCampaignId ? row.campaignId !== selectedCampaignId : row.campaignId) return false;
      const haystack = [row.name, row.role, row.species, row.archetype, row.biography].join(" ").toLocaleLowerCase();
      return !term || haystack.includes(term);
    });
  }

  function canManage(npc) {
    return !npc.campaignId || ["owner", "gm", "co_gm"].includes(currentRole) ||
      npc.createdBy === user.uid;
  }

  function renderList() {
    const list = visibleRows();
    $("#dnNpcsList").innerHTML = list.length ? list.map(npc => `
      <article class="dn-npc-card">
        <div class="dn-npc-tags">
          <span class="dn-npc-tag">${escapeHTML(npc.role || "Sem função")}</span>
          <span class="dn-npc-tag">${escapeHTML(npc.species || "Espécie desconhecida")}</span>
          <span class="dn-npc-tag">${escapeHTML(npc.status || "unknown")}</span>
          <span class="dn-npc-tag">${escapeHTML(npc.visibility || "campaign")}</span>
        </div>
        <h3>${escapeHTML(npc.name)}</h3>
        <p class="dn-npc-bio">${escapeHTML(npc.biography || "Sem biografia cadastrada.")}</p>
        <div class="dn-npc-actions">
          <button type="button" data-action="details" data-id="${escapeHTML(npc.id)}">Detalhes</button>
          ${canManage(npc) ? `<button type="button" data-action="edit" data-id="${escapeHTML(npc.id)}">Editar</button><button type="button" class="danger" data-action="delete" data-id="${escapeHTML(npc.id)}">Excluir</button>` : ""}
        </div>
      </article>
    `).join("") : '<div class="dn-npcs-empty">Nenhum NPC encontrado neste espaço. Crie o primeiro acima.</div>';
  }

  function setEditForm(npc = null) {
    selectedNPC = npc;
    $("#dnNpcsFormTitle").textContent = npc ? "Editar NPC" : "Criar NPC";
    $("#npcCancel").hidden = !npc;
    $("#npcName").value = npc?.name || "";
    $("#npcRole").value = npc?.role || "";
    $("#npcSpecies").value = npc?.species || "";
    $("#npcArchetype").value = npc?.archetype || "";
    $("#npcAlignment").value = npc?.alignment || "";
    $("#npcLocation").value = npc?.location || "";
    $("#npcStatus").value = npc?.status || "alive";
    $("#npcVisibility").value = npc?.visibility || "campaign";
    $("#npcPersonality").value = (npc?.personality || []).join(", ");
    $("#npcMotivations").value = (npc?.motivations || []).join(", ");
    $("#npcFears").value = (npc?.fears || []).join(", ");
    $("#npcSpeech").value = npc?.speechStyle || "";
    $("#npcBio").value = npc?.biography || "";
    const campaign = campaigns.find(item => item.id === selectedCampaignId);
    $("#npcVisibility").disabled = Boolean(campaign) &&
      !["owner", "gm", "co_gm"].includes(campaign.membershipRole);
    if ($("#npcVisibility").disabled) $("#npcVisibility").value = "campaign";
  }

  function readForm() {
    const campaign = campaigns.find(item => item.id === selectedCampaignId);
    return {
      name: $("#npcName").value,
      role: $("#npcRole").value,
      species: $("#npcSpecies").value,
      archetype: $("#npcArchetype").value,
      alignment: $("#npcAlignment").value,
      location: $("#npcLocation").value,
      status: $("#npcStatus").value,
      visibility: campaign && !["owner", "gm", "co_gm"].includes(campaign.membershipRole)
        ? "campaign" : $("#npcVisibility").value,
      personality: listInput($("#npcPersonality").value),
      motivations: listInput($("#npcMotivations").value),
      fears: listInput($("#npcFears").value),
      speechStyle: $("#npcSpeech").value,
      biography: $("#npcBio").value,
      memories: selectedNPC?.memories || []
    };
  }

  function renderDetail() {
    const panel = $("#dnNpcsDetail");
    if (!selectedNPC) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    $("#dnNpcsDetailName").textContent = selectedNPC.name;
    $("#dnNpcsDetailMeta").textContent = [selectedNPC.role, selectedNPC.species, selectedNPC.location].filter(Boolean).join(" · ");
    const relationships = selectedNPC.relationships || [];
    $("#dnNpcsDetailBody").innerHTML = `
      <div class="dn-npc-tags" style="margin-top:12px">${(selectedNPC.personality || []).map(value => `<span class="dn-npc-tag">${escapeHTML(value)}</span>`).join("")}</div>
      <p class="dn-npcs-muted">Motivações: ${escapeHTML((selectedNPC.motivations || []).join(", ") || "Não registradas")}</p>
      <p class="dn-npcs-muted">Medos: ${escapeHTML((selectedNPC.fears || []).join(", ") || "Não registrados")}</p>
      <p class="dn-npcs-muted">Estilo de fala: ${escapeHTML(selectedNPC.speechStyle || "Não definido")}</p>
      <h4 style="margin:13px 0 6px;font-size:12px">Relações</h4>
      ${relationships.length ? relationships.map(rel => `<div class="dn-npcs-rel"><strong>${escapeHTML(rel.targetName || rel.targetId)}</strong> · ${escapeHTML(rel.relation)} · Afinidade ${Number(rel.affinity)} · Confiança ${Number(rel.trust)}<br>${escapeHTML(rel.notes || "")}</div>`).join("") : '<p class="dn-npcs-muted">Nenhuma relação cadastrada.</p>'}
      ${selectedNPC.visibility !== "campaign" && selectedNPC.secrets?.length ? `<h4 style="margin:13px 0 6px;font-size:12px">Notas privadas</h4><p class="dn-npcs-muted">${escapeHTML(selectedNPC.secrets.join(" · "))}</p>` : ""}
    `;
  }

  function renderMemories() {
    $("#dnNpcsMemories").innerHTML = memories.length
      ? '<h4 style="margin:14px 0 7px;font-size:12px">Memórias</h4>' + memories.map(memory => `
        <article class="dn-npcs-memory">
          <strong>${escapeHTML(memory.category)} · ${escapeHTML(memory.visibility)} · importância ${Number(memory.significance)}</strong>
          <p>${escapeHTML(memory.summary)}</p>
        </article>
      `).join("")
      : '<p class="dn-npcs-muted">Ainda não existem memórias neste registro.</p>';
  }

  function stopListeners() {
    npcUnsubscribe?.();
    npcUnsubscribe = null;
    for (const unsubscribe of memoryUnsubscribers) unsubscribe?.();
    memoryUnsubscribers = [];
  }

  function listenMemories(npc) {
    for (const unsubscribe of memoryUnsubscribers) unsubscribe?.();
    memoryUnsubscribers = [];
    memories = [];
    renderMemories();
    if (!firebaseConfigReady || !npc?.id) return;

    const base = collection(db, "npcs", npc.id, "memories");
    const allowed = ["owner", "gm", "co_gm"].includes(currentRole)
      ? ["campaign", "gm"]
      : ["campaign"];
    const visibleQuery = query(base, where("visibility", "in", allowed), orderBy("createdAt", "desc"));
    memoryUnsubscribers.push(onSnapshot(visibleQuery, snapshot => {
      if (destroyed || selectedNPC?.id !== npc.id) return;
      memories = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      renderMemories();
    }, error => message(error.message || "Não foi possível carregar as memórias.", "error")));

    const privateQuery = query(
      base,
      where("visibility", "==", "private"),
      where("createdBy", "==", user.uid)
    );
    memoryUnsubscribers.push(onSnapshot(privateQuery, snapshot => {
      if (destroyed || selectedNPC?.id !== npc.id) return;
      const privateRows = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      const others = memories.filter(item => item.visibility !== "private");
      memories = [...others, ...privateRows].sort((a,b) =>
        (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
      );
      renderMemories();
    }, error => message(error.message || "Não foi possível carregar memórias privadas.", "error")));
  }

  function selectNPC(npc) {
    selectedNPC = npc;
    renderDetail();
    listenMemories(npc);
  }

  async function loadCampaigns() {
    campaigns = await listCampaignsForUser(user.uid);
    campaignSelect.innerHTML = '<option value="">NPCs pessoais</option>' +
      campaigns.map(item => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join("");
    if (!campaigns.some(item => item.id === selectedCampaignId)) selectedCampaignId = "";
    campaignSelect.value = selectedCampaignId;
    const campaign = campaigns.find(item => item.id === selectedCampaignId);
    currentRole = campaign?.membershipRole || "player";
    setEditForm(selectedNPC && canManage(selectedNPC) ? selectedNPC : null);
  }

  async function listenRecords() {
    stopListeners();
    selectedNPC = null;
    renderDetail();
    if (!firebaseConfigReady) {
      rows = localRead(user.uid).filter(row =>
        selectedCampaignId ? row.campaignId === selectedCampaignId : !row.campaignId
      );
      renderList();
      $("#dnNpcsSync").textContent = "Modo local";
      return;
    }
    $("#dnNpcsSync").textContent = "Sincronizando...";
    const reference = collection(db, "npcs");
    const conditions = selectedCampaignId
      ? [
          where("campaignId", "==", selectedCampaignId),
          where("visibility", "in", ["owner", "gm", "co_gm"].includes(currentRole)
            ? ["campaign", "gm", "private"] : ["campaign"])
        ]
      : [
          where("ownerId", "==", user.uid),
          where("campaignId", "==", null)
        ];
    npcUnsubscribe = onSnapshot(query(reference, ...conditions), snapshot => {
      if (destroyed) return;
      const incoming = snapshot.docs.map(item => ({ ...item.data(), id: item.id }));
      const others = rows.filter(item => selectedCampaignId
        ? item.campaignId !== selectedCampaignId
        : Boolean(item.campaignId));
      rows = [...others, ...incoming];
      localWrite(user.uid, rows);
      renderList();
      $("#dnNpcsSync").textContent = "Sincronizado";
    }, error => {
      $("#dnNpcsSync").textContent = "Conexão indisponível";
      message(error.message || "Não foi possível carregar NPCs.", "error");
    });
  }

  async function saveNPC() {
    if (loading || destroyed) return;
    const input = readForm();
    const campaign = campaigns.find(item => item.id === selectedCampaignId);
    const base = createNPCRecord({
      ...input,
      ownerId: campaign?.ownerId || user.uid,
      campaignId: campaign?.id || null,
      createdBy: selectedNPC?.createdBy || user.uid,
      id: selectedNPC?.id || null,
      relationships: selectedNPC?.relationships || [],
      memories: selectedNPC?.memories || [],
      createdAt: selectedNPC?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    loading = true;
    $("#npcSave").disabled = true;
    try {
      if (firebaseConfigReady) {
        if (selectedNPC) {
          if (!canManage(selectedNPC)) throw new Error("Você não pode editar este NPC.");
          const { id: ignoredId, ...updateData } = base;
          await updateDoc(doc(db, "npcs", selectedNPC.id), {
            ...updateData,
            updatedAt: serverTimestamp()
          });
        } else {
          const { id: ignoredId, ...createData } = base;
          const ref = await addDoc(collection(db, "npcs"), createData);
          base.id = ref.id;
        }
      } else {
        const id = selectedNPC?.id || `local-${crypto.randomUUID()}`;
        const record = { ...base, id };
        const all = localRead(user.uid).filter(item => item.id !== id);
        all.push(record);
        rows = all;
        localWrite(user.uid, rows);
      }
      selectedNPC = null;
      setEditForm(null);
      message("NPC salvo.", "success");
      await listenRecords();
    } catch (error) {
      message(error.message || "Não foi possível salvar o NPC.", "error");
    } finally {
      loading = false;
      $("#npcSave").disabled = false;
    }
  }

  async function addMemory() {
    if (!selectedNPC || loading) return;
    const summary = $("#npcMemoryText").value.trim();
    if (!summary) {
      message("Informe o resumo da memória.", "error");
      return;
    }
    const visibility = $("#npcMemoryVisibility").value;
    if (visibility !== "campaign" && !canManage(selectedNPC) && selectedNPC.createdBy !== user.uid) {
      message("Você não pode registrar uma memória privada neste NPC.", "error");
      return;
    }
    const memory = createNPCMemoryRecord({
      npc: selectedNPC,
      createdBy: user.uid,
      memory: { summary, category: visibility === "gm" ? "secret" : "event", visibility },
      canWriteSecrets: visibility === "campaign" || canManage(selectedNPC) ||
        (visibility === "private" && selectedNPC.createdBy === user.uid),
      now: serverTimestamp()
    });
    try {
      if (firebaseConfigReady) {
        await addDoc(collection(db, "npcs", selectedNPC.id, "memories"), memory);
      } else {
        memories = [...memories, memory];
        renderMemories();
      }
      $("#npcMemoryText").value = "";
      message("Memória registrada.", "success");
    } catch (error) {
      message(error.message || "Não foi possível registrar a memória.", "error");
    }
  }

  async function saveRelationship() {
    if (!selectedNPC || !canManage(selectedNPC)) {
      message("Você não pode alterar as relações deste NPC.", "error");
      return;
    }
    try {
      const updated = updateNPCRelationship(selectedNPC, {
        targetId: $("#npcRelationId").value,
        targetName: $("#npcRelationName").value,
        relation: $("#npcRelationType").value,
        affinity: Number($("#npcRelationAffinity").value),
        trust: Number($("#npcRelationTrust").value),
        notes: $("#npcRelationNotes").value
      });
      if (firebaseConfigReady) {
        await updateDoc(doc(db, "npcs", selectedNPC.id), {
          relationships: updated.relationships,
          updatedAt: serverTimestamp()
        });
      } else {
        rows = rows.map(row => row.id === updated.id ? updated : row);
        localWrite(user.uid, rows);
      }
      selectedNPC = updated;
      renderDetail();
      message("Relação atualizada.", "success");
    } catch (error) {
      message(error.message || "Não foi possível salvar a relação.", "error");
    }
  }

  async function handleAction(event) {
    const button = event.target.closest("button[data-action]");
    if (!button || !container.contains(button)) return;
    const npc = rows.find(item => item.id === button.dataset.id);
    if (!npc) return;
    if (button.dataset.action === "details") {
      selectNPC(npc);
    } else if (button.dataset.action === "edit") {
      if (!canManage(npc)) return;
      setEditForm(npc);
      $("#npcName").focus();
    } else if (button.dataset.action === "delete") {
      if (!canManage(npc) || !window.confirm(`Excluir o NPC "${npc.name}" e suas memórias?`)) return;
      try {
        if (firebaseConfigReady) {
          const memoriesSnapshot = await getDocs(collection(db, "npcs", npc.id, "memories"));
          for (let offset = 0; offset < memoriesSnapshot.docs.length; offset += 400) {
            const batch = writeBatch(db);
            for (const memory of memoriesSnapshot.docs.slice(offset, offset + 400)) {
              batch.delete(memory.ref);
            }
            await batch.commit();
          }
          await deleteDoc(doc(db, "npcs", npc.id));
        } else {
          rows = rows.filter(item => item.id !== npc.id);
          localWrite(user.uid, rows);
        }
        if (selectedNPC?.id === npc.id) {
          selectedNPC = null;
          memories = [];
          renderDetail();
          renderMemories();
        }
      } catch (error) {
        message(error.message || "Não foi possível excluir o NPC.", "error");
      }
    }
  }

  async function exportContext() {
    if (!selectedNPC) return;
    try {
      const context = JSON.parse(buildNPCContext(selectedNPC, {
        memories,
        canReadSecrets: ["owner", "gm", "co_gm"].includes(currentRole) || selectedNPC.createdBy === user.uid
      }));
      const blob = new Blob([JSON.stringify(context, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${selectedNPC.name.replace(/[^\p{L}\p{N}._-]/gu, "_")}-contexto.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (error) {
      message(error.message || "Não foi possível exportar o contexto.", "error");
    }
  }

  const onCampaignChange = async () => {
    selectedCampaignId = campaignSelect.value;
    selectedNPC = null;
    await loadCampaigns();
    await listenRecords();
  };
  const onSearch = () => renderList();
  const onCancelEdit = () => setEditForm(null);

  search.addEventListener("input", onSearch);
  campaignSelect.addEventListener("change", onCampaignChange);
  $("#npcSave").addEventListener("click", saveNPC);
  $("#npcCancel").addEventListener("click", onCancelEdit);
  $("#npcAddMemory").addEventListener("click", addMemory);
  $("#npcSaveRelation").addEventListener("click", saveRelationship);
  $("#npcContext").addEventListener("click", exportContext);
  container.addEventListener("click", handleAction);

  async function initialize() {
    try {
      if (firebaseConfigReady) await loadCampaigns();
      else {
        currentRole = "player";
        campaignSelect.disabled = true;
      }
      setEditForm(null);
      await listenRecords();
    } catch (error) {
      $("#dnNpcsSync").textContent = "Modo local";
      message(error.message || "Não foi possível iniciar o estúdio.", "error");
      await listenRecords();
    }
  }

  initialize();

  return {
    refresh: listenRecords,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopListeners();
      search.removeEventListener("input", onSearch);
      campaignSelect.removeEventListener("change", onCampaignChange);
      $("#npcSave")?.removeEventListener("click", saveNPC);
      $("#npcCancel")?.removeEventListener("click", onCancelEdit);
      $("#npcAddMemory")?.removeEventListener("click", addMemory);
      $("#npcSaveRelation")?.removeEventListener("click", saveRelationship);
      $("#npcContext")?.removeEventListener("click", exportContext);
      container.removeEventListener("click", handleAction);
      container.replaceChildren();
    }
  };
}
