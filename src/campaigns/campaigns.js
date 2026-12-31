
import {
  collection,
  getDocs,
  query,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

import { db } from "../firebase/config.js";
import {
  createCampaignWithOwner,
  updateCampaignForOwner,
  archiveCampaign,
  acceptCampaignInvitation
} from "./campaign-firestore.js";
import { mountCampaignMembers } from "./campaign-members-ui.js";

/**
 * DieGhost Nexus
 * Campaign Management Module
 * Version: 1.0.0
 *
 * Gerenciamento de campanhas pessoais.
 * Preparado para expansão com jogadores, convites,
 * permissões, sistemas e sessões.
 */

const COLLECTION = "campaigns";

const VISIBILITIES = [
  { value: "private", label: "Privada" },
  { value: "public", label: "Pública" },
  { value: "invite", label: "Por convite" }
];

const GENRES = [
  "Fantasia medieval",
  "Fantasia sombria",
  "Sobrenatural",
  "Terror",
  "Cyberpunk",
  "Ficção científica",
  "Pós-apocalíptico",
  "Aventura",
  "Mistério",
  "Outro"
];

const CSS = `
.dn-campaigns {
  color: #f5f3ff;
  width: 100%;
}

.dn-campaigns * {
  box-sizing: border-box;
}

.dn-campaign-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 15px;
  margin-bottom: 25px;
}

.dn-campaign-header h2 {
  margin: 0 0 7px;
  font-size: 21px;
}

.dn-campaign-muted {
  color: #a5a2bb;
  font-size: 12px;
  line-height: 1.7;
}

.dn-campaign-primary {
  padding: 12px 17px;
  border: 0;
  border-radius: 9px;
  background: linear-gradient(110deg, #8059db, #507fe4);
  color: white;
  font-weight: 700;
  cursor: pointer;
}

.dn-campaign-primary:hover {
  filter: brightness(1.12);
}

.dn-campaign-primary:disabled {
  opacity: .6;
  cursor: wait;
}

.dn-campaign-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.dn-campaign-card {
  min-width: 0;
  padding: 21px;
  border: 1px solid #ffffff15;
  border-radius: 13px;
  background: linear-gradient(145deg, #222238, #191927);
}

.dn-campaign-card h3 {
  margin: 0 0 9px;
  font-size: 17px;
  overflow-wrap: anywhere;
}

.dn-campaign-card p {
  color: #a5a2bb;
  font-size: 12px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}

.dn-campaign-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin: 15px 0;
}

.dn-campaign-tag {
  padding: 5px 9px;
  border-radius: 6px;
  background: #9670ff19;
  color: #c6b1ff;
  font-size: 10px;
}

.dn-campaign-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 18px;
}

.dn-campaign-secondary,
.dn-campaign-danger {
  padding: 9px 12px;
  border: 1px solid #ffffff20;
  border-radius: 7px;
  background: #ffffff08;
  color: white;
  cursor: pointer;
  font-size: 11px;
}

.dn-campaign-danger {
  color: #ff9caa;
  border-color: #ff9caa35;
}

.dn-campaign-secondary:hover,
.dn-campaign-danger:hover {
  border-color: #9670ff;
}

.dn-campaign-form {
  margin-bottom: 22px;
  padding: 23px;
  border: 1px solid #9670ff44;
  border-radius: 13px;
  background: #1b1b2b;
}

.dn-campaign-form h3 {
  margin: 0 0 20px;
}

.dn-campaign-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 15px;
}

.dn-campaign-field {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}

.dn-campaign-field.full {
  grid-column: 1 / -1;
}

.dn-campaign-field label {
  color: #c9c4dd;
  font-size: 11px;
  font-weight: 700;
}

.dn-campaign-field input,
.dn-campaign-field select,
.dn-campaign-field textarea {
  width: 100%;
  padding: 12px;
  border: 1px solid #ffffff20;
  border-radius: 8px;
  outline: none;
  background: #11111d;
  color: white;
  font: inherit;
  font-size: 12px;
}

.dn-campaign-field textarea {
  min-height: 95px;
  resize: vertical;
}

.dn-campaign-field input:focus,
.dn-campaign-field select:focus,
.dn-campaign-field textarea:focus {
  border-color: #9670ff;
}

.dn-campaign-form-actions {
  display: flex;
  gap: 9px;
  margin-top: 20px;
}

.dn-campaign-message {
  margin: 13px 0;
  font-size: 12px;
  line-height: 1.6;
}

.dn-campaign-message.error {
  color: #ff9caa;
}

.dn-campaign-message.success {
  color: #8ee4b0;
}

.dn-campaign-empty {
  padding: 30px 20px;
  border: 1px dashed #ffffff25;
  border-radius: 12px;
  text-align: center;
  color: #a5a2bb;
  line-height: 1.8;
  font-size: 13px;
}

.dn-campaign-loading {
  padding: 25px;
  color: #bda5ff;
  font-size: 13px;
}

@media (max-width: 650px) {
  .dn-campaign-list,
  .dn-campaign-fields {
    grid-template-columns: 1fr;
  }

  .dn-campaign-field.full {
    grid-column: auto;
  }

  .dn-campaign-form {
    padding: 17px;
  }
}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-campaign-styles")) return;

  const style = document.createElement("style");
  style.id = "dn-campaign-styles";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function formatDate(timestamp) {
  if (!timestamp?.toDate) return "Data não disponível";

  return timestamp.toDate().toLocaleDateString("pt-BR");
}

function getVisibilityLabel(value) {
  return VISIBILITIES.find(item => item.value === value)?.label
    || "Privada";
}

function validateCampaign(data) {
  if (!data.name || data.name.trim().length < 3) {
    throw new Error("O nome precisa ter pelo menos 3 caracteres.");
  }

  if (data.name.length > 70) {
    throw new Error("O nome pode ter no máximo 70 caracteres.");
  }

  if (data.description.length > 1500) {
    throw new Error("A descrição pode ter no máximo 1500 caracteres.");
  }

  if (!data.genre) {
    throw new Error("Selecione o gênero da campanha.");
  }

  if (!data.visibility) {
    throw new Error("Selecione a privacidade da campanha.");
  }
}

function getFormHTML(campaign = null) {
  const editing = Boolean(campaign);

  return `
    <form class="dn-campaign-form" id="dnCampaignForm">
      <h3>${editing ? "Editar campanha" : "Nova campanha"}</h3>

      <div class="dn-campaign-fields">

        <div class="dn-campaign-field full">
          <label for="dnCampaignName">Nome da campanha *</label>
          <input
            id="dnCampaignName"
            name="name"
            type="text"
            maxlength="70"
            minlength="3"
            required
            placeholder="Ex.: As Crônicas do Abismo"
            value="${escapeHTML(campaign?.name || "")}"
          >
        </div>

        <div class="dn-campaign-field">
          <label for="dnCampaignGenre">Gênero *</label>
          <select id="dnCampaignGenre" name="genre" required>
            <option value="">Selecione um gênero</option>
            ${GENRES.map(genre => `
              <option
                value="${escapeHTML(genre)}"
                ${campaign?.genre === genre ? "selected" : ""}
              >${escapeHTML(genre)}</option>
            `).join("")}
          </select>
        </div>

        <div class="dn-campaign-field">
          <label for="dnCampaignTheme">Temática</label>
          <input
            id="dnCampaignTheme"
            name="theme"
            type="text"
            maxlength="100"
            placeholder="Ex.: Mistério e exploração"
            value="${escapeHTML(campaign?.theme || "")}"
          >
        </div>

        <div class="dn-campaign-field">
          <label for="dnCampaignSystem">Sistema de RPG</label>
          <input
            id="dnCampaignSystem"
            name="system"
            type="text"
            maxlength="100"
            placeholder="Ex.: Sistema próprio"
            value="${escapeHTML(campaign?.system || "")}"
          >
        </div>

        <div class="dn-campaign-field">
          <label for="dnCampaignVisibility">Privacidade *</label>
          <select
            id="dnCampaignVisibility"
            name="visibility"
            required
          >
            ${VISIBILITIES.map(item => `
              <option
                value="${item.value}"
                ${campaign?.visibility === item.value ||
                  (!campaign && item.value === "private")
                  ? "selected" : ""}
              >${item.label}</option>
            `).join("")}
          </select>
        </div>

        <div class="dn-campaign-field full">
          <label for="dnCampaignDescription">Descrição</label>
          <textarea
            id="dnCampaignDescription"
            name="description"
            maxlength="1500"
            placeholder="Conte um pouco sobre o universo, a história e a proposta da campanha..."
          >${escapeHTML(campaign?.description || "")}</textarea>
        </div>

      </div>

      <div class="dn-campaign-message" id="dnCampaignFormMessage"></div>

      <div class="dn-campaign-form-actions">
        <button class="dn-campaign-primary" type="submit">
          ${editing ? "Salvar alterações" : "Criar campanha"}
        </button>

        <button
          class="dn-campaign-secondary"
          type="button"
          data-action="cancel-form"
        >Cancelar</button>
      </div>
    </form>
  `;
}

function renderCampaignCard(campaign) {
  return `
    <article class="dn-campaign-card">
      <h3>${escapeHTML(campaign.name)}</h3>

      <p>
        ${escapeHTML(
          campaign.description || "Nenhuma descrição adicionada."
        )}
      </p>

      <div class="dn-campaign-tags">
        <span class="dn-campaign-tag">
          ${escapeHTML(campaign.genre || "Sem gênero")}
        </span>

        <span class="dn-campaign-tag">
          ${escapeHTML(getVisibilityLabel(campaign.visibility))}
        </span>
      </div>

      <p>
        <strong>Temática:</strong>
        ${escapeHTML(campaign.theme || "Não definida")}
      </p>

      <p>
        <strong>Sistema:</strong>
        ${escapeHTML(campaign.system || "Não definido")}
      </p>

      <p>
        <strong>Criada em:</strong>
        ${escapeHTML(formatDate(campaign.createdAt))}
      </p>

      <div class="dn-campaign-actions">
        <button
          class="dn-campaign-secondary"
          type="button"
          data-action="manage"
          data-id="${escapeHTML(campaign.id)}"
        >Gerenciar membros</button>

        <button
          class="dn-campaign-secondary"
          type="button"
          data-action="edit"
          data-id="${escapeHTML(campaign.id)}"
        >✎ Editar</button>

        <button
          class="dn-campaign-danger"
          type="button"
          data-action="delete"
          data-id="${escapeHTML(campaign.id)}"
        >Excluir</button>
      </div>
    </article>
  `;
}

/**
 * Inicializa a Central de Campanhas.
 *
 * @param {Object} options
 * @param {HTMLElement} options.container
 * @param {Object} options.user
 * @returns {{destroy: Function, refresh: Function}}
 */
export function mountCampaigns({ container, user } = {}) {
  if (!(container instanceof HTMLElement)) {
    throw new Error("Campanhas: container inválido.");
  }

  if (!user?.uid) {
    throw new Error("Campanhas: usuário não autenticado.");
  }

  injectStyles();

  let campaigns = [];
  let editingId = null;
  let destroyed = false;
  let loading = false;
  let memberManager = null;

  const campaignCollection = collection(db, COLLECTION);

  function render() {
    if (destroyed) return;

    container.innerHTML = `
      <div class="dn-campaigns">

        <div class="dn-campaign-header">
          <div>
            <h2>Suas campanhas</h2>
            <p class="dn-campaign-muted">
              Crie e organize os universos das suas aventuras.
            </p>
          </div>

          <button
            type="button"
            class="dn-campaign-primary"
            data-action="new"
          >＋ Nova campanha</button>
        </div>

        <div id="dnCampaignFormArea"></div>
        <div id="dnCampaignManagementArea"></div>
        <div id="dnCampaignInviteArea">
          ${renderPendingInvitation()}
        </div>

        <div id="dnCampaignList">
          ${loading
            ? '<div class="dn-campaign-loading">Carregando campanhas...</div>'
            : campaigns.length
              ? `<div class="dn-campaign-list">
                  ${campaigns.map(renderCampaignCard).join("")}
                </div>`
              : `<div class="dn-campaign-empty">
                  <div style="font-size:32px;margin-bottom:12px">⚔</div>
                  <strong>Nenhuma campanha criada ainda.</strong>
                  <br>
                  Seu próximo universo começa aqui.
                  <br>
                  Clique em "Nova campanha" para começar.
                </div>`
          }
        </div>

        <div id="dnCampaignGlobalMessage"></div>

      </div>
    `;

    bindEvents();

    if (editingId) {
      const campaign = campaigns.find(item => item.id === editingId);

      if (campaign) {
        showForm(campaign);
      }
    }
  }

  function getPendingInvitation() {
    const url = new URL(window.location.href);
    const campaignId = url.searchParams.get("dnCampaign") || "";
    const invitationId = url.searchParams.get("dnInvite") || "";
    const token = url.searchParams.get("dnToken") || "";
    if (!campaignId || !invitationId || !token) return null;
    if (campaignId.length > 128 || invitationId.length > 128 || token.length !== 64) return null;
    return { campaignId, invitationId, token };
  }

  function renderPendingInvitation() {
    const pending = getPendingInvitation();
    if (!pending) return "";
    return `
      <div class="dn-campaign-form">
        <h3>Convite para campanha</h3>
        <p class="dn-campaign-muted">Você recebeu um convite para participar de uma campanha. Entre na sua conta e aceite para adicionar a campanha à sua lista.</p>
        <button class="dn-campaign-primary" type="button" data-action="accept-invite">Aceitar convite</button>
      </div>
    `;
  }

  async function acceptPendingInvitation() {
    const pending = getPendingInvitation();
    const button = container.querySelector('[data-action="accept-invite"]');
    if (!pending || !button) return;
    button.disabled = true;
    button.textContent = "Validando convite...";
    try {
      const result = await acceptCampaignInvitation({
        ...pending,
        userId: user.uid
      });
      const url = new URL(window.location.href);
      ["dnCampaign", "dnInvite", "dnToken"].forEach(key => url.searchParams.delete(key));
      window.history.replaceState(window.history.state, "", url.toString());
      await refresh();
      showMessage(`Convite aceito! Você entrou na campanha como ${result.role}.`, "success");
    } catch (error) {
      button.disabled = false;
      button.textContent = "Tentar novamente";
      showMessage(error.message || "Não foi possível aceitar o convite.");
    }
  }

  function manageCampaign(id) {
    const campaign = campaigns.find(item => item.id === id);
    if (!campaign || campaign.ownerId !== user.uid) {
      showMessage("Campanha não encontrada ou sem permissão.");
      return;
    }
    memberManager?.destroy?.();
    memberManager = null;
    const area = container.querySelector("#dnCampaignManagementArea");
    const list = container.querySelector("#dnCampaignList");
    if (!area || !list) return;
    list.hidden = true;
    memberManager = mountCampaignMembers({
      container: area,
      campaign,
      user,
      onBack() {
        memberManager?.destroy?.();
        memberManager = null;
        list.hidden = false;
      }
    });
  }

  function showMessage(message, type = "error") {
    const target = container.querySelector("#dnCampaignGlobalMessage");

    if (!target) return;

    target.innerHTML = `
      <div class="dn-campaign-message ${type}">
        ${escapeHTML(message)}
      </div>
    `;
  }

  function showForm(campaign = null) {
    editingId = campaign?.id || null;

    const area = container.querySelector("#dnCampaignFormArea");
    if (!area) return;

    area.innerHTML = getFormHTML(campaign);

    const input = area.querySelector("#dnCampaignName");
    input?.focus();

    area.querySelector('[data-action="cancel-form"]')
      ?.addEventListener("click", () => {
        editingId = null;
        area.innerHTML = "";
      });

    area.querySelector("#dnCampaignForm")
      ?.addEventListener("submit", handleFormSubmit);
  }

  function getFormData(form) {
    const values = new FormData(form);

    return {
      name: String(values.get("name") || "").trim(),
      genre: String(values.get("genre") || "").trim(),
      theme: String(values.get("theme") || "").trim(),
      system: String(values.get("system") || "").trim(),
      visibility: String(values.get("visibility") || "").trim(),
      description: String(values.get("description") || "").trim()
    };
  }

  async function handleFormSubmit(event) {
    event.preventDefault();

    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    const message = form.querySelector("#dnCampaignFormMessage");

    const data = getFormData(form);

    try {
      validateCampaign(data);

      button.disabled = true;
      button.textContent = "Salvando...";
      message.textContent = "";

      if (editingId) {
        await updateCampaignForOwner(editingId, user.uid, data);
        showMessage("Campanha atualizada com sucesso!", "success");
      } else {
        await createCampaignWithOwner(data, user);
        showMessage("Campanha criada com sucesso!", "success");
      }

      editingId = null;
      await refresh();

    } catch (error) {
      console.error("DieGhost Nexus: campaign save error", error);

      message.textContent = error.message === "Missing or insufficient permissions."
        ? "O Firestore não permitiu essa operação. Verifique as regras de segurança."
        : error.message || "Não foi possível salvar a campanha.";

      message.className = "dn-campaign-message error";

      button.disabled = false;
      button.textContent = editingId
        ? "Salvar alterações"
        : "Criar campanha";
    }
  }

  async function editCampaign(id) {
    const campaign = campaigns.find(item => item.id === id);

    if (!campaign || campaign.ownerId !== user.uid) {
      showMessage("Campanha não encontrada ou sem permissão.");
      return;
    }

    showForm(campaign);
  }

  async function deleteCampaign(id) {
    const campaign = campaigns.find(item => item.id === id);

    if (!campaign || campaign.ownerId !== user.uid) {
      showMessage("Campanha não encontrada ou sem permissão.");
      return;
    }

    const confirmed = window.confirm(
      `Deseja realmente excluir a campanha "${campaign.name}"? Essa ação não poderá ser desfeita.`
    );

    if (!confirmed) return;

    try {
      await archiveCampaign(id, user.uid);

      showMessage("Campanha arquivada com sucesso. Os dados e o histórico foram preservados.", "success");

      if (editingId === id) {
        editingId = null;
      }

      await refresh();

    } catch (error) {
      console.error("DieGhost Nexus: campaign delete error", error);

      showMessage(
        error.code === "permission-denied"
          ? "Você não tem permissão para excluir esta campanha."
          : "Não foi possível excluir a campanha."
      );
    }
  }

  function bindEvents() {
    container.querySelector('[data-action="new"]')
      ?.addEventListener("click", () => showForm());

    container.querySelectorAll('[data-action="edit"]')
      .forEach(button => {
        button.addEventListener("click", () => {
          editCampaign(button.dataset.id);
        });
      });

    container.querySelectorAll('[data-action="delete"]')
      .forEach(button => {
        button.addEventListener("click", () => {
          deleteCampaign(button.dataset.id);
        });
      });

    container.querySelectorAll('[data-action="manage"]')
      .forEach(button => {
        button.addEventListener("click", () => {
          manageCampaign(button.dataset.id);
        });
      });

    container.querySelector('[data-action="accept-invite"]')
      ?.addEventListener("click", acceptPendingInvitation);
  }

  async function refresh() {
    if (destroyed) return;

    loading = true;
    render();

    try {
      const campaignQuery = query(
        campaignCollection,
        where("ownerId", "==", user.uid)
      );

      const snapshot = await getDocs(campaignQuery);

      if (destroyed) return;

      campaigns = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      })).filter(item => item.status !== "archived");

      campaigns.sort((a, b) => {
        const dateA = a.createdAt?.toMillis?.() || 0;
        const dateB = b.createdAt?.toMillis?.() || 0;

        return dateB - dateA;
      });

      loading = false;
      render();

    } catch (error) {
      console.error("DieGhost Nexus: campaign loading error", error);

      loading = false;
      render();

      showMessage(
        error.code === "permission-denied"
          ? "Acesso negado. Verifique as regras de segurança do Firestore."
          : "Não foi possível carregar suas campanhas."
      );
    }
  }

  render();
  refresh();

  return {
    refresh,

    destroy() {
      destroyed = true;
      memberManager?.destroy?.();
      memberManager = null;
      campaigns = [];
      container.replaceChildren();
    }
  };
}
