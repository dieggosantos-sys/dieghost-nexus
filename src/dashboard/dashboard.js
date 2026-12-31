
import { logoutUser } from "../auth/auth.js";
import { mountCampaigns } from "../campaigns/campaigns.js";
import { mountCharacters } from "../characters/characters.js";

/**
 * DieGhost Nexus
 * Dashboard Module
 * Version: 3.1.0
 *
 * Dashboard principal com integração direta
 * de campanhas e personagens.
 */

const MODULE_NAME = "DieGhost Nexus Dashboard";

const NAVIGATION = [
  { id: "overview", label: "Visão geral", icon: "◈", description: "Resumo da sua conta" },
  { id: "campaigns", label: "Campanhas", icon: "⚔", description: "Suas aventuras" },
  { id: "characters", label: "Personagens", icon: "♙", description: "Suas fichas" },
  { id: "dice", label: "Dados", icon: "🎲", description: "Rolagens personalizadas" },
  { id: "combat", label: "Combate", icon: "⚔", description: "Gerenciamento de batalhas" },
  { id: "progression", label: "Progressão", icon: "✦", description: "Níveis e experiência" },
  { id: "effects", label: "Efeitos", icon: "✧", description: "Bônus e penalidades" },
  { id: "conditions", label: "Condições", icon: "◉", description: "Estados e condições" },
  { id: "status", label: "Status", icon: "♥", description: "Recursos e estados" },
  { id: "rules", label: "Regras", icon: "▤", description: "Configuração de regras" },
  { id: "maps", label: "Mapas", icon: "▦", description: "Criação de mapas" },
  { id: "tokens", label: "Tokens", icon: "♟", description: "Personagens nos mapas" },
  { id: "systems", label: "Sistemas", icon: "✧", description: "Sistemas personalizados" },
  { id: "sheets", label: "Fichas", icon: "▤", description: "Modelos de ficha" },
  { id: "attributes", label: "Atributos", icon: "◈", description: "Atributos personalizados" },
  { id: "skills", label: "Perícias", icon: "✦", description: "Perícias e competências" },
  { id: "abilities", label: "Poderes", icon: "✧", description: "Poderes e técnicas" },
  { id: "inventory", label: "Inventário", icon: "▣", description: "Itens dos personagens" },
  { id: "equipment", label: "Equipamentos", icon: "⚔", description: "Armas e equipamentos" },
  { id: "items", label: "Itens", icon: "◇", description: "Catálogo de itens" },
  { id: "missions", label: "Missões", icon: "⚑", description: "Objetivos e recompensas" },
  { id: "sessions", label: "Sessões", icon: "◷", description: "Planejamento e andamento das sessões" },
  { id: "journal", label: "Diário", icon: "▤", description: "Lore, pistas, recaps e segredos" },
  { id: "calendar", label: "Calendário", icon: "▦", description: "Calendário e relógio do mundo" },
  { id: "randomTables", label: "Tabelas aleatórias", icon: "⚄", description: "Encontros, loot e eventos aleatórios" },
  { id: "encounters", label: "Encontros", icon: "⚔", description: "Preparação e iniciativa" },
  { id: "npcs", label: "NPCs", icon: "♙", description: "Personagens não jogáveis" },
  { id: "creatures", label: "Criaturas", icon: "♞", description: "Criaturas e adversários" },
  { id: "bestiary", label: "Bestiário", icon: "▤", description: "Catálogo de criaturas" },
  { id: "exploration", label: "Exploração", icon: "⌖", description: "Regiões e descobertas" },
  { id: "journeys", label: "Viagens", icon: "➤", description: "Rotas, suprimentos e jornadas" },
  { id: "events", label: "Eventos", icon: "◷", description: "Eventos da campanha" },
  { id: "environment", label: "Ambientes", icon: "☼", description: "Clima, terreno e perigos ambientais" },
  { id: "world", label: "Mundo", icon: "◎", description: "Cenários e lore" },
  { id: "factions", label: "Facções", icon: "♜", description: "Organizações, influência e reputação" },
  { id: "relationships", label: "Relações", icon: "♡", description: "Vínculos e reputação entre personagens" },
  { id: "timeline", label: "Linha do tempo", icon: "◷", description: "História do mundo" },
  { id: "economy", label: "Economia", icon: "◈", description: "Recursos e valores" },
  { id: "crafting", label: "Fabricação", icon: "⚒", description: "Receitas e materiais" },
  { id: "shops", label: "Lojas", icon: "▣", description: "Comerciantes e estoque" },
  { id: "currencies", label: "Moedas", icon: "◉", description: "Moedas e conversões" },
  { id: "templates", label: "Modelos", icon: "▤", description: "Conteúdos reutilizáveis" },
  { id: "scenes", label: "Cenas", icon: "▦", description: "Cenas e ambientes" },
  { id: "layers", label: "Camadas", icon: "▧", description: "Camadas de mapas" },
  { id: "fog", label: "Névoa de guerra", icon: "◌", description: "Áreas ocultas do mapa" },
  { id: "messages", label: "Mensagens", icon: "✉", description: "Comunicados" },
  { id: "notifications", label: "Notificações", icon: "◉", description: "Avisos e lembretes" },
  { id: "trading", label: "Trocas", icon: "⇄", description: "Trocas e negociações" },
  { id: "auctions", label: "Leilões", icon: "⚖", description: "Leilões e lances" },
  { id: "reports", label: "Relatórios", icon: "▤", description: "Relatórios de sessão" },
  { id: "documents", label: "Documentos", icon: "▧", description: "Documentos e handouts" },
  { id: "media", label: "Mídia", icon: "▣", description: "Referências visuais" },
  { id: "themes", label: "Temas visuais", icon: "◐", description: "Paletas e temas" },
  { id: "customization", label: "Personalização", icon: "⚙", description: "Configurações visuais" },
  { id: "backups", label: "Backups", icon: "◫", description: "Registros de cópias" },
  { id: "virtualTable", label: "Mesa virtual", icon: "▦", description: "Mapas e tokens integrados" }
];

const MODULES = {
  dice: {
    path: "../dice/dice.js",
    exportName: "mountDice",
    options: user => ({ user })
  },
  combat: {
    path: "../combat/combat.js",
    exportName: "mountCombat",
    options: user => ({ user })
  },
  progression: {
    path: "../progression/progression.js",
    exportName: "mountProgression",
    options: user => ({ user })
  },
  effects: {
    path: "../effects/effects.js",
    exportName: "mountEffects",
    options: () => ({})
  },
  conditions: {
    path: "../conditions/conditions.js",
    exportName: "mountConditions",
    options: () => ({})
  },
  status: {
    path: "../status/status.js",
    exportName: "mountStatus",
    options: () => ({})
  },
  rules: {
    path: "../rules/rules.js",
    exportName: "mountRules",
    options: user => ({ user })
  },
  maps: {
    path: "../maps/maps.js",
    exportName: "mountMaps",
    options: user => ({ user })
  },
  tokens: {
    path: "../tokens/tokens.js",
    exportName: "mountTokens",
    options: user => ({ user })
  },
  systems: { path: "../modules/modules.js", exportName: "mountSystems", options: user => ({ user }) },
  sheets: { path: "../modules/modules.js", exportName: "mountSheets", options: user => ({ user }) },
  attributes: { path: "../modules/modules.js", exportName: "mountAttributes", options: user => ({ user }) },
  skills: { path: "../modules/modules.js", exportName: "mountSkills", options: user => ({ user }) },
  abilities: { path: "../modules/modules.js", exportName: "mountAbilities", options: user => ({ user }) },
  inventory: { path: "../modules/modules.js", exportName: "mountInventory", options: user => ({ user }) },
  equipment: { path: "../modules/modules.js", exportName: "mountEquipment", options: user => ({ user }) },
  items: { path: "../modules/modules.js", exportName: "mountItems", options: user => ({ user }) },
  missions: { path: "../modules/modules.js", exportName: "mountMissions", options: user => ({ user }) },
  sessions: { path: "../modules/modules.js", exportName: "mountSessions", options: user => ({ user }) },
  journal: { path: "../modules/modules.js", exportName: "mountJournal", options: user => ({ user }) },
  calendar: { path: "../modules/modules.js", exportName: "mountCalendar", options: user => ({ user }) },
  randomTables: { path: "../modules/modules.js", exportName: "mountRandomTables", options: user => ({ user }) },
  encounters: { path: "../modules/modules.js", exportName: "mountEncounters", options: user => ({ user }) },
  npcs: { path: "../modules/modules.js", exportName: "mountNPCs", options: user => ({ user }) },
  creatures: { path: "../modules/modules.js", exportName: "mountCreatures", options: user => ({ user }) },
  bestiary: { path: "../modules/modules.js", exportName: "mountBestiary", options: user => ({ user }) },
  exploration: { path: "../modules/modules.js", exportName: "mountExploration", options: user => ({ user }) },
  journeys: { path: "../modules/modules.js", exportName: "mountJourneys", options: user => ({ user }) },
  events: { path: "../modules/modules.js", exportName: "mountEvents", options: user => ({ user }) },
  environment: { path: "../modules/modules.js", exportName: "mountEnvironment", options: user => ({ user }) },
  world: { path: "../modules/modules.js", exportName: "mountWorld", options: user => ({ user }) },
  factions: { path: "../modules/modules.js", exportName: "mountFactions", options: user => ({ user }) },
  relationships: { path: "../modules/modules.js", exportName: "mountRelationships", options: user => ({ user }) },
  timeline: { path: "../modules/modules.js", exportName: "mountTimeline", options: user => ({ user }) },
  economy: { path: "../modules/modules.js", exportName: "mountEconomy", options: user => ({ user }) },
  crafting: { path: "../modules/modules.js", exportName: "mountCrafting", options: user => ({ user }) },
  shops: { path: "../modules/modules.js", exportName: "mountShops", options: user => ({ user }) },
  currencies: { path: "../modules/modules.js", exportName: "mountCurrencies", options: user => ({ user }) },
  templates: { path: "../modules/modules.js", exportName: "mountTemplates", options: user => ({ user }) },
  library: { path: "../modules/modules.js", exportName: "mountLibrary", options: user => ({ user }) },
  scenes: { path: "../modules/modules.js", exportName: "mountScenes", options: user => ({ user }) },
  layers: { path: "../modules/modules.js", exportName: "mountLayers", options: user => ({ user }) },
  fog: { path: "../modules/modules.js", exportName: "mountFog", options: user => ({ user }) },
  messages: { path: "../modules/modules.js", exportName: "mountMessages", options: user => ({ user }) },
  notifications: { path: "../modules/modules.js", exportName: "mountNotifications", options: user => ({ user }) },
  trading: { path: "../modules/modules.js", exportName: "mountTrading", options: user => ({ user }) },
  auctions: { path: "../modules/modules.js", exportName: "mountAuctions", options: user => ({ user }) },
  reports: { path: "../modules/modules.js", exportName: "mountReports", options: user => ({ user }) },
  documents: { path: "../modules/modules.js", exportName: "mountDocuments", options: user => ({ user }) },
  media: { path: "../modules/modules.js", exportName: "mountMedia", options: user => ({ user }) },
  themes: { path: "../modules/modules.js", exportName: "mountThemes", options: user => ({ user }) },
  customization: { path: "../modules/modules.js", exportName: "mountCustomization", options: user => ({ user }) },
  backups: { path: "../modules/modules.js", exportName: "mountBackups", options: user => ({ user }) },
  virtualTable: { path: "../virtual-table/virtual-table.js", exportName: "mountVirtualTable", options: user => ({ user }) }
};

const FEATURES = [
  { id: "campaigns", title: "Minhas campanhas", description: "Crie universos e organize aventuras.", icon: "⚔" },
  { id: "characters", title: "Personagens", description: "Crie e gerencie suas fichas.", icon: "♙" },
  { id: "dice", title: "Sistema de dados", description: "Role dados tradicionais e personalizados.", icon: "🎲" },
  { id: "combat", title: "Central de combate", description: "Gerencie batalhas e participantes.", icon: "⚔" },
  { id: "progression", title: "Progressão", description: "Controle níveis e experiência.", icon: "✦" },
  { id: "maps", title: "Mapas", description: "Crie cenários para suas aventuras.", icon: "▦" },
  { id: "tokens", title: "Tokens", description: "Gerencie personagens e criaturas.", icon: "♟" },
  { id: "virtualTable", title: "Mesa virtual", description: "Conecte mapas e tokens para preparar seus cenários.", icon: "▦" },
  { id: "systems", title: "Sistemas", description: "Construa regras e mecânicas.", icon: "✧" }
];

const CSS = `
.dn-dashboard {
  --dn-bg: #10101b;
  --dn-panel: #191927;
  --dn-card: #202033;
  --dn-purple: #9670ff;
  --dn-text: #f5f3ff;
  --dn-muted: #a5a2bb;
  min-height: 100vh;
  background: var(--dn-bg);
  color: var(--dn-text);
  font-family: Inter, Arial, sans-serif;
}

.dn-dashboard * { box-sizing: border-box; }

.dn-layout {
  display: flex;
  min-height: 100vh;
}

.dn-sidebar {
  width: 255px;
  flex-shrink: 0;
  padding: 26px 17px;
  background: #151522;
  border-right: 1px solid #ffffff12;
  display: flex;
  flex-direction: column;
}

.dn-brand {
  padding: 8px 12px 35px;
  font-size: 17px;
  font-weight: 900;
  letter-spacing: 1.5px;
  color: #c5b3ff;
}

.dn-brand span { color: white; }

.dn-side-label {
  padding: 0 12px;
  margin: 12px 0;
  color: #77758f;
  font-size: 10px;
  font-weight: bold;
  letter-spacing: 2px;
}

.dn-nav {
  display: grid;
  gap: 7px;
  overflow-y: auto;
  max-height: calc(100vh - 180px);
}

.dn-nav button {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 13px;
  padding: 13px;
  color: var(--dn-muted);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 9px;
  text-align: left;
  cursor: pointer;
}

.dn-nav button:hover,
.dn-nav button.active {
  color: white;
  background: #9670ff19;
  border-color: #9670ff35;
}

.dn-nav-icon {
  width: 22px;
  text-align: center;
  color: #b79bff;
  font-size: 19px;
  flex-shrink: 0;
}

.dn-sidebar-bottom {
  margin-top: auto;
  padding-top: 25px;
}

.dn-main {
  min-width: 0;
  flex: 1;
  padding: 30px 4%;
}

.dn-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 15px;
  margin-bottom: 45px;
}

.dn-topbar-title {
  font-size: 12px;
  color: var(--dn-muted);
}

.dn-user {
  display: flex;
  align-items: center;
  gap: 11px;
  max-width: 250px;
}

.dn-avatar {
  width: 39px;
  height: 39px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  border-radius: 12px;
  background: linear-gradient(135deg, #7953db, #4e7fe4);
  font-weight: bold;
}

.dn-user-email {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dn-muted);
  font-size: 11px;
}

.dn-welcome { margin-bottom: 35px; }

.dn-welcome h1 {
  margin: 12px 0;
  font-size: clamp(28px, 4vw, 42px);
  letter-spacing: -1.5px;
}

.dn-gradient {
  background: linear-gradient(100deg, #c3aaff, #759dff);
  background-clip: text;
  -webkit-background-clip: text;
  color: transparent;
}

.dn-welcome p {
  color: var(--dn-muted);
  line-height: 1.7;
  font-size: 14px;
}

.dn-eyebrow {
  color: #bda5ff;
  font-size: 10px;
  font-weight: bold;
  letter-spacing: 2px;
}

.dn-section-heading {
  margin: 38px 0 18px;
  font-size: 19px;
}

.dn-feature-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 17px;
}

.dn-feature {
  min-width: 0;
  padding: 24px;
  background: linear-gradient(145deg, #222238, #191927);
  border: 1px solid #ffffff12;
  border-radius: 14px;
  transition: .2s;
  cursor: pointer;
}

.dn-feature:hover {
  transform: translateY(-3px);
  border-color: #9670ff66;
}

.dn-feature-icon {
  width: 43px;
  height: 43px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  margin-bottom: 19px;
  background: #9670ff1c;
  color: #c2aaff;
  font-size: 22px;
}

.dn-feature h3 {
  font-size: 16px;
  margin-bottom: 9px;
}

.dn-feature p {
  color: var(--dn-muted);
  font-size: 12px;
  line-height: 1.7;
  min-height: 42px;
}

.dn-bottom-panel {
  margin-top: 32px;
  padding: 24px;
  background: linear-gradient(110deg, #24203b, #19243b);
  border: 1px solid #9670ff33;
  border-radius: 14px;
}

.dn-bottom-panel h3 { margin-bottom: 9px; }

.dn-bottom-panel p {
  color: var(--dn-muted);
  font-size: 12px;
  line-height: 1.7;
}

.dn-button {
  padding: 10px 15px;
  border: 1px solid #ffffff18;
  border-radius: 8px;
  background: #252238;
  color: white;
  cursor: pointer;
}

.dn-button:hover { border-color: var(--dn-purple); }

.dn-logout {
  width: 100%;
  text-align: left;
  color: #ff9caa;
}

.dn-mobile-menu { display: none; }

.dn-empty {
  padding: 24px;
  background: var(--dn-card);
  border: 1px solid #ffffff12;
  border-radius: 12px;
  color: var(--dn-muted);
  font-size: 13px;
  line-height: 1.7;
}

.dn-module-error {
  padding: 20px;
  border: 1px solid #ff9caa44;
  border-radius: 10px;
  background: #ff9caa0c;
  color: #ffb5c0;
  font-size: 13px;
  line-height: 1.7;
}

@media (max-width: 850px) {
  .dn-sidebar {
    position: fixed;
    z-index: 20;
    top: 0;
    bottom: 0;
    left: 0;
    transform: translateX(-100%);
    transition: transform .25s ease;
  }

  .dn-sidebar.open { transform: translateX(0); }
  .dn-mobile-menu { display: inline-block; }
  .dn-main { padding: 23px 5%; }
}

@media (max-width: 550px) {
  .dn-feature-grid { grid-template-columns: 1fr; }
  .dn-topbar { margin-bottom: 35px; }
  .dn-user-email { max-width: 120px; }
  .dn-feature { padding: 20px; }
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

function getDisplayName(user) {
  return user?.displayName ||
    user?.email?.split("@")[0] ||
    "Aventureiro";
}

function getInitials(name) {
  return String(name || "DG").trim().slice(0, 2).toUpperCase() || "DG";
}

function injectStyles() {
  if (document.getElementById("dn-dashboard-styles")) return;

  const style = document.createElement("style");
  style.id = "dn-dashboard-styles";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function renderNavigation(activePage) {
  return NAVIGATION.map(item => `
    <button
      type="button"
      class="${activePage === item.id ? "active" : ""}"
      data-page="${item.id}"
      aria-current="${activePage === item.id ? "page" : "false"}"
    >
      <span class="dn-nav-icon">${item.icon}</span>
      <span>${escapeHTML(item.label)}</span>
    </button>
  `).join("");
}

function renderFeatures() {
  return FEATURES.map(feature => `
    <article
      class="dn-feature"
      data-feature="${escapeHTML(feature.id)}"
      role="button"
      tabindex="0"
    >
      <div class="dn-feature-icon">${feature.icon}</div>
      <h3>${escapeHTML(feature.title)}</h3>
      <p>${escapeHTML(feature.description)}</p>
    </article>
  `).join("");
}

function renderOverview(user) {
  return `
    <section class="dn-welcome">
      <span class="dn-eyebrow">YOUR ADVENTURE BEGINS HERE</span>
      <h1>Olá, <span class="dn-gradient">${escapeHTML(getDisplayName(user))}</span>!</h1>
      <p>
        Seu próximo universo está esperando.
        Prepare suas ideias e construa sua próxima lenda.
      </p>
    </section>

    <h2 class="dn-section-heading">Seu espaço de criação</h2>

    <div class="dn-feature-grid">
      ${renderFeatures()}
    </div>

    <section class="dn-bottom-panel">
      <span class="dn-eyebrow">DIEGHOST NEXUS</span>
      <h3>Um universo inteiro começa com uma ideia.</h3>
      <p>
        Gerencie campanhas, personagens, regras,
        mapas e combates em um único lugar.
      </p>
    </section>

    <h2 class="dn-section-heading">Atividades recentes</h2>

    <div class="dn-empty">
      Ainda não existem atividades registradas.
    </div>
  `;
}

function renderSection(page, user) {
  if (page === "overview") return renderOverview(user);

  const selected = NAVIGATION.find(item => item.id === page);

  if (!selected) {
    return '<div class="dn-empty">Página não encontrada.</div>';
  }

  return `
    <section class="dn-welcome">
      <span class="dn-eyebrow">
        DIEGHOST NEXUS / ${escapeHTML(selected.label)}
      </span>
      <h1>${escapeHTML(selected.label)}</h1>
      <p>${escapeHTML(selected.description)}</p>
    </section>

    <div id="dnModuleMount"></div>
  `;
}

export function mountDashboard({
  container,
  user,
  onLogout
} = {}) {
  if (!(container instanceof HTMLElement)) {
    throw new Error("Dashboard: container inválido.");
  }

  if (!user?.uid) {
    throw new Error("Dashboard: usuário não autenticado.");
  }

  injectStyles();

  let activePage = "overview";
  let activeModule = null;
  let destroyed = false;
  let renderVersion = 0;

  const directModules = {
    campaigns: mountCampaigns,
    characters: mountCharacters
  };

  function destroyActiveModule() {
    try {
      activeModule?.destroy?.();
    } catch (error) {
      console.error(`${MODULE_NAME}: erro ao desmontar módulo`, error);
    }

    activeModule = null;
  }

  function showError(target, error) {
    console.error(`${MODULE_NAME}: erro ao carregar ${activePage}`, error);

    target.innerHTML = `
      <div class="dn-module-error">
        <strong>Erro ao abrir o módulo.</strong>
        <p>${escapeHTML(error?.message || "Erro desconhecido")}</p>
        <small>Verifique o console do navegador para mais detalhes.</small>
      </div>
    `;
  }

  async function openModule(version) {
    if (destroyed || version !== renderVersion) return;
    if (activePage === "overview") return;

    const target = container.querySelector("#dnModuleMount");
    if (!target) return;

    target.innerHTML = '<div class="dn-empty">Carregando módulo...</div>';

    try {
      let instance;

      if (directModules[activePage]) {
        instance = directModules[activePage]({
          container: target,
          user
        });
      } else {
        const config = MODULES[activePage];

        if (!config) {
          target.innerHTML = `
            <div class="dn-empty">
              <strong>Este módulo ainda não foi integrado.</strong>
              <p>As funcionalidades serão adicionadas nas próximas etapas.</p>
            </div>
          `;
          return;
        }

        const loaded = await import(config.path);

        if (destroyed || version !== renderVersion) return;

        const mountFunction = loaded[config.exportName];

        if (typeof mountFunction !== "function") {
          throw new Error(
            `A função ${config.exportName} não foi encontrada.`
          );
        }

        instance = mountFunction({
          container: target,
          ...config.options(user)
        });
      }

      if (destroyed || version !== renderVersion) {
        instance?.destroy?.();
        return;
      }

      activeModule = instance || null;

    } catch (error) {
      showError(target, error);
    }
  }

  function navigate(page) {
    if (!NAVIGATION.some(item => item.id === page)) return;

    activePage = page;
    render();
  }

  function render() {
    if (destroyed) return;

    const version = ++renderVersion;
    destroyActiveModule();

    container.innerHTML = `
      <div class="dn-dashboard">
        <div class="dn-layout">

          <aside class="dn-sidebar" id="dnSidebar">
            <div class="dn-brand">
              DIEGHOST <span>NEXUS</span>
            </div>

            <div class="dn-side-label">MENU PRINCIPAL</div>

            <nav class="dn-nav" aria-label="Menu principal">
              ${renderNavigation(activePage)}
            </nav>

            <div class="dn-sidebar-bottom">
              <button
                type="button"
                class="dn-button dn-logout"
                data-action="logout"
              >
                ↪ Sair da conta
              </button>
            </div>
          </aside>

          <main class="dn-main">
            <header class="dn-topbar">
              <div>
                <button
                  class="dn-button dn-mobile-menu"
                  data-action="menu"
                  aria-label="Abrir menu"
                >☰</button>

                <span class="dn-topbar-title">
                  PAINEL DO AVENTUREIRO
                </span>
              </div>

              <div class="dn-user">
                <div class="dn-avatar">
                  ${escapeHTML(getInitials(getDisplayName(user)))}
                </div>

                <div>
                  <strong>${escapeHTML(getDisplayName(user))}</strong>
                  <div class="dn-user-email">
                    ${escapeHTML(user.email || "Conta conectada")}
                  </div>
                </div>
              </div>
            </header>

            <div id="dnPageContent">
              ${renderSection(activePage, user)}
            </div>
          </main>

        </div>
      </div>
    `;

    bindEvents();
    openModule(version);
  }

  function bindEvents() {
    container.querySelectorAll("[data-page]").forEach(button => {
      button.addEventListener("click", () => {
        navigate(button.dataset.page);
      });
    });

    container.querySelector('[data-action="menu"]')
      ?.addEventListener("click", () => {
        container.querySelector("#dnSidebar")?.classList.toggle("open");
      });

    container.querySelector('[data-action="logout"]')
      ?.addEventListener("click", handleLogout);

    container.querySelectorAll("[data-feature]").forEach(card => {
      const open = () => navigate(card.dataset.feature);

      card.addEventListener("click", open);

      card.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          open();
        }
      });
    });
  }

  async function handleLogout() {
    const button = container.querySelector('[data-action="logout"]');

    if (button) {
      button.disabled = true;
      button.textContent = "Saindo...";
    }

    try {
      await (typeof onLogout === "function"
        ? onLogout()
        : logoutUser());

    } catch (error) {
      console.error(`${MODULE_NAME}: logout failed`, error);

      if (button) {
        button.disabled = false;
        button.textContent = "↪ Sair da conta";
      }

      window.alert("Não foi possível sair da conta. Tente novamente.");
    }
  }

  render();

  return {
    navigate,

    getActivePage() {
      return activePage;
    },

    destroy() {
      if (destroyed) return;

      destroyed = true;
      renderVersion++;
      destroyActiveModule();
      container.replaceChildren();
    }
  };
}
