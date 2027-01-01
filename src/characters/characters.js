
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
import { createCharacterRecord, filterCharacters, updateCharacterRecord } from "./character-engine.js";

const MODULE_NAME = "DieGhost Nexus Characters";
const CHARACTERS_COLLECTION = "characters";
const CAMPAIGNS_COLLECTION = "campaigns";

const DEFAULT_CHARACTER = {
  name: "",
  concept: "",
  race: "",
  className: "",
  level: 1,
  campaignId: "",
  description: ""
};

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function normalizeText(value, maxLength = 1500) {
  return String(value || "").trim().slice(0, maxLength);
}

function createStyles() {
  return `
    .dn-characters {
      color: #e8eaf2;
      font-family: inherit;
      width: 100%;
    }

    .dn-characters * {
      box-sizing: border-box;
    }

    .dn-characters-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 14px;
      flex-wrap: wrap;
      margin-bottom: 22px;
    }

    .dn-characters-header h2 {
      margin: 0 0 5px;
      font-size: 24px;
    }

    .dn-characters-muted {
      color: #9299aa;
      font-size: 13px;
    }

    .dn-characters-button {
      border: 1px solid #6654c8;
      border-radius: 9px;
      padding: 11px 16px;
      color: white;
      background: #5743b8;
      font-weight: 600;
      cursor: pointer;
    }

    .dn-characters-button:hover {
      background: #6a55d1;
    }

    .dn-characters-button.secondary {
      background: #25283a;
      border-color: #3a4058;
    }

    .dn-characters-button.danger {
      background: #7e303c;
      border-color: #a94352;
    }

    .dn-characters-panel {
      background: #171a27;
      border: 1px solid #2b3043;
      border-radius: 13px;
      padding: 18px;
      margin-bottom: 20px;
    }

    .dn-characters-form {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }

    .dn-characters-field {
      display: flex;
      flex-direction: column;
      gap: 7px;
      min-width: 0;
    }

    .dn-characters-field.full {
      grid-column: 1 / -1;
    }

    .dn-characters-field label {
      color: #c6cada;
      font-size: 13px;
      font-weight: 600;
    }

    .dn-characters-field input,
    .dn-characters-field select,
    .dn-characters-field textarea {
      width: 100%;
      border: 1px solid #363c52;
      border-radius: 8px;
      padding: 11px;
      color: #f4f5fb;
      background: #10131e;
      font: inherit;
      outline: none;
    }

    .dn-characters-field input:focus,
    .dn-characters-field select:focus,
    .dn-characters-field textarea:focus {
      border-color: #8069ed;
    }

    .dn-characters-field textarea {
      min-height: 100px;
      resize: vertical;
    }

    .dn-characters-actions {
      display: flex;
      gap: 9px;
      flex-wrap: wrap;
      margin-top: 16px;
    }

    .dn-characters-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
      gap: 14px;
    }

    .dn-character-card {
      background: #171a27;
      border: 1px solid #2b3043;
      border-radius: 12px;
      padding: 16px;
      min-width: 0;
    }

    .dn-character-card h3 {
      margin: 0 0 7px;
      font-size: 18px;
      overflow-wrap: anywhere;
    }

    .dn-character-card p {
      color: #aab0c0;
      font-size: 13px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }

    .dn-character-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 12px 0;
    }

    .dn-character-tag {
      border: 1px solid #3a4058;
      background: #22263a;
      color: #c9c2ff;
      border-radius: 20px;
      padding: 4px 9px;
      font-size: 11px;
    }

    .dn-character-filters {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(180px, 1fr);
      gap: 10px;
      margin: 14px 0;
    }

    .dn-character-filters input,
    .dn-character-filters select {
      width: 100%;
      min-width: 0;
      border: 1px solid #363c52;
      border-radius: 8px;
      padding: 11px;
      color: #f4f5fb;
      background: #10131e;
      font: inherit;
    }

    .dn-characters-message {
      margin: 12px 0;
      font-size: 13px;
      color: #b9c0d0;
    }

    .dn-characters-empty {
      border: 1px dashed #3a4058;
      border-radius: 12px;
      padding: 28px 16px;
      text-align: center;
      color: #9ca4b7;
    }

    @media (max-width: 600px) {
      .dn-characters-form {
        grid-template-columns: 1fr;
      }

      .dn-character-filters {
        grid-template-columns: 1fr;
      }

      .dn-characters-field.full {
        grid-column: auto;
      }

      .dn-characters-header h2 {
        font-size: 21px;
      }

      .dn-characters-button {
        width: 100%;
      }
    }
  `;
}

export function mountCharacters({ container, user }) {
  if (!container) {
    throw new Error("Characters: container não foi informado.");
  }

  if (!user?.uid) {
    container.innerHTML = `
      <div class="dn-characters-empty">
        Você precisa estar autenticado para acessar os personagens.
      </div>
    `;
    return { destroy() {} };
  }

  let characters = [];
  let campaigns = [];
  let editingId = null;
  let destroyed = false;
  let searchTerm = "";
  let campaignFilter = "";

  const style = document.createElement("style");
  style.textContent = createStyles();

  const root = document.createElement("section");
  root.className = "dn-characters";

  container.replaceChildren(style, root);

  root.innerHTML = `
    <div class="dn-characters-header">
      <div>
        <h2>Personagens</h2>
        <div class="dn-characters-muted">
          Crie e gerencie seus personagens de RPG.
        </div>
      </div>

      <button class="dn-characters-button" id="dnCharacterNew">
        + Novo personagem
      </button>
    </div>

    <div id="dnCharacterMessage" class="dn-characters-message"
      role="status" aria-live="polite"></div>

    <div class="dn-character-filters" role="search">
      <input id="dnCharacterSearch" type="search" maxlength="120"
        placeholder="Buscar por nome, raça, classe ou descrição..."
        aria-label="Buscar personagens">
      <select id="dnCharacterCampaignFilter" aria-label="Filtrar por campanha">
        <option value="">Todas as campanhas</option>
      </select>
    </div>

    <section class="dn-characters-panel" id="dnCharacterFormPanel" hidden>
      <h3 id="dnCharacterFormTitle">Novo personagem</h3>

      <form id="dnCharacterForm">
        <div class="dn-characters-form">
          <div class="dn-characters-field">
            <label for="dnCharacterName">Nome *</label>
            <input id="dnCharacterName" maxlength="70"
              required placeholder="Nome do personagem">
          </div>

          <div class="dn-characters-field">
            <label for="dnCharacterConcept">Conceito</label>
            <input id="dnCharacterConcept" maxlength="100"
              placeholder="Ex.: Caçador de relíquias">
          </div>

          <div class="dn-characters-field">
            <label for="dnCharacterRace">Raça / Espécie</label>
            <input id="dnCharacterRace" maxlength="70"
              placeholder="Ex.: Humano, elfo, alienígena">
          </div>

          <div class="dn-characters-field">
            <label for="dnCharacterClass">Classe / Ocupação</label>
            <input id="dnCharacterClass" maxlength="70"
              placeholder="Ex.: Guerreiro, inventor">
          </div>

          <div class="dn-characters-field">
            <label for="dnCharacterLevel">Nível</label>
            <input id="dnCharacterLevel" type="number"
              min="1" max="999" value="1" required>
          </div>

          <div class="dn-characters-field">
            <label for="dnCharacterCampaign">Campanha</label>
            <select id="dnCharacterCampaign">
              <option value="">Personagem sem campanha</option>
            </select>
          </div>

          <div class="dn-characters-field full">
            <label for="dnCharacterDescription">História e descrição</label>
            <textarea id="dnCharacterDescription" maxlength="3000"
              placeholder="Conte a história, personalidade e características do personagem..."></textarea>
          </div>
        </div>

        <div class="dn-characters-actions">
          <button class="dn-characters-button" type="submit"
            id="dnCharacterSave">Salvar personagem</button>

          <button class="dn-characters-button secondary"
            type="button" id="dnCharacterCancel">Cancelar</button>
        </div>
      </form>
    </section>

    <div class="dn-characters-grid" id="dnCharactersList">
      <div class="dn-characters-empty">Carregando personagens...</div>
    </div>
  `;

  const $ = (selector) => root.querySelector(selector);

  const formPanel = $("#dnCharacterFormPanel");
  const form = $("#dnCharacterForm");
  const message = $("#dnCharacterMessage");
  const list = $("#dnCharactersList");
  const saveButton = $("#dnCharacterSave");
  const campaignSelect = $("#dnCharacterCampaign");
  const searchInput = $("#dnCharacterSearch");
  const campaignFilterSelect = $("#dnCharacterCampaignFilter");

  function showMessage(text, isError = false) {
    message.textContent = text;
    message.style.color = isError ? "#ff8995" : "#a9e7bd";
  }

  function renderCharacterFilters() {
    campaignFilterSelect.innerHTML = '<option value="">Todas as campanhas</option>' +
      campaigns.map(campaign => '<option value="' + escapeHTML(campaign.id) + '">' +
        escapeHTML(campaign.name || "Campanha sem nome") + '</option>').join("");
    campaignFilterSelect.value = campaignFilter;
  }

  function renderCampaignOptions(selectedId = "") {
    campaignSelect.innerHTML = `
      <option value="">Personagem sem campanha</option>
      ${campaigns.map((campaign) => `
        <option value="${escapeHTML(campaign.id)}">
          ${escapeHTML(campaign.name)}
        </option>
      `).join("")}
    `;

    campaignSelect.value = selectedId || "";
  }

  function resetForm() {
    form.reset();
    $("#dnCharacterLevel").value = "1";
    editingId = null;
    $("#dnCharacterFormTitle").textContent = "Novo personagem";
    saveButton.textContent = "Salvar personagem";
    renderCampaignOptions();
  }

  function openForm(character = null) {
    resetForm();

    if (character) {
      editingId = character.id;

      $("#dnCharacterFormTitle").textContent = "Editar personagem";
      saveButton.textContent = "Salvar alterações";

      $("#dnCharacterName").value = character.name || "";
      $("#dnCharacterConcept").value = character.concept || "";
      $("#dnCharacterRace").value = character.race || "";
      $("#dnCharacterClass").value = character.className || "";
      $("#dnCharacterLevel").value = String(character.level || 1);
      $("#dnCharacterDescription").value = character.description || "";

      renderCampaignOptions(character.campaignId || "");
    }

    formPanel.hidden = false;
    $("#dnCharacterName").focus();
  }

  function closeForm() {
    formPanel.hidden = true;
    resetForm();
  }

  function renderCharacters() {
    const visibleCharacters = filterCharacters(characters, {
      query: searchTerm,
      campaignId: campaignFilter
    });

    if (!characters.length) {
      list.innerHTML = `
        <div class="dn-characters-empty">
          <h3>Nenhum personagem encontrado</h3>
          <p>Crie seu primeiro personagem para começar sua jornada.</p>
        </div>
      `;
      return;
    }

    if (!visibleCharacters.length) {
      list.innerHTML = '<div class="dn-characters-empty"><h3>Nenhum resultado</h3><p>Altere a busca ou o filtro de campanha.</p></div>';
      return;
    }

    list.innerHTML = visibleCharacters.map((character) => {
      const campaign = campaigns.find(
        (item) => item.id === character.campaignId
      );

      return `
        <article class="dn-character-card"
          data-character-id="${escapeHTML(character.id)}">

          <h3>${escapeHTML(character.name)}</h3>

          <div class="dn-characters-muted">
            ${escapeHTML(character.concept || "Sem conceito definido")}
          </div>

          <div class="dn-character-tags">
            <span class="dn-character-tag">
              Nível ${Number(character.level) || 1}
            </span>

            ${character.race ? `
              <span class="dn-character-tag">
                ${escapeHTML(character.race)}
              </span>
            ` : ""}

            ${character.className ? `
              <span class="dn-character-tag">
                ${escapeHTML(character.className)}
              </span>
            ` : ""}
          </div>

          ${campaign ? `
            <p>Campanha: ${escapeHTML(campaign.name)}</p>
          ` : ""}

          ${character.description ? `
            <p>${escapeHTML(character.description)}</p>
          ` : ""}

          <div class="dn-characters-actions">
            <button class="dn-characters-button secondary"
              type="button" data-action="edit"
              data-id="${escapeHTML(character.id)}">
              Editar
            </button>

            <button class="dn-characters-button danger"
              type="button" data-action="delete"
              data-id="${escapeHTML(character.id)}">
              Excluir
            </button>
          </div>
        </article>
      `;
    }).join("");
  }

  async function loadCampaigns() {
    const campaignQuery = query(
      collection(db, CAMPAIGNS_COLLECTION),
      where("ownerId", "==", user.uid)
    );

    const snapshot = await getDocs(campaignQuery);

    campaigns = snapshot.docs.map((item) => ({
      id: item.id,
      ...item.data()
    }));

    renderCampaignOptions();
    renderCharacterFilters();
  }

  async function refresh() {
    list.innerHTML = `
      <div class="dn-characters-empty">Carregando personagens...</div>
    `;

    try {
      const characterQuery = query(
        collection(db, CHARACTERS_COLLECTION),
        where("ownerId", "==", user.uid)
      );

      const snapshot = await getDocs(characterQuery);

      characters = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data()
      }));

      characters.sort((a, b) =>
        String(a.name || "").localeCompare(String(b.name || ""), "pt-BR")
      );

      if (!destroyed) {
        renderCharacters();
      }
    } catch (error) {
      console.error(`${MODULE_NAME}: erro ao carregar personagens`, error);

      list.innerHTML = `
        <div class="dn-characters-empty">
          Não foi possível carregar os personagens.
          Verifique as regras do Firestore e tente novamente.
        </div>
      `;
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();

    const name = normalizeText($("#dnCharacterName").value, 70);
    const level = Number($("#dnCharacterLevel").value);

    if (name.length < 2) {
      showMessage("O nome precisa ter pelo menos 2 caracteres.", true);
      return;
    }

    if (!Number.isInteger(level) || level < 1 || level > 999) {
      showMessage("Informe um nível entre 1 e 999.", true);
      return;
    }

    const campaignId = campaignSelect.value;
    const selectedCampaign = campaigns.find(
      (campaign) => campaign.id === campaignId
    );

    const existingCharacter = editingId
      ? characters.find(character => character.id === editingId)
      : null;

    const characterInput = {
      name,
      concept: normalizeText($("#dnCharacterConcept").value, 100),
      race: normalizeText($("#dnCharacterRace").value, 70),
      className: normalizeText($("#dnCharacterClass").value, 70),
      level,
      campaignId: selectedCampaign ? selectedCampaign.id : "",
      description: normalizeText($("#dnCharacterDescription").value, 3000),
      // Preserve custom sheet fields when editing the profile form.
      sheetData: existingCharacter?.sheetData || {}
    };

    let characterData;
    try {
      characterData = editingId
        ? updateCharacterRecord(existingCharacter, characterInput, { ownerId: user.uid, campaigns })
        : createCharacterRecord(characterInput, { ownerId: user.uid, campaigns });
    } catch (error) {
      showMessage(error.message || "Os dados do personagem são inválidos.", true);
      return;
    }

    const wasEditing = Boolean(editingId);
    const characterIdBeingEdited = editingId;
    saveButton.disabled = true;
    saveButton.textContent = "Salvando...";

    try {
      if (wasEditing) {
        await updateDoc(
          doc(db, CHARACTERS_COLLECTION, characterIdBeingEdited),
          {
            ...characterData,
            updatedAt: serverTimestamp()
          }
        );

        showMessage("Personagem atualizado com sucesso!");
      } else {
        const newCharacter = {
          ...characterData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        };
        emitAutomationEvent("character_created", {
          campaignId: characterData.campaignId || null,
          characterId: characterData.id || null,
          state: { character: newCharacter },
          event: {
            name: newCharacter.name,
            level: newCharacter.level,
            campaignId: newCharacter.campaignId || null
          }
        });
        await addDoc(collection(db, CHARACTERS_COLLECTION), newCharacter);

        showMessage("Personagem criado com sucesso!");
      }

      closeForm();
      await refresh();
      showMessage(
        wasEditing
          ? "Personagem atualizado com sucesso!"
          : "Personagem salvo com sucesso!"
      );
    } catch (error) {
      console.error(`${MODULE_NAME}: erro ao salvar`, error);
      showMessage(
        "Não foi possível salvar. Verifique as regras do Firestore.",
        true
      );
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = wasEditing
        ? "Salvar alterações"
        : "Salvar personagem";
    }
  }

  async function handleListClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    const { action, id } = button.dataset;
    const character = characters.find((item) => item.id === id);

    if (!character) return;

    if (action === "edit") {
      openForm(character);
      return;
    }

    if (action === "delete") {
      const confirmed = window.confirm(
        `Tem certeza que deseja excluir "${character.name}"?`
      );

      if (!confirmed) return;

      try {
        await deleteDoc(doc(db, CHARACTERS_COLLECTION, id));
        showMessage("Personagem excluído com sucesso!");
        await refresh();
      } catch (error) {
        console.error(`${MODULE_NAME}: erro ao excluir`, error);
        showMessage("Não foi possível excluir o personagem.", true);
      }
    }
  }

  function handleSearchInput() {
    searchTerm = searchInput.value;
    renderCharacters();
  }

  function handleCampaignFilterChange() {
    campaignFilter = campaignFilterSelect.value;
    renderCharacters();
  }

  function handleNewClick() {
    openForm();
  }

  function handleCancelClick() {
    closeForm();
  }

  searchInput.addEventListener("input", handleSearchInput);
  campaignFilterSelect.addEventListener("change", handleCampaignFilterChange);
  $("#dnCharacterNew").addEventListener("click", handleNewClick);
  $("#dnCharacterCancel").addEventListener("click", handleCancelClick);
  form.addEventListener("submit", handleSubmit);
  list.addEventListener("click", handleListClick);

  async function initialize() {
    try {
      await loadCampaigns();
    } catch (error) {
      console.error(`${MODULE_NAME}: erro ao carregar campanhas`, error);
      campaigns = [];
      renderCampaignOptions();
      showMessage(
        "Não foi possível carregar suas campanhas. Você ainda pode criar personagens sem campanha.",
        true
      );
    }

    await refresh();
  }

  initialize();

  return {
    refresh,

    destroy() {
      destroyed = true;

      searchInput.removeEventListener("input", handleSearchInput);
      campaignFilterSelect.removeEventListener("change", handleCampaignFilterChange);
      $("#dnCharacterNew").removeEventListener("click", handleNewClick);
      $("#dnCharacterCancel").removeEventListener("click", handleCancelClick);
      form.removeEventListener("submit", handleSubmit);
      list.removeEventListener("click", handleListClick);

      root.replaceChildren();
      style.remove();
    }
  };
}
