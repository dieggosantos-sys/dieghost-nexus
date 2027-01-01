import {
  adjustRelationship,
  createRelationshipNetwork,
  getRelationshipSummary,
  removeRelationship,
  setRelationship,
  validateRelationshipNetwork
} from "./relationships.js";
import {
  listCampaignNetworkWorkspaces,
  loadCampaignNetwork,
  saveCampaignNetwork
} from "../campaigns/campaign-network-storage.js";

const RELATION_TYPES = [
  ["personal", "Pessoal"],
  ["family", "Familiar"],
  ["romantic", "Romântica"],
  ["professional", "Profissional"],
  ["rivalry", "Rivalidade"],
  ["political", "Política"],
  ["supernatural", "Sobrenatural"],
  ["custom", "Personalizada"]
];

const STATUS_LABELS = {
  unknown: "Desconhecida",
  hostile: "Hostil",
  distrustful: "Desconfiada",
  neutral: "Neutra",
  friendly: "Amigável",
  devoted: "Devotada"
};

const CSS = `
.dn-relations{display:grid;gap:15px;color:#f5f3ff}
.dn-relations *{box-sizing:border-box}
.dn-r-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.dn-r-head h2{font-size:21px;margin:0 0 6px}
.dn-r-muted{color:#a5a2bb;font-size:12px;line-height:1.6}
.dn-r-toolbar,.dn-r-panel{padding:14px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-r-toolbar{display:flex;align-items:end;gap:10px;flex-wrap:wrap}
.dn-r-toolbar label{display:grid;gap:6px;flex:1;min-width:170px}
.dn-r-toolbar label span,.dn-r-field label{font-size:10px;font-weight:800;color:#c9c4dd}
.dn-relations input,.dn-relations textarea,.dn-relations select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-relations textarea{min-height:85px;resize:vertical}
.dn-r-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-r-field{display:grid;gap:6px}
.dn-r-field.full{grid-column:1/-1}
.dn-r-btn{padding:10px 13px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:11px;font-weight:800;cursor:pointer}
.dn-r-btn.primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4)}
.dn-r-btn.danger{color:#ff9caa;border-color:#ff9caa55}
.dn-r-btn:disabled{opacity:.45;cursor:not-allowed}
.dn-r-message{font-size:12px;line-height:1.6}
.dn-r-message.error{color:#ff9caa}
.dn-r-message.success{color:#8ee4b0}
.dn-r-summary{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:0 0 12px}
.dn-r-summary h3{font-size:15px;margin:0}
.dn-r-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.dn-r-card{padding:14px;border:1px solid #ffffff18;border-radius:11px;background:linear-gradient(145deg,#222238,#191927);min-width:0}
.dn-r-card h4{margin:0;font-size:14px;overflow-wrap:anywhere}
.dn-r-arrow{font-size:18px;color:#9670ff;text-align:center}
.dn-r-status{display:inline-flex;padding:4px 7px;border-radius:20px;background:#ffffff10;color:#d6c8ff;font-size:9px;font-weight:800}
.dn-r-score{font-size:19px;font-weight:900}
.dn-r-meters{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin:12px 0}
.dn-r-meter{padding:7px;border-radius:8px;background:#ffffff08}
.dn-r-meter small{display:block;color:#a5a2bb;font-size:9px}
.dn-r-meter strong{display:block;margin-top:3px;font-size:12px}
.dn-r-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}
.dn-r-empty{padding:22px;border:1px dashed #ffffff24;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px;line-height:1.7}
.dn-r-filter{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) 180px;gap:8px;margin-bottom:12px}
.dn-r-dirty{color:#ffd38a;font-size:10px;font-weight:800}
@media(max-width:620px){.dn-r-grid,.dn-r-filter{grid-template-columns:1fr}.dn-r-field.full{grid-column:auto}.dn-r-meters{grid-template-columns:repeat(2,1fr)}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-relations-style")) return;
  const style = document.createElement("style");
  style.id = "dn-relations-style";
  style.textContent = CSS;
  document.head.appendChild(style);
}

export function mountRelationshipsUI({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Relações: container ou usuário inválido.");
  }
  injectStyles();

  let campaigns = [];
  let selectedCampaignId = "";
  let network = createRelationshipNetwork();
  let editingId = "";
  let dirty = false;
  let loading = false;
  let saving = false;
  let destroyed = false;
  let message = "";
  let messageType = "";
  let queryText = "";
  let entityId = "";
  let direction = "both";
  let currentLoad = 0;

  const $ = selector => container.querySelector(selector);
  const campaign = () => campaigns.find(item => item.id === selectedCampaignId) || null;
  const canEdit = () => ["owner", "gm", "co_gm"].includes(campaign()?.membershipRole);
  const typeLabel = value => RELATION_TYPES.find(item => item[0] === value)?.[1] || value;

  function setMessage(value, type = "") {
    message = value;
    messageType = type;
    const element = $("#dnRelationMessage");
    if (element) {
      element.textContent = value;
      element.className = `dn-r-message ${type}`;
    }
  }

  function filteredRelations() {
    const term = queryText.trim().toLocaleLowerCase("pt-BR");
    const target = entityId.trim();
    return network.relationships.filter(relation => {
      if (target && direction === "outgoing" && relation.fromId !== target) return false;
      if (target && direction === "incoming" && relation.toId !== target) return false;
      if (!term) return true;
      return [
        relation.fromName, relation.toName,
        relation.fromId, relation.toId,
        relation.label, relation.notes, relation.type
      ].join(" ").toLocaleLowerCase("pt-BR").includes(term);
    }).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function renderRelation(relation) {
    const summary = getRelationshipSummary(relation);
    const values = [
      ["Confiança", relation.trust],
      ["Afeto", relation.affection],
      ["Medo", relation.fear],
      ["Respeito", relation.respect]
    ];
    return `
      <article class="dn-r-card">
        <div class="dn-r-summary">
          <div><span class="dn-r-status">${escapeHTML(STATUS_LABELS[summary.status] || summary.status)}</span>
            <div class="dn-r-muted">${escapeHTML(typeLabel(relation.type))}</div>
          </div>
          <div class="dn-r-score">${summary.score > 0 ? "+" : ""}${summary.score}</div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 25px 1fr;align-items:center;gap:6px">
          <div><h4>${escapeHTML(relation.fromName || relation.fromId)}</h4><div class="dn-r-muted">${escapeHTML(relation.fromId)}</div></div>
          <div class="dn-r-arrow">→</div>
          <div><h4>${escapeHTML(relation.toName || relation.toId)}</h4><div class="dn-r-muted">${escapeHTML(relation.toId)}</div></div>
        </div>
        ${relation.label ? `<p class="dn-r-muted">${escapeHTML(relation.label)}</p>` : ""}
        <div class="dn-r-meters">
          ${values.map(([label, value]) => `<div class="dn-r-meter"><small>${label}</small><strong>${Number(value) > 0 ? "+" : ""}${Number(value)}</strong></div>`).join("")}
        </div>
        ${relation.notes ? `<p class="dn-r-muted">${escapeHTML(relation.notes)}</p>` : ""}
        <div class="dn-r-actions">
          ${canEdit() ? `
            <button class="dn-r-btn" type="button" data-action="edit" data-id="${escapeHTML(relation.id)}">Editar</button>
            <button class="dn-r-btn" type="button" data-action="adjust" data-id="${escapeHTML(relation.id)}" data-value="10">Confiança +10</button>
            <button class="dn-r-btn" type="button" data-action="adjust" data-id="${escapeHTML(relation.id)}" data-value="-10">Confiança −10</button>
            <button class="dn-r-btn danger" type="button" data-action="remove" data-id="${escapeHTML(relation.id)}">Excluir</button>
          ` : ""}
        </div>
      </article>
    `;
  }

  function renderForm() {
    if (!canEdit()) return "";
    const current = network.relationships.find(item => item.id === editingId) || {};
    return `
      <section class="dn-r-panel">
        <div class="dn-r-summary"><h3>${editingId ? "Editar relação" : "Nova relação"}</h3>
          ${editingId ? '<button class="dn-r-btn" type="button" data-action="cancel-edit">Cancelar edição</button>' : ""}
        </div>
        <form id="dnRelationshipForm" class="dn-r-grid">
          <div class="dn-r-field"><label>ID de origem</label><input name="fromId" maxlength="160" required value="${escapeHTML(current.fromId || "")}" placeholder="ID do personagem"></div>
          <div class="dn-r-field"><label>Nome de origem</label><input name="fromName" maxlength="120" value="${escapeHTML(current.fromName || "")}" placeholder="Nome para exibição"></div>
          <div class="dn-r-field"><label>ID de destino</label><input name="toId" maxlength="160" required value="${escapeHTML(current.toId || "")}" placeholder="ID do NPC/personagem"></div>
          <div class="dn-r-field"><label>Nome de destino</label><input name="toName" maxlength="120" value="${escapeHTML(current.toName || "")}" placeholder="Nome para exibição"></div>
          <div class="dn-r-field"><label>Tipo de vínculo</label><select name="type">${RELATION_TYPES.map(([key,label]) => `<option value="${key}" ${current.type === key ? "selected" : ""}>${label}</option>`).join("")}</select></div>
          <div class="dn-r-field"><label>Rótulo do vínculo</label><input name="label" maxlength="100" value="${escapeHTML(current.label || "")}" placeholder="Ex.: Antigos aliados"></div>
          <div class="dn-r-field"><label>Confiança (−100 a 100)</label><input name="trust" type="number" min="-100" max="100" value="${Number(current.trust || 0)}"></div>
          <div class="dn-r-field"><label>Afeto (−100 a 100)</label><input name="affection" type="number" min="-100" max="100" value="${Number(current.affection || 0)}"></div>
          <div class="dn-r-field"><label>Medo (0 a 100)</label><input name="fear" type="number" min="0" max="100" value="${Number(current.fear || 0)}"></div>
          <div class="dn-r-field"><label>Respeito (−100 a 100)</label><input name="respect" type="number" min="-100" max="100" value="${Number(current.respect || 0)}"></div>
          <div class="dn-r-field full"><label>Histórico e observações</label><textarea name="notes" maxlength="3000">${escapeHTML(current.notes || "")}</textarea></div>
          <div class="dn-r-field"><label><input type="checkbox" name="publicKnowledge" ${current.publicKnowledge ? "checked" : ""} style="width:auto"> Relação conhecida publicamente</label></div>
          <div class="dn-r-field"><label>&nbsp;</label><button class="dn-r-btn primary" type="submit">${editingId ? "Atualizar relação" : "Adicionar relação"}</button></div>
        </form>
      </section>
    `;
  }

  function render() {
    if (destroyed) return;
    const current = campaign();
    const visible = filteredRelations();
    container.innerHTML = `
      <section class="dn-relations">
        <header class="dn-r-head">
          <div>
            <h2>Relações entre personagens</h2>
            <p class="dn-r-muted">Registre confiança, afeto, medo, respeito, rivalidades e vínculos direcionais entre personagens, NPCs e facções.</p>
          </div>
          <div class="dn-r-actions">
            <span class="dn-r-dirty">${dirty ? "Alterações não salvas" : ""}</span>
            <button class="dn-r-btn" type="button" data-action="export" ${network.relationships.length ? "" : "disabled"}>Exportar JSON</button>
            <button class="dn-r-btn primary" type="button" data-action="save" ${!current || !canEdit() || !dirty || saving ? "disabled" : ""}>Salvar alterações</button>
          </div>
        </header>
        <div class="dn-r-toolbar">
          <label><span>Campanha</span><select id="dnRelationshipCampaign" ${campaigns.length ? "" : "disabled"}>
            ${campaigns.map(item => `<option value="${escapeHTML(item.id)}" ${item.id === selectedCampaignId ? "selected" : ""}>${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join("")}
          </select></label>
          <span class="dn-r-muted">${current ? (canEdit() ? "Edição de mestre habilitada." : "Modo de leitura para este cargo.") : "Selecione uma campanha."}</span>
        </div>
        <div id="dnRelationMessage" class="dn-r-message ${messageType}">${escapeHTML(message)}</div>
        ${renderForm()}
        <section class="dn-r-panel">
          <div class="dn-r-summary"><h3>Vínculos (${visible.length})</h3></div>
          <div class="dn-r-filter">
            <input id="dnRelationshipSearch" type="search" placeholder="Buscar nome, ID, tipo ou observação..." value="${escapeHTML(queryText)}">
            <input id="dnRelationshipEntity" type="search" placeholder="ID para filtrar direção..." value="${escapeHTML(entityId)}">
            <select id="dnRelationshipDirection">
              <option value="both" ${direction === "both" ? "selected" : ""}>Todas as direções</option>
              <option value="outgoing" ${direction === "outgoing" ? "selected" : ""}>Origem = ID</option>
              <option value="incoming" ${direction === "incoming" ? "selected" : ""}>Destino = ID</option>
            </select>
          </div>
          <div class="dn-r-cards">
            ${visible.length ? visible.map(renderRelation).join("") : '<div class="dn-r-empty">Nenhuma relação corresponde à busca. Adicione o primeiro vínculo acima.</div>'}
          </div>
        </section>
      </section>
    `;
  }

  async function loadCampaign(campaignId) {
    const request = ++currentLoad;
    selectedCampaignId = campaignId;
    loading = true;
    dirty = false;
    editingId = "";
    setMessage("");
    render();
    try {
      if (!campaignId) {
        network = createRelationshipNetwork();
        return;
      }
      const loaded = await loadCampaignNetwork({
        user,
        campaignId,
        collectionName: "relationshipNetworks"
      });
      if (destroyed || request !== currentLoad) return;
      network = createRelationshipNetwork({
        ...(loaded.payload || {}),
        campaignId
      });
    } catch (error) {
      if (destroyed || request !== currentLoad) return;
      network = createRelationshipNetwork({ campaignId });
      setMessage(error.message || "Não foi possível carregar as relações.", "error");
    } finally {
      if (!destroyed && request === currentLoad) {
        loading = false;
        render();
      }
    }
  }

  async function save() {
    if (!campaign() || !canEdit() || !dirty || saving) return;
    const validation = validateRelationshipNetwork(network);
    if (!validation.valid) {
      setMessage(validation.errors.join(" "), "error");
      return;
    }
    saving = true;
    render();
    try {
      await saveCampaignNetwork({
        user,
        campaign: campaign(),
        collectionName: "relationshipNetworks",
        payload: network
      });
      dirty = false;
      setMessage("Rede de relações salva na campanha.", "success");
    } catch (error) {
      setMessage(error.message || "Não foi possível salvar as relações.", "error");
    } finally {
      saving = false;
      render();
    }
  }

  function markChanged() {
    dirty = true;
    render();
  }

  function exportJSON() {
    const blob = new Blob([JSON.stringify({
      format: "dieghost-nexus-relationships",
      version: 1,
      campaignId: selectedCampaignId,
      network
    }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dieghost-relacoes-${selectedCampaignId || "campanha"}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function onSubmit(event) {
    const form = event.target;
    if (form?.id !== "dnRelationshipForm") return;
    event.preventDefault();
    if (!canEdit()) {
      setMessage("Seu cargo não pode alterar as relações.", "error");
      return;
    }
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      const payload = {
        ...data,
        id: editingId || undefined,
        trust: Number(data.trust || 0),
        affection: Number(data.affection || 0),
        fear: Number(data.fear || 0),
        respect: Number(data.respect || 0),
        publicKnowledge: form.elements.publicKnowledge.checked
      };
      const previous = editingId
        ? network.relationships.find(item => item.id === editingId)
        : null;
      let base = network;
      if (previous && (
        previous.fromId !== payload.fromId ||
        previous.toId !== payload.toId ||
        previous.type !== payload.type
      )) {
        base = removeRelationship(network, editingId);
      }
      network = setRelationship(base, payload);
      editingId = "";
      markChanged();
    } catch (error) {
      setMessage(error.message || "Não foi possível registrar a relação.", "error");
    }
  }

  function onClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button || !container.contains(button)) return;
    const action = button.dataset.action;
    if (action === "save") {
      save();
      return;
    }
    if (action === "export") {
      exportJSON();
      return;
    }
    if (action === "cancel-edit") {
      editingId = "";
      render();
      return;
    }
    if (!canEdit()) return;
    const id = button.dataset.id;
    if (action === "edit") {
      editingId = id;
      render();
    } else if (action === "adjust") {
      const relation = network.relationships.find(item => item.id === id);
      if (!relation) return;
      network = adjustRelationship(
        network,
        relation.fromId,
        relation.toId,
        { trust: Number(button.dataset.value) },
        relation.type
      );
      markChanged();
    } else if (action === "remove") {
      if (!window.confirm("Excluir esta relação?")) return;
      network = removeRelationship(network, id);
      markChanged();
    }
  }

  function onInput(event) {
    if (event.target?.id === "dnRelationshipSearch") {
      queryText = event.target.value;
      render();
      const input = $("#dnRelationshipSearch");
      input?.focus();
      input?.setSelectionRange(queryText.length, queryText.length);
    } else if (event.target?.id === "dnRelationshipEntity") {
      entityId = event.target.value;
      render();
      const input = $("#dnRelationshipEntity");
      input?.focus();
      input?.setSelectionRange(entityId.length, entityId.length);
    }
  }

  function onChange(event) {
    if (event.target?.id === "dnRelationshipCampaign") {
      onCampaignChange(event);
    } else if (event.target?.id === "dnRelationshipDirection") {
      direction = event.target.value;
      render();
    }
  }

  function onCampaignChange(event) {
    const nextId = event.target.value;
    if (dirty && !window.confirm("Descartar as alterações não salvas e trocar de campanha?")) {
      event.target.value = selectedCampaignId;
      return;
    }
    loadCampaign(nextId);
  }

  async function initialize() {
    try {
      campaigns = await listCampaignNetworkWorkspaces(user);
      if (destroyed) return;
      selectedCampaignId = campaigns[0]?.id || "";
      render();
      if (selectedCampaignId) await loadCampaign(selectedCampaignId);
    } catch (error) {
      setMessage(error.message || "Não foi possível carregar as campanhas.", "error");
      render();
    }
  }

  container.addEventListener("submit", onSubmit);
  container.addEventListener("click", onClick);
  container.addEventListener("input", onInput);
  container.addEventListener("change", onChange);
  render();
  initialize();

  return {
    refresh: () => loadCampaign(selectedCampaignId),
    save,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      currentLoad++;
      container.removeEventListener("submit", onSubmit);
      container.removeEventListener("click", onClick);
      container.removeEventListener("input", onInput);
      container.removeEventListener("change", onChange);
      container.replaceChildren();
    }
  };
}
