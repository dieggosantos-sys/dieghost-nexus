import { db, app, firebaseConfigReady, CLOUD_FUNCTIONS_ENABLED } from "../firebase/config.js";
import {
  addDoc,
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  getFunctions,
  httpsCallable
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
import {
  COMMUNITY_CATEGORIES,
  createCommunityTemplate,
  filterCommunityTemplates,
  normalizeCommunityRating,
  validateCommunityTemplate
} from "./community-engine.js";

const functions = CLOUD_FUNCTIONS_ENABLED ? getFunctions(app, "us-central1") : null;
const rateTemplateCallable = functions ? httpsCallable(functions, "rateCommunityTemplate") : null;
const downloadTemplateCallable = functions ? httpsCallable(functions, "downloadCommunityTemplate") : null;

const CSS = `
.dn-community{display:grid;gap:15px;color:#f5f3ff}
.dn-community *{box-sizing:border-box}
.dn-community-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.dn-community-head h2{margin:0 0 6px;font-size:21px}
.dn-community-muted{color:#a5a2bb;font-size:12px;line-height:1.6}
.dn-community-toolbar{display:grid;grid-template-columns:minmax(0,1fr) 220px auto;gap:9px}
.dn-community input,.dn-community textarea,.dn-community select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-community textarea{min-height:150px;resize:vertical;font-family:ui-monospace,monospace;line-height:1.5}
.dn-community button{padding:10px 13px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:11px;font-weight:800;cursor:pointer}
.dn-community button.primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4)}
.dn-community button:disabled{opacity:.5;cursor:not-allowed}
.dn-community-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-community-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.dn-community-card{display:flex;flex-direction:column;gap:9px;min-width:0;padding:14px;border:1px solid #ffffff18;border-radius:11px;background:#ffffff05}
.dn-community-card h3{margin:0;font-size:14px;overflow-wrap:anywhere}
.dn-community-card p{margin:0;color:#c9c4dd;font-size:11px;line-height:1.6}
.dn-community-tags{display:flex;gap:5px;flex-wrap:wrap}
.dn-community-tag{padding:4px 7px;border-radius:20px;background:#ffffff0c;color:#c9c4dd;font-size:9px}
.dn-community-meta{color:#a5a2bb;font-size:10px}
.dn-community-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:auto}
.dn-community-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-community-field{display:grid;gap:6px}
.dn-community-field label{color:#c9c4dd;font-size:10px;font-weight:800}
.dn-community-field.full{grid-column:1/-1}
.dn-community-msg{font-size:12px;line-height:1.6;margin-top:10px}
.dn-community-msg.error{color:#ff9caa}
.dn-community-msg.success{color:#8ee4b0}
.dn-community-empty{padding:25px;border:1px dashed #ffffff24;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px}
@media(max-width:650px){.dn-community-toolbar{grid-template-columns:1fr}.dn-community-form{grid-template-columns:1fr}.dn-community-field.full{grid-column:auto}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-community-style")) return;
  const style = document.createElement("style");
  style.id = "dn-community-style";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function downloadJSON(name, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name.replace(/[^\p{L}\p{N}._-]/gu, "_").slice(0, 80) + ".json";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function categoryLabel(value) {
  return ({
    rules:"Regras", sheets:"Fichas", maps:"Mapas", dice:"Dados",
    "random-tables":"Tabelas aleatórias", npcs:"NPCs", creatures:"Criaturas",
    items:"Itens", campaigns:"Campanhas", other:"Outros"
  })[value] || value;
}

export function mountCommunity({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Comunidade: container ou usuário inválido.");
  }
  injectStyles();

  let records = [];
  let filtered = [];
  let loading = false;
  let destroyed = false;

  container.innerHTML = `
    <section class="dn-community">
      <header class="dn-community-head">
        <div>
          <h2>Comunidade DieGhost</h2>
          <p class="dn-community-muted">Descubra e compartilhe modelos de regras, fichas, mapas, dados, tabelas, NPCs e conteúdo para suas campanhas.</p>
        </div>
        <span class="dn-community-muted" id="dnCommunityCount">0 modelos</span>
      </header>
      <section class="dn-community-panel">
        <div class="dn-community-toolbar">
          <input id="dnCommunitySearch" type="search" placeholder="Buscar por título, descrição ou tag...">
          <select id="dnCommunityCategory">
            <option value="all">Todas as categorias</option>
            ${COMMUNITY_CATEGORIES.map(category => `<option value="${category}">${categoryLabel(category)}</option>`).join("")}
          </select>
          <button id="dnCommunityRefresh" type="button">Atualizar</button>
        </div>
      </section>
      <section class="dn-community-grid" id="dnCommunityGrid">
        <div class="dn-community-empty">Carregando catálogo...</div>
      </section>
      <section class="dn-community-panel">
        <h3 style="margin:0 0 6px;font-size:15px">Publicar um modelo</h3>
        <p class="dn-community-muted" style="margin:0 0 13px">Use JSON para compartilhar conteúdo estruturado. O catálogo valida e limita o conteúdo antes de publicar.</p>
        <form id="dnCommunityForm" class="dn-community-form">
          <div class="dn-community-field">
            <label for="dnCommunityTitle">Título</label>
            <input id="dnCommunityTitle" maxlength="90" required>
          </div>
          <div class="dn-community-field">
            <label for="dnCommunityCategoryCreate">Categoria</label>
            <select id="dnCommunityCategoryCreate">
              ${COMMUNITY_CATEGORIES.map(category => `<option value="${category}">${categoryLabel(category)}</option>`).join("")}
            </select>
          </div>
          <div class="dn-community-field full">
            <label for="dnCommunityDescription">Descrição</label>
            <textarea id="dnCommunityDescription" maxlength="1200" required style="min-height:75px;font-family:inherit"></textarea>
          </div>
          <div class="dn-community-field">
            <label for="dnCommunityTags">Tags (separadas por vírgula)</label>
            <input id="dnCommunityTags" maxlength="300" placeholder="fantasia, combate, medieval">
          </div>
          <div class="dn-community-field">
            <label for="dnCommunityVisibility">Visibilidade</label>
            <select id="dnCommunityVisibility">
              <option value="public">Público</option>
              <option value="unlisted">Não listado</option>
            </select>
          </div>
          <div class="dn-community-field full">
            <label for="dnCommunityPayload">Conteúdo JSON (máximo 1 MB)</label>
            <textarea id="dnCommunityPayload" required spellcheck="false">{}</textarea>
          </div>
        </form>
        <button class="primary" id="dnCommunityPublish" type="button" style="margin-top:10px">Publicar modelo</button>
        <div class="dn-community-msg" id="dnCommunityFormMessage" role="status"></div>
      </section>
      <section class="dn-community-panel">
        <h3 style="margin:0 0 6px;font-size:15px">Carregar um modelo JSON no formulário</h3>
        <p class="dn-community-muted" style="margin:0 0 10px">Você pode carregar um modelo JSON exportado e publicá-lo na biblioteca da comunidade.</p>
        <input id="dnCommunityImport" type="file" accept="application/json,.json">
      </section>
    </section>
  `;

  const $ = selector => container.querySelector(selector);
  const searchInput = $("#dnCommunitySearch");
  const categoryInput = $("#dnCommunityCategory");

  function showFormMessage(value, type = "") {
    const element = $("#dnCommunityFormMessage");
    element.textContent = value;
    element.className = `dn-community-msg ${type}`;
  }

  function updateFilters() {
    filtered = filterCommunityTemplates(records, {
      query: searchInput.value,
      category: categoryInput.value
    });
    render();
  }

  function render() {
    $("#dnCommunityCount").textContent = `${filtered.length} modelo(s)`;
    const grid = $("#dnCommunityGrid");
    if (!filtered.length) {
      grid.innerHTML = '<div class="dn-community-empty">Nenhum modelo encontrado. Ajuste os filtros ou publique o primeiro.</div>';
      return;
    }
    grid.innerHTML = filtered.map(record => `
      <article class="dn-community-card">
        <div class="dn-community-tags"><span class="dn-community-tag">${escapeHTML(categoryLabel(record.category))}</span>${(record.tags || []).map(tag => `<span class="dn-community-tag">${escapeHTML(tag)}</span>`).join("")}</div>
        <h3>${escapeHTML(record.title)}</h3>
        <p>${escapeHTML(record.description)}</p>
        <div class="dn-community-meta">Por ${escapeHTML(record.authorName || "Aventureiro")} · ★ ${Number(record.ratingAverage || 0).toFixed(1)} (${Number(record.ratingCount || 0)}) · ${Number(record.downloads || 0)} downloads</div>
        <div class="dn-community-actions">
          <button type="button" data-action="download" data-id="${escapeHTML(record.id)}">Baixar JSON</button>
          <button type="button" data-action="rate" data-id="${escapeHTML(record.id)}">Avaliar</button>
          ${record.authorId !== user.uid ? `<button type="button" data-action="report" data-id="${escapeHTML(record.id)}">Denunciar</button>` : ""}
        </div>
      </article>
    `).join("");
  }

  async function load() {
    if (loading || destroyed || !firebaseConfigReady) return;
    loading = true;
    $("#dnCommunityRefresh").disabled = true;
    try {
      const result = await getDocs(query(
        collection(db, "communityTemplates"),
        where("status", "==", "published"),
        where("visibility", "==", "public"),
        orderBy("createdAt", "desc"),
        limit(100)
      ));
      if (destroyed) return;
      records = result.docs.map(item => ({ id: item.id, ...item.data() }));
      updateFilters();
    } catch (error) {
      gridError(error.message || "Não foi possível carregar a comunidade.");
    } finally {
      loading = false;
      if (!destroyed) $("#dnCommunityRefresh").disabled = false;
    }
  }

  function gridError(value) {
    $("#dnCommunityGrid").innerHTML = `<div class="dn-community-empty">${escapeHTML(value)}</div>`;
  }

  async function publish() {
    if (loading || destroyed) return;
    if (!firebaseConfigReady) {
      showFormMessage("Configure o Firebase para publicar modelos na comunidade.", "error");
      return;
    }
    loading = true;
    $("#dnCommunityPublish").disabled = true;
    try {
      const payload = JSON.parse($("#dnCommunityPayload").value);
      const record = createCommunityTemplate({
        userId: user.uid,
        authorName: user.displayName || user.email || "Aventureiro",
        title: $("#dnCommunityTitle").value,
        description: $("#dnCommunityDescription").value,
        category: $("#dnCommunityCategoryCreate").value,
        tags: $("#dnCommunityTags").value.split(","),
        payload,
        visibility: $("#dnCommunityVisibility").value,
        now: serverTimestamp()
      });
      await addDoc(collection(db, "communityTemplates"), record);
      $("#dnCommunityForm").reset();
      $("#dnCommunityPayload").value = "{}";
      showFormMessage("Modelo publicado na comunidade.", "success");
      await load();
    } catch (error) {
      showFormMessage(error.message || "Não foi possível publicar o modelo.", "error");
    } finally {
      loading = false;
      $("#dnCommunityPublish").disabled = false;
    }
  }

  async function handleAction(event) {
    const button = event.target.closest("button[data-action]");
    if (!button || !container.contains(button) || loading) return;
    const record = records.find(item => item.id === button.dataset.id);
    if (!record) return;
    if (button.dataset.action === "download") {
      try {
        const response = downloadTemplateCallable ? await downloadTemplateCallable({ templateId: record.id }) : null;
        const payload = response?.data?.payload || record.payload;
        if (!payload || typeof payload !== "object") throw new Error("O servidor não retornou um modelo válido.");
        downloadJSON(record.title, {
          schemaVersion: 1,
          category: record.category,
          title: record.title,
          payload
        });
      } catch (error) {
        showFormMessage(error.message || "Não foi possível importar o modelo.", "error");
      }
    } else if (button.dataset.action === "rate") {
      if (!rateTemplateCallable) {
        showFormMessage("Avaliações comunitárias exigem uma função segura no servidor e ficam indisponíveis no plano gratuito.", "error");
        return;
      }
      const stars = Number(window.prompt("Sua avaliação (1 a 5 estrelas):", "5"));
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) return;
      const comment = window.prompt("Comentário opcional:", "") || "";
      try {
        normalizeCommunityRating({ stars, comment });
        await rateTemplateCallable({ templateId: record.id, stars, comment });
        showFormMessage("Sua avaliação foi registrada.", "success");
        await load();
      } catch (error) {
        showFormMessage(error.message || "Não foi possível registrar a avaliação.", "error");
      }
    } else if (button.dataset.action === "report") {
      const reason = window.prompt("Descreva o motivo da denúncia:", "");
      if (!reason?.trim()) return;
      try {
        await addDoc(collection(db, "communityReports"), {
          ownerId: user.uid,
          reporterId: user.uid,
          templateId: record.id,
          reason: reason.slice(0, 1000),
          status: "open",
          createdAt: serverTimestamp()
        });
        showFormMessage("Denúncia enviada para revisão.", "success");
      } catch (error) {
        showFormMessage(error.message || "Não foi possível enviar a denúncia.", "error");
      }
    }
  }

  async function importJSON(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      showFormMessage("O arquivo ultrapassa o limite de 1 MB.", "error");
      event.target.value = "";
      return;
    }
    try {
      const parsed = JSON.parse(await file.text());
      const payload = parsed.payload || parsed;
      const safe = createCommunityTemplate({
        userId: user.uid,
        authorName: user.displayName || "Aventureiro",
        title: parsed.title || file.name.replace(/\.json$/i, ""),
        description: parsed.description || "Modelo importado de arquivo JSON.",
        category: COMMUNITY_CATEGORIES.includes(parsed.category) ? parsed.category : "other",
        tags: parsed.tags || [],
        payload,
        visibility: "public",
        now: serverTimestamp()
      });
      $("#dnCommunityTitle").value = safe.title;
      $("#dnCommunityDescription").value = safe.description;
      $("#dnCommunityCategoryCreate").value = safe.category;
      $("#dnCommunityTags").value = safe.tags.join(", ");
      $("#dnCommunityPayload").value = JSON.stringify(safe.payload, null, 2);
      showFormMessage("Arquivo importado para o formulário. Revise e publique quando estiver pronto.", "success");
    } catch (error) {
      showFormMessage(error.message || "Arquivo JSON inválido.", "error");
    } finally {
      event.target.value = "";
    }
  }

  searchInput.addEventListener("input", updateFilters);
  categoryInput.addEventListener("change", updateFilters);
  $("#dnCommunityRefresh").addEventListener("click", load);
  $("#dnCommunityPublish").addEventListener("click", publish);
  $("#dnCommunityImport").addEventListener("change", importJSON);
  container.addEventListener("click", handleAction);

  if (firebaseConfigReady) load();
  else gridError("Configure o Firebase para carregar o catálogo comunitário. Os dados dos outros módulos continuam disponíveis.");

  return {
    refresh: load,
    destroy() {
      destroyed = true;
      searchInput.removeEventListener("input", updateFilters);
      categoryInput.removeEventListener("change", updateFilters);
      $("#dnCommunityRefresh")?.removeEventListener("click", load);
      $("#dnCommunityPublish")?.removeEventListener("click", publish);
      $("#dnCommunityImport")?.removeEventListener("change", importJSON);
      container.removeEventListener("click", handleAction);
      container.replaceChildren();
    }
  };
}
