import {
  addFactionMember,
  changeFactionInfluence,
  createFaction,
  createFactionNetwork,
  getFactionStanding,
  removeFactionMember,
  setFactionRelation
} from "./factions.js";
import {
  listCampaignNetworkWorkspaces,
  loadCampaignNetwork,
  saveCampaignNetwork
} from "../campaigns/campaign-network-storage.js";

const CSS = `
.dn-factions{display:grid;gap:15px;color:#f5f3ff}
.dn-factions *{box-sizing:border-box}
.dn-f-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.dn-f-head h2{font-size:21px;margin:0 0 6px}
.dn-f-muted{color:#a5a2bb;font-size:12px;line-height:1.6}
.dn-f-toolbar,.dn-f-panel{padding:14px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-f-toolbar{display:flex;align-items:end;gap:10px;flex-wrap:wrap}
.dn-f-toolbar label,.dn-f-field{display:grid;gap:6px;flex:1;min-width:160px}
.dn-f-toolbar label span,.dn-f-field label{font-size:10px;font-weight:800;color:#c9c4dd}
.dn-factions input,.dn-factions textarea,.dn-factions select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-factions textarea{min-height:75px;resize:vertical}
.dn-f-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-f-field.full{grid-column:1/-1}
.dn-f-btn{padding:10px 13px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:11px;font-weight:800;cursor:pointer}
.dn-f-btn.primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4)}
.dn-f-btn.danger{color:#ff9caa;border-color:#ff9caa55}
.dn-f-btn:disabled{opacity:.45;cursor:not-allowed}
.dn-f-message{font-size:12px;line-height:1.6}
.dn-f-message.error{color:#ff9caa}
.dn-f-message.success{color:#8ee4b0}
.dn-f-section-title{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px}
.dn-f-section-title h3{font-size:15px;margin:0}
.dn-f-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.dn-f-card{padding:14px;border:1px solid #ffffff18;border-radius:11px;background:linear-gradient(145deg,#222238,#191927);min-width:0}
.dn-f-card h4{margin:0;font-size:15px;overflow-wrap:anywhere}
.dn-f-card p{font-size:11px;color:#c9c4dd;line-height:1.6;overflow-wrap:anywhere}
.dn-f-meta{color:#a5a2bb;font-size:10px;line-height:1.6}
.dn-f-meter{height:7px;border-radius:12px;background:#ffffff15;overflow:hidden;margin:7px 0}
.dn-f-meter span{display:block;height:100%;background:linear-gradient(90deg,#8059db,#507fe4)}
.dn-f-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}
.dn-f-member{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 0;border-top:1px solid #ffffff12;font-size:11px}
.dn-f-member strong{font-size:11px}
.dn-f-inline-form{display:grid;grid-template-columns:1fr 1fr auto;gap:6px;margin-top:10px}
.dn-f-relation{display:grid;grid-template-columns:1fr auto 1fr auto;align-items:center;gap:8px;padding:10px 0;border-top:1px solid #ffffff12}
.dn-f-relation strong{font-size:11px}
.dn-f-relation small{display:block;color:#a5a2bb;font-size:10px;margin-top:3px}
.dn-f-empty{padding:22px;border:1px dashed #ffffff24;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px;line-height:1.7}
.dn-f-dirty{color:#ffd38a;font-size:10px;font-weight:800}
@media(max-width:620px){.dn-f-grid{grid-template-columns:1fr}.dn-f-field.full{grid-column:auto}.dn-f-inline-form{grid-template-columns:1fr}.dn-f-relation{grid-template-columns:1fr auto 1fr}.dn-f-relation .dn-f-btn{grid-column:1/-1}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-factions-style")) return;
  const style = document.createElement("style");
  style.id = "dn-factions-style";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function makeRelationName(id, factions) {
  return factions.find(item => item.id === id)?.name || "Facção removida";
}

export function mountFactionsUI({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Facções: container ou usuário inválido.");
  }
  injectStyles();

  let campaigns = [];
  let selectedCampaignId = "";
  let network = createFactionNetwork();
  let dirty = false;
  let loading = false;
  let saving = false;
  let destroyed = false;
  let message = "";
  let messageType = "";
  let currentLoad = 0;

  const $ = selector => container.querySelector(selector);
  const campaign = () => campaigns.find(item => item.id === selectedCampaignId) || null;
  const canEdit = () => ["owner", "gm", "co_gm"].includes(campaign()?.membershipRole);

  function setMessage(value, type = "") {
    message = value;
    messageType = type;
    const element = $("#dnFactionMessage");
    if (element) {
      element.textContent = value;
      element.className = `dn-f-message ${type}`;
    }
  }

  function factionOptions(selected = "") {
    return network.factions.map(faction =>
      `<option value="${escapeHTML(faction.id)}" ${faction.id === selected ? "selected" : ""}>${escapeHTML(faction.name)}</option>`
    ).join("");
  }

  function renderMembers(faction) {
    return `
      <div class="dn-f-members">
        <div class="dn-f-meta">Membros (${faction.members.length})</div>
        ${faction.members.length ? faction.members.map(member => `
          <div class="dn-f-member">
            <span><strong>${escapeHTML(member.name)}</strong><span class="dn-f-meta"> · ${escapeHTML(member.role)}</span></span>
            ${canEdit() ? `<button class="dn-f-btn danger" type="button" data-action="remove-member" data-faction="${escapeHTML(faction.id)}" data-member="${escapeHTML(member.id)}">Remover</button>` : ""}
          </div>
        `).join("") : '<div class="dn-f-meta">Nenhum membro cadastrado.</div>'}
        ${canEdit() ? `
          <form class="dn-f-inline-form" data-form="member" data-faction="${escapeHTML(faction.id)}">
            <input name="name" maxlength="120" placeholder="Nome do membro" required>
            <input name="role" maxlength="80" placeholder="Cargo ou função" value="Membro">
            <button class="dn-f-btn" type="submit">Adicionar</button>
          </form>
        ` : ""}
      </div>
    `;
  }

  function renderFaction(faction) {
    const influence = Math.max(0, Math.min(100, Number(faction.influence) || 0));
    return `
      <article class="dn-f-card">
        <div class="dn-f-section-title">
          <h4>${escapeHTML(faction.name)}</h4>
          <span class="dn-f-meta">${influence}/100 influência</span>
        </div>
        <div class="dn-f-meter"><span style="width:${influence}%"></span></div>
        <div class="dn-f-meta">${escapeHTML(faction.category)} · ${escapeHTML(faction.alignment || "Sem alinhamento")}</div>
        <div class="dn-f-meta">Sede: ${escapeHTML(faction.headquarters || "Não definida")}</div>
        <p>${escapeHTML(faction.description || "Sem descrição.")}</p>
        ${canEdit() ? `
          <div class="dn-f-actions">
            <button class="dn-f-btn" type="button" data-action="influence" data-id="${escapeHTML(faction.id)}" data-amount="-10">−10</button>
            <button class="dn-f-btn" type="button" data-action="influence" data-id="${escapeHTML(faction.id)}" data-amount="10">+10</button>
            <button class="dn-f-btn danger" type="button" data-action="remove-faction" data-id="${escapeHTML(faction.id)}">Excluir facção</button>
          </div>
        ` : ""}
        ${renderMembers(faction)}
      </article>
    `;
  }

  function renderRelations() {
    const rows = network.relations || [];
    if (!rows.length) return '<div class="dn-f-empty">Nenhuma relação diplomática registrada.</div>';
    return rows.map(relation => {
      const standing = getFactionStanding(relation.value);
      return `
        <div class="dn-f-relation">
          <div><strong>${escapeHTML(makeRelationName(relation.fromId, network.factions))}</strong><small>${escapeHTML(relation.note || "Sem observação")}</small></div>
          <div><strong>${Number(relation.value) > 0 ? "+" : ""}${Number(relation.value)}</strong><small>${escapeHTML(standing)}</small></div>
          <div><strong>${escapeHTML(makeRelationName(relation.toId, network.factions))}</strong></div>
          ${canEdit() ? `<button class="dn-f-btn danger" type="button" data-action="remove-relation" data-id="${escapeHTML(relation.id)}">Remover</button>` : ""}
        </div>
      `;
    }).join("");
  }

  function render() {
    if (destroyed) return;
    const current = campaign();
    const editable = canEdit();
    container.innerHTML = `
      <section class="dn-factions">
        <header class="dn-f-head">
          <div>
            <h2>Facções e reputação</h2>
            <p class="dn-f-muted">Organizações, membros, influência, alianças e rivalidades do mundo.</p>
          </div>
          <div class="dn-f-actions">
            <span class="dn-f-dirty">${dirty ? "Alterações não salvas" : ""}</span>
            <button class="dn-f-btn" type="button" data-action="export" ${network.factions.length ? "" : "disabled"}>Exportar JSON</button>
            <button class="dn-f-btn primary" type="button" data-action="save" ${!current || !editable || saving || !dirty ? "disabled" : ""}>Salvar alterações</button>
          </div>
        </header>
        <div class="dn-f-toolbar">
          <label><span>Campanha</span><select id="dnFactionCampaign" ${campaigns.length ? "" : "disabled"}>
            ${campaigns.map(item => `<option value="${escapeHTML(item.id)}" ${item.id === selectedCampaignId ? "selected" : ""}>${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join("")}
          </select></label>
          <span class="dn-f-muted">${current ? (editable ? "Edição de mestre habilitada." : "Modo de leitura para este cargo.") : "Selecione uma campanha."}</span>
        </div>
        <div id="dnFactionMessage" class="dn-f-message ${messageType}">${escapeHTML(message)}</div>
        ${!current ? '<div class="dn-f-empty">Nenhuma campanha disponível. Crie uma campanha ou aceite um convite para começar.</div>' : ""}
        <section class="dn-f-panel">
          <div class="dn-f-section-title"><h3>Organizações (${network.factions.length})</h3></div>
          ${editable ? `
            <form id="dnFactionCreateForm" class="dn-f-grid">
              <div class="dn-f-field"><label>Nome</label><input name="name" maxlength="140" required placeholder="Ex.: Ordem do Véu"></div>
              <div class="dn-f-field"><label>Categoria</label><input name="category" maxlength="80" placeholder="Guilda, reino, culto..."></div>
              <div class="dn-f-field"><label>Alinhamento ou ideologia</label><input name="alignment" maxlength="80"></div>
              <div class="dn-f-field"><label>Sede</label><input name="headquarters" maxlength="160"></div>
              <div class="dn-f-field full"><label>História e objetivos</label><textarea name="description" maxlength="5000"></textarea></div>
              <div class="dn-f-field"><label>Influência inicial (0–100)</label><input name="influence" type="number" min="0" max="100" value="0"></div>
              <div class="dn-f-field"><label>&nbsp;</label><button class="dn-f-btn primary" type="submit">Criar facção</button></div>
            </form>
          ` : ""}
          <div class="dn-f-cards" style="margin-top:14px">
            ${network.factions.length ? network.factions.map(renderFaction).join("") : '<div class="dn-f-empty">Nenhuma facção criada nesta campanha.</div>'}
          </div>
        </section>
        <section class="dn-f-panel">
          <div class="dn-f-section-title"><h3>Relações diplomáticas</h3></div>
          ${editable && network.factions.length >= 2 ? `
            <form id="dnFactionRelationForm" class="dn-f-grid">
              <div class="dn-f-field"><label>Facção de origem</label><select name="fromId" required>${factionOptions()}</select></div>
              <div class="dn-f-field"><label>Facção de destino</label><select name="toId" required>${factionOptions()}</select></div>
              <div class="dn-f-field"><label>Reputação (−100 a 100)</label><input name="value" type="number" min="-100" max="100" value="0" required></div>
              <div class="dn-f-field"><label>Tratado ou observação</label><input name="note" maxlength="1000" placeholder="Ex.: Aliança comercial"></div>
              <div class="dn-f-field"><label>&nbsp;</label><button class="dn-f-btn primary" type="submit">Registrar relação</button></div>
            </form>
          ` : ""}
          <div style="margin-top:12px">${renderRelations()}</div>
        </section>
      </section>
    `;
  }

  async function loadCampaign(campaignId) {
    const request = ++currentLoad;
    selectedCampaignId = campaignId;
    loading = true;
    dirty = false;
    setMessage("");
    render();
    try {
      if (!campaignId) {
        network = createFactionNetwork();
        return;
      }
      const loaded = await loadCampaignNetwork({
        user,
        campaignId,
        collectionName: "factionNetworks"
      });
      if (destroyed || request !== currentLoad) return;
      network = createFactionNetwork({
        ...(loaded.payload || {}),
        campaignId
      });
    } catch (error) {
      if (destroyed || request !== currentLoad) return;
      network = createFactionNetwork({ campaignId });
      setMessage(error.message || "Não foi possível carregar a rede de facções.", "error");
    } finally {
      if (!destroyed && request === currentLoad) {
        loading = false;
        render();
      }
    }
  }

  function markChanged() {
    dirty = true;
    render();
  }

  async function save() {
    if (!campaign() || !canEdit() || !dirty || saving) return;
    saving = true;
    render();
    try {
      await saveCampaignNetwork({
        user,
        campaign: campaign(),
        collectionName: "factionNetworks",
        payload: network
      });
      dirty = false;
      setMessage("Rede de facções salva na campanha.", "success");
    } catch (error) {
      setMessage(error.message || "Não foi possível salvar as facções.", "error");
    } finally {
      saving = false;
      render();
    }
  }

  function exportJSON() {
    const blob = new Blob([JSON.stringify({
      format: "dieghost-nexus-factions",
      version: 1,
      campaignId: selectedCampaignId,
      network
    }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dieghost-faccoes-${selectedCampaignId || "campanha"}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function onSubmit(event) {
    const form = event.target;
    if (!form?.matches("form")) return;
    event.preventDefault();
    if (!canEdit()) {
      setMessage("Seu cargo não pode alterar a rede de facções.", "error");
      return;
    }
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      if (form.id === "dnFactionCreateForm") {
        const faction = createFaction({
          ...data,
          influence: Number(data.influence || 0)
        });
        network.factions.push(faction);
        form.reset();
        markChanged();
      } else if (form.id === "dnFactionRelationForm") {
        if (data.fromId === data.toId) throw new Error("Escolha duas facções diferentes.");
        network = setFactionRelation(
          network,
          data.fromId,
          data.toId,
          Number(data.value),
          data.note
        );
        markChanged();
      } else if (form.dataset.form === "member") {
        network = addFactionMember(network, form.dataset.faction, {
          name: data.name,
          role: data.role
        });
        markChanged();
      }
    } catch (error) {
      setMessage(error.message || "Não foi possível aplicar a alteração.", "error");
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
    if (!canEdit()) return;
    const factionId = button.dataset.id;
    if (action === "influence") {
      network = changeFactionInfluence(network, factionId, Number(button.dataset.amount));
      markChanged();
    } else if (action === "remove-member") {
      network = removeFactionMember(network, button.dataset.faction, button.dataset.member);
      markChanged();
    } else if (action === "remove-faction") {
      if (!window.confirm("Excluir esta facção e suas relações diplomáticas?")) return;
      network.factions = network.factions.filter(item => item.id !== factionId);
      network.relations = network.relations.filter(item =>
        item.fromId !== factionId && item.toId !== factionId
      );
      markChanged();
    } else if (action === "remove-relation") {
      network.relations = network.relations.filter(item => item.id !== factionId);
      markChanged();
    }
  }

  function onChange(event) {
    if (event.target?.id === "dnFactionCampaign") onCampaignChange(event);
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
      if (!firebaseConfigReady) throw new Error("Configure o Firebase para acessar as redes de campanha.");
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

  function onCampaignChange(event) {
    const nextId = event.target.value;
    if (dirty && !window.confirm("Descartar as alterações não salvas e trocar de campanha?")) {
      event.target.value = selectedCampaignId;
      return;
    }
    loadCampaign(nextId);
  }

  container.addEventListener("submit", onSubmit);
  container.addEventListener("click", onClick);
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
      container.removeEventListener("change", onChange);
      container.replaceChildren();
    }
  };
}
