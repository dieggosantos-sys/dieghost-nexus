import { createMapCollection, clampPosition, snapPosition, createRegion, createPoint, addMapLayer, updateMapLayer, removeMapLayer, reorderMapLayers, MAP_LAYER_TYPES } from "../maps/maps.js";
import { createTokenCollection } from "../tokens/tokens.js";
import {
  createFogState, setFogCell, revealFogArea, hideFogArea, getFogStats,
  resetFog, revealAllFog, getFogView, setFogVisibilityMode,
  setFogCellForUser, revealFogAreaForUser, hideFogAreaForUser,
  resetFogForUser, revealAllFogForUser
} from "./fog-of-war.js";
import { listCampaignParticipants } from "../campaigns/campaign-firestore.js";
import { addMapElement, updateMapElement, removeMapElement, MAP_ELEMENT_TYPES } from "../maps/map-elements.js";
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
const CSS = ".dn-board{color:#f5f3ff}.dn-board *{box-sizing:border-box}.dn-board-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}.dn-board-head h2{font-size:21px;margin:0 0 6px}.dn-board-muted{color:#a5a2bb;font-size:12px;line-height:1.6}.dn-board-toolbar{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin:15px 0}.dn-board-toolbar select,.dn-board-toolbar button,.dn-board-panel button{padding:10px 12px;border:1px solid #ffffff20;border-radius:8px;background:#211f32;color:white;font-size:12px}.dn-board-toolbar button,.dn-board-panel button{cursor:pointer}.dn-board-wrap{width:100%;overflow:auto;padding:10px;border:1px solid #ffffff18;border-radius:12px;background:#0b0b13}.dn-board-canvas{position:relative;width:100%;min-width:420px;max-height:75vh;overflow:hidden;border-radius:8px;background:#27243a;touch-action:pan-x pan-y}.dn-board-coordinates{position:absolute;z-index:20;top:8px;right:8px;padding:5px 8px;border:1px solid #ffffff30;border-radius:6px;background:#10101dcc;color:#fff;font:11px/1.2 monospace;pointer-events:none}.dn-board-background,.dn-board-grid{position:absolute;inset:0;pointer-events:none}.dn-board-grid{opacity:.35}.dn-board-token{position:absolute;z-index:2;display:grid;place-items:center;padding:0;border:2px solid white;border-radius:50%;color:white;cursor:grab;touch-action:none;transform:translate(-50%,-50%);overflow:hidden;box-shadow:0 3px 12px #0009;font-size:22px}.dn-board-token:active{cursor:grabbing}.dn-board-token.locked{cursor:not-allowed;border-style:dashed}.dn-board-token img{width:100%;height:100%;object-fit:cover}.dn-board-panel{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin-top:12px;padding:12px;border:1px solid #ffffff15;border-radius:9px;background:#191927;color:#d8d1ed;font-size:12px}.dn-board-empty{padding:30px 18px;text-align:center;border:1px dashed #ffffff25;border-radius:10px;color:#aaa5bf;font-size:12px;line-height:1.7}.dn-board-status{font-size:11px;color:#bda5ff;margin-left:auto}.dn-board-layers{margin:10px 0;padding:10px 12px;border:1px solid #ffffff18;border-radius:9px;background:#151522;color:#e7e2f5;font-size:12px}.dn-board-layers summary{cursor:pointer;font-weight:700}.dn-board-layer-list{display:flex;gap:10px;flex-wrap:wrap;margin-top:10px}.dn-board-layer-list label{display:flex;align-items:center;gap:6px;color:#c9c4dd}.dn-board-layer-list input{accent-color:#9670ff}.dn-board-layer-manager{display:grid;gap:8px;margin-top:12px}.dn-board-layer-row{display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding:8px;border:1px solid #ffffff12;border-radius:8px;background:#201e30}.dn-board-layer-row label{display:flex;align-items:center;gap:6px;flex:1;min-width:140px}.dn-board-layer-row strong{overflow:hidden;text-overflow:ellipsis}.dn-board-layer-row small{color:#aaa5bf}.dn-board-layer-row button,.dn-board-layer-add button{padding:6px 9px;border:1px solid #ffffff20;border-radius:6px;background:#302b46;color:#fff;cursor:pointer;font-size:11px}.dn-board-layer-add{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.dn-board-fog-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0;padding:10px 12px;border:1px solid #ffffff18;border-radius:9px;background:#151522;color:#e7e2f5;font-size:12px}.dn-board-fog-tools label{display:flex;align-items:center;gap:6px}.dn-board-fog-tools input,.dn-board-fog-tools select,.dn-board-fog-tools button{max-width:120px;padding:7px;border:1px solid #ffffff25;border-radius:7px;background:#211f32;color:white}.dn-board-fog-tools button{cursor:pointer}.dn-board-fog-grid{position:absolute;inset:0;z-index:1;display:grid;pointer-events:none}.dn-board-fog-cell{min-width:0;min-height:0;padding:0;border:1px solid #ffffff0c;background:#080812e8;pointer-events:auto;cursor:crosshair}.dn-board-fog-cell.revealed{background:transparent;border-color:transparent}.dn-board-fog-cell:focus-visible{outline:2px solid #bda5ff;outline-offset:-2px}.dn-board-fog-stats{color:#bda5ff;margin-left:auto}.dn-board-region{position:absolute;z-index:1;pointer-events:auto;cursor:move;touch-action:none;border:2px dashed;display:grid;place-items:center;font-size:11px;font-weight:700;text-shadow:0 1px 3px #000}.dn-board-point{position:absolute;z-index:2;transform:translate(-50%,-50%);touch-action:none;display:grid;place-items:center;min-width:30px;height:30px;padding:3px;border:1px solid #fff;border-radius:50%;background:#29243dcc;color:#fff;cursor:pointer;box-shadow:0 2px 8px #0009}.dn-board-point span{position:absolute;top:32px;left:50%;transform:translateX(-50%);padding:3px 6px;border-radius:4px;background:#111c;color:#fff;font-size:10px;white-space:nowrap;pointer-events:none}.dn-board-elements{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}.dn-board-note,.dn-board-object{position:absolute;transform:translate(-50%,-50%);z-index:5;max-width:180px;padding:7px 9px;border:1px solid #fff8;border-radius:8px;background:#242036eF;color:#fff;box-shadow:0 3px 10px #0008;cursor:pointer;font-size:11px;white-space:pre-wrap;overflow-wrap:anywhere}.dn-board-note{background:#f3d98a;color:#292018;border-color:#fff2}.dn-board-draw-active{cursor:crosshair!important}.dn-board-tool-active{border-color:#a78bfa!important;background:#514078!important}";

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
  let mapsCloudSync = null;
  let tokensCloudSync = null;
  const campaignMapSyncs = new Map();
  const campaignTokenSyncs = new Map();
  let campaigns = [];
  const campaignParticipantsById = new Map();
  let selectedFogUserId = "";
  const maps = createMapCollection(loadLocalCollection(mapKey), records => {
    saveLocalCollection(mapKey, records);
    mapsCloudSync?.sync(records).catch(error => console.warn("Tabuleiro: sincronização pessoal de mapas pendente.", error));
    for (const sync of campaignMapSyncs.values()) {
      sync.sync(records).catch(error => console.warn("Tabuleiro: sincronização de mapas de campanha pendente.", error));
    }
  });
  const tokens = createTokenCollection(loadLocalCollection(tokenKey), records => {
    saveLocalCollection(tokenKey, records);
    tokensCloudSync?.sync(records).catch(error => console.warn("Tabuleiro: sincronização pessoal de tokens pendente.", error));
    for (const sync of campaignTokenSyncs.values()) {
      sync.sync(records).catch(error => console.warn("Tabuleiro: sincronização de tokens de campanha pendente.", error));
    }
  });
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
    const activeCampaignIds = new Set(campaigns.map(item => item.id));
    const ownedMaps = maps.getAll().filter(item =>
      item.campaignId
        ? activeCampaignIds.has(item.campaignId)
        : item.ownerId === user.uid
    );
    if (!ownedMaps.some(item => item.id === selectedMapId)) selectedMapId = ownedMaps[0]?.id || "";
    const map = selectedMapId ? maps.get(selectedMapId) : null;
    persistSelection();

    if (!map) {
      root.innerHTML = '<div class="dn-board-empty">Nenhum mapa disponível. Crie um mapa na ferramenta <strong>Mapas</strong> para começar a montar o tabuleiro.</div>';
      return;
    }

    const campaign = map.campaignId
      ? campaigns.find(item => item.id === map.campaignId) || null
      : null;
    const fogRole = campaign?.membershipRole ||
      (map.ownerId === user.uid ? "owner" : "player");
    const isFogManager = !map.campaignId
      ? map.ownerId === user.uid
      : ["owner", "gm", "co_gm"].includes(fogRole);
    const campaignParticipants = map.campaignId
      ? campaignParticipantsById.get(map.campaignId) || []
      : [];
    const fogTargets = map.campaignId
      ? campaignParticipants.filter(item => ["player", "spectator"].includes(item.role))
      : [{ userId: user.uid, role: "owner", isSelf: true }];
    if (!fogTargets.some(item => item.userId === selectedFogUserId)) {
      selectedFogUserId = fogTargets[0]?.userId || "";
    }
    const targetFogUserId = isFogManager
      ? (selectedFogUserId || user.uid)
      : user.uid;

    const layers = Array.isArray(map.layers) ? map.layers : [];
    const getLayer = type => layers.find(layer => layer.type === type);
    const isLayerVisible = type => getLayer(type)?.visible !== false;
    const layerOpacity = type => {
      const value = Number(getLayer(type)?.opacity);
      return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
    };
    const layerZIndex = (type, fallback) => {
      const value = Number(getLayer(type)?.zIndex);
      return Number.isFinite(value) ? value : fallback;
    };
    const boardTokens = isLayerVisible("tokens")
      ? tokens.getAll({ mapId: map.id }).filter(token =>
          map.campaignId
            ? token.campaignId === map.campaignId
            : !token.campaignId && token.ownerId === user.uid
        )
      : [];
    const options = ownedMaps.map(item =>
      '<option value="' + esc(item.id) + '" ' + (item.id === map.id ? "selected" : "") + '>' + esc(item.name) + '</option>'
    ).join("");
    const image = isLayerVisible("background") ? imageUrl(map.background?.imageUrl) : "";
    const grid = map.grid || {};
    const gridSize = Math.max(1, Number(grid.size) || 50);
    const fog = createFogState({
      ...(map.metadata?.fogState || {}),
      width: map.dimensions.width,
      height: map.dimensions.height,
      cellSize: map.metadata?.fogState?.cellSize || gridSize,
      enabled: map.metadata?.fogState?.enabled === true
    });
    const fogView = fog.visibilityMode === "individual" && isFogManager
      ? getFogView(fog, targetFogUserId, "player")
      : getFogView(fog, user.uid, fogRole);
    const fogVisible = fog.enabled && isLayerVisible("fog");
    const fogStats = getFogStats(fogView);
    const fogCells = fogVisible ? Array.from({ length: fog.rows * fog.columns }, (_, index) => {
      const x = index % fog.columns;
      const y = Math.floor(index / fog.columns);
      const revealed = fogView.revealed.includes(x + ":" + y);
      return '<button type="button" class="dn-board-fog-cell ' + (revealed ? "revealed" : "hidden") + '" data-fog-cell="' + x + ":" + y + '" aria-label="' + (revealed ? "Área revelada" : "Área oculta") + ', coluna ' + (x + 1) + ', linha ' + (y + 1) + '" tabindex="0"></button>';
    }).join("") : "";
    const regionMarkup = (isLayerVisible("objects") ? (map.regions || []).filter(region => region.visible !== false) : []).map(region => {
      const left = Number(region.position?.x || 0) / map.dimensions.width * 100;
      const top = Number(region.position?.y || 0) / map.dimensions.height * 100;
      const width = Math.max(1, Number(region.width) || 1) / map.dimensions.width * 100;
      const height = Math.max(1, Number(region.height) || 1) / map.dimensions.height * 100;
      const regionColor = color(region.color);
      return '<div class="dn-board-region" data-map-region="' + esc(region.id) + '" title="' + esc(region.description || region.name) + '" style="left:' + left + '%;top:' + top + '%;width:' + width + '%;height:' + height + '%;border-color:' + regionColor + ';background:' + regionColor + '33;color:white;opacity:' + layerOpacity("objects") + ';z-index:' + layerZIndex("objects", 2) + '">' + esc(region.name) + '</div>';
    }).join("");
    const elementLayer = element => layers.find(layer => layer.id === element.layerId);
    const elementLayerVisible = element => { const layer = elementLayer(element); return !layer || layer.visible !== false; };
    const elementLayerOpacity = element => { const value = Number(elementLayer(element)?.opacity); return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1; };
    const elementLayerZIndex = element => { const value = Number(elementLayer(element)?.zIndex); return Number.isFinite(value) ? value : (element.type === "terrain" ? 1 : 5); };
    const mapElements = (map.elements || []).filter(element => element.visible !== false && elementLayerVisible(element));
    const terrainMarkup = mapElements.filter(element => element.type === "terrain" && isLayerVisible("terrain")).map(element => '<polygon points="' + element.points.map(point => point.x + ',' + point.y).join(" ") + '" fill="' + color(element.color) + '" fill-opacity="' + (Math.max(0, Math.min(1, Number(element.opacity) || 0.25)) * elementLayerOpacity(element)) + '" stroke="' + color(element.color) + '" stroke-width="' + Math.max(2, Number(element.size) || 4) + '" stroke-linejoin="round" />').join("");
    const elementMarkup = mapElements.filter(element => element.type !== "terrain" && isLayerVisible("objects")).map(element => '<button type="button" class="' + (element.type === "note" ? "dn-board-note" : "dn-board-object") + '" data-map-element="' + esc(element.id) + '" title="' + esc(element.content) + '" style="left:' + (element.position.x / map.dimensions.width * 100) + '%;top:' + (element.position.y / map.dimensions.height * 100) + '%;border-color:' + color(element.color) + ';opacity:' + (element.opacity * elementLayerOpacity(element)) + ';z-index:' + elementLayerZIndex(element) + '">' + (element.type === "note" ? "▤ " : "◆ ") + esc(element.name) + '</button>').join("");
    const pointMarkup = (isLayerVisible("objects") ? (map.points || []).filter(point => point.visible !== false) : []).map(point => {
      const left = Number(point.position?.x || 0) / map.dimensions.width * 100;
      const top = Number(point.position?.y || 0) / map.dimensions.height * 100;
      return '<button type="button" class="dn-board-point" data-map-point="' + esc(point.id) + '" title="' + esc(point.description || point.name) + '" style="left:' + left + '%;top:' + top + '%;border-color:' + color(point.color) + ';opacity:' + layerOpacity("objects") + ';z-index:' + layerZIndex("objects", 2) + '">' + esc(point.icon || "📍") + '<span>' + esc(point.name) + '</span></button>';
    }).join("");
    const gridColor = color(grid.color);
    const gridLineWidth = Math.max(0.1, Math.min(10, Number(grid.lineWidth) || 1));
    const gridOpacity = Math.max(0, Math.min(1, Number.isFinite(Number(grid.opacity)) ? Number(grid.opacity) : 0.25));
    const gridOffsetX = Number(grid.offsetX) || 0;
    const gridOffsetY = Number(grid.offsetY) || 0;
    const gridLine = gridLineWidth + "px";
    let gridStyle = "";
    if (grid.enabled && map.settings?.showGrid !== false && isLayerVisible("terrain") && grid.type === "square") {
      gridStyle = "background-image:linear-gradient(to right," + gridColor + " " + gridLine + ",transparent " + gridLine + "),linear-gradient(to bottom," + gridColor + " " + gridLine + ",transparent " + gridLine + ");background-size:" + gridSize + "px " + gridSize + "px;";
    } else if (grid.enabled && map.settings?.showGrid !== false && isLayerVisible("terrain") && grid.type === "hex") {
      gridStyle = "background-image:linear-gradient(30deg," + gridColor + " " + gridLine + ",transparent " + gridLine + "),linear-gradient(150deg," + gridColor + " " + gridLine + ",transparent " + gridLine + "),linear-gradient(90deg," + gridColor + " " + gridLine + ",transparent " + gridLine + ");background-size:" + (gridSize * 1.5) + "px " + (Math.sqrt(3) * gridSize) + "px;";
    } else if (grid.enabled && map.settings?.showGrid !== false && isLayerVisible("terrain") && grid.type === "hex_vertical") {
      gridStyle = "background-image:linear-gradient(0deg," + gridColor + " " + gridLine + ",transparent " + gridLine + "),linear-gradient(60deg," + gridColor + " " + gridLine + ",transparent " + gridLine + "),linear-gradient(120deg," + gridColor + " " + gridLine + ",transparent " + gridLine + ");background-size:" + (Math.sqrt(3) * gridSize) + "px " + (gridSize * 1.5) + "px;";
    }

    if (gridStyle) gridStyle += "opacity:" + (gridOpacity * layerOpacity("terrain")) + ";z-index:" + layerZIndex("terrain", 1) + ";background-position:" + gridOffsetX + "px " + gridOffsetY + "px;";

    root.innerHTML = '<div class="dn-board-toolbar"><select id="dnBoardMap" aria-label="Mapa ativo">' + options + '</select><button type="button" id="dnBoardCreate">＋ Criar token</button><button type="button" id="dnBoardAddPoint">＋ Ponto</button><button type="button" id="dnBoardAddRegion">＋ Região</button><button type="button" id="dnBoardAddNote">＋ Anotação</button><button type="button" id="dnBoardAddObject">＋ Objeto</button><button type="button" id="dnBoardDrawTerrain">✎ Desenhar terreno</button><span class="dn-board-status">' + boardTokens.length + ' token(s)</span></div>' +
      '<details class="dn-board-layers" open><summary>Gerenciador de camadas (' + layers.length + ')</summary><div class="dn-board-layer-manager">' + layers.map((layer, index) => '<div class="dn-board-layer-row"><label><input type="checkbox" data-layer-toggle="' + esc(layer.id) + '" ' + (layer.visible !== false ? "checked" : "") + '> <strong>' + esc(layer.name) + '</strong> <small>' + esc(layer.type) + ' · ' + Math.round((Number(layer.opacity) || 0) * 100) + '%</small></label><button type="button" data-layer-edit="' + esc(layer.id) + '">Editar</button><button type="button" data-layer-up="' + esc(layer.id) + '" ' + (index === 0 ? "disabled" : "") + '>↑</button><button type="button" data-layer-down="' + esc(layer.id) + '" ' + (index === layers.length - 1 ? "disabled" : "") + '>↓</button><button type="button" data-layer-delete="' + esc(layer.id) + '">Excluir</button></div>').join("") + '</div><div class="dn-board-layer-add"><button type="button" id="dnLayerAdd">＋ Nova camada</button><small>Altere a ordem com ↑/↓.</small></div></details>' +
      '<div class="dn-board-fog-tools">' +
      (isFogManager
        ? '<label><input type="checkbox" id="dnFogEnabled" ' + (fog.enabled ? "checked" : "") + '> Fog of War</label>' +
          '<label>Visibilidade <select id="dnFogVisibilityMode"><option value="shared" ' + (fog.visibilityMode === "shared" ? "selected" : "") + '>Compartilhada</option><option value="individual" ' + (fog.visibilityMode === "individual" ? "selected" : "") + '>Individual</option></select></label>' +
          (fog.visibilityMode === "individual"
            ? '<label>Jogador <select id="dnFogPlayer">' + fogTargets.map(item => '<option value="' + esc(item.userId) + '" ' + (item.userId === targetFogUserId ? "selected" : "") + '>' + esc(item.userId) + ' · ' + esc(item.role) + '</option>').join("") + '</select></label>'
            : '') +
          '<label>Ferramenta <select id="dnFogMode"><option value="reveal">Revelar</option><option value="hide">Ocultar</option></select></label><label>Raio <input id="dnFogRadius" type="number" min="0" max="100000" step="25" value="0"></label><button type="button" id="dnFogRevealAll">Revelar tudo</button><button type="button" id="dnFogReset">Ocultar tudo</button>'
        : '<span>Fog of War · ' + (fog.visibilityMode === "individual" ? "Exploração individual" : "Visibilidade compartilhada") + '</span>') +
      '<span class="dn-board-fog-stats">' + fogStats.percentage + '% revelado</span></div>' +
      '<div class="dn-board-wrap"><div class="dn-board-canvas" id="dnBoardCanvas" style="aspect-ratio:' + map.dimensions.width + '/' + map.dimensions.height + ';">' +
      '<div class="dn-board-background" style="display:' + (isLayerVisible("background") ? "block" : "none") + ';opacity:' + layerOpacity("background") + ';z-index:' + layerZIndex("background", 0) + ';background-color:' + color(map.background?.color) + ';background-image:' + (image ? 'url("' + image + '")' : "none") + ';background-size:' + (["contain","cover","fill"].includes(map.background?.fit) ? map.background.fit : "contain") + ';background-position:center;background-repeat:no-repeat"></div>' +
      '<div class="dn-board-grid" style="' + gridStyle + '"></div><svg class="dn-board-elements" viewBox="0 0 ' + map.dimensions.width + ' ' + map.dimensions.height + '" preserveAspectRatio="none" style="z-index:' + layerZIndex("terrain", 1) + ';">' + terrainMarkup + '</svg>' + elementMarkup + '<div id="dnBoardCoordinates" class="dn-board-coordinates" style="display:' + (map.settings?.showCoordinates ? "block" : "none") + '">X: 0 · Y: 0</div>' + regionMarkup + pointMarkup +
      '<div class="dn-board-fog-grid" style="grid-template-columns:repeat(' + fog.columns + ',minmax(0,1fr));grid-template-rows:repeat(' + fog.rows + ',minmax(0,1fr));display:' + (fogVisible ? "grid" : "none") + ';opacity:' + layerOpacity("fog") + ';z-index:' + layerZIndex("fog", 3) + ';">' + fogCells + '</div>' +
      boardTokens.map(token => {
        const size = Math.max(24, Math.min(100, Number(token.size) || 50));
        const left = Number(token.position.x) / map.dimensions.width * 100;
        const top = Number(token.position.y) / map.dimensions.height * 100;
        const tokenImage = imageUrl(token.appearance?.imageUrl);
        return '<button type="button" class="dn-board-token ' + (token.locked ? "locked" : "") + '" data-token="' + esc(token.id) + '" title="' + esc(token.name) + '" style="left:' + left + '%;top:' + top + '%;width:' + size + 'px;height:' + size + 'px;background:' + color(token.appearance?.backgroundColor) + ';border-color:' + color(token.appearance?.borderColor) + ';opacity:' + (Math.max(0.15, Math.min(1, Number.isFinite(Number(token.appearance?.opacity)) ? Number(token.appearance.opacity) : 1)) * layerOpacity("tokens")) + ';z-index:' + layerZIndex("tokens", 4) + ';transform:translate(-50%,-50%) rotate(' + (Number(token.rotation) || 0) + 'deg)">' +
          (tokenImage ? '<img src="' + esc(tokenImage) + '" alt="">' : esc(token.appearance?.icon || "♟")) + '</button>';
      }).join("") + '</div></div><div class="dn-board-panel" id="dnBoardPanel">Selecione um token. Arraste-o para mudar de posição.</div>';

    const saveFog = nextFog => {
      if (!isFogManager) return;
      try {
        const currentMap = maps.get(map.id);
        maps.update(map.id, {
          metadata: { ...(currentMap?.metadata || {}), fogState: nextFog }
        });
        render();
      } catch (error) {
        console.warn("Tabuleiro: não foi possível salvar o Fog of War.", error);
      }
    };

    if (isFogManager) {
      root.querySelector("#dnFogEnabled").addEventListener("change", event => {
        saveFog(createFogState({ ...fog, enabled: event.target.checked }));
      });
      root.querySelector("#dnFogVisibilityMode").addEventListener("change", event => {
        const next = setFogVisibilityMode(fog, event.target.value);
        if (event.target.value === "individual" && !selectedFogUserId) {
          selectedFogUserId = fogTargets[0]?.userId || user.uid;
        }
        saveFog(next);
      });
      const playerSelect = root.querySelector("#dnFogPlayer");
      playerSelect?.addEventListener("change", event => {
        selectedFogUserId = event.target.value;
        render();
      });
      root.querySelector("#dnFogMode").addEventListener("change", event => {
        root.querySelectorAll("[data-fog-cell]").forEach(cell => {
          cell.dataset.mode = event.target.value;
        });
      });
      root.querySelector("#dnFogRadius").addEventListener("change", event => {
        const value = Math.max(0, Math.min(100000, Number(event.target.value) || 0));
        event.target.value = String(value);
      });
      root.querySelector("#dnFogRevealAll").addEventListener("click", () => {
        const next = fog.visibilityMode === "individual"
          ? revealAllFogForUser(fog, targetFogUserId)
          : revealAllFog(fog);
        saveFog({ ...next, enabled: true });
      });
      root.querySelector("#dnFogReset").addEventListener("click", () => {
        const next = fog.visibilityMode === "individual"
          ? resetFogForUser(fog, targetFogUserId)
          : resetFog(fog);
        saveFog({ ...next, enabled: true });
      });

      let fogDraft = null;
      const paintFogCell = cell => {
        if (!fogDraft || !cell?.dataset?.fogCell) return;
        const [x, y] = cell.dataset.fogCell.split(":").map(Number);
        const centerX = (x + 0.5) * fog.cellSize;
        const centerY = (y + 0.5) * fog.cellSize;
        try {
          if (fogDraft.visibilityMode === "individual") {
            fogDraft.state = fogDraft.radius > 0
              ? (fogDraft.mode === "reveal"
                  ? revealFogAreaForUser(fogDraft.state, fogDraft.targetUserId, centerX, centerY, fogDraft.radius)
                  : hideFogAreaForUser(fogDraft.state, fogDraft.targetUserId, centerX, centerY, fogDraft.radius))
              : setFogCellForUser(fogDraft.state, fogDraft.targetUserId, x, y, fogDraft.mode === "reveal");
          } else {
            fogDraft.state = fogDraft.radius > 0
              ? (fogDraft.mode === "reveal"
                  ? revealFogArea(fogDraft.state, centerX, centerY, fogDraft.radius)
                  : hideFogArea(fogDraft.state, centerX, centerY, fogDraft.radius))
              : setFogCell(fogDraft.state, x, y, fogDraft.mode === "reveal");
          }
        } catch (error) {
          console.error("Tabuleiro: falha ao pintar Fog of War.", error);
        }
      };
      const finishFogPaint = event => {
        if (!fogDraft || (event?.pointerId !== undefined && event.pointerId !== fogDraft.pointerId)) return;
        const completed = fogDraft;
        fogDraft = null;
        document.removeEventListener("pointerup", finishFogPaint);
        document.removeEventListener("pointercancel", finishFogPaint);
        saveFog({ ...completed.state, enabled: true });
      };
      root.querySelectorAll("[data-fog-cell]").forEach(cell => {
        cell.addEventListener("pointerdown", event => {
          if (event.button !== 0) return;
          event.preventDefault();
          fogDraft = {
            pointerId: event.pointerId,
            mode: root.querySelector("#dnFogMode").value,
            radius: Math.max(0, Number(root.querySelector("#dnFogRadius").value) || 0),
            visibilityMode: fog.visibilityMode,
            targetUserId: targetFogUserId,
            state: { ...fog, revealed: [...fog.revealed] }
          };
          paintFogCell(cell);
        });
        cell.addEventListener("pointerenter", event => {
          if (fogDraft && event.pointerId === fogDraft.pointerId) paintFogCell(cell);
        });
      });
      document.addEventListener("pointerup", finishFogPaint);
      document.addEventListener("pointercancel", finishFogPaint);
    }

    const saveLayers = nextLayers => {
      try { maps.update(map.id, { layers: nextLayers }); render(); }
      catch (error) { console.error("Tabuleiro: falha ao atualizar camadas.", error); }
    };
    root.querySelectorAll("[data-layer-toggle]").forEach(input => {
      input.addEventListener("change", event => {
        saveLayers(updateMapLayer(map, event.target.dataset.layerToggle, { visible: event.target.checked }).layers);
      });
    });
    root.querySelector("#dnLayerAdd").addEventListener("click", () => {
      const name = globalThis.prompt("Nome da nova camada:", "Nova camada");
      if (!name?.trim()) return;
      const requestedType = globalThis.prompt("Tipo: " + MAP_LAYER_TYPES.join(", "), "custom");
      if (requestedType === null) return;
      const type = MAP_LAYER_TYPES.includes(requestedType.trim()) ? requestedType.trim() : "custom";
      saveLayers(addMapLayer(map, { name: name.trim().slice(0, 80), type, zIndex: layers.length }).layers);
    });
    root.querySelectorAll("[data-layer-edit]").forEach(button => {
      button.addEventListener("click", () => {
        const layer = layers.find(item => item.id === button.dataset.layerEdit);
        if (!layer) return;
        const name = globalThis.prompt("Nome da camada:", layer.name);
        if (name === null) return;
        const requestedType = globalThis.prompt("Tipo: " + MAP_LAYER_TYPES.join(", "), layer.type);
        if (requestedType === null) return;
        const opacityValue = globalThis.prompt("Opacidade de 0 a 100:", String(Math.round(layer.opacity * 100)));
        if (opacityValue === null) return;
        const opacity = Number(opacityValue);
        if (!Number.isFinite(opacity) || opacity < 0 || opacity > 100) {
          globalThis.alert?.("A opacidade deve estar entre 0 e 100.");
          return;
        }
        const type = MAP_LAYER_TYPES.includes(requestedType.trim()) ? requestedType.trim() : "custom";
        saveLayers(updateMapLayer(map, layer.id, { name: name.trim().slice(0, 80) || layer.name, type, opacity: opacity / 100 }).layers);
      });
    });
    root.querySelectorAll("[data-layer-delete]").forEach(button => {
      button.addEventListener("click", () => {
        const layer = layers.find(item => item.id === button.dataset.layerDelete);
        if (!layer || !globalThis.confirm("Excluir a camada '" + layer.name + "'?")) return;
        saveLayers(removeMapLayer(map, layer.id).layers);
      });
    });
    const moveLayer = (id, direction) => {
      const index = layers.findIndex(layer => layer.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= layers.length) return;
      const ids = layers.map(layer => layer.id);
      [ids[index], ids[target]] = [ids[target], ids[index]];
      saveLayers(reorderMapLayers(map, ids).layers);
    };
    root.querySelectorAll("[data-layer-up]").forEach(button => button.addEventListener("click", () => moveLayer(button.dataset.layerUp, -1)));
    root.querySelectorAll("[data-layer-down]").forEach(button => button.addEventListener("click", () => moveLayer(button.dataset.layerDown, 1)));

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
          ownerId: map.ownerId || user.uid,
          campaignId: map.campaignId || null,
          createdBy: user.uid,
          position: { x: map.dimensions.width / 2, y: map.dimensions.height / 2 }
        });
        selectedTokenId = token.id;
        render();
        showTokenPanel(token);
      } catch (error) {
        root.querySelector("#dnBoardPanel").textContent = error.message;
      }
    });

    root.querySelector("#dnBoardAddPoint").addEventListener("click", () => {
      const name = globalThis.prompt("Nome do ponto de interesse:");
      if (!name?.trim()) return;
      const icon = globalThis.prompt("Ícone do ponto:", "📍") || "📍";
      const current = maps.get(map.id);
      const point = createPoint({ name: name.trim(), icon, position: { x: map.dimensions.width / 2, y: map.dimensions.height / 2 } });
      maps.update(map.id, { points: [...(current.points || []), point] });
      render();
    });
    const canvas = root.querySelector("#dnBoardCanvas");
    const addTextElement = type => {
      const name = globalThis.prompt(type === "note" ? "Título da anotação:" : "Nome do objeto:", type === "note" ? "Nova anotação" : "Novo objeto");
      if (!name?.trim()) return;
      const content = globalThis.prompt(type === "note" ? "Texto da anotação:" : "Descrição do objeto:", "");
      if (content === null) return;
      try {
        const current = maps.get(map.id);
        const next = addMapElement(current, { type, name: name.trim(), content, layerId: (current.layers || []).find(layer => layer.type === "objects")?.id || "layer_objects", position: { x: map.dimensions.width / 2, y: map.dimensions.height / 2 } });
        maps.update(map.id, { elements: next.elements });
        render();
      } catch (error) { globalThis.alert?.(error.message); }
    };
    root.querySelector("#dnBoardAddNote").addEventListener("click", () => addTextElement("note"));
    root.querySelector("#dnBoardAddObject").addEventListener("click", () => addTextElement("object"));
    let terrainDrawing = false;
    const drawButton = root.querySelector("#dnBoardDrawTerrain");
    drawButton.addEventListener("click", () => {
      terrainDrawing = !terrainDrawing;
      drawButton.classList.toggle("dn-board-tool-active", terrainDrawing);
      canvas.classList.toggle("dn-board-draw-active", terrainDrawing);
      drawButton.textContent = terrainDrawing ? "Cancelar desenho" : "✎ Desenhar terreno";
    });
    const drawingPoints = [];
    let drawingPointer = null;
    const pointFromEvent = event => {
      const rect = canvas.getBoundingClientRect();
      return { x: Math.max(0, Math.min(map.dimensions.width, (event.clientX - rect.left) / rect.width * map.dimensions.width)), y: Math.max(0, Math.min(map.dimensions.height, (event.clientY - rect.top) / rect.height * map.dimensions.height)) };
    };
    canvas.addEventListener("pointerdown", event => {
      if (!terrainDrawing || event.button !== 0 || event.target.closest("[data-token],[data-map-point],[data-map-region],[data-map-element],[data-fog-cell]")) return;
      event.preventDefault();
      drawingPointer = event.pointerId;
      drawingPoints.length = 0;
      drawingPoints.push(pointFromEvent(event));
      canvas.setPointerCapture(event.pointerId);
    }, true);
    canvas.addEventListener("pointermove", event => {
      if (!terrainDrawing || drawingPointer !== event.pointerId) return;
      const next = pointFromEvent(event);
      const last = drawingPoints[drawingPoints.length - 1];
      if (!last || Math.hypot(next.x - last.x, next.y - last.y) >= 4) drawingPoints.push(next);
    }, true);
    const finishTerrain = event => {
      if (drawingPointer !== event.pointerId) return;
      drawingPointer = null;
      if (drawingPoints.length < 3) { drawingPoints.length = 0; globalThis.alert?.("Desenhe uma área com pelo menos três pontos."); return; }
      const name = globalThis.prompt("Nome do terreno/desenho:", "Área de terreno");
      if (!name?.trim()) { drawingPoints.length = 0; return; }
      try {
        const current = maps.get(map.id);
        const layerId = (current.layers || []).find(layer => layer.type === "terrain")?.id || "layer_terrain";
        const next = addMapElement(current, { type: "terrain", name: name.trim(), layerId, points: [...drawingPoints], color: "#6caa78", size: 4, opacity: 0.25 });
        maps.update(map.id, { elements: next.elements });
        drawingPoints.length = 0;
        terrainDrawing = false;
        drawButton.classList.remove("dn-board-tool-active");
        canvas.classList.remove("dn-board-draw-active");
        drawButton.textContent = "✎ Desenhar terreno";
        render();
      } catch (error) { drawingPoints.length = 0; globalThis.alert?.(error.message); }
    };
    canvas.addEventListener("pointerup", finishTerrain, true);
    canvas.addEventListener("pointercancel", finishTerrain, true);
    root.querySelectorAll("[data-map-element]").forEach(button => {
      let elementDrag = null;
      let movedElement = false;
      button.addEventListener("pointerdown", event => {
        if (event.button !== 0 || !map.settings?.allowMovement) return;
        const element = (maps.get(map.id)?.elements || []).find(item => item.id === button.dataset.mapElement);
        if (!element || element.locked) return;
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        elementDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origin: { ...element.position }, position: { ...element.position }, moved: false };
      });
      button.addEventListener("pointermove", event => {
        if (!elementDrag || elementDrag.pointerId !== event.pointerId) return;
        const dx = event.clientX - elementDrag.startX, dy = event.clientY - elementDrag.startY;
        if (Math.hypot(dx, dy) > 4) elementDrag.moved = true;
        if (!elementDrag.moved) return;
        const rect = canvas.getBoundingClientRect();
        const position = clampPosition(map, { x: elementDrag.origin.x + dx / rect.width * map.dimensions.width, y: elementDrag.origin.y + dy / rect.height * map.dimensions.height });
        elementDrag.position = position;
        button.style.left = position.x / map.dimensions.width * 100 + "%";
        button.style.top = position.y / map.dimensions.height * 100 + "%";
      });
      const finishElementDrag = event => {
        if (!elementDrag || elementDrag.pointerId !== event.pointerId) return;
        const completed = elementDrag;
        elementDrag = null;
        if (!completed.moved) return;
        movedElement = true;
        const current = maps.get(map.id);
        const next = updateMapElement(current, button.dataset.mapElement, { position: completed.position });
        maps.update(map.id, { elements: next.elements });
        render();
      };
      button.addEventListener("pointerup", finishElementDrag);
      button.addEventListener("pointercancel", finishElementDrag);
      button.addEventListener("click", () => {
        if (movedElement) { movedElement = false; return; }
        const element = (maps.get(map.id)?.elements || []).find(item => item.id === button.dataset.mapElement);
        if (!element) return;
        const name = globalThis.prompt("Nome do elemento:", element.name);
        if (name === null) return;
        const content = globalThis.prompt("Descrição/conteúdo:", element.content || "");
        if (content === null) return;
        const current = maps.get(map.id);
        const next = updateMapElement(current, element.id, { name: name.trim() || element.name, content });
        maps.update(map.id, { elements: next.elements });
        render();
      });
      button.addEventListener("contextmenu", event => {
        event.preventDefault();
        if (!globalThis.confirm("Excluir este elemento do mapa?")) return;
        const next = removeMapElement(maps.get(map.id), button.dataset.mapElement);
        maps.update(map.id, { elements: next.elements });
        render();
      });
    });
    root.querySelector("#dnBoardAddRegion").addEventListener("click", () => {
      const name = globalThis.prompt("Nome da região:");
      if (!name?.trim()) return;
      const width = Math.max(1, Math.min(map.dimensions.width, Number(globalThis.prompt("Largura em pixels:", "300")) || 300));
      const height = Math.max(1, Math.min(map.dimensions.height, Number(globalThis.prompt("Altura em pixels:", "200")) || 200));
      const current = maps.get(map.id);
      const region = createRegion({ name: name.trim(), width, height, position: { x: Math.max(0, (map.dimensions.width - width) / 2), y: Math.max(0, (map.dimensions.height - height) / 2) } });
      maps.update(map.id, { regions: [...(current.regions || []), region] });
      render();
    });
    let suppressPointClick = false;
    root.querySelectorAll("[data-map-point]").forEach(button => {
      let drag = null;
      button.addEventListener("pointerdown", event => {
        if (event.button !== 0 || !map.settings?.allowMovement) return;
        const point = (maps.get(map.id)?.points || []).find(item => item.id === button.dataset.mapPoint);
        if (!point) return;
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origin: { ...point.position }, moved: false };
      });
      button.addEventListener("pointermove", event => {
        if (!drag || drag.pointerId !== event.pointerId) return;
        const rect = canvas.getBoundingClientRect();
        const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
        if (Math.hypot(dx, dy) > 4) drag.moved = true;
        if (!drag.moved) return;
        const position = clampPosition(map, {
          x: drag.origin.x + dx / rect.width * map.dimensions.width,
          y: drag.origin.y + dy / rect.height * map.dimensions.height
        });
        button.style.left = position.x / map.dimensions.width * 100 + "%";
        button.style.top = position.y / map.dimensions.height * 100 + "%";
        drag.position = position;
      });
      const finishPointDrag = event => {
        if (!drag || drag.pointerId !== event.pointerId) return;
        const finished = drag;
        drag = null;
        if (!finished.moved) return;
        suppressPointClick = true;
        const current = maps.get(map.id);
        const points = (current.points || []).map(item => item.id === button.dataset.mapPoint ? { ...item, position: finished.position || finished.origin } : item);
        maps.update(map.id, { points });
        render();
      };
      button.addEventListener("pointerup", finishPointDrag);
      button.addEventListener("pointercancel", finishPointDrag);
      button.addEventListener("click", () => {
        if (suppressPointClick) { suppressPointClick = false; return; }
        const point = (maps.get(map.id)?.points || []).find(item => item.id === button.dataset.mapPoint);
        if (!point) return;
        const name = globalThis.prompt("Nome do ponto:", point.name);
        if (name === null) return;
        const description = globalThis.prompt("Descrição:", point.description || "") ?? point.description;
        const current = maps.get(map.id);
        const points = (current.points || []).map(item => item.id === point.id ? { ...item, name: name.trim() || item.name, description } : item);
        maps.update(map.id, { points });
        render();
      });
      button.addEventListener("contextmenu", event => {
        event.preventDefault();
        if (!globalThis.confirm("Excluir este ponto de interesse?")) return;
        const current = maps.get(map.id);
        maps.update(map.id, { points: (current.points || []).filter(item => item.id !== button.dataset.mapPoint) });
        render();
      });
    });
    root.querySelectorAll(".dn-board-region").forEach(element => {
      element.dataset.mapRegion = element.getAttribute("data-map-region") || "";
      const region = (maps.get(map.id)?.regions || []).find(item => item.id === element.dataset.mapRegion);
      if (!region) return;
      let regionDrag = null;
      element.addEventListener("pointerdown", event => {
        if (event.button !== 0 || !map.settings?.allowMovement) return;
        event.preventDefault();
        element.setPointerCapture(event.pointerId);
        regionDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origin: { ...region.position }, moved: false };
      });
      element.addEventListener("pointermove", event => {
        if (!regionDrag || regionDrag.pointerId !== event.pointerId) return;
        const dx = event.clientX - regionDrag.startX, dy = event.clientY - regionDrag.startY;
        if (Math.hypot(dx, dy) > 4) regionDrag.moved = true;
        if (!regionDrag.moved) return;
        const rect = canvas.getBoundingClientRect();
        const maxX = Math.max(0, map.dimensions.width - region.width);
        const maxY = Math.max(0, map.dimensions.height - region.height);
        const position = {
          x: Math.max(0, Math.min(maxX, regionDrag.origin.x + dx / rect.width * map.dimensions.width)),
          y: Math.max(0, Math.min(maxY, regionDrag.origin.y + dy / rect.height * map.dimensions.height))
        };
        element.style.left = position.x / map.dimensions.width * 100 + "%";
        element.style.top = position.y / map.dimensions.height * 100 + "%";
        regionDrag.position = position;
      });
      const finishRegionDrag = event => {
        if (!regionDrag || regionDrag.pointerId !== event.pointerId) return;
        const finished = regionDrag;
        regionDrag = null;
        if (!finished.moved) return;
        suppressPointClick = true;
        const current = maps.get(map.id);
        maps.update(map.id, { regions: (current.regions || []).map(item => item.id === region.id ? { ...item, position: finished.position || finished.origin } : item) });
        render();
      };
      element.addEventListener("pointerup", finishRegionDrag);
      element.addEventListener("pointercancel", finishRegionDrag);
      element.addEventListener("click", () => {
        if (suppressPointClick) { suppressPointClick = false; return; }
        const name = globalThis.prompt("Nome da região:", region.name);
        if (name === null) return;
        const description = globalThis.prompt("Descrição da região:", region.description || "") ?? region.description;
        const current = maps.get(map.id);
        maps.update(map.id, { regions: (current.regions || []).map(item => item.id === region.id ? { ...item, name: name.trim() || item.name, description } : item) });
        render();
      });
      element.addEventListener("contextmenu", event => {
        event.preventDefault();
        if (!globalThis.confirm("Excluir esta região?")) return;
        const current = maps.get(map.id);
        maps.update(map.id, { regions: (current.regions || []).filter(item => item.id !== region.id) });
        render();
      });
    });
    canvas.addEventListener("pointermove", event => {
      if (map.settings?.showCoordinates === false) return;
      const rect = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(map.dimensions.width, (event.clientX - rect.left) / rect.width * map.dimensions.width));
      const y = Math.max(0, Math.min(map.dimensions.height, (event.clientY - rect.top) / rect.height * map.dimensions.height));
      const coordinateLabel = root.querySelector("#dnBoardCoordinates");
      if (coordinateLabel) coordinateLabel.textContent = "X: " + Math.round(x) + " · Y: " + Math.round(y);
    });
    canvas.addEventListener("pointerleave", () => {
      const coordinateLabel = root.querySelector("#dnBoardCoordinates");
      if (coordinateLabel) coordinateLabel.textContent = "X: 0 · Y: 0";
    });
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
        if (!map.settings?.allowMovement || !token || token.locked) return;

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
        if (!map.settings?.allowMovement || token.locked) return;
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

  async function startCloudSync() {
    try {
      const [{ connectFirestoreCollection, connectCampaignCollection }, campaignApi, firebase] =
        await Promise.all([
          import("../core/firestore-collection-sync.js"),
          import("../campaigns/campaign-firestore.js"),
          import("../firebase/config.js")
        ]);
      if (destroyed) return;
      if (!firebase.firebaseConfigReady) return;

      campaigns = await campaignApi.listCampaignsForUser(user.uid);
      if (destroyed) return;

      mapsCloudSync = await connectFirestoreCollection({
        collectionName: "maps",
        user,
        initialRecords: maps.getAll(),
        onRecords(records) {
          if (destroyed) return;
          const shared = maps.getAll().filter(map => map.campaignId);
          maps.replaceAll([...shared, ...records.filter(map => !map.campaignId)]);
          saveLocalCollection(mapKey, maps.getAll());
          if (selectedMapId && !maps.getAll().some(map => map.id === selectedMapId)) selectedMapId = "";
          render();
        },
        onError(error) {
          if (!destroyed) console.warn("Tabuleiro: falha ao sincronizar mapas pessoais.", error);
        }
      });

      tokensCloudSync = await connectFirestoreCollection({
        collectionName: "tokens",
        user,
        initialRecords: tokens.getAll(),
        onRecords(records) {
          if (destroyed) return;
          const shared = tokens.getAll().filter(token => token.campaignId);
          tokens.replaceAll([...shared, ...records.filter(token => !token.campaignId)]);
          saveLocalCollection(tokenKey, tokens.getAll());
          if (selectedTokenId && !tokens.getAll().some(token => token.id === selectedTokenId)) selectedTokenId = "";
          render();
        },
        onError(error) {
          if (!destroyed) console.warn("Tabuleiro: falha ao sincronizar tokens pessoais.", error);
        }
      });

      for (const campaign of campaigns) {
        if (destroyed) break;
        const isManager = ["owner", "gm", "co_gm"].includes(campaign.membershipRole);
        try {
          const participants = await campaignApi.listCampaignParticipants(campaign.id, user.uid);
          campaignParticipantsById.set(campaign.id, participants);
        } catch (error) {
          console.warn("Tabuleiro: não foi possível carregar os participantes para o Fog of War.", campaign.id, error);
        }
        try {
          const mapSync = await connectCampaignCollection({
            collectionName: "maps",
            campaignId: campaign.id,
            ownerId: campaign.ownerId,
            user,
            visibilityValues: isManager
              ? ["campaign", "public", "gm", "private"]
              : ["campaign", "public"],
            initialRecords: maps.getAll().filter(map => map.campaignId === campaign.id),
            onRecords(records) {
              if (destroyed) return;
              const otherMaps = maps.getAll().filter(map => map.campaignId !== campaign.id);
              maps.replaceAll([...otherMaps, ...records]);
              saveLocalCollection(mapKey, maps.getAll());
              if (selectedMapId && !maps.getAll().some(map => map.id === selectedMapId)) selectedMapId = "";
              render();
            },
            onError(error) {
              if (!destroyed) console.warn("Tabuleiro: mapas de campanha indisponíveis.", campaign.id, error);
            }
          });
          if (destroyed) {
            mapSync.close();
            break;
          }
          campaignMapSyncs.set(campaign.id, mapSync);

          const tokenSync = await connectCampaignCollection({
            collectionName: "tokens",
            campaignId: campaign.id,
            ownerId: campaign.ownerId,
            user,
            visibilityValues: isManager
              ? ["visible", "hidden", "gm_only"]
              : ["visible"],
            initialRecords: tokens.getAll().filter(token => token.campaignId === campaign.id),
            onRecords(records) {
              if (destroyed) return;
              const otherTokens = tokens.getAll().filter(token => token.campaignId !== campaign.id);
              tokens.replaceAll([...otherTokens, ...records]);
              saveLocalCollection(tokenKey, tokens.getAll());
              render();
            },
            onError(error) {
              if (!destroyed) console.warn("Tabuleiro: tokens de campanha indisponíveis.", campaign.id, error);
            }
          });
          if (destroyed) {
            tokenSync.close();
            break;
          }
          campaignTokenSyncs.set(campaign.id, tokenSync);
        } catch (error) {
          console.warn("Tabuleiro: falha na sincronização da campanha.", campaign.id, error);
        }
      }
      if (!destroyed) render();
    } catch (error) {
      console.info("Tabuleiro em modo local até a configuração do Firebase.", error);
    }
  }
  startCloudSync();

  return {
    refresh: render,
    destroy() {
      destroyed = true;
      mapsCloudSync?.close?.();
      tokensCloudSync?.close?.();
      mapsCloudSync = null;
      tokensCloudSync = null;
      for (const sync of campaignMapSyncs.values()) sync.close?.();
      for (const sync of campaignTokenSyncs.values()) sync.close?.();
      campaignMapSyncs.clear();
      campaignTokenSyncs.clear();
      container.replaceChildren();
    }
  };
}
