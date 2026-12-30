
import { logoutUser } from "../auth/auth.js";
import { mountCampaigns } from "../campaigns/campaigns.js";

/**
 * DieGhost Nexus
 * Dashboard Module
 * Version: 3.0.0
 *
 * Dashboard central com carregamento modular.
 * Integração com os módulos principais da plataforma.
 */

const MODULE_NAME = "DieGhost Nexus Dashboard";

const NAVIGATION = [
  { id: "overview", label: "Visão geral", icon: "◈", description: "Resumo da sua conta" },
  { id: "campaigns", label: "Campanhas", icon: "⚔", description: "Suas aventuras" },
  { id: "characters", label: "Personagens", icon: "♙", description: "Suas fichas" },
  { id: "dice", label: "Dados", icon: "🎲", description: "Rolagens e dados personalizados" },
  { id: "combat", label: "Combate", icon: "⚔", description: "Gerenciamento de batalhas" },
  { id: "progression", label: "Progressão", icon: "✦", description: "Níveis e experiência" },
  { id: "effects", label: "Efeitos", icon: "✧", description: "Bônus e penalidades" },
  { id: "conditions", label: "Condições", icon: "◉", description: "Estados e condições" },
  { id: "status", label: "Status", icon: "♥", description: "Recursos e estados" },
  { id: "rules", label: "Regras", icon: "▤", description: "Configuração de regras" },
  { id: "maps", label: "Mapas", icon: "▦", description: "Criação de mapas" },
  { id: "tokens", label: "Tokens", icon: "♟", description: "Personagens no mapa" },
  { id: "systems", label: "Sistemas", icon: "✧", description: "Sistemas personalizados" },
  { id: "library", label: "Biblioteca", icon: "▤", description: "Seus conteúdos" }
];

const FEATURES = [
  {
    id: "campaigns",
    title: "Minhas campanhas",
    description: "Crie universos, organize aventuras e reúna seus jogadores.",
    icon: "⚔",
    status: "Disponível"
  },
  {
    id: "characters",
    title: "Personagens",
    description: "Crie personagens e gerencie suas fichas.",
    icon: "♙",
    status: "Integrado"
  },
  {
    id: "dice",
    title: "Sistema de dados",
    description: "Role dados tradicionais ou personalizados.",
    icon: "🎲",
    status: "Integrado"
  },
  {
    id: "combat",
    title: "Central de combate",
    description: "Gerencie participantes, turnos e batalhas.",
    icon: "⚔",
    status: "Integrado"
  },
  {
    id: "maps",
    title: "Mapas",
    description: "Crie e organize mapas para suas aventuras.",
    icon: "▦",
    status: "Integrado"
  },
  {
    id: "tokens",
    title: "Tokens",
    description: "Organize personagens e criaturas nos mapas.",
    icon: "♟",
    status: "Integrado"
  },
  {
    id: "systems",
    title: "Sistemas de RPG",
    description: "Construa regras, atributos e habilidades.",
    icon: "✧",
    status: "Em desenvolvimento"
  },
  {
    id: "library",
    title: "Biblioteca",
    description: "Organize mapas, documentos e conteúdos.",
    icon: "▤",
    status: "Em desenvolvimento"
  }
];

/**
 * Registro dos módulos.
 * Os módulos são carregados somente quando acessados.
 */
const MODULES = {
  characters: {
    path: "../characters/characters.js",
    exportName: "mountCharacters",
    options: user => ({ user })
  },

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
  }
};

const CSS = `
.dn-dashboard {
  --dn-bg: #10101b;
  --dn-panel: #191927;
  --dn-card: #202033;
  --dn-purple: #9670ff;
  --dn-blue: #6d9cff;
  --dn-text: #f5f3ff;
  --dn-muted: #a5a2bb;

  min-height: 100vh;
  background: var(--dn-bg);
  color: var(--dn-text);
  font-family: Inter, Arial, sans-serif;
}

.dn-dashboard * {
  box-sizing: border-box;
}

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
  transition: transform .25s ease;
}

.dn-brand {
  padding: 8px 12px 35px;
  font-size: 17px;
  font-weight: 900;
  letter-spacing: 1.5px;
  color: #c5b3ff;
}

.dn-brand span {
  color: white;
}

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
  max-height: calc(100vh - 180px);
  overflow-y: auto;
  scrollbar-width: thin;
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
  transition: .2s;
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

.dn-welcome {
  margin-bottom: 35px;
}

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

.dn-status {
  display: inline-block;
  margin-top: 16px;
  color: #a99bd3;
  font-size: 10px;
}

.dn-bottom-panel {
  margin-top: 32px;
  padding: 24px;
  background: linear-gradient(110deg, #24203b, #19243b);
  border: 1px solid #9670ff33;
  border-radius: 14px;
}

.dn-bottom-panel h3 {
  margin-bottom: 9px;
}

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

.dn-button:hover {
  border-color: var(--dn-purple);
}

.dn-logout {
  width: 100%;
  text-align: left;
  color: #ff9caa;
}

.dn-mobile-menu {
  display: none;
}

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

.dn-module-error p {
  margin: 10px 0;
}

.dn-module-error small {
  opacity: .75;
  overflow-wrap: anywhere;
}

@media (max-width: 850px) {
  .dn-sidebar {
    position: fixed;
    z-index: 20;
    top: 0;
    bottom: 0;
    left: 0;
    transform: translateX(-100%);
  }

  .dn-sidebar.open {
    transform: translateX(0);
  }

  .dn-mobile-menu {
    display: inline-block;
  }

  .dn-main {
    padding: 23px 5%;
  }
}

@media (max-width: 550px) {
  .dn-feature-grid {
    grid-template-columns: 1fr;
  }

  .dn-topbar {
    margin-bottom: 35px;
  }

  .dn-user-email {
    max-width: 120px;
  }

  .dn-feature {
    padding: 20px;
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
      aria-label="Abrir ${escapeHTML(feature.title)}"
    >
      <div class="dn-feature-icon">${feature.icon}</div>
      <h3>${escapeHTML(feature.title)}</h3>
      <p>${escapeHTML(feature.description)}</p>
      <span class="dn-status">✦ ${escapeHTML(feature.status)}</span>
    </article>
  `).join("");
}

function renderOverview(user) {
  const name = escapeHTML(getDisplayName(user));

  return `
    <section class="dn-welcome">
      <span class="dn-eyebrow">YOUR ADVENTURE BEGINS HERE</span>
      <h1>Olá, <span class="dn-gradient">${name}</span>!</h1>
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
        mapas, combates e muito mais em um único lugar.
      </p>
    </section>

    <h2 class="dn-section-heading">Atividades recentes</h2>

    <div class="dn-empty">
      Ainda não existem atividades registradas.
      Quando os módulos de atividades forem integrados,
      suas movimentações aparecerão aqui.
    </div>
  `;
}

function renderSection(page, user) {
  if (page === "overview") {
    return renderOverview(user);
  }

  const selected = NAVIGATION.find(item => item.id === page);

  if (!selected) {
    return '<div class="dn-empty">Página não encontrada.</div>';
  }

  const mountId = page === "campaigns"
    ? "dnCampaignsMount"
    : "dnModuleMount";

  return `
    <section class="dn-welcome">
      <span class="dn-eyebrow">
        DIEGHOST NEXUS / ${escapeHTML(selected.label)}
      </span>
      <h1>${escapeHTML(selected.label)}</h1>
      <p>${escapeHTML(selected.description)}</p>
    </section>

    <div id="${mountId}"></div>
  `;
}

/**
 * Monta o Dashboard principal.
 */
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
  let destroyed = false;
  let activeModule = null;
  let renderVersion = 0;

  const name = escapeHTML(getDisplayName(user));
  const email = escapeHTML(user.email || "Conta conectada");

  function destroyActiveModule() {
    if (activeModule?.destroy) {
      try {
        activeModule.destroy();
      } catch (error) {
        console.error(
          `${MODULE_NAME}: erro ao desmontar módulo`,
          error
        );
      }
    }

    activeModule = null;
  }

  function showModuleError(target, error) {
    if (!target || destroyed) return;

    target.innerHTML = `
      <div class="dn-module-error">
        <strong>Não foi possível abrir este módulo.</strong>

        <p>
          Verifique se o arquivo existe e se a função de
          montagem está exportada corretamente.
        </p>

        <small>${escapeHTML(error?.message || "Erro desconhecido")}</small>
      </div>
    `;
  }

  async function openActiveModule(version) {
    if (destroyed || version !== renderVersion) return;

    if (activePage === "overview") return;

    const target = container.querySelector(
      "#dnModuleMount, #dnCampaignsMount"
    );

    if (!target) return;

    if (activePage === "campaigns") {
      try {
        const instance = mountCampaigns({
          container: target,
          user
        });

        if (destroyed || version !== renderVersion) {
          instance?.destroy?.();
          return;
        }

        activeModule = instance || null;

      } catch (error) {
        console.error(
          `${MODULE_NAME}: campaign module error`,
          error
        );

        showModuleError(target, error);
      }

      return;
    }

    const config = MODULES[activePage];

    if (!config) {
      target.innerHTML = `
        <div class="dn-empty">
          <strong>Área preparada para expansão.</strong>
          <p>
            Este módulo será integrado em uma próxima etapa.
          </p>
        </div>
      `;
      return;
    }

    target.innerHTML = `
      <div class="dn-empty">
        Carregando módulo...
      </div>
    `;

    try {
      const module = await import(config.path);

      if (destroyed || version !== renderVersion) return;

      const mountFunction = module[config.exportName];

      if (typeof mountFunction !== "function") {
        throw new Error(
          `Exportação "${config.exportName}" não encontrada em ${config.path}.`
        );
      }

      target.replaceChildren();

      const instance = mountFunction({
        container: target,
        ...config.options(user)
      });

      if (destroyed || version !== renderVersion) {
        instance?.destroy?.();
        return;
      }

      activeModule = instance || null;

    } catch (error) {
      console.error(
        `${MODULE_NAME}: erro no módulo ${activePage}`,
        error
      );

      showModuleError(target, error);
    }
  }

  function navigateTo(page) {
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

            <div class="dn-side-label">
              MENU PRINCIPAL
            </div>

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
                  ${escapeHTML(getInitials(name))}
                </div>

                <div>
                  <strong>${name}</strong>
                  <div class="dn-user-email">${email}</div>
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

    openActiveModule(version);
  }

  function bindEvents() {
    container.querySelectorAll("[data-page]").forEach(button => {
      button.addEventListener("click", () => {
        navigateTo(button.dataset.page);
      });
    });

    container.querySelector('[data-action="menu"]')
      ?.addEventListener("click", () => {
        container.querySelector("#dnSidebar")
          ?.classList.toggle("open");
      });

    container.querySelector('[data-action="logout"]')
      ?.addEventListener("click", handleLogout);

    container.querySelectorAll("[data-feature]").forEach(card => {
      const open = () => {
        navigateTo(card.dataset.feature);
      };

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
    const logoutButton = container.querySelector(
      '[data-action="logout"]'
    );

    if (logoutButton) {
      logoutButton.disabled = true;
      logoutButton.textContent = "Saindo...";
    }

    try {
      if (typeof onLogout === "function") {
        await onLogout();
      } else {
        await logoutUser();
      }

    } catch (error) {
      console.error(
        `${MODULE_NAME}: logout failed`,
        error
      );

      if (logoutButton) {
        logoutButton.disabled = false;
        logoutButton.textContent = "↪ Sair da conta";
      }

      window.alert(
        "Não foi possível sair da conta. Tente novamente."
      );
    }
  }

  render();

  return {
    navigate(page) {
      if (destroyed) return;
      navigateTo(page);
    },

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
