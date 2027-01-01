import {
  JOURNAL_TYPES,
  JOURNAL_VISIBILITY,
  createJournalEntry,
  createJournalChapter,
  getVisibleJournalEntries,
  searchJournalEntries,
  validateJournal
} from "./journal.js";
import { listCampaignsForUser, ensureOwnerMembership } from "../campaigns/campaign-firestore.js";
import { db, firebaseConfigReady } from "../firebase/config.js";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const TYPE_LABELS = {
  session: "Sessão",
  lore: "Lore",
  clue: "Pista",
  quest: "Missão",
  location: "Local",
  character: "Personagem",
  faction: "Facção",
  secret: "Segredo",
  recap: "Resumo",
  custom: "Personalizado"
};
const VISIBILITY_LABELS = {
  public: "Público",
  participants: "Participantes",
  gm_only: "Somente mestres",
  revealed: "Revelação"
};

const CSS = `
.dn-journal{display:grid;gap:15px;color:#f5f3ff}
.dn-journal *{box-sizing:border-box}
.dn-j-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.dn-j-head h2{margin:0 0 6px;font-size:21px}
.dn-j-muted{color:#a5a2bb;font-size:12px;line-height:1.6}
.dn-j-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-j-toolbar{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;align-items:end}
.dn-j-toolbar label,.dn-j-field{display:grid;gap:6px;min-width:0}
.dn-j-toolbar label span,.dn-j-field label{font-size:10px;color:#c9c4dd;font-weight:800}
.dn-journal input,.dn-journal select,.dn-journal textarea{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-journal textarea{min-height:110px;resize:vertical;line-height:1.55}
.dn-j-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-j-field.full{grid-column:1/-1}
.dn-j-button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-j-button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-j-button.danger{color:#ff9caa;border-color:#ff9caa55}
.dn-j-button:disabled{opacity:.45;cursor:not-allowed}
.dn-j-message{font-size:12px;line-height:1.6}
.dn-j-message.error{color:#ff9caa}
.dn-j-message.success{color:#8ee4b0}
.dn-j-list{display:grid;gap:10px}
.dn-j-entry{padding:13px;border:1px solid #ffffff18;border-radius:10px;background:#ffffff05;min-width:0}
.dn-j-entry-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap}
.dn-j-entry h3{margin:0 0 5px;font-size:14px;overflow-wrap:anywhere}
.dn-j-badges{display:flex;gap:5px;flex-wrap:wrap}
.dn-j-badge{padding:4px 7px;border-radius:20px;background:#ffffff10;color:#d8ccff;font-size:9px;font-weight:800}
.dn-j-badge.secret{color:#ffc98c;background:#ffc98c12}
.dn-j-content{margin:9px 0 0;font-size:12px;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere}
.dn-j-meta{margin-top:8px;color:#a5a2bb;font-size:10px;line-height:1.5}
.dn-j-tags{display:flex;gap:5px;flex-wrap:wrap;margin-top:8px}
.dn-j-tag{padding:3px 6px;border-radius:5px;background:#ffffff0a;color:#aaa4c5;font-size:9px}
.dn-j-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
.dn-j-chapters{display:flex;gap:7px;flex-wrap:wrap}
.dn-j-chapter{padding:7px 10px;border:1px solid #ffffff18;border-radius:8px;background:#ffffff06;color:#d7d1e7;font-size:10px}
.dn-j-chapter.active{border-color:#9670ff;background:#8059db22;color:#fff}
.dn-j-empty{padding:23px;border:1px dashed #ffffff22;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px;line-height:1.7}
.dn-j-dirty{color:#ffd38a;font-size:10px;font-weight:800}
.dn-j-two{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end}
@media(max-width:760px){.dn-j-toolbar{grid-template-columns:1fr 1fr}.dn-j-toolbar label:first-child{grid-column:1/-1}}
@media(max-width:560px){.dn-j-toolbar,.dn-j-grid{grid-template-columns:1fr}.dn-j-field.full{grid-column:auto}.dn-j-panel{padding:12px}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-journal-style")) return;
  const style = document.createElement("style");
  style.id = "dn-journal-style";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function safeRandomId() {
  const value = globalThis.crypto?.randomUUID?.();
  if (!value) throw new Error("O navegador não oferece identificadores seguros.");
  return value;
}

function isManager(campaign) {
  return ["owner", "gm", "co_gm"].includes(campaign?.membershipRole);
}

function visibilityOptions(role, selected = "participants") {
  const values = isManager({ membershipRole: role })
    ? JOURNAL_VISIBILITY
    : ["participants"];
  return values.map(value => `<option value="${value}" ${selected === value ? "selected" : ""}>${VISIBILITY_LABELS[value]}</option>`).join("");
}

function formatDate(value) {
  const date = typeof value?.toDate === "function" ? value.toDate() : new Date(value || 0);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString("pt-BR")
    : "Data indisponível";
}

export function mountJournalUI({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Diário: container ou usuário inválido.");
  }
  injectStyles();

  let campaigns = [];
  let campaign = null;
  let campaignId = "";
  let entries = [];
  let chapters = [];
  let selectedChapter = "";
  let searchText = "";
  let filterType = "";
  let editingId = "";
  let selectedEntryId = "";
  let showArchived = false;
  let dirty = false;
  let busy = false;
  let destroyed = false;
  let message = "";
  let messageType = "";
  let entryUnsubscribers = [];
  let entrySnapshots = [];
  let chapterUnsubscribe = null;
  let loadToken = 0;

  const $ = selector => container.querySelector(selector);
  const manager = () => isManager(campaign);
  const canCreate = () => ["owner", "gm", "co_gm", "player"].includes(campaign?.membershipRole);

  function setMessage(value, type = "") {
    message = value;
    messageType = type;
    const element = $("#dnJournalMessage");
    if (element) {
      element.textContent = value;
      element.className = `dn-j-message ${type}`;
    }
  }

  function stopListeners() {
    for (const unsubscribe of entryUnsubscribers) unsubscribe?.();
    entryUnsubscribers = [];
    entrySnapshots = [];
    chapterUnsubscribe?.();
    chapterUnsubscribe = null;
  }

  function visibleEntries() {
    const viewer = { role: campaign?.membershipRole || "spectator" };
    let visible = getVisibleJournalEntries({ entries }, viewer);
    if (!showArchived) visible = visible.filter(entry => !entry.archived);
    if (searchText.trim()) {
      visible = searchJournalEntries({ entries: visible }, searchText, {
        viewer
      });
    }
    if (filterType) visible = visible.filter(entry => entry.type === filterType);
    if (selectedChapter) visible = visible.filter(entry => entry.chapterId === selectedChapter);
    return [...visible].sort((a, b) =>
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      timestamp(b.updatedAt) - timestamp(a.updatedAt)
    );
  }

  function timestamp(value) {
    if (typeof value?.toMillis === "function") return value.toMillis();
    return Number(value || 0);
  }

  function renderChapters() {
    const list = $("#dnJournalChapters");
    if (!list) return;
    list.innerHTML = `
      <button class="dn-j-chapter ${!selectedChapter ? "active" : ""}" type="button" data-action="chapter-filter" data-id="">Todos</button>
      ${chapters.map(chapter => `
        <button class="dn-j-chapter ${selectedChapter === chapter.id ? "active" : ""}" type="button" data-action="chapter-filter" data-id="${escapeHTML(chapter.id)}">
          ${escapeHTML(chapter.title)}${chapter.archived ? " · Arquivado" : ""}
        </button>
      `).join("")}
    `;
  }

  function renderEntry(entry) {
    const own = entry.createdBy === user.uid || entry.authorId === user.uid;
    const canEdit = manager() || (own && entry.visibility === "participants");
    const secret = ["gm_only", "revealed"].includes(entry.visibility);
    return `
      <article class="dn-j-entry">
        <header class="dn-j-entry-head">
          <div>
            <h3>${escapeHTML(entry.title)}</h3>
            <div class="dn-j-meta">${escapeHTML(TYPE_LABELS[entry.type] || entry.type)} · ${escapeHTML(entry.authorId || entry.createdBy || "Autor desconhecido")} · ${escapeHTML(formatDate(entry.createdAt))}</div>
          </div>
          <div class="dn-j-badges">
            <span class="dn-j-badge ${secret ? "secret" : ""}">${escapeHTML(VISIBILITY_LABELS[entry.visibility] || entry.visibility)}</span>
            ${entry.pinned ? '<span class="dn-j-badge">Fixado</span>' : ""}
          </div>
        </header>
        <p class="dn-j-content">${escapeHTML(entry.content)}</p>
        ${entry.tags?.length ? `<div class="dn-j-tags">${entry.tags.map(tag => `<span class="dn-j-tag">#${escapeHTML(tag)}</span>`).join("")}</div>` : ""}
        ${entry.chapterId ? `<div class="dn-j-meta">Capítulo: ${escapeHTML(chapters.find(item => item.id === entry.chapterId)?.title || "Capítulo")}</div>` : ""}
        <div class="dn-j-actions">
          ${canEdit ? `
            <button class="dn-j-button" type="button" data-action="edit" data-id="${escapeHTML(entry.id)}">Editar</button>
            ${manager() ? `
              <button class="dn-j-button" type="button" data-action="pin" data-id="${escapeHTML(entry.id)}">${entry.pinned ? "Desafixar" : "Fixar"}</button>
              <button class="dn-j-button" type="button" data-action="archive" data-id="${escapeHTML(entry.id)}">${entry.archived ? "Desarquivar" : "Arquivar"}</button>
              ${entry.visibility === "revealed"
                ? `<button class="dn-j-button" type="button" data-action="reveal" data-id="${escapeHTML(entry.id)}" data-revealed="${entry.revealed ? "false" : "true"}">${entry.revealed ? "Ocultar novamente" : "Revelar"}</button>`
                : ""}
              <button class="dn-j-button danger" type="button" data-action="delete" data-id="${escapeHTML(entry.id)}">Excluir</button>
            ` : (own ? `<button class="dn-j-button danger" type="button" data-action="delete" data-id="${escapeHTML(entry.id)}">Excluir</button>` : "")}
          ` : ""}
        </div>
      </article>
    `;
  }

  function renderForm() {
    const existing = entries.find(entry => entry.id === editingId) || null;
    if (!canCreate() && !existing) return "";
    return `
      <section class="dn-j-panel">
        <div class="dn-j-head"><div><h3>${existing ? "Editar anotação" : "Nova anotação"}</h3>
          <p class="dn-j-muted">Pistas, lore, recaps, personagens, lugares, segredos e decisões importantes.</p></div>
          ${existing ? '<button class="dn-j-button" type="button" data-action="cancel-edit">Cancelar</button>' : ""}
        </div>
        <form id="dnJournalEntryForm" class="dn-j-grid" style="margin-top:12px">
          <div class="dn-j-field"><label>Título</label><input name="title" maxlength="180" required value="${escapeHTML(existing?.title || "")}"></div>
          <div class="dn-j-field"><label>Tipo</label><select name="type">
            ${JOURNAL_TYPES.map(type => `<option value="${type}" ${(existing?.type || "custom") === type ? "selected" : ""}>${TYPE_LABELS[type]}</option>`).join("")}
          </select></div>
          <div class="dn-j-field"><label>Visibilidade</label><select name="visibility" ${manager() ? "" : "disabled"}>
            ${visibilityOptions(campaign?.membershipRole, existing?.visibility || "participants")}
          </select></div>
          <div class="dn-j-field"><label>Capítulo</label><select name="chapterId">
            <option value="">Sem capítulo</option>
            ${chapters.filter(item => !item.archived || item.id === existing?.chapterId).map(item => `<option value="${escapeHTML(item.id)}" ${existing?.chapterId === item.id ? "selected" : ""}>${escapeHTML(item.title)}</option>`).join("")}
          </select></div>
          <div class="dn-j-field full"><label>Conteúdo</label><textarea name="content" maxlength="50000" required>${escapeHTML(existing?.content || "")}</textarea></div>
          <div class="dn-j-field full"><label>Tags (separadas por vírgula)</label><input name="tags" maxlength="1000" value="${escapeHTML((existing?.tags || []).join(", "))}"></div>
          <div class="dn-j-field"><label><input type="checkbox" name="pinned" style="width:auto" ${existing?.pinned ? "checked" : ""} ${manager() ? "" : "disabled"}> Fixar no diário</label></div>
          <div class="dn-j-field"><label><input type="checkbox" name="revealed" style="width:auto" ${existing?.revealed ? "checked" : ""} ${manager() ? "" : "disabled"}> Revelação publicada</label></div>
          <div class="dn-j-field full"><button class="dn-j-button primary" type="submit">${existing ? "Salvar alterações" : "Adicionar ao diário"}</button></div>
        </form>
      </section>
    `;
  }

  function render() {
    if (destroyed) return;
    const visible = visibleEntries();
    container.innerHTML = `
      <section class="dn-journal">
        <header class="dn-j-head">
          <div><h2>Diário de campanha</h2><p class="dn-j-muted">Lore, pistas, recaps, capítulos, segredos e descobertas do mundo.</p></div>
          <div class="dn-j-actions">
            <span class="dn-j-dirty">${dirty ? "Alterações pendentes" : ""}</span>
            <button class="dn-j-button" type="button" data-action="export" ${visible.length ? "" : "disabled"}>Exportar JSON</button>
            ${canCreate() ? '<button class="dn-j-button primary" type="button" data-action="new">＋ Nova anotação</button>' : ""}
          </div>
        </header>
        <section class="dn-j-panel">
          <div class="dn-j-toolbar">
            <label><span>Campanha</span><select id="dnJournalCampaign" ${campaigns.length ? "" : "disabled"}>
              ${campaigns.map(item => `<option value="${escapeHTML(item.id)}" ${item.id === campaignId ? "selected" : ""}>${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join("")}
            </select></label>
            <label><span>Buscar</span><input id="dnJournalSearch" type="search" value="${escapeHTML(searchText)}" placeholder="Título, texto ou tag"></label>
            <label><span>Tipo</span><select id="dnJournalType"><option value="">Todos os tipos</option>
              ${JOURNAL_TYPES.map(type => `<option value="${type}" ${filterType === type ? "selected" : ""}>${TYPE_LABELS[type]}</option>`).join("")}
            </select></label>
          </div>
          <div id="dnJournalMessage" class="dn-j-message ${messageType}" style="margin-top:10px">${escapeHTML(message)}</div>
        </section>
        ${renderForm()}
        <section class="dn-j-panel">
          <div class="dn-j-head"><div><h3>Capítulos</h3><p class="dn-j-muted">Organize o diário em arcos e partes da campanha.</p></div>
            ${manager() ? '<button class="dn-j-button" type="button" data-action="new-chapter">＋ Novo capítulo</button>' : ""}
          </div>
          <div id="dnJournalChapters" class="dn-j-chapters" style="margin-top:10px"></div>
        </section>
        <section class="dn-j-panel">
          <div class="dn-j-head"><div><h3>Anotações</h3><p class="dn-j-muted">${visible.length} entrada(s) visíveis para seu cargo.</p></div>
            ${manager() ? `<button class="dn-j-button" type="button" data-action="include-archived">${showArchived ? "Ocultar arquivadas" : "Incluir arquivadas"}</button>` : ""}
          </div>
          <div id="dnJournalList" class="dn-j-list" style="margin-top:12px">
            ${visible.length ? visible.map(renderEntry).join("") : '<div class="dn-j-empty">Nenhuma anotação visível neste diário.</div>'}
          </div>
        </section>
      </section>
    `;
    renderChapters();
  }

  async function loadCampaign(nextId) {
    stopListeners();
    campaignId = nextId;
    campaign = campaigns.find(item => item.id === nextId) || null;
    editingId = "";
    selectedChapter = "";
    entries = [];
    chapters = [];
    const token = ++loadToken;
    render();
    if (!campaign) return;
    const base = collection(db, "journalEntries");
    const role = campaign.membershipRole;
    const allowed = isManager(campaign)
      ? ["public", "participants", "gm_only"]
      : ["public", "participants"];
    const safeQueries = [
      {
        key: "shared",
        query: query(
          base,
          where("campaignId", "==", nextId),
          where("visibility", "in", allowed)
        )
      },
      {
        key: "revealed",
        query: query(
          base,
          where("campaignId", "==", nextId),
          where("visibility", "==", "revealed"),
          where("revealed", "==", true)
        )
      }
    ];
    if (isManager(campaign)) {
      safeQueries.push({
        key: "unrevealed",
        query: query(
          base,
          where("campaignId", "==", nextId),
          where("visibility", "==", "revealed"),
          where("revealed", "==", false)
        )
      });
    }
    entrySnapshots = safeQueries.map(() => new Map());
    safeQueries.forEach((subscription, index) => {
      const unsubscribe = onSnapshot(subscription.query, snapshot => {
        if (destroyed || token !== loadToken) return;
        entrySnapshots[index] = new Map(snapshot.docs.map(item => [
          item.id,
          { id: item.id, ...item.data() }
        ]));
        const merged = new Map();
        for (const records of entrySnapshots) {
          for (const [id, entry] of records) merged.set(id, entry);
        }
        entries = [...merged.values()];
        render();
      }, error => {
        if (!destroyed && token === loadToken) {
          setMessage(error.message || "Falha ao carregar o diário.", "error");
        }
      });
      entryUnsubscribers.push(unsubscribe);
    });
    chapterUnsubscribe = onSnapshot(query(
      collection(db, "journalChapters"),
      where("campaignId", "==", nextId),
      orderBy("order", "asc")
    ), snapshot => {
      if (destroyed || token !== loadToken) return;
      chapters = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      render();
    }, error => {
      if (!destroyed && token === loadToken) setMessage(error.message || "Falha ao carregar capítulos.", "error");
    });
  }

  async function initialize() {
    if (!firebaseConfigReady) {
      setMessage("Configure o Firebase para abrir diários de campanha.", "error");
      render();
      return;
    }
    try {
      campaigns = await listCampaignsForUser(user.uid);
      for (const item of campaigns.filter(row => row.ownerId === user.uid)) {
        await ensureOwnerMembership(item.id, user.uid);
      }
      campaigns = await listCampaignsForUser(user.uid);
      if (destroyed) return;
      campaignId = campaigns[0]?.id || "";
      campaign = campaigns.find(item => item.id === campaignId) || null;
      render();
      if (campaignId) await loadCampaign(campaignId);
    } catch (error) {
      if (!destroyed) setMessage(error.message || "Não foi possível carregar campanhas.", "error");
    }
  }

  async function submitEntry(event) {
    const form = event.target;
    if (form?.id !== "dnJournalEntryForm") return;
    event.preventDefault();
    if (!canCreate()) {
      setMessage("Seu cargo não pode criar anotações neste diário.", "error");
      return;
    }
    const data = Object.fromEntries(new FormData(form).entries());
    const existing = entries.find(entry => entry.id === editingId) || null;
    if (existing && !manager() &&
        !(existing.createdBy === user.uid && existing.visibility === "participants")) {
      setMessage("Você só pode editar suas próprias anotações de participantes.", "error");
      return;
    }
    const visibility = manager()
      ? data.visibility
      : (existing?.visibility || "participants");
    const tags = String(data.tags || "").split(",").map(tag => tag.trim()).filter(Boolean);
    try {
      const entry = createJournalEntry({
        ...(existing || {}),
        id: existing?.id || safeRandomId(),
        campaignId,
        title: data.title,
        content: data.content,
        type: data.type,
        visibility,
        chapterId: data.chapterId,
        tags,
        pinned: manager() ? form.elements.pinned.checked : Boolean(existing?.pinned),
        revealed: manager() ? form.elements.revealed.checked : Boolean(existing?.revealed),
        archived: existing?.archived || false,
        authorId: existing?.authorId || user.uid,
        createdBy: existing?.createdBy || user.uid,
        createdAt: existing?.createdAt || Date.now()
      });
      const validation = validateJournal({ entries: [entry], chapters });
      if (!validation.valid) throw new Error(validation.errors.join(" "));
      if (existing) {
        await updateDoc(doc(db, "journalEntries", existing.id), {
          title: entry.title,
          content: entry.content,
          type: entry.type,
          visibility: manager() ? entry.visibility : "participants",
          chapterId: entry.chapterId,
          tags: entry.tags,
          pinned: manager() ? entry.pinned : false,
          revealed: manager() ? entry.revealed : false,
          updatedAt: serverTimestamp()
        });
      } else {
        await addDoc(collection(db, "journalEntries"), {
          ...entry,
          ownerId: campaign.ownerId,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          revealed: manager() ? entry.revealed : false
        });
      }
      editingId = "";
      setMessage("Anotação salva.", "success");
      render();
    } catch (error) {
      setMessage(error.message || "Não foi possível salvar a anotação.", "error");
    }
  }

  async function createChapter() {
    if (!manager()) return;
    const title = window.prompt("Nome do capítulo:");
    if (!title?.trim()) return;
    const description = window.prompt("Descrição do capítulo (opcional):") || "";
    try {
      const chapter = createJournalChapter({
        id: safeRandomId(),
        title,
        description,
        order: chapters.length
      });
      await addDoc(collection(db, "journalChapters"), {
        ...chapter,
        campaignId,
        ownerId: campaign.ownerId,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      setMessage("Capítulo criado.", "success");
    } catch (error) {
      setMessage(error.message || "Não foi possível criar o capítulo.", "error");
    }
  }

  async function updateEntry(entryId, changes) {
    const entry = entries.find(item => item.id === entryId);
    if (!entry || !manager()) return;
    try {
      await updateDoc(doc(db, "journalEntries", entryId), {
        ...changes,
        updatedAt: serverTimestamp()
      });
      setMessage("Anotação atualizada.", "success");
    } catch (error) {
      setMessage(error.message || "Não foi possível atualizar a anotação.", "error");
    }
  }

  async function removeEntry(entryId) {
    const entry = entries.find(item => item.id === entryId);
    if (!entry) return;
    const canDelete = manager() || (entry.createdBy === user.uid && entry.visibility === "participants");
    if (!canDelete) return;
    if (!window.confirm("Excluir esta anotação do diário?")) return;
    try {
      await deleteDoc(doc(db, "journalEntries", entryId));
      setMessage("Anotação excluída.", "success");
    } catch (error) {
      setMessage(error.message || "Não foi possível excluir.", "error");
    }
  }

  function exportJSON() {
    const visible = visibleEntries();
    const payload = {
      format: "dieghost-nexus-journal",
      version: 1,
      campaignId,
      exportedAt: new Date().toISOString(),
      chapters,
      entries: visible
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dieghost-diario-${campaignId}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function onClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button || !container.contains(button)) return;
    const action = button.dataset.action;
    const id = button.dataset.id;
    if (action === "new") {
      editingId = "";
      render();
    } else if (action === "cancel-edit") {
      editingId = "";
      render();
    } else if (action === "export") {
      exportJSON();
    } else if (action === "new-chapter") {
      createChapter();
    } else if (action === "chapter-filter") {
      selectedChapter = id || "";
      render();
    } else if (action === "include-archived" && manager()) {
      showArchived = !showArchived;
      render();
    } else if (action === "edit") {
      const entry = entries.find(item => item.id === id);
      if (!entry) return;
      editingId = id;
      render();
    } else if (action === "pin") {
      const entry = entries.find(item => item.id === id);
      if (entry) updateEntry(id, { pinned: !entry.pinned });
    } else if (action === "archive") {
      const entry = entries.find(item => item.id === id);
      if (entry) updateEntry(id, { archived: !entry.archived });
    } else if (action === "reveal") {
      updateEntry(id, { revealed: button.dataset.revealed === "true" });
    } else if (action === "delete") {
      removeEntry(id);
    }
  }

  function onChange(event) {
    if (event.target?.id === "dnJournalCampaign") {
      loadCampaign(event.target.value);
    } else if (event.target?.id === "dnJournalType") {
      filterType = event.target.value;
      render();
    }
  }

  function onInput(event) {
    if (event.target?.id === "dnJournalSearch") {
      searchText = event.target.value;
      const list = $("#dnJournalList");
      if (list) list.innerHTML = visibleEntries().map(renderEntry).join("") ||
        '<div class="dn-j-empty">Nenhuma anotação corresponde à busca.</div>';
    }
  }

  container.addEventListener("submit", submitEntry);
  container.addEventListener("click", onClick);
  container.addEventListener("change", onChange);
  container.addEventListener("input", onInput);
  render();
  initialize();

  return {
    refresh: () => loadCampaign(campaignId),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      loadToken++;
      stopListeners();
      container.removeEventListener("submit", submitEntry);
      container.removeEventListener("click", onClick);
      container.removeEventListener("change", onChange);
      container.removeEventListener("input", onInput);
      container.replaceChildren();
    }
  };
}
