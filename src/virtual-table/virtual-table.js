import { mountMaps } from "../maps/maps.js";
import { mountTokens } from "../tokens/tokens.js";

const CSS = `.dn-vtable{color:#f5f3ff}.dn-vtable-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}.dn-vtable-head p{color:#a5a2bb;font-size:12px;line-height:1.6}.dn-vtable-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}.dn-vtable-tabs button{padding:10px 14px;border:1px solid #ffffff20;border-radius:8px;background:#211f32;color:#ddd;cursor:pointer}.dn-vtable-tabs button.active{background:#6047a8;border-color:#a58aff;color:#fff}.dn-vtable-stage{min-width:0}.dn-vtable-note{padding:13px 15px;margin:12px 0;border:1px solid #9670ff35;border-radius:9px;background:#9670ff0c;color:#c9baff;font-size:12px;line-height:1.6}.dn-vtable-selected{color:#fff;font-weight:700}`;

export function mountVirtualTable({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Mesa virtual: usuário inválido.");
  }

  if (!document.getElementById("dn-vtable-style")) {
    const style = document.createElement("style");
    style.id = "dn-vtable-style";
    style.textContent = CSS;
    document.head.append(style);
  }

  let active = "maps";
  const selectionKey = `dieghost-nexus:v1:active-map:${encodeURIComponent(user.uid)}`;
  let selectedMapId = null;
  try { selectedMapId = globalThis.localStorage?.getItem(selectionKey) || null; } catch { selectedMapId = null; }
  let selectedMap = null;
  let instance = null;
  let destroyed = false;
  let version = 0;

  container.innerHTML = `
    <section class="dn-vtable">
      <header class="dn-vtable-head">
        <div>
          <h2>Mesa virtual</h2>
          <p>Prepare o cenário, selecione um mapa e organize os tokens vinculados a ele.</p>
        </div>
      </header>
      <div class="dn-vtable-note" id="dnVTableMapStatus">
        Nenhum mapa selecionado. Abra Mapas e selecione ou crie um cenário.
      </div>
      <nav class="dn-vtable-tabs" aria-label="Ferramentas da mesa virtual">
        <button type="button" data-tab="maps" class="active">▦ Mapas</button>
        <button type="button" data-tab="tokens">♟ Tokens</button>
      </nav>
      <div class="dn-vtable-stage" id="dnVTableStage"></div>
    </section>
  `;

  const stage = container.querySelector("#dnVTableStage");
  const status = container.querySelector("#dnVTableMapStatus");

  function updateMapStatus() {
    status.innerHTML = selectedMap
      ? `Mapa ativo: <span class="dn-vtable-selected">${escapeHTML(selectedMap.name)}</span>. Os novos tokens serão associados a este mapa.`
      : "Nenhum mapa selecionado. Abra Mapas e selecione ou crie um cenário.";
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
  }

  function open(key) {
    if (destroyed) return;
    active = key;
    const currentVersion = ++version;

    instance?.destroy?.();
    instance = null;

    container.querySelectorAll("[data-tab]").forEach(button => {
      button.classList.toggle("active", button.dataset.tab === key);
    });

    stage.innerHTML = '<div class="dn-vtable-note">Carregando ferramenta...</div>';

    try {
      const next = key === "maps"
        ? mountMaps({
            container: stage,
            user,
            initialSelectedMapId: selectedMapId,
            onSelectMap(map) {
              selectedMap = map || null;
              selectedMapId = map?.id || null;
              try {
                if (selectedMapId) globalThis.localStorage?.setItem(selectionKey, selectedMapId);
                else globalThis.localStorage?.removeItem(selectionKey);
              } catch (error) {
                console.warn("DieGhost Nexus: não foi possível salvar o mapa ativo.", error);
              }
              updateMapStatus();
            }
          })
        : mountTokens({
            container: stage,
            user,
            map: selectedMap
          });

      if (destroyed || currentVersion !== version) {
        next?.destroy?.();
        return;
      }

      instance = next || null;
      updateMapStatus();
    } catch (error) {
      stage.innerHTML = `<div class="dn-vtable-note">${escapeHTML(error?.message || "Não foi possível abrir a ferramenta.")}</div>`;
    }
  }

  container.querySelectorAll("[data-tab]").forEach(button => {
    button.addEventListener("click", () => open(button.dataset.tab));
  });

  open(active);

  return {
    open,
    getSelectedMap: () => selectedMap,
    destroy() {
      destroyed = true;
      version++;
      instance?.destroy?.();
      container.replaceChildren();
    }
  };
}
