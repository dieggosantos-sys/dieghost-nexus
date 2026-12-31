import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import { firebaseConfigReady } from "../firebase/config.js";
import {
  deleteLibraryFile,
  downloadLibraryFile,
  listLibraryFiles,
  uploadLibraryFile
} from "./library-storage.js";

const CATEGORIES = [
  ["media", "Mídia"],
  ["maps", "Mapas"],
  ["tokens", "Tokens"],
  ["characters", "Personagens"],
  ["documents", "Documentos"]
];

const CSS = `
.dn-library{display:grid;gap:16px;color:#f5f3ff}
.dn-library *{box-sizing:border-box}
.dn-library-head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap}
.dn-library-head h2{font-size:21px;margin:0 0 6px}
.dn-library-muted{color:#a5a2bb;font-size:12px;line-height:1.6}
.dn-library-panel{padding:16px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-library-form{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:11px;align-items:end}
.dn-library-field{display:grid;gap:6px}
.dn-library-field label{font-size:10px;color:#c9c4dd;font-weight:800}
.dn-library select,.dn-library input{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:white;font:inherit;font-size:12px}
.dn-library input[type=file]{padding:8px}
.dn-library-button{padding:10px 13px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font-size:11px;font-weight:700;cursor:pointer}
.dn-library-button.primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4)}
.dn-library-button.danger{color:#ff9caa;border-color:#ff9caa44}
.dn-library-button:disabled{opacity:.5;cursor:not-allowed}
.dn-library-progress{height:7px;margin-top:12px;overflow:hidden;border-radius:20px;background:#ffffff16}
.dn-library-progress span{display:block;width:0;height:100%;background:linear-gradient(90deg,#8059db,#507fe4);transition:width .15s}
.dn-library-message{margin-top:10px;font-size:12px;line-height:1.6}
.dn-library-message.error{color:#ff9caa}
.dn-library-message.success{color:#8ee4b0}
.dn-library-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.dn-library-toolbar h3{margin:0;font-size:14px}
.dn-library-list{display:grid;gap:9px}
.dn-library-item{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px;border:1px solid #ffffff14;border-radius:9px;background:#ffffff05}
.dn-library-file{min-width:150px;flex:1}
.dn-library-file strong{display:block;font-size:12px;overflow-wrap:anywhere}
.dn-library-file small{display:block;margin-top:5px;color:#a5a2bb;font-size:10px}
.dn-library-actions{display:flex;gap:7px;flex-wrap:wrap}
.dn-library-empty{padding:24px;border:1px dashed #ffffff22;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px;line-height:1.7}
@media(max-width:760px){.dn-library-form{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:520px){.dn-library-form{grid-template-columns:1fr}.dn-library-panel{padding:12px}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-library-style")) return;
  const style = document.createElement("style");
  style.id = "dn-library-style";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function formatSize(value) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function categoryOptions(selected) {
  return CATEGORIES.map(([value, label]) =>
    `<option value="${value}" ${value === selected ? "selected" : ""}>${label}</option>`
  ).join("");
}

export function mountLibraryStorage({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Biblioteca: container ou usuário inválido.");
  }
  injectStyles();

  let campaigns = [];
  let files = [];
  let loading = false;
  let destroyed = false;
  let message = "";
  let messageType = "success";
  let currentRequest = 0;

  container.innerHTML = `
    <section class="dn-library">
      <header class="dn-library-head">
        <div>
          <h2>Biblioteca de arquivos</h2>
          <p class="dn-library-muted">Armazene mapas, tokens, fichas, imagens, documentos, áudio e vídeo. Arquivos de campanha respeitam os membros e cargos.</p>
        </div>
        <button class="dn-library-button" type="button" data-action="refresh">Atualizar lista</button>
      </header>

      <section class="dn-library-panel">
        <form class="dn-library-form" id="dnLibraryUploadForm">
          <div class="dn-library-field">
            <label for="dnLibraryScope">Armazenamento</label>
            <select id="dnLibraryScope" name="scope">
              <option value="">Meus arquivos pessoais</option>
            </select>
          </div>
          <div class="dn-library-field">
            <label for="dnLibraryCategory">Categoria</label>
            <select id="dnLibraryCategory" name="category">${categoryOptions("media")}</select>
          </div>
          <div class="dn-library-field">
            <label for="dnLibraryVisibility">Visibilidade</label>
            <select id="dnLibraryVisibility" name="visibility">
              <option value="campaign">Todos os membros ativos</option>
              <option value="gm">Somente mestres</option>
            </select>
          </div>
          <div class="dn-library-field">
            <label for="dnLibraryFile">Arquivo (máximo 50 MB)</label>
            <input id="dnLibraryFile" name="file" type="file" required>
          </div>
          <button class="dn-library-button primary" id="dnLibraryUpload" type="submit">Enviar arquivo</button>
        </form>
        <div class="dn-library-progress" id="dnLibraryProgress" aria-label="Progresso do upload"><span></span></div>
        <div class="dn-library-message" id="dnLibraryMessage" role="status"></div>
      </section>

      <section class="dn-library-panel">
        <div class="dn-library-toolbar">
          <h3 id="dnLibraryTitle">Meus arquivos · Mídia</h3>
          <span class="dn-library-muted" id="dnLibraryCount">0 arquivos</span>
        </div>
        <div class="dn-library-list" id="dnLibraryList">
          <div class="dn-library-empty">Carregando biblioteca...</div>
        </div>
      </section>
    </section>
  `;

  const $ = selector => container.querySelector(selector);
  const scopeSelect = $("#dnLibraryScope");
  const categorySelect = $("#dnLibraryCategory");

  function setMessage(value, type = "success") {
    message = value;
    messageType = type;
    const element = $("#dnLibraryMessage");
    element.textContent = value;
    element.className = `dn-library-message ${type === "error" ? "error" : type === "success" ? "success" : ""}`;
  }

  function selectedCampaign() {
    const id = scopeSelect.value;
    return campaigns.find(campaign => campaign.id === id) || null;
  }

  function canDeleteFile(file) {
    const campaign = selectedCampaign();
    return !campaign || ["owner", "gm", "co_gm"].includes(campaign.membershipRole)
      || file.uploadedBy === user.uid;
  }

  function renderFiles() {
    const campaign = selectedCampaign();
    const category = categorySelect.value;
    $("#dnLibraryTitle").textContent = `${campaign ? campaign.name : "Meus arquivos"} · ${CATEGORIES.find(item => item[0] === category)?.[1] || "Arquivos"}`;
    $("#dnLibraryCount").textContent = `${files.length} arquivo(s)`;
    $("#dnLibraryList").innerHTML = files.length
      ? files.map(file => `
        <article class="dn-library-item">
          <div class="dn-library-file">
            <strong>${escapeHTML(file.name)}</strong>
            <small>${escapeHTML(file.contentType)} · ${formatSize(file.size)} · ${escapeHTML(file.updated || "Data indisponível")}</small>
          </div>
          <div class="dn-library-actions">
            <button class="dn-library-button" type="button" data-action="download" data-path="${escapeHTML(file.path)}" data-id="${escapeHTML(file.fileId || "")}" data-campaign-id="${escapeHTML(file.campaignId || "")}" data-name="${escapeHTML(file.name)}">Baixar</button>
            ${canDeleteFile(file) ? `<button class="dn-library-button danger" type="button" data-action="delete" data-path="${escapeHTML(file.path)}" data-id="${escapeHTML(file.id || "")}" data-campaign-id="${escapeHTML(file.campaignId || "")}">Excluir</button>` : ""}
          </div>
        </article>
      `).join("")
      : '<div class="dn-library-empty">Nenhum arquivo nesta categoria. Envie o primeiro acima.</div>';
  }

  async function refresh() {
    if (destroyed || loading) return;
    const request = ++currentRequest;
    loading = true;
    const campaign = selectedCampaign();
    try {
      files = await listLibraryFiles({
        user,
        campaignId: campaign?.id || null,
        campaignRole: campaign?.membershipRole || "player",
        category: categorySelect.value
      });
      if (destroyed || request !== currentRequest) return;
      renderFiles();
      setMessage("");
    } catch (error) {
      if (destroyed || request !== currentRequest) return;
      files = [];
      renderFiles();
      setMessage(error.message || "Não foi possível carregar a biblioteca.", "error");
    } finally {
      if (request === currentRequest) loading = false;
    }
  }

  async function upload(event) {
    event.preventDefault();
    if (loading || destroyed) return;
    const file = $("#dnLibraryFile").files?.[0];
    if (!file) {
      setMessage("Selecione um arquivo antes de enviar.", "error");
      return;
    }
    const campaign = selectedCampaign();
    const visibilitySelect = $("#dnLibraryVisibility");
    const visibility = campaign && ["owner", "gm", "co_gm"].includes(campaign.membershipRole)
      ? visibilitySelect.value : "campaign";
    const button = $("#dnLibraryUpload");
    loading = true;
    button.disabled = true;
    setMessage("Enviando arquivo...");
    $("#dnLibraryProgress span").style.width = "0%";
    try {
      const result = await uploadLibraryFile({
        file,
        user,
        campaignId: campaign?.id || null,
        campaignOwnerId: campaign?.ownerId || null,
        category: categorySelect.value,
        visibility,
        onProgress(percent) {
          if (!destroyed) $("#dnLibraryProgress span").style.width = `${percent}%`;
        }
      });
      $("#dnLibraryUploadForm").reset();
      categorySelect.value = "media";
      setMessage(`Arquivo "${result.name}" enviado com sucesso.`);
      await refreshWhileBusy();
    } catch (error) {
      setMessage(error.message || "O upload não foi concluído.", "error");
    } finally {
      loading = false;
      button.disabled = false;
      $("#dnLibraryProgress span").style.width = "0%";
      if (!destroyed) renderFiles();
    }
  }

  async function refreshWhileBusy() {
    const campaign = selectedCampaign();
    files = await listLibraryFiles({
      user,
      campaignId: campaign?.id || null,
      campaignRole: campaign?.membershipRole || "player",
      campaignRole: campaign?.membershipRole || "player",
      category: categorySelect.value
    });
  }

  async function handleClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button || !container.contains(button)) return;
    const action = button.dataset.action;
    if (action === "refresh") {
      await refresh();
      return;
    }
    const path = button.dataset.path;
    if (action === "download") {
      button.disabled = true;
      try {
        const blob = await downloadLibraryFile({
          path,
          fileId: button.dataset.id,
          campaignId: button.dataset.campaignId || null,
          user
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = button.dataset.name || "arquivo";
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        setMessage("Download iniciado.");
      } catch (error) {
        setMessage(error.message || "Não foi possível baixar o arquivo.", "error");
      } finally {
        button.disabled = false;
      }
    } else if (action === "delete") {
      if (!window.confirm("Excluir este arquivo da biblioteca?")) return;
      button.disabled = true;
      try {
        await deleteLibraryFile({
          path,
          fileId: button.dataset.id,
          campaignId: button.dataset.campaignId || null,
          user
        });
        files = files.filter(file => file.path !== path);
        renderFiles();
        setMessage("Arquivo excluído.");
      } catch (error) {
        setMessage(error.message || "Não foi possível excluir o arquivo.", "error");
      } finally {
        button.disabled = false;
      }
    }
  }

  async function initialize() {
    if (!firebaseConfigReady) {
      $("#dnLibraryList").innerHTML = '<div class="dn-library-empty">Configure o Firebase para ativar os uploads e a biblioteca em nuvem. Os arquivos locais do navegador não serão removidos.</div>';
      setMessage("Firebase ainda não configurado. A biblioteca em nuvem será ativada depois.", "error");
      $("#dnLibraryUpload").disabled = true;
      $("#dnLibraryVisibility").disabled = true;
      return;
    }
    try {
      campaigns = await listCampaignsForUser(user.uid);
      if (destroyed) return;
      scopeSelect.innerHTML = '<option value="">Meus arquivos pessoais</option>' +
        campaigns.map(campaign => `<option value="${escapeHTML(campaign.id)}">${escapeHTML(campaign.name)} · campanha (${escapeHTML(campaign.membershipRole)})</option>`).join("");
      updateVisibilityControl();
      await refresh();
    } catch (error) {
      if (!destroyed) setMessage(error.message || "Não foi possível carregar campanhas.", "error");
    }
  }

  scopeSelect.addEventListener("change", refresh);
  categorySelect.addEventListener("change", refresh);
  $("#dnLibraryVisibility").addEventListener("change", () => {
    const campaign = selectedCampaign();
    if (campaign && !["owner", "gm", "co_gm"].includes(campaign.membershipRole)) {
      $("#dnLibraryVisibility").value = "campaign";
    }
  });
  function updateVisibilityControl() {
    const campaign = selectedCampaign();
    $("#dnLibraryVisibility").disabled = !campaign ||
      !["owner", "gm", "co_gm"].includes(campaign.membershipRole);
    if ($("#dnLibraryVisibility").disabled) $("#dnLibraryVisibility").value = "campaign";
  }

  scopeSelect.addEventListener("change", () => {
    updateVisibilityControl();
  });
  $("#dnLibraryUploadForm").addEventListener("submit", upload);
  container.addEventListener("click", handleClick);
  initialize();

  return {
    refresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      currentRequest++;
      scopeSelect.removeEventListener("change", refresh);
      categorySelect.removeEventListener("change", refresh);
      $("#dnLibraryUploadForm")?.removeEventListener("submit", upload);
      container.removeEventListener("click", handleClick);
      container.replaceChildren();
    }
  };
}
