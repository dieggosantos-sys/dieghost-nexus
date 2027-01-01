import { importSharedContent, listPublicContent } from "../data/sharing.js";

const TARGETS = {
  system: "systems",
  dice: "dice",
  map: "maps",
  token: "tokens",
  character: "characters",
  campaign: "campaigns",
  library: "library"
};

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

export function mountCommunity({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Faça login para acessar a comunidade.");
  }

  let items = [];
  let busy = false;
  let destroyed = false;
  let filter = "all";
  let search = "";

  container.innerHTML = `
    <section class="dn-community">
      <style>
        .dn-community{color:#f5f3ff}.dn-community-toolbar{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}
        .dn-community input,.dn-community select{padding:11px 13px;background:#11111d;border:1px solid #ffffff20;border-radius:8px;color:white;min-width:180px}
        .dn-community-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px}
        .dn-community-card{padding:19px;background:#202033;border:1px solid #ffffff15;border-radius:12px}
        .dn-community-card h3{margin:8px 0;font-size:16px;overflow-wrap:anywhere}.dn-community-card p{font-size:12px;line-height:1.7;color:#aaa7bf;white-space:pre-wrap}
        .dn-community-type{font-size:10px;letter-spacing:1px;color:#bda5ff;text-transform:uppercase}
        .dn-community-card button{margin-top:15px;padding:10px 13px;border:0;border-radius:8px;background:linear-gradient(110deg,#7953db,#4e7fe4);color:white;cursor:pointer}
        .dn-community-card button:disabled{opacity:.6}.dn-community-meta{font-size:11px;color:#77758f;margin-top:12px}
      </style>
      <div class="dn-eyebrow">DIEGHOST NEXUS / COMUNIDADE</div>
      <h2 style="margin:9px 0">Explorar comunidade</h2>
      <p style="color:#aaa7bf;font-size:13px;line-height:1.7">Descubra criações públicas e importe conteúdos para sua própria biblioteca.</p>
      <div class="dn-community-toolbar">
        <input data-search type="search" placeholder="Buscar conteúdo..." aria-label="Buscar conteúdo">
        <select data-filter aria-label="Filtrar categoria">
          <option value="all">Todas as categorias</option>
          <option value="system">Sistemas</option><option value="dice">Dados</option>
          <option value="map">Mapas</option><option value="token">Tokens</option>
          <option value="character">Personagens</option><option value="campaign">Campanhas</option>
          <option value="library">Biblioteca</option>
        </select>
        <button data-refresh class="dn-button">Atualizar</button>
      </div>
      <div class="dn-community-grid" data-results><div class="dn-empty">Carregando criações...</div></div>
      <p data-message role="status" aria-live="polite" style="margin-top:14px;font-size:13px"></p>
    </section>`;

  const results = container.querySelector("[data-results]");
  const message = container.querySelector("[data-message]");

  function filteredItems() {
    const needle = search.toLocaleLowerCase("pt-BR");
    return items.filter(item => {
      const matchesType = filter === "all" || item.contentType === filter;
      const matchesSearch = !needle ||
        String(item.title || "").toLocaleLowerCase("pt-BR").includes(needle) ||
        String(item.description || "").toLocaleLowerCase("pt-BR").includes(needle);
      return matchesType && matchesSearch;
    });
  }

  function renderItems() {
    const visible = filteredItems();
    if (!visible.length) {
      results.innerHTML = '<div class="dn-empty">Nenhuma criação encontrada. Tente outro filtro ou volte mais tarde.</div>';
      return;
    }
    results.innerHTML = visible.map(item => `
      <article class="dn-community-card">
        <span class="dn-community-type">${escapeHTML(item.contentType || "conteúdo")}</span>
        <h3>${escapeHTML(item.title || "Sem título")}</h3>
        <p>${escapeHTML(item.description || "Sem descrição.")}</p>
        <div class="dn-community-meta">Criado por ${escapeHTML(item.ownerName || "Aventureiro")}</div>
        <button type="button" data-import="${escapeHTML(item.id)}">＋ Importar para minha conta</button>
      </article>`).join("");
  }

  async function refresh() {
    results.innerHTML = '<div class="dn-empty">Carregando criações...</div>';
    try {
      items = await listPublicContent();
      if (!destroyed) renderItems();
    } catch (error) {
      results.innerHTML = `<div class="dn-module-error">Não foi possível carregar a comunidade. ${escapeHTML(error?.message || "")}</div>`;
    }
  }

  container.querySelector("[data-search]").addEventListener("input", event => {
    search = event.target.value;
    renderItems();
  });
  container.querySelector("[data-filter]").addEventListener("change", event => {
    filter = event.target.value;
    renderItems();
  });
  container.querySelector("[data-refresh]").addEventListener("click", refresh);

  results.addEventListener("click", async event => {
    const button = event.target.closest("[data-import]");
    if (!button || busy) return;
    const item = items.find(entry => entry.id === button.dataset.import);
    if (!item) return;
    const target = TARGETS[item.contentType];
    if (!target) {
      message.textContent = "Este tipo de conteúdo ainda não pode ser importado.";
      return;
    }
    busy = true;
    button.disabled = true;
    button.textContent = "Importando...";
    message.textContent = "";
    try {
      await importSharedContent(user, item.id, target);
      message.textContent = `"${item.title}" foi importado para sua conta.`;
      message.style.color = "#70d6a0";
    } catch (error) {
      message.textContent = error?.message || "Não foi possível importar.";
      message.style.color = "#ff9caa";
    } finally {
      busy = false;
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = "＋ Importar para minha conta";
      }
    }
  });

  refresh();

  return {
    refresh,
    destroy() {
      destroyed = true;
      container.replaceChildren();
    }
  };
}
