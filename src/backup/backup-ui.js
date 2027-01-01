import {
  BACKUP_COLLECTIONS,
  BACKUP_LIMITS,
  createCampaignBackup,
  getCampaignRestoreDocumentPath,
  prepareCampaignRestore,
  validateCampaignBackup
} from "./backup-engine.js";
import {
  ensureOwnerMembership,
  listCampaignsForUser
} from "../campaigns/campaign-firestore.js";
import { db, firebaseConfigReady } from "../firebase/config.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const MANAGER_ROLES = new Set(["owner", "gm", "co_gm"]);
const VISIBILITY_VALUES = [
  "campaign", "players", "visible", "public", "gm", "hidden", "gm_only", "private"
];
const NESTED_COLLECTIONS = new Set(["npcMemories", "sessionEvents", "campaignMessages"]);
const SINGLETON_COLLECTIONS = new Set(["factionNetworks", "relationshipNetworks"]);
const SPECIAL_COLLECTIONS = new Set([
  ...NESTED_COLLECTIONS,
  ...SINGLETON_COLLECTIONS,
  "npcs",
  "quests",
  "campaignSessions",
  "journalEntries",
  "journalChapters",
  "campaignMessages"
]);

const CSS = `
.dn-backups{display:grid;gap:15px;color:#f5f3ff}
.dn-backups *{box-sizing:border-box}
.dn-b-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dn-b-head h2{margin:0 0 6px;font-size:21px}
.dn-b-muted{color:#a5a2bb;font-size:12px;line-height:1.65}
.dn-b-panel{padding:16px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-b-panel h3{margin:0 0 8px;font-size:15px}
.dn-b-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px}
.dn-b-field{display:grid;gap:6px;min-width:0}
.dn-b-field.full{grid-column:1/-1}
.dn-b-field label{font-size:10px;font-weight:800;color:#c9c4dd}
.dn-backups input,.dn-backups select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-backups input[type=file]{padding:8px}
.dn-b-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.dn-b-btn{padding:10px 13px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:11px;font-weight:800;cursor:pointer}
.dn-b-btn.primary{border:0;background:linear-gradient(110deg,#8059db,#507de4)}
.dn-b-btn:disabled{opacity:.45;cursor:not-allowed}
.dn-b-message{font-size:12px;line-height:1.6}
.dn-b-message.error{color:#ff9caa}
.dn-b-message.success{color:#8ee4b0}
.dn-b-progress{height:7px;overflow:hidden;border-radius:20px;background:#ffffff15}
.dn-b-progress span{display:block;width:0;height:100%;background:linear-gradient(90deg,#8059db,#507de4);transition:width .15s}
.dn-b-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:13px}
.dn-b-stat{padding:10px;border:1px solid #ffffff12;border-radius:8px;background:#ffffff05}
.dn-b-stat strong{display:block;font-size:17px}
.dn-b-stat span{display:block;margin-top:4px;color:#a5a2bb;font-size:9px}
.dn-b-list{display:grid;gap:7px;margin-top:12px}
.dn-b-row{display:flex;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid #ffffff12;border-radius:7px;font-size:11px}
.dn-b-row span:last-child{color:#bdb5d2;font-variant-numeric:tabular-nums}
.dn-b-note{padding:10px 12px;border-left:3px solid #9670ff;border-radius:4px;background:#ffffff07;color:#c9c4dd;font-size:11px;line-height:1.6}
.dn-b-check{display:flex;align-items:flex-start;gap:8px;color:#c9c4dd;font-size:11px;line-height:1.5}
.dn-b-check input{width:auto;margin:2px 0 0}
.dn-b-empty{padding:20px;border:1px dashed #ffffff22;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px;line-height:1.7}
@media(max-width:620px){.dn-b-grid{grid-template-columns:1fr}.dn-b-field.full{grid-column:auto}.dn-b-stats{grid-template-columns:repeat(2,1fr)}.dn-b-panel{padding:12px}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-backups-style")) return;
  const style = document.createElement("style");
  style.id = "dn-backups-style";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function uniqueId() {
  const id = globalThis.crypto?.randomUUID?.();
  if (!id) throw new Error("O navegador não oferece identificadores seguros.");
  return id;
}

function isManager(campaign) {
  return MANAGER_ROLES.has(campaign?.membershipRole);
}

function emptyCollections() {
  return Object.fromEntries(BACKUP_COLLECTIONS.map(name => [name, []]));
}

async function readVisibleCollection(name, campaign, user) {
  if (name === "factionNetworks" || name === "relationshipNetworks") {
    const snapshot = await getDoc(doc(db, name, campaign.id));
    if (!snapshot.exists()) return [];
    return [{ id: snapshot.id, ...snapshot.data() }];
  }

  if (name === "campaignMessages") {
    const snapshot = await getDocs(collection(db, "campaigns", campaign.id, "messages"));
    return snapshot.docs.map(item => ({
      ...item.data(),
      id: item.id,
      campaignId: campaign.id
    }));
  }

  if (name === "journalChapters") {
    const snapshot = await getDocs(query(
      collection(db, name),
      where("campaignId", "==", campaign.id)
    ));
    return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
  }

  if (name === "npcs") {
    const rows = [];
    for (const visibility of ["campaign", "gm"]) {
      const snapshot = await getDocs(query(
        collection(db, "npcs"),
        where("campaignId", "==", campaign.id),
        where("visibility", "==", visibility)
      ));
      rows.push(...snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
    }
    const privateSnapshot = await getDocs(query(
      collection(db, "npcs"),
      where("campaignId", "==", campaign.id),
      where("visibility", "==", "private"),
      where("createdBy", "==", user.uid)
    ));
    rows.push(...privateSnapshot.docs.map(item => ({ id: item.id, ...item.data() })));
    return [...new Map(rows.map(row => [row.id, row])).values()];
  }

  if (name === "quests" || name === "campaignSessions") {
    const snapshot = await getDocs(query(
      collection(db, name),
      where("campaignId", "==", campaign.id),
      where("visibility", "in", ["campaign", "gm"])
    ));
    return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
  }

  if (name === "journalEntries") {
    const snapshot = await getDocs(query(
      collection(db, name),
      where("campaignId", "==", campaign.id),
      where("visibility", "in", ["public", "participants", "gm_only", "revealed"])
    ));
    return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
  }

  if (name === "npcMemories") {
    const npcs = await readVisibleCollection("npcs", campaign, user);
    const rows = [];
    for (const npc of npcs) {
      for (const visibility of ["campaign", "gm"]) {
        const snapshot = await getDocs(query(
          collection(db, "npcs", npc.id, "memories"),
          where("visibility", "==", visibility)
        ));
        rows.push(...snapshot.docs.map(item => ({
          id: item.id,
          npcId: npc.id,
          ...item.data()
        })));
      }
      const ownPrivate = await getDocs(query(
        collection(db, "npcs", npc.id, "memories"),
        where("visibility", "==", "private"),
        where("createdBy", "==", user.uid)
      ));
      rows.push(...ownPrivate.docs.map(item => ({
        id: item.id,
        npcId: npc.id,
        ...item.data()
      })));
    }
    return rows;
  }

  if (name === "sessionEvents") {
    const sessions = await readVisibleCollection("campaignSessions", campaign, user);
    const rows = [];
    for (const session of sessions) {
      const snapshot = await getDocs(query(
        collection(db, "campaignSessions", session.id, "events"),
        where("visibility", "in", ["campaign", "gm"])
      ));
      rows.push(...snapshot.docs.map(item => ({
        id: item.id,
        sessionId: session.id,
        ...item.data()
      })));
    }
    return rows;
  }

  const snapshot = await getDocs(query(
    collection(db, name),
    where("campaignId", "==", campaign.id),
    where("visibility", "in", VISIBILITY_VALUES)
  ));
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
}

async function collectCampaignData(campaign, user, onProgress = () => {}) {
  const collections = emptyCollections();
  const names = BACKUP_COLLECTIONS.filter(name =>
    !NESTED_COLLECTIONS.has(name) && name !== "campaignMessages"
  );
  let completed = 0;
  for (let index = 0; index < names.length; index += 4) {
    const group = names.slice(index, index + 4);
    const results = await Promise.all(group.map(async name => {
      try {
        return [name, await readVisibleCollection(name, campaign, user)];
      } catch (error) {
        error.message = `${name}: ${error.message || "Falha ao ler coleção"}`;
        throw error;
      }
    }));
    for (const [name, rows] of results) collections[name] = rows;
    completed += group.length;
    onProgress(Math.min(75, Math.round(completed / names.length * 75)));
  }

  // Child collections are fetched after their parents have been collected.
  const sessions = collections.campaignSessions || [];
  const sessionEvents = [];
  for (const session of sessions) {
    const snapshot = await getDocs(query(
      collection(db, "campaignSessions", session.id, "events"),
      where("visibility", "in", ["campaign", "gm"])
    ));
    sessionEvents.push(...snapshot.docs.map(item => ({
      id: item.id,
      sessionId: session.id,
      ...item.data()
    })));
  }
  collections.sessionEvents = sessionEvents;

  const memories = [];
  for (const npc of collections.npcs || []) {
    for (const visibility of ["campaign", "gm"]) {
      const snapshot = await getDocs(query(
        collection(db, "npcs", npc.id, "memories"),
        where("visibility", "==", visibility)
      ));
      memories.push(...snapshot.docs.map(item => ({
        id: item.id,
        npcId: npc.id,
        ...item.data()
      })));
    }
    const ownPrivate = await getDocs(query(
      collection(db, "npcs", npc.id, "memories"),
      where("visibility", "==", "private"),
      where("createdBy", "==", user.uid)
    ));
    memories.push(...ownPrivate.docs.map(item => ({
      id: item.id,
      npcId: npc.id,
      ...item.data()
    })));
  }
  collections.npcMemories = memories;

  const messages = await getDocs(collection(db, "campaigns", campaign.id, "messages"));
  collections.campaignMessages = messages.docs.map(item => ({
    ...item.data(),
    id: item.id,
    campaignId: campaign.id
  }));

  const files = await getDocs(query(
    collection(db, "campaigns", campaign.id, "files"),
    where("visibility", "in", ["campaign", "gm"])
  ));
  const storageManifest = files.docs.map(item => ({
    id: item.id,
    ...item.data()
  }));

  return { collections, storageManifest };
}

function sanitizeRestoreRow(row, campaign, user) {
  const data = { ...row.data };
  delete data.importedFromBackup;

  if (row.collection === "npcs") {
    data.id = row.id;
    data.ownerId = campaign.ownerId;
    data.campaignId = campaign.id;
    data.createdBy = user.uid;
  } else if (row.collection === "npcMemories") {
    data.id = row.id;
    data.npcId = row.parentId;
    data.ownerId = campaign.ownerId;
    data.campaignId = campaign.id;
    data.createdBy = user.uid;
    data.createdAt = serverTimestamp();
  } else if (row.collection === "quests") {
    data.id = row.id;
    data.status = "available";
    data.rewardClaimed = false;
  } else if (row.collection === "campaignSessions") {
    data.status = "scheduled";
    data.startedAt = null;
    data.endedAt = null;
    data.createdAt = serverTimestamp();
    data.updatedAt = serverTimestamp();
  } else if (row.collection === "sessionEvents") {
    delete data.id;
    data.sessionId = row.parentId;
    data.createdAt = serverTimestamp();
  } else if (row.collection === "journalEntries") {
    data.id = row.id;
    data.authorId = user.uid;
    data.createdBy = user.uid;
    data.createdAt = serverTimestamp();
    data.updatedAt = serverTimestamp();
    data.links = Array.isArray(data.links) ? data.links : [];
    data.tags = Array.isArray(data.tags) ? data.tags : [];
    data.chapterId = typeof data.chapterId === "string" ? data.chapterId : "";
  } else if (row.collection === "journalChapters") {
    data.id = row.id;
    data.createdAt = serverTimestamp();
    data.updatedAt = serverTimestamp();
    data.archived = Boolean(data.archived);
  } else if (row.collection === "sessionEvents") {
    delete data.id;
    delete data.importedFromBackup;
    data.sessionId = row.parentId;
    data.campaignId = campaign.id;
    data.ownerId = campaign.ownerId;
    data.createdBy = user.uid;
    data.createdAt = serverTimestamp();
  } else if (row.collection === "campaignMessages") {
    delete data.id;
    delete data.ownerId;
    delete data.createdBy;
    delete data.importedFromBackup;
    data.campaignId = campaign.id;
    data.senderId = user.uid;
    data.type = ["text", "roll"].includes(data.type) ? data.type : "text";
    data.body = String(data.body || "").slice(0, 4000);
    data.createdAt = serverTimestamp();
    for (const key of Object.keys(data)) {
      if (!["campaignId", "senderId", "body", "type", "notation", "roll", "createdAt"].includes(key)) {
        delete data[key];
      }
    }
  } else if (row.collection === "factionNetworks" || row.collection === "relationshipNetworks") {
    delete data.importedFromBackup;
    data.id = undefined;
    data.createdAt = serverTimestamp();
    data.updatedAt = serverTimestamp();
    delete data.id;
  }
  if (["campaignSessions", "sessionEvents", "journalEntries", "journalChapters",
       "factionNetworks", "relationshipNetworks"].includes(row.collection)) {
    data.ownerId = campaign.ownerId;
    data.createdBy = user.uid;
    data.campaignId = campaign.id;
  }
  return data;
}

export function mountBackupUI({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Backup: container ou usuário inválido.");
  }
  injectStyles();

  let campaigns = [];
  let sourceCampaignId = "";
  let targetCampaignId = "";
  let importedBackup = null;
  let loading = false;
  let destroyed = false;
  let message = "";
  let messageType = "";
  let status = "";
  let progress = 0;

  const $ = selector => container.querySelector(selector);
  const campaignById = id => campaigns.find(item => item.id === id) || null;

  function setMessage(value, type = "") {
    message = value;
    messageType = type;
    const element = $("#dnBackupMessage");
    if (element) {
      element.textContent = value;
      element.className = `dn-b-message ${type}`;
    }
  }

  function render() {
    if (destroyed) return;
    const makeOptions = selectedId => campaigns.map(item =>
      `<option value="${escapeHTML(item.id)}" ${item.id === selectedId ? "selected" : ""}>${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`
    ).join("");
    const sourceOptions = makeOptions(sourceCampaignId);
    const targetOptions = makeOptions(targetCampaignId);
    const counts = importedBackup?.summary?.collections || {};
    const populated = Object.entries(counts).filter(([, value]) => value > 0);
    container.innerHTML = `
      <section class="dn-backups">
        <header class="dn-b-head">
          <div>
            <h2>Backup e restauração</h2>
            <p class="dn-b-muted">Exporte os dados de uma campanha ou restaure um backup em outra campanha que você administra.</p>
          </div>
          <span class="dn-b-muted">Limite do arquivo: ${Math.round(BACKUP_LIMITS.maxBytes / 1024 / 1024)} MB</span>
        </header>

        <section class="dn-b-panel">
          <h3>Exportar campanha</h3>
          <p class="dn-b-muted">A exportação inclui regras de campanha, personagens, mapas, tokens, dados, fichas, itens, economia, missões, sessões, eventos, NPCs, diário e redes narrativas que sua conta pode acessar.</p>
          <div class="dn-b-grid">
            <div class="dn-b-field full">
              <label for="dnBackupSource">Campanha de origem</label>
              <select id="dnBackupSource" ${campaigns.length ? "" : "disabled"}>
                ${sourceOptions}
              </select>
            </div>
          </div>
          <div class="dn-b-actions" style="margin-top:12px">
            <button class="dn-b-btn primary" type="button" data-action="export" ${!campaigns.length || loading ? "disabled" : ""}>Gerar e baixar backup</button>
          </div>
        </section>

        <section class="dn-b-panel">
          <h3>Restaurar backup</h3>
          <div class="dn-b-grid">
            <div class="dn-b-field full">
              <label for="dnBackupFile">Arquivo JSON de backup</label>
              <input id="dnBackupFile" type="file" accept="application/json,.json">
            </div>
            <div class="dn-b-field full">
              <label for="dnBackupTarget">Campanha de destino</label>
              <select id="dnBackupTarget" ${campaigns.length ? "" : "disabled"}>
                ${targetOptions}
              </select>
            </div>
          </div>
          <div id="dnBackupPreview">
            ${importedBackup ? `
              <div class="dn-b-stats">
                <div class="dn-b-stat"><strong>${importedBackup.summary.recordCount}</strong><span>Registros</span></div>
                <div class="dn-b-stat"><strong>${Object.values(counts).filter(value => value > 0).length}</strong><span>Coleções</span></div>
                <div class="dn-b-stat"><strong>${importedBackup.storage?.manifest?.length || 0}</strong><span>Arquivos no manifesto</span></div>
                <div class="dn-b-stat"><strong>${importedBackup.summary.recordCount > 0 ? "Válido" : "Vazio"}</strong><span>Validação</span></div>
              </div>
              <div class="dn-b-list">
                ${populated.map(([name, count]) => `<div class="dn-b-row"><span>${escapeHTML(name)}</span><span>${count}</span></div>`).join("")}
              </div>
            ` : '<div class="dn-b-empty" style="margin-top:10px">Selecione um arquivo JSON para validar e visualizar seu conteúdo.</div>'}
          </div>
          <label class="dn-b-check" style="margin-top:13px">
            <input id="dnBackupConfirm" type="checkbox">
            <span>Entendo que a restauração cria registros na campanha de destino. Redes de facções e relações existentes não serão sobrescritas; o processo pode ser concluído em lotes.</span>
          </label>
          <div class="dn-b-actions" style="margin-top:12px">
            <button class="dn-b-btn primary" type="button" data-action="restore" ${!importedBackup || !campaigns.length || loading ? "disabled" : ""}>Restaurar na campanha selecionada</button>
          </div>
        </section>

        <section class="dn-b-panel">
          <h3>Progresso</h3>
          <div class="dn-b-progress"><span style="width:${progress}%"></span></div>
          <div id="dnBackupStatus" class="dn-b-muted" style="margin-top:7px">${escapeHTML(status)}</div>
          <div id="dnBackupMessage" class="dn-b-message ${messageType}" style="margin-top:9px">${escapeHTML(message)}</div>
          <div class="dn-b-note" style="margin-top:12px">
            O JSON não incorpora arquivos binários. Ele guarda apenas o manifesto e os caminhos dos arquivos; a restauração não copia imagens, áudio, vídeos ou documentos para a campanha de destino. Esses arquivos permanecem na campanha de origem. Progresso individual de missões e mensagens privadas diretas não são exportados.
          </div>
        </section>
      </section>
    `;
  }

  async function initialize() {
    if (!firebaseConfigReady) {
      setMessage("Configure o Firebase para ativar a exportação e restauração.", "error");
      render();
      return;
    }
    try {
      campaigns = await listCampaignsForUser(user.uid);
      for (const item of campaigns.filter(row => row.ownerId === user.uid)) {
        await ensureOwnerMembership(item.id, user.uid);
      }
      campaigns = await listCampaignsForUser(user.uid);
      campaigns = campaigns.filter(isManager);
      sourceCampaignId = campaigns[0]?.id || "";
      targetCampaignId = sourceCampaignId;
      if (!campaigns.length) {
        setMessage("Você precisa ser proprietário, mestre ou co-mestre de uma campanha para fazer backup.", "error");
      }
      render();
    } catch (error) {
      setMessage(error.message || "Não foi possível carregar as campanhas.", "error");
      render();
    }
  }

  async function exportBackup() {
    const campaign = campaignById(sourceCampaignId);
    if (!campaign || !isManager(campaign) || loading) return;
    loading = true;
    progress = 0;
    status = "Lendo os dados disponíveis da campanha...";
    setMessage("");
    render();
    try {
      const campaignSnapshot = await getDoc(doc(db, "campaigns", campaign.id));
      if (!campaignSnapshot.exists()) throw new Error("Campanha não encontrada.");
      const campaignData = { id: campaignSnapshot.id, ...campaignSnapshot.data() };
      const { collections, storageManifest } = await collectCampaignData(
        campaign,
        user,
        value => {
          progress = value;
          status = `Coletando coleções... ${value}%`;
          const bar = $(".dn-b-progress span");
          if (bar) bar.style.width = `${value}%`;
          const statusElement = $("#dnBackupStatus");
          if (statusElement) statusElement.textContent = `Coletando coleções... ${value}%`;
        }
      );
      const backup = createCampaignBackup({
        campaignId: campaign.id,
        exportedBy: user.uid,
        campaign: campaignData,
        collections,
        storageManifest
      });
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: "application/json"
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `dieghost-backup-${campaign.id}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      progress = 100;
      status = `${backup.summary.recordCount} registros exportados em ${Object.keys(backup.collections).length} coleções.`;
      setMessage("Backup gerado e baixado com sucesso.", "success");
    } catch (error) {
      setMessage(error.message || "Não foi possível exportar a campanha.", "error");
      status = "Exportação interrompida.";
    } finally {
      loading = false;
      render();
    }
  }

  async function readBackupFile(file) {
    if (!file) {
      importedBackup = null;
      render();
      return;
    }
    if (file.size > BACKUP_LIMITS.maxBytes) {
      importedBackup = null;
      setMessage("O arquivo ultrapassa o limite de 10 MB.", "error");
      render();
      return;
    }
    try {
      const parsed = JSON.parse(await file.text());
      const validation = validateCampaignBackup(parsed);
      if (!validation.valid) {
        importedBackup = null;
        setMessage(validation.errors.join(" "), "error");
        render();
        return;
      }
      importedBackup = parsed;
      setMessage(`Backup válido: ${parsed.summary.recordCount} registros.`, "success");
      render();
    } catch (error) {
      importedBackup = null;
      setMessage(error.message || "Arquivo JSON inválido.", "error");
      render();
    }
  }

  async function restoreBackup() {
    const campaign = campaignById(targetCampaignId);
    if (!campaign || !isManager(campaign) || !importedBackup || loading) return;
    if (!$("#dnBackupConfirm")?.checked) {
      setMessage("Confirme que entende o efeito da restauração antes de continuar.", "error");
      return;
    }
    if (!window.confirm(
      `Restaurar ${importedBackup.summary.recordCount} registros em "${campaign.name}"? Isso cria uma cópia dentro da campanha de destino.`
    )) return;

    loading = true;
    progress = 0;
    status = "Validando e preparando referências...";
    setMessage("");
    render();
    let committed = 0;
    try {
      const rows = prepareCampaignRestore(importedBackup, {
        targetCampaignId: campaign.id,
        targetOwnerId: campaign.ownerId,
        importedBy: user.uid,
        idFactory: uniqueId
      });

      for (const networkName of ["factionNetworks", "relationshipNetworks"]) {
        const networkRow = rows.find(row => row.collection === networkName);
        if (networkRow) {
          const existing = await getDoc(doc(db, networkName, campaign.id));
          if (existing.exists()) {
            throw new Error(`A campanha de destino já possui ${networkName}. Para evitar sobrescrever a rede atual, restaure em uma campanha sem essa rede.`);
          }
        }
      }

      for (const row of rows) {
        if (row.collection === "npcs") {
          const parentRef = doc(db, "npcs", row.id);
          const existing = await getDoc(parentRef);
          if (existing.exists()) throw new Error("Um NPC restaurado já existe no destino.");
        }
      }

      const writeRows = rows.map(row => ({
        ...row,
        data: sanitizeRestoreRow(row, campaign, user)
      }));
      const chunks = [];
      for (let index = 0; index < writeRows.length; index += 400) {
        chunks.push(writeRows.slice(index, index + 400));
      }

      for (let index = 0; index < chunks.length; index++) {
        const batch = writeBatch(db);
        for (const row of chunks[index]) {
          const path = getCampaignRestoreDocumentPath(row).split("/");
          batch.set(doc(db, ...path), row.data);
        }
        await batch.commit();
        committed += chunks[index].length;
        progress = Math.round(committed / Math.max(1, writeRows.length) * 100);
        status = `Restaurados ${committed} de ${writeRows.length} registros.`;
        const bar = $(".dn-b-progress span");
        if (bar) bar.style.width = `${progress}%`;
        const statusElement = $("#dnBackupStatus");
        if (statusElement) statusElement.textContent = status;
      }
      setMessage(
        `Restauração concluída: ${committed} registros na campanha "${campaign.name}".`,
        "success"
      );
      status = "Concluído.";
      $("#dnBackupConfirm").checked = false;
    } catch (error) {
      setMessage(
        committed
          ? `Restauração parcial: ${committed} registros gravados. Erro: ${error.message || "falha desconhecida"}`
          : (error.message || "Não foi possível restaurar o backup."),
        "error"
      );
      status = committed ? "Interrompido após gravação parcial." : "Restauração não iniciada.";
    } finally {
      loading = false;
      render();
    }
  }

  function onChange(event) {
    if (event.target?.id === "dnBackupSource") sourceCampaignId = event.target.value;
    else if (event.target?.id === "dnBackupTarget") targetCampaignId = event.target.value;
    else if (event.target?.id === "dnBackupFile") {
      readBackupFile(event.target.files?.[0]).catch(error =>
        setMessage(error.message, "error")
      );
    }
  }

  function onClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button || !container.contains(button)) return;
    if (button.dataset.action === "export") exportBackup();
    else if (button.dataset.action === "restore") restoreBackup();
  }

  container.addEventListener("change", onChange);
  container.addEventListener("click", onClick);
  render();
  initialize();

  return {
    refresh: initialize,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      container.removeEventListener("change", onChange);
      container.removeEventListener("click", onClick);
      container.replaceChildren();
    }
  };
}
