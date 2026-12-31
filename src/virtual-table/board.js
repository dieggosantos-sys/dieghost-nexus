import { createMapCollection, clampPosition, snapPosition } from "../maps/maps.js";
import { createTokenCollection } from "../tokens/tokens.js";
import { loadLocalCollection, saveLocalCollection } from "../core/local-store.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[char]));
const color = value => /^#[0-9a-f]{3,8}$/i.test(String(value || "")) ? value : "#34344b";
const imageUrl = value => {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch { return ""; }
};
const CSS = ".dn-board{color:#f5f3ff}.dn-board *{box-sizing:border-box}.dn-board-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}.dn-board-head h2{font-size:21px;margin:0 0 6px}.dn-board-muted{color:#a5a2bb;font-size:12px;line-height:1.6}.dn-board-toolbar{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin:15px 0}.dn-board-toolbar select,.dn-board-toolbar button,.dn-board-panel button{padding:10px 12px;border:1px solid #ffffff20;border-radius:8px;background:#211f32;color:white;font-size:12px}.dn-board-toolbar button,.dn-board-panel button{cursor:pointer}.dn-board-wrap{width:100%;overflow:auto;padding:10px;border:1px solid #ffffff18;border-radius:12px;background:#0b0b13}.dn-board-canvas{position:relative;width:100%;min-width:420px;max-height:75vh;overflow:hidden;border-radius:8px;background:#27243a;touch-action:pan-x pan-y}.dn-board-background,.dn-board-grid{position:absolute;inset:0;pointer-events:none}.dn-board-grid{opacity:.35}.dn-board-token{position:absolute;z-index:2;display:grid;place-items:center;padding:0;border:2px solid white;border-radius:50%;color:white;cursor:grab;touch-action:none;transform:translate(-50%,-50%);overflow:hidden;box-shadow:0 3px 12px #0009;font-size:22px}.dn-board-token:active{cursor:grabbing}.dn-board-token.locked{cursor:not-allowed;border-style:dashed}.dn-board-token img{width:100%;height:100%;object-fit:cover}.dn-board-panel{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin-top:12px;padding:12px;border:1px solid #ffffff15;border-radius:9px;background:#191927;color:#d8d1ed;font-size:12px}.dn-board-empty{padding:30px 18px;text-align:center;border:1px dashed #ffffff25;border-radius:10px;color:#aaa5bf;font-size:12px;line-height:1.7}.dn-board-status{font-size:11px;color:#bda5ff;margin-left:auto}.dn-board-layers{margin:10px 0;padding:10px 12px;border:1px solid #ffffff18;border-radius:9px;background:#151522;color:#e7e2f5;font-size:12px}.dn-board-layers summary{cursor:pointer;font-weight:700}.dn-board-layer-list{display:flex;gap:10px;flex-wrap:wrap;margin-top:10px}.dn-board-layer-list label{display:flex;align-items:center;gap:6px;color:#c9c4dd}.dn-board-layer-list input{accent-color:#9670ff}";

export function mountBoard({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Tabuleiro: container ou usuário inválido.");
  }
  if (!document.getElementById("dn-board-style")) {
    const style = document.createElement("style");
    style.id = "dn-board-style";
    style.textContent = CSS;
    document.head.append(style);
  }

  const mapKey = "maps:" + user.uid;
  const tokenKey = "tokens:" + user.uid;
  const maps = createMapCollection(loadLocalCollection(mapKey), records => saveLocalCollection(mapKey, records));
  const tokens = createTokenCollection(loadLocalCollection(tokenKey), records => saveLocalCollection(tokenKey, records));
  const selectionKey = "dieghost-nexus:v1:active-map:" + encodeURIComponent(user.uid);
  let selectedMapId = "";
  let selectedTokenId = "";
  let destroyed = false;

  try { selectedMapId = globalThis.localStorage?.getItem(selectionKey) || ""; } catch {}

  container.innerHTML = '<section class="dn-board"><header class="dn-board-head"><div><h2>Tabuleiro virtual</h2><p class="dn-board-muted">Visualize mapas e mova tokens diretamente no cenário. As posições respeitam o grid configurado.</p></div></header><div id="dnBoardRoot"></div></section>';
  const root = container.querySelector("#dnBoardRoot");

  function persistSelection() {
    try {
      if (selectedMapId) globalThis.localStorage?.setItem(selectionKey, selectedMapId);
      else globalThis.localStorage?.removeItem(selectionKey);
    } catch {}
  }

  function render() {
    if (destroyed) return;
    const ownedMaps = maps.getAll({ ownerId: user.uid });
    if (!ownedMaps.some(item => item.id === selectedMapId)) selectedMapId = ownedMaps[0]?.id || "";
    const map = selectedMapId ? maps.get(selectedMapId) : null;
    persistSelection();

    if (!map) {
      root.innerHTML = '<div class="dn-board-empty">Nenhum mapa disponível. Crie um mapa na ferramenta <strong>Mapas</strong> para começar a montar o tabuleiro.</div>';
      return;
    }

    const layers = Array.isArray(map.layers) ? map.layers : [];
    const isLayerVisible = type => layers.find(layer => layer.type === type)?.visible !== false;
    const boardTokens = isLayerVisible("tokens") ? tokens.getAll({ mapId: map.id, ownerId: user.uid }) : [];
    const options = ownedMaps.map(item =>
      '<option value="' + esc(item.id) + '" ' + (item.id === map.id ? "selected" : "") + '>' + esc(item.name) + '</option>'
    ).join("");
    const image = isLayerVisible("background") ? imageUrl(map.background?.imageUrl) : "";
    const grid = map.grid || {};
    const gridSize = Math.max(1, Number(grid.size) || 50);
    const gridColor = color(grid.color);
    let gridStyle = "";
    if (grid.enabled && map.settings?.showGrid !== false && isLayerVisible("terrain") && grid.type === "square") {
      gridStyle = "background-image:linear-gradient(to right," + gridColor + " 1px,transparent 1px),linear-gradient(to bottom," + gridColor + " 1px,transparent 1px);background-size:" + gridSize + "px " + gridSize + "px;";
    } else if (grid.enabled && map.settings?.showGrid !== false && isLayerVisible("terrain") && grid.type === "hex") {
      gridStyle = "background-image:linear-gradient(30deg," + gridColor + " 1px,transparent 1px),linear-gradient(150deg," + gridColor + " 1px,transparent 1px),linear-gradient(90deg," + gridColor + " 1px,transparent 1px);background-size:" + (gridSize * 1.5) + "px " + (Math.sqrt(3) * gridSize) + "px;";
    } else if (grid.enabled && map.settings?.showGrid !== false && isLayerVisible("terrain") && grid.type === "hex_vertical") {
      gridStyle = "background-image:linear-gradient(0deg," + gridColor + " 1px,transparent 1px),linear-gradient(60deg," + gridColor + " 1px,transparent 1px),linear-gradient(120deg," + gridColor + " 1px,transparent 1px);background-size:" + (Math.sqrt(3) * gridSize) + "px " + (gridSize * 1.5) + "px;";
    }

    root.innerHTML = '<div class="dn-board-toolbar"><select id="dnBoardMap" aria-label="Mapa ativo">' + options + '</select><button type="button" id="dnBoardCreate">＋ Criar token</button><span class="dn-board-status">' + boardTokens.length + ' token(s)</span></div>' +
      '<details class="dn-board-layers"><summary>Camadas do mapa (' + layers.length + ')</summary><div class="dn-board-layer-list">' + layers.map(layer => '<label><input type="checkbox" data-layer-toggle="' + esc(layer.id) + '" ' + (layer.visible !== false ? "checked" : "") + '>' + esc(layer.name) + '</label>').join("") + '</div></details>' +
      '<div class="dn-board-wrap"><div class="dn-board-canvas" id="dnBoardCanvas" style="aspect-ratio:' + map.dimensions.width + '/' + map.dimensions.height + ';">' +
      '<div class="dn-board-background" style="display:' + (isLayerVisible("background") ? "block" : "none") + ';background-color:' + color(map.background?.color) + ';background-image:' + (image ? 'url("' + image + '")' : "none") + ';background-size:' + (map.background?.fit === "contain" ? "contain" : "cover") + ';background-position:center;background-repeat:no-repeat"></div>' +
      '<div class="dn-board-grid" style="' + gridStyle + '"></div>' +
      boardTokens.map(token => {
        const size = Math.max(24, Math.min(100, Number(token.size) || 50));
        const left = Number(token.position.x) / map.dimensions.width * 100;
        const top = Number(token.position.y) / map.dimensions.height * 100;
        const tokenImage = imageUrl(token.appearance?.imageUrl);
        return '<button type="button" class="dn-board-token ' + (token.locked ? "locked" : "") + '" data-token="' + esc(token.id) + '" title="' + esc(token.name) + '" style="left:' + left + '%;top:' + top + '%;width:' + size + 'px;height:' + size + 'px;background:' + color(token.appearance?.backgroundColor) + ';border-color:' + color(token.appearance?.borderColor) + ';opacity:' + Math.max(0.15, Math.min(1, Number.isFinite(Number(token.appearance?.opacity)) ? Number(token.appearance.opacity) : 1)) + ';transform:translate(-50%,-50%) rotate(' + (Number(token.rotation) || 0) + 'deg)">' +
          (tokenImage ? '<img src="' + esc(tokenImage) + '" alt="">' : esc(token.appearance?.icon || "♟")) + '</button>';
      }).join("") + '</div></div><div class="dn-board-panel" id="dnBoardPanel">Selecione um token. Arraste-o para mudar de posição.</div>';

    root.querySelectorAll("[data-layer-toggle]").forEach(input => {
      input.addEventListener("change", event => {
        const nextLayers = layers.map(layer => layer.id === event.target.dataset.layerToggle
          ? { ...layer, visible: event.target.checked }
          : layer);
        try { maps.update(map.id, { layers: nextLayers }); render(); }
        catch (error) { console.error("Tabuleiro: falha ao atualizar camada.", error); render(); }
      });
    });

    root.querySelector("#dnBoardMap").addEventListener("change", event => {
      selectedMapId = event.target.value;
      selectedTokenId = "";
      render();
    });

    root.querySelector("#dnBoardCreate").addEventListener("click", () => {
      const name = globalThis.prompt("Nome do token:");
      if (!name?.trim()) return;
      try {
        const token = tokens.create({
          name: name.trim(), mapId: map.id, campaignId: map.campaignId || null,
          ownerId: user.uid,
          position: { x: map.dimensions.width / 2, y: map.dimensions.height / 2 }
        });
        selectedTokenId = token.id;
        render();
        showTokenPanel(token);
      } catch (error) {
        root.querySelector("#dnBoardPanel").textContent = error.message;
      }
    });

    const canvas = root.querySelector("#dnBoardCanvas");
    canvas.querySelectorAll("[data-token]").forEach(element => {
      element.addEventListener("keydown", event => {
        const directions = {
          ArrowUp: { x: 0, y: -1 },
          ArrowDown: { x: 0, y: 1 },
          ArrowLeft: { x: -1, y: 0 },
          ArrowRight: { x: 1, y: 0 }
        };
        const direction = directions[event.key];
        if (!direction) return;

        const token = tokens.get(element.dataset.token);
        if (!token || token.locked) return;

        event.preventDefault();
        const step = grid.enabled ? gridSize : 10;
        let position = {
          x: token.position.x + direction.x * step,
          y: token.position.y + direction.y * step
        };
        if (grid.enabled && grid.snapToGrid) position = snapPosition(position, grid);
        position = clampPosition(map, position);

        try {
          tokens.update(token.id, { position });
          selectedTokenId = token.id;
          render();
          root.querySelector('[data-token="' + esc(token.id) + '"]')?.focus();
          const updated = tokens.get(token.id);
          if (updated) showTokenPanel(updated);
        } catch (error) {
          console.error("Tabuleiro: falha ao mover token pelo teclado.", error);
        }
      });

      element.addEventListener("pointerdown", event => {
        const token = tokens.get(element.dataset.token);
        if (!token) return;
        selectedTokenId = token.id;
        showTokenPanel(token);
        if (token.locked) return;
        event.preventDefault();
        element.setPointerCapture(event.pointerId);
        element._dnDrag = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startPosition: { ...token.position },
          position: { ...token.position }
        };
      });
      element.addEventListener("pointermove", event => {
        const drag = element._dnDrag;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const rect = canvas.getBoundingClientRect();
        let position = {
          x: drag.startPosition.x + (event.clientX - drag.startX) / rect.width * map.dimensions.width,
          y: drag.startPosition.y + (event.clientY - drag.startY) / rect.height * map.dimensions.height
        };
        if (grid.enabled && grid.snapToGrid) position = snapPosition(position, grid);
        position = clampPosition(map, position);
        drag.position = position;
        element.style.left = position.x / map.dimensions.width * 100 + "%";
        element.style.top = position.y / map.dimensions.height * 100 + "%";
      });
      const finish = event => {
        const drag = element._dnDrag;
        if (!drag || drag.pointerId !== event.pointerId) return;
        element._dnDrag = null;
        try { tokens.update(element.dataset.token, { position: drag.position }); }
        catch (error) { console.error("Tabuleiro: falha ao mover token.", error); }
        render();
      };
      element.addEventListener("pointerup", finish);
      element.addEventListener("pointercancel", finish);
    });
  }

  function showTokenPanel(token) {
    const panel = root.querySelector("#dnBoardPanel");
    if (!panel) return;
    panel.innerHTML = '<strong>' + esc(token.name) + '</strong><span>' + (token.locked ? "Movimento bloqueado" : "Pode ser movido") + '</span><button type="button" data-lock>' + (token.locked ? "Desbloquear" : "Bloquear") + '</button><button type="button" data-delete>Excluir token</button>';
    panel.querySelector("[data-lock]").onclick = () => {
      tokens.update(token.id, { locked: !token.locked });
      render();
    };
    panel.querySelector("[data-delete]").onclick = () => {
      if (!globalThis.confirm("Excluir este token?")) return;
      tokens.delete(token.id);
      selectedTokenId = "";
      render();
    };
  }

  render();
  return {
    refresh: render,
    destroy() {
      destroyed = true;
      container.replaceChildren();
    }
  };
}
