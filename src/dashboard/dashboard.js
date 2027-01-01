import { logoutUser } from "../auth/auth.js";
import { mountCampaigns } from "../campaigns/campaigns.js";
import { mountCharacters } from "../characters/characters.js";
import { mountAutomationRuntime } from "../automation/automation-runtime.js";

/**
 * DieGhost Nexus — Dashboard
 * Version: 4.0.0
 * Navegação agrupada, busca, favoritos, recentes e layout responsivo.
 */

const MODULE_NAME = "DieGhost Nexus Dashboard";
const RECENTS_LIMIT = 6;
const STORAGE_PREFIX = "dieghost-nexus:dashboard:v2:";

const NAVIGATION = [
  { id:"overview", label:"Visão geral", icon:"◈", description:"Resumo da sua conta", group:"Principal" },
  { id:"campaigns", label:"Campanhas", icon:"⚔", description:"Suas aventuras", group:"Principal" },
      { id:"characterProgression", label:"Progressão de personagens", icon:"↗", description:"Experiência, ranks e histórico dos personagens", group:"Personagens" },
  { id:"characters", label:"Personagens", icon:"♙", description:"Suas fichas", group:"Principal" },
      { id:"sessions", label:"Sessões de jogo", icon:"◷", description:"Agenda, presença e diário de campanha", group:"Campanhas" },
  { id:"virtualTable", label:"Mesa virtual", icon:"▦", description:"Mapas e tokens integrados", group:"Mesa de jogo" },
  { id:"board", label:"Tabuleiro", icon:"▣", description:"Mover tokens diretamente nos mapas", group:"Mesa de jogo" },
      { id:"mapSync", label:"Mapas compartilhados", icon:"▧", description:"Sincronização de mapas e tokens da campanha", group:"Mesa virtual" },
  { id:"maps", label:"Mapas", icon:"▦", description:"Criação de mapas", group:"Mesa de jogo" },
  { id:"tokens", label:"Tokens", icon:"♟", description:"Personagens nos mapas", group:"Mesa de jogo" },
  { id:"layers", label:"Camadas", icon:"▧", description:"Camadas de mapas", group:"Mesa de jogo" },
  { id:"fog", label:"Névoa de guerra", icon:"◌", description:"Áreas ocultas do mapa", group:"Mesa de jogo" },
  { id:"dice", label:"Dados", icon:"⚄", description:"Rolagens personalizadas", group:"Regras e personagens" },
  { id:"systems", label:"Sistemas", icon:"✧", description:"Sistemas personalizados", group:"Regras e personagens" },
  { id:"rules", label:"Regras", icon:"▤", description:"Configuração de regras", group:"Regras e personagens" },
  { id:"automation", label:"Automações", icon:"⚙", description:"Gatilhos, condições e ações automáticas", group:"Regras e personagens" },
  { id:"sheets", label:"Fichas", icon:"▤", description:"Modelos de ficha", group:"Regras e personagens" },
  { id:"characterSheets", label:"Fichas de personagens", icon:"♙", description:"Aplicar e editar fichas personalizadas", group:"Regras e personagens" },
  { id:"attributes", label:"Atributos", icon:"◈", description:"Atributos personalizados", group:"Regras e personagens" },
  { id:"skills", label:"Perícias", icon:"✦", description:"Perícias e competências", group:"Regras e personagens" },
  { id:"abilities", label:"Poderes", icon:"✧", description:"Poderes e técnicas", group:"Regras e personagens" },
  { id:"progression", label:"Progressão", icon:"↗", description:"Níveis e experiência", group:"Regras e personagens" },
  { id:"effects", label:"Efeitos", icon:"✧", description:"Bônus e penalidades", group:"Regras e personagens" },
  { id:"conditions", label:"Condições", icon:"◉", description:"Estados e condições", group:"Regras e personagens" },
  { id:"status", label:"Status", icon:"♥", description:"Recursos e estados", group:"Regras e personagens" },
  { id:"combat", label:"Combate", icon:"⚔", description:"Gerenciamento de batalhas", group:"Regras e personagens" },
  { id:"encounters", label:"Encontros", icon:"⚔", description:"Preparação e iniciativa", group:"Regras e personagens" },
      { id:"market", label:"Mercado e trocas", icon:"◈", description:"Lojas, carteiras e negociações entre jogadores", group:"Economia" },
  { id:"inventory", label:"Inventário", icon:"▣", description:"Itens dos personagens", group:"Itens e economia" },
  { id:"equipment", label:"Equipamentos", icon:"⚔", description:"Armas e equipamentos", group:"Itens e economia" },
  { id:"items", label:"Itens", icon:"◇", description:"Catálogo de itens", group:"Itens e economia" },
  { id:"economy", label:"Economia", icon:"◈", description:"Recursos e valores", group:"Itens e economia" },
  { id:"currencies", label:"Moedas", icon:"◉", description:"Moedas e conversões", group:"Itens e economia" },
  { id:"shops", label:"Lojas", icon:"▣", description:"Comerciantes e estoque", group:"Itens e economia" },
  { id:"crafting", label:"Fabricação", icon:"⚒", description:"Receitas e materiais", group:"Itens e economia" },
  { id:"trading", label:"Trocas", icon:"⇄", description:"Trocas e negociações", group:"Itens e economia" },
  { id:"auctions", label:"Leilões", icon:"⚖", description:"Leilões e lances", group:"Itens e economia" },
  { id:"world", label:"Mundo", icon:"◎", description:"Cenários e lore", group:"Mundo e narrativa" },
  { id:"journal", label:"Diário", icon:"▤", description:"Lore, pistas, recaps e segredos", group:"Mundo e narrativa" },
  { id:"calendar", label:"Calendário", icon:"▦", description:"Calendário e relógio do mundo", group:"Mundo e narrativa" },
  { id:"timeline", label:"Linha do tempo", icon:"◷", description:"História do mundo", group:"Mundo e narrativa" },
  { id:"missions", label:"Missões", icon:"⚑", description:"Objetivos e recompensas", group:"Mundo e narrativa" },
  { id:"randomTables", label:"Tabelas aleatórias", icon:"⚄", description:"Encontros, loot e eventos aleatórios", group:"Mundo e narrativa" },
  { id:"events", label:"Eventos", icon:"◷", description:"Eventos da campanha", group:"Mundo e narrativa" },
  { id:"reports", label:"Relatórios", icon:"▤", description:"Relatórios de sessão", group:"Mundo e narrativa" },
      { id:"npcBehavior", label:"Comportamento de NPCs", icon:"♙", description:"Personalidade, memórias e decisões dos NPCs", group:"Mundo" },
  { id:"npcs", label:"NPCs", icon:"♙", description:"Personagens não jogáveis", group:"Mundo e narrativa" },
      { id:"creatures", label:"Criaturas", icon:"♞", description:"Criaturas e adversários", group:"Mundo e narrativa" },
  { id:"bestiary", label:"Bestiário", icon:"▤", description:"Catálogo de criaturas", group:"Mundo e narrativa" },
  { id:"factions", label:"Facções", icon:"♜", description:"Organizações, membros, influência e diplomacia por campanha", group:"Mundo e narrativa" },
  { id:"relationships", label:"Relações", icon:"♡", description:"Confiança, afeto, medo, respeito e vínculos direcionais", group:"Mundo e narrativa" },
  { id:"exploration", label:"Exploração", icon:"⌖", description:"Regiões e descobertas", group:"Mundo e narrativa" },
  { id:"journeys", label:"Viagens", icon:"➤", description:"Rotas, suprimentos e jornadas", group:"Mundo e narrativa" },
  { id:"environment", label:"Ambientes", icon:"☼", description:"Clima, terreno e perigos ambientais", group:"Mundo e narrativa" },
  { id:"scenes", label:"Cenas", icon:"▦", description:"Cenas e ambientes", group:"Mundo e narrativa" },
  { id:"templates", label:"Modelos", icon:"▤", description:"Conteúdos reutilizáveis", group:"Biblioteca e ferramentas" },
  { id:"library", label:"Biblioteca", icon:"▣", description:"Conteúdo reutilizável", group:"Biblioteca e ferramentas" },
  { id:"documents", label:"Documentos", icon:"▧", description:"Documentos e handouts", group:"Biblioteca e ferramentas" },
  { id:"media", label:"Mídia", icon:"▣", description:"Referências visuais", group:"Biblioteca e ferramentas" },
  { id:"messages", label:"Chat", icon:"✉", description:"Chat da campanha, mensagens privadas e rolagens compartilhadas", group:"Biblioteca e ferramentas" },
      { id:"voice", label:"Voz", icon:"♫", description:"Sala de voz das campanhas", group:"Biblioteca e ferramentas" },
      { id:"ambience", label:"Ambientes sonoros", icon:"◖", description:"Atmosferas geradas para a sessão", group:"Biblioteca e ferramentas" },
      { id:"community", label:"Comunidade", icon:"✧", description:"Biblioteca compartilhada de modelos e recursos de RPG", group:"Comunidade" },
      { id:"pwa", label:"Aplicativo e offline", icon:"▣", description:"Instalação, conexão e atualizações", group:"Conta" },
      { id:"profile", label:"Perfil e preferências", icon:"⚙", description:"Identidade, aparência e acessibilidade", group:"Conta" },
  { id:"notifications", label:"Notificações", icon:"◉", description:"Avisos e lembretes", group:"Biblioteca e ferramentas" },
  { id:"themes", label:"Temas visuais", icon:"◐", description:"Paletas e temas", group:"Configurações" },
  { id:"customization", label:"Personalização", icon:"⚙", description:"Configurações visuais", group:"Configurações" },
  { id:"backups", label:"Backups", icon:"◫", description:"Registros de cópias", group:"Configurações" }
];

const MODULES = {
  dice:{path:"../dice/dice.js",exportName:"mountDice",options:user=>({user})},
  combat:{path:"../combat/combat.js",exportName:"mountCombat",options:user=>({user})},
  progression:{path:"../progression/progression.js",exportName:"mountProgression",options:user=>({user})},
  effects:{path:"../effects/effects.js",exportName:"mountEffects",options:()=>({})},
  conditions:{path:"../conditions/conditions.js",exportName:"mountConditions",options:()=>({})},
  status:{path:"../status/status.js",exportName:"mountStatus",options:()=>({})},
  rules:{path:"../rules/rules.js",exportName:"mountRules",options:user=>({user})},
  automation:{path:"../automation/automation-ui.js",exportName:"mountAutomationUI",options:user=>({user})},
  mapSync:{path:"../maps/campaign-map-sync.js",exportName:"mountCampaignMapSync",options:user=>({user})},
  maps:{path:"../maps/maps.js",exportName:"mountMaps",options:user=>({user})},
  tokens:{path:"../tokens/tokens.js",exportName:"mountTokens",options:user=>({user})},
  systems:{path:"../modules/modules.js",exportName:"mountSystems",options:user=>({user})},
  characterProgression:{path:"../progression/character-progression.js",exportName:"mountCharacterProgression",options:user=>({user})},
  sheets:{path:"../sheets/sheets.js",exportName:"mountSheets",options:user=>({user})},
  characterSheets:{path:"../sheets/character-sheets.js",exportName:"mountCharacterSheets",options:user=>({user})},
  attributes:{path:"../modules/modules.js",exportName:"mountAttributes",options:user=>({user})},
  skills:{path:"../modules/modules.js",exportName:"mountSkills",options:user=>({user})},
  abilities:{path:"../modules/modules.js",exportName:"mountAbilities",options:user=>({user})},
  market:{path:"../economy/market.js",exportName:"mountMarket",options:user=>({user})},
  inventory:{path:"../economy/inventory-ui.js",exportName:"mountInventory",options:user=>({user})},
  equipment:{path:"../modules/modules.js",exportName:"mountEquipment",options:user=>({user})},
  items:{path:"../modules/modules.js",exportName:"mountItems",options:user=>({user})},
  missions:{path:"../quests/quest-ui.js",exportName:"mountQuestUI",options:user=>({user})},
  sessions:{path:"../sessions/session-management.js",exportName:"mountSessions",options:user=>({user})},
  journal:{path:"../journal/journal-ui.js",exportName:"mountJournalUI",options:user=>({user})},
  calendar:{path:"../calendar/calendar-ui.js",exportName:"mountCalendar",options:user=>({user})},
  randomTables:{path:"../random-tables/random-tables-ui.js",exportName:"mountRandomTables",options:user=>({user})},
  encounters:{path:"../modules/modules.js",exportName:"mountEncounters",options:user=>({user})},
  npcBehavior:{path:"../npcs/npc-behavior.js",exportName:"mountNPCBehavior",options:user=>({user})},
  npcs:{path:"../npcs/npcs.js",exportName:"mountNPCs",options:user=>({user})},
  creatures:{path:"../modules/modules.js",exportName:"mountCreatures",options:user=>({user})},
  bestiary:{path:"../modules/modules.js",exportName:"mountBestiary",options:user=>({user})},
  exploration:{path:"../modules/modules.js",exportName:"mountExploration",options:user=>({user})},
  journeys:{path:"../modules/modules.js",exportName:"mountJourneys",options:user=>({user})},
  events:{path:"../modules/modules.js",exportName:"mountEvents",options:user=>({user})},
  environment:{path:"../modules/modules.js",exportName:"mountEnvironment",options:user=>({user})},
  world:{path:"../modules/modules.js",exportName:"mountWorld",options:user=>({user})},
  factions:{path:"../factions/factions-ui.js",exportName:"mountFactionsUI",options:user=>({user})},
  relationships:{path:"../relationships/relationships-ui.js",exportName:"mountRelationshipsUI",options:user=>({user})},
  timeline:{path:"../modules/modules.js",exportName:"mountTimeline",options:user=>({user})},
  economy:{path:"../modules/modules.js",exportName:"mountEconomy",options:user=>({user})},
  crafting:{path:"../economy/inventory-ui.js",exportName:"mountCrafting",options:user=>({user})},
  shops:{path:"../economy/market.js",exportName:"mountMarketShops",options:user=>({user})},
  currencies:{path:"../modules/modules.js",exportName:"mountCurrencies",options:user=>({user})},
  templates:{path:"../modules/modules.js",exportName:"mountTemplates",options:user=>({user})},
  library:{path:"../storage/library-ui.js",exportName:"mountLibraryStorage",options:user=>({user})},
  scenes:{path:"../modules/modules.js",exportName:"mountScenes",options:user=>({user})},
  layers:{path:"../modules/modules.js",exportName:"mountLayers",options:user=>({user})},
  fog:{path:"../modules/modules.js",exportName:"mountFog",options:user=>({user})},
  messages:{path:"../chat/chat.js",exportName:"mountChat",options:user=>({user})},
  voice:{path:"../voice/voice.js",exportName:"mountVoice",options:user=>({user})},
  ambience:{path:"../audio/ambience.js",exportName:"mountAmbience",options:()=>({})},
  community:{path:"../community/community.js",exportName:"mountCommunity",options:user=>({user})},
  pwa:{path:"../pwa/pwa.js",exportName:"mountPWA",options:()=>({})},
  profile:{path:"../profile/profile.js",exportName:"mountProfile",options:user=>({user})},
  notifications:{path:"../modules/modules.js",exportName:"mountNotifications",options:user=>({user})},
  trading:{path:"../economy/market.js",exportName:"mountMarketTrading",options:user=>({user})},
  auctions:{path:"../economy/market.js",exportName:"mountMarketAuctions",options:user=>({user})},
  reports:{path:"../modules/modules.js",exportName:"mountReports",options:user=>({user})},
  documents:{path:"../modules/modules.js",exportName:"mountDocuments",options:user=>({user})},
  media:{path:"../modules/modules.js",exportName:"mountMedia",options:user=>({user})},
  themes:{path:"../modules/modules.js",exportName:"mountThemes",options:user=>({user})},
  customization:{path:"../modules/modules.js",exportName:"mountCustomization",options:user=>({user})},
  backups:{path:"../backup/backup-ui.js",exportName:"mountBackupUI",options:user=>({user})},
  virtualTable:{path:"../virtual-table/virtual-table.js",exportName:"mountVirtualTable",options:user=>({user})},
  board:{path:"../virtual-table/board.js",exportName:"mountBoard",options:user=>({user})}
};

const FEATURES = [
  {id:"campaigns",title:"Campanhas",description:"Crie universos e organize suas aventuras.",icon:"⚔",group:"Comece por aqui"},
  {id:"characters",title:"Personagens",description:"Monte fichas e acompanhe seus protagonistas.",icon:"♙",group:"Comece por aqui"},
  {id:"virtualTable",title:"Mesa virtual",description:"Prepare mapas, tokens e cenas de jogo.",icon:"▦",group:"Prepare sua sessão"},
  {id:"dice",title:"Dados personalizados",description:"Crie dados com faces, pesos e resultados próprios.",icon:"⚄",group:"Prepare sua sessão"},
  {id:"combat",title:"Central de combate",description:"Organize participantes, turnos e efeitos.",icon:"⚔",group:"Prepare sua sessão"},
  {id:"systems",title:"Construtor de sistemas",description:"Estruture regras e mecânicas para seu RPG.",icon:"✧",group:"Crie seu RPG"},
  {id:"automation",title:"Automações",description:"Configure gatilhos, condições e várias ações por evento.",icon:"⚙",group:"Crie seu RPG"},
  {id:"sheets",title:"Construtor de fichas",description:"Crie modelos com campos e cálculos personalizados.",icon:"▤",group:"Crie seu RPG"},
  {id:"characterSheets",title:"Fichas de personagens",description:"Aplique modelos e edite atributos dos personagens.",icon:"♙",group:"Crie seu RPG"},
  {id:"board",title:"Tabuleiro",description:"Mova tokens diretamente sobre os mapas.",icon:"▣",group:"Prepare sua sessão"}
];

const CSS = `
.dn-dashboard{--dn-bg:#0d0d17;--dn-panel:#151522;--dn-card:#1b1b2b;--dn-purple:#9670ff;--dn-text:#f5f3ff;--dn-muted:#a5a2bb;min-height:100vh;background:radial-gradient(ellipse at 75% 0%,#563a8b18,transparent 36%),var(--dn-bg);color:var(--dn-text);font-family:Inter,Arial,sans-serif}
.dn-dashboard *{box-sizing:border-box}.dn-layout{display:flex;min-height:100vh}
.dn-sidebar{width:278px;flex-shrink:0;padding:22px 15px 18px;background:#12121e;border-right:1px solid #ffffff10;display:flex;flex-direction:column;position:relative;z-index:20}
.dn-brand{padding:9px 12px 23px;font-size:16px;font-weight:900;letter-spacing:1.5px;color:#c5b3ff}.dn-brand span{color:white}
.dn-sidebar-caption{padding:0 12px 16px;color:#77758f;font-size:10px;letter-spacing:1.5px}
.dn-search-wrap{position:relative;margin:0 3px 15px}.dn-search-wrap span{position:absolute;left:12px;top:10px;color:#8d89a5}.dn-nav-search{width:100%;padding:10px 12px 10px 34px;border:1px solid #ffffff16;border-radius:9px;background:#0d0d18;color:white;font:inherit;font-size:12px;outline:none}.dn-nav-search:focus{border-color:#9670ff88}
.dn-nav{overflow-y:auto;min-height:0;flex:1;padding:2px 2px 12px;scrollbar-width:thin;scrollbar-color:#4c426d transparent}.dn-nav-group{margin:5px 0 13px}.dn-nav-group-title{padding:8px 10px;color:#77758f;font-size:9px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase}
.dn-nav-item{display:flex;align-items:center;gap:7px;margin:2px 0}.dn-nav-link{min-width:0;flex:1;display:flex;align-items:center;gap:11px;padding:9px 10px;color:var(--dn-muted);background:transparent;border:1px solid transparent;border-radius:8px;text-align:left;cursor:pointer;font-size:12px}.dn-nav-link:hover,.dn-nav-link.active{color:white;background:#9670ff19;border-color:#9670ff30}.dn-nav-link.active{box-shadow:inset 2px 0 #a88aff}.dn-nav-icon{width:20px;text-align:center;color:#b79bff;font-size:16px;flex-shrink:0}.dn-nav-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dn-pin{width:27px;height:29px;border:0;border-radius:7px;background:transparent;color:#625d76;cursor:pointer;font-size:14px}.dn-pin:hover,.dn-pin.pinned{color:#e9c66c;background:#e9c66c12}.dn-nav-empty{padding:16px 10px;color:var(--dn-muted);font-size:12px;line-height:1.6}
.dn-sidebar-bottom{padding-top:12px;border-top:1px solid #ffffff10}.dn-logout{width:100%;padding:11px 12px;text-align:left;color:#ff9caa;border:1px solid transparent;border-radius:8px;background:transparent;cursor:pointer}.dn-logout:hover{background:#ff9caa0c;border-color:#ff9caa22}
.dn-main{min-width:0;flex:1;padding:25px clamp(20px,4vw,58px) 50px}.dn-topbar{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:38px;padding-bottom:17px;border-bottom:1px solid #ffffff0d}.dn-topbar-left{display:flex;align-items:center;gap:13px}.dn-topbar-title{color:var(--dn-muted);font-size:10px;font-weight:800;letter-spacing:1.6px}.dn-topbar-actions{display:flex;align-items:center;gap:13px}.dn-user{display:flex;align-items:center;gap:10px;max-width:260px}.dn-avatar{width:38px;height:38px;display:grid;place-items:center;flex-shrink:0;border-radius:12px;background:linear-gradient(135deg,#7953db,#4e7fe4);font-size:12px;font-weight:800}.dn-user-name{font-size:12px;font-weight:700}.dn-user-email{max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dn-muted);font-size:10px;margin-top:3px}.dn-menu-button,.dn-icon-button{width:37px;height:37px;border:1px solid #ffffff18;border-radius:9px;background:#1a1929;color:white;cursor:pointer}.dn-menu-button{display:none}
.dn-welcome{margin-bottom:28px}.dn-eyebrow{color:#bda5ff;font-size:9px;font-weight:800;letter-spacing:2px}.dn-welcome h1{margin:10px 0;font-size:clamp(29px,4vw,43px);letter-spacing:-1.5px}.dn-gradient{background:linear-gradient(100deg,#c3aaff,#759dff);background-clip:text;-webkit-background-clip:text;color:transparent}.dn-welcome p{max-width:720px;color:var(--dn-muted);line-height:1.7;font-size:13px}.dn-section-heading{display:flex;justify-content:space-between;align-items:end;gap:12px;margin:32px 0 15px}.dn-section-heading h2{font-size:16px}.dn-section-heading p{color:var(--dn-muted);font-size:11px}
.dn-feature-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px}.dn-feature{min-width:0;padding:19px;background:linear-gradient(145deg,#202035,#171724);border:1px solid #ffffff12;border-radius:13px;transition:transform .18s,border-color .18s;cursor:pointer}.dn-feature:hover{transform:translateY(-3px);border-color:#9670ff66}.dn-feature-icon{width:39px;height:39px;display:grid;place-items:center;border-radius:11px;margin-bottom:15px;background:#9670ff1c;color:#c2aaff;font-size:20px}.dn-feature h3{font-size:13px;margin-bottom:7px}.dn-feature p{color:var(--dn-muted);font-size:11px;line-height:1.6;min-height:35px}.dn-feature-arrow{display:block;margin-top:13px;color:#bda5ff;font-size:10px}
.dn-shortcut-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.dn-shortcut{display:flex;align-items:center;gap:10px;padding:13px;border:1px solid #ffffff12;border-radius:10px;background:#171725;color:#e8e3fa;text-align:left;cursor:pointer}.dn-shortcut:hover{border-color:#9670ff55;background:#201c31}.dn-shortcut-icon{color:#c2aaff;font-size:17px}.dn-shortcut span:last-child{font-size:11px;font-weight:650}
.dn-recent-list{display:flex;flex-wrap:wrap;gap:9px}.dn-recent{display:flex;align-items:center;gap:8px;padding:9px 12px;border:1px solid #ffffff14;border-radius:9px;background:#171725;color:#c9c4dd;font-size:11px;cursor:pointer}.dn-recent:hover{border-color:#9670ff55;color:white}.dn-empty{padding:20px;background:#191927;border:1px dashed #ffffff1c;border-radius:11px;color:var(--dn-muted);font-size:12px;line-height:1.7}.dn-bottom-panel{margin-top:30px;padding:20px;background:linear-gradient(110deg,#24203b,#19243b);border:1px solid #9670ff33;border-radius:13px}.dn-bottom-panel h3{margin:8px 0;font-size:14px}.dn-bottom-panel p{color:var(--dn-muted);font-size:11px;line-height:1.7}
.dn-module-error{padding:20px;border:1px solid #ff9caa44;border-radius:10px;background:#ff9caa0c;color:#ffb5c0;font-size:12px;line-height:1.7}.dn-module-loading{padding:20px;border:1px solid #ffffff12;border-radius:10px;background:#191927;color:var(--dn-muted);font-size:12px}.dn-page-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.dn-page-action{padding:8px 11px;border:1px solid #ffffff1c;border-radius:8px;background:#1b1b2b;color:#d8d1ed;font-size:10px;cursor:pointer}.dn-page-action:hover{border-color:#9670ff66}
.dn-mobile-overlay{display:none}
@media(max-width:1050px){.dn-sidebar{width:250px}.dn-feature-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:780px){.dn-sidebar{position:fixed;top:0;bottom:0;left:0;width:min(300px,86vw);transform:translateX(-105%);transition:transform .22s ease;box-shadow:20px 0 60px #0008}.dn-sidebar.open{transform:translateX(0)}.dn-mobile-overlay.open{display:block;position:fixed;inset:0;z-index:15;background:#05050bd9}.dn-menu-button{display:inline-grid;place-items:center}.dn-main{padding:20px 5% 40px}.dn-topbar{margin-bottom:28px}.dn-shortcut-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:520px){.dn-feature-grid,.dn-shortcut-grid{grid-template-columns:1fr}.dn-feature{padding:16px}.dn-user-email{max-width:125px}.dn-topbar-title{font-size:9px}.dn-section-heading{align-items:start;flex-direction:column}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;"
  })[char]);
}
function getDisplayName(user) {
  return user?.displayName || user?.email?.split("@")[0] || "Aventureiro";
}
function getInitials(name) {
  return String(name || "DG").trim().split(/\s+/).slice(0,2).map(part=>part[0]||"").join("").toUpperCase() || "DG";
}
function injectStyles() {
  if (document.getElementById("dn-dashboard-styles")) return;
  const style=document.createElement("style");
  style.id="dn-dashboard-styles";
  style.textContent=CSS;
  document.head.appendChild(style);
}
function storageKey(userId, type) {
  return STORAGE_PREFIX + encodeURIComponent(userId) + ":" + type;
}
function readList(key) {
  try {
    const value=JSON.parse(globalThis.localStorage?.getItem(key) || "[]");
    return Array.isArray(value) ? value.filter(item=>typeof item==="string") : [];
  } catch { return []; }
}
function writeList(key, values) {
  try { globalThis.localStorage?.setItem(key,JSON.stringify(values)); } catch (error) {
    console.warn("DieGhost Nexus: não foi possível salvar preferências do dashboard.",error);
  }
}
function groupNavigation(items) {
  const groups=new Map();
  for(const item of items) {
    if(!groups.has(item.group)) groups.set(item.group,[]);
    groups.get(item.group).push(item);
  }
  return [...groups.entries()];
}
function renderNavItem(item, activePage, favorites) {
  const active=activePage===item.id;
  const pinned=favorites.includes(item.id);
  return `<div class="dn-nav-item">
    <button type="button" class="dn-nav-link ${active?"active":""}" data-page="${item.id}" aria-current="${active?"page":"false"}" title="${escapeHTML(item.description)}">
      <span class="dn-nav-icon">${escapeHTML(item.icon)}</span><span class="dn-nav-label">${escapeHTML(item.label)}</span>
    </button>
    <button type="button" class="dn-pin ${pinned?"pinned":""}" data-pin="${item.id}" aria-label="${pinned?"Remover dos favoritos":"Adicionar aos favoritos"}" title="${pinned?"Remover favorito":"Favoritar"}">${pinned?"★":"☆"}</button>
  </div>`;
}
function renderNavigation(activePage, favorites, query) {
  const normalized=query.trim().toLocaleLowerCase("pt-BR");
  const filtered=NAVIGATION.filter(item=>!normalized ||
    `${item.label} ${item.description} ${item.group}`.toLocaleLowerCase("pt-BR").includes(normalized));
  if(!filtered.length) return '<div class="dn-nav-empty">Nenhum módulo encontrado. Tente outro termo.</div>';
  const groups=groupNavigation(filtered);
  return groups.map(([group,items])=>`<section class="dn-nav-group">
    <div class="dn-nav-group-title">${escapeHTML(group)}</div>
    ${items.map(item=>renderNavItem(item,activePage,favorites)).join("")}
  </section>`).join("");
}
function renderFeatures() {
  return FEATURES.map(feature=>`<article class="dn-feature" data-feature="${feature.id}" role="button" tabindex="0">
    <div class="dn-feature-icon">${escapeHTML(feature.icon)}</div>
    <h3>${escapeHTML(feature.title)}</h3><p>${escapeHTML(feature.description)}</p>
    <span class="dn-feature-arrow">Abrir módulo →</span>
  </article>`).join("");
}
function renderOverview(user, recentIds, favorites) {
  const recent=NAVIGATION.filter(item=>recentIds.includes(item.id));
  const favoriteItems=NAVIGATION.filter(item=>favorites.includes(item.id));
  return `<section class="dn-welcome">
    <span class="dn-eyebrow">DIEGHOST NEXUS / CENTRAL DE CRIAÇÃO</span>
    <h1>Olá, <span class="dn-gradient">${escapeHTML(getDisplayName(user))}</span>.</h1>
    <p>Seu espaço para construir mundos, desenvolver sistemas e conduzir aventuras. Escolha uma ferramenta e continue criando.</p>
  </section>
  <div class="dn-section-heading"><h2>Comece a criar</h2><p>${NAVIGATION.length-1} ferramentas disponíveis</p></div>
  <div class="dn-feature-grid">${renderFeatures()}</div>
  <div class="dn-section-heading"><h2>Acesso rápido</h2><p>Seus módulos favoritos</p></div>
  ${favoriteItems.length?`<div class="dn-shortcut-grid">${favoriteItems.slice(0,6).map(item=>`<button class="dn-shortcut" data-feature="${item.id}"><span class="dn-shortcut-icon">${escapeHTML(item.icon)}</span><span>${escapeHTML(item.label)}</span></button>`).join("")}</div>`:'<div class="dn-empty">Marque módulos com a estrela no menu para criar seus próprios atalhos.</div>'}
  <div class="dn-section-heading"><h2>Continue de onde parou</h2><p>Salvo neste navegador</p></div>
  ${recent.length?`<div class="dn-recent-list">${recent.map(item=>`<button class="dn-recent" data-feature="${item.id}"><span>${escapeHTML(item.icon)}</span>${escapeHTML(item.label)}</button>`).join("")}</div>`:'<div class="dn-empty">Os módulos que você abrir aparecerão aqui para facilitar o acesso.</div>'}
  <section class="dn-bottom-panel"><span class="dn-eyebrow">UM SISTEMA, MUITOS UNIVERSOS</span><h3>Construa a plataforma do seu jeito.</h3><p>Combine regras, fichas, dados, mapas, campanhas e ferramentas narrativas para criar experiências diferentes em cada mesa.</p></section>`;
}
function renderSection(page,user,recentIds,favorites) {
  if(page==="overview") return renderOverview(user,recentIds,favorites);
  const selected=NAVIGATION.find(item=>item.id===page);
  if(!selected) return '<div class="dn-empty">Página não encontrada.</div>';
  return `<section class="dn-welcome">
    <span class="dn-eyebrow">DIEGHOST NEXUS / ${escapeHTML(selected.group.toUpperCase())}</span>
    <h1>${escapeHTML(selected.label)}</h1><p>${escapeHTML(selected.description)}</p>
    <div class="dn-page-actions"><button class="dn-page-action" data-action="home">← Voltar à visão geral</button><button class="dn-page-action" data-action="favorite">${favorites.includes(page)?"★ Remover favorito":"☆ Adicionar favorito"}</button></div>
  </section><div id="dnModuleMount"></div>`;
}

export function mountDashboard({container,user,onLogout}={}) {
  if(!(container instanceof HTMLElement)) throw new Error("Dashboard: container inválido.");
  if(!user?.uid) throw new Error("Dashboard: usuário não autenticado.");
  injectStyles();

  let activePage="overview";
  let activeModule=null;
  let automationRuntime=null;
  let destroyed=false;
  let renderVersion=0;
  let searchQuery="";
  let favorites=readList(storageKey(user.uid,"favorites")).filter(id=>NAVIGATION.some(item=>item.id===id));
  let recentIds=readList(storageKey(user.uid,"recent")).filter(id=>NAVIGATION.some(item=>item.id===id)&&item!=="overview");
  const directModules={campaigns:mountCampaigns,characters:mountCharacters};

  try {
    automationRuntime=mountAutomationRuntime({user});
  } catch(error) {
    console.error(`${MODULE_NAME}: não foi possível iniciar as automações.`,error);
  }

  function destroyActiveModule() {
    try { activeModule?.destroy?.(); }
    catch(error) { console.error(`${MODULE_NAME}: erro ao desmontar módulo`,error); }
    activeModule=null;
  }
  function rememberPage(page) {
    if(page==="overview") return;
    recentIds=[page,...recentIds.filter(id=>id!==page)].slice(0,RECENTS_LIMIT);
    writeList(storageKey(user.uid,"recent"),recentIds);
  }
  function showError(target,error) {
    console.error(`${MODULE_NAME}: erro ao carregar ${activePage}`,error);
    target.innerHTML=`<div class="dn-module-error"><strong>Não foi possível abrir este módulo.</strong><p>${escapeHTML(error?.message||"Erro desconhecido")}</p><small>Você pode voltar à visão geral e tentar novamente.</small></div>`;
  }
  async function openModule(version) {
    if(destroyed||version!==renderVersion||activePage==="overview") return;
    const target=container.querySelector("#dnModuleMount");
    if(!target) return;
    target.innerHTML='<div class="dn-module-loading">Preparando ferramenta...</div>';
    try {
      let instance;
      if(directModules[activePage]) {
        instance=directModules[activePage]({container:target,user});
      } else {
        const config=MODULES[activePage];
        if(!config) throw new Error("Este módulo ainda não possui integração.");
        const loaded=await import(config.path);
        if(destroyed||version!==renderVersion) return;
        const mountFunction=loaded[config.exportName];
        if(typeof mountFunction!=="function") throw new Error(`A função ${config.exportName} não foi encontrada.`);
        instance=mountFunction({container:target,...config.options(user)});
      }
      if(destroyed||version!==renderVersion) { instance?.destroy?.(); return; }
      activeModule=instance||null;
    } catch(error) { if(!destroyed&&version===renderVersion) showError(target,error); }
  }
  function navigate(page) {
    if(!NAVIGATION.some(item=>item.id===page)||destroyed) return;
    activePage=page;
    rememberPage(page);
    render();
    container.querySelector("#dnSidebar")?.classList.remove("open");
    container.querySelector("#dnMobileOverlay")?.classList.remove("open");
  }
  function toggleFavorite(page) {
    if(!NAVIGATION.some(item=>item.id===page)||page==="overview") return;
    favorites=favorites.includes(page)?favorites.filter(id=>id!==page):[page,...favorites];
    writeList(storageKey(user.uid,"favorites"),favorites);
    render();
  }
  function render() {
    if(destroyed) return;
    const version=++renderVersion;
    destroyActiveModule();
    const selected=NAVIGATION.find(item=>item.id===activePage);
    container.innerHTML=`<div class="dn-dashboard"><div class="dn-layout">
      <div class="dn-mobile-overlay" id="dnMobileOverlay"></div>
      <aside class="dn-sidebar" id="dnSidebar">
        <div class="dn-brand">DIEGHOST <span>NEXUS</span></div>
        <div class="dn-sidebar-caption">SEU CENTRO DE CONTROLE</div>
        <div class="dn-search-wrap"><span>⌕</span><input class="dn-nav-search" id="dnNavSearch" type="search" placeholder="Buscar ferramenta..." aria-label="Buscar ferramenta" value="${escapeHTML(searchQuery)}"></div>
        <nav class="dn-nav" id="dnNavigation" aria-label="Navegação principal">${renderNavigation(activePage,favorites,searchQuery)}</nav>
        <div class="dn-sidebar-bottom"><button type="button" class="dn-logout" data-action="logout">↪ Sair da conta</button></div>
      </aside>
      <main class="dn-main">
        <header class="dn-topbar"><div class="dn-topbar-left"><button class="dn-menu-button" data-action="menu" aria-label="Abrir menu">☰</button><span class="dn-topbar-title">${activePage==="overview"?"PAINEL DO AVENTUREIRO":escapeHTML(selected?.group.toUpperCase()||"DIEGHOST NEXUS")}</span></div>
          <div class="dn-topbar-actions"><button class="dn-icon-button" data-action="home" title="Visão geral" aria-label="Visão geral">⌂</button><div class="dn-user"><div class="dn-avatar">${escapeHTML(getInitials(getDisplayName(user)))}</div><div><div class="dn-user-name">${escapeHTML(getDisplayName(user))}</div><div class="dn-user-email">${escapeHTML(user.email||"Conta conectada")}</div></div></div></div>
        </header>
        <div id="dnPageContent">${renderSection(activePage,user,recentIds,favorites)}</div>
      </main>
    </div></div>`;
    bindEvents();
    openModule(version);
  }
  function bindEvents() {
    container.querySelectorAll("[data-page]").forEach(button=>button.addEventListener("click",()=>navigate(button.dataset.page)));
    container.querySelectorAll("[data-pin]").forEach(button=>button.addEventListener("click",()=>toggleFavorite(button.dataset.pin)));
    container.querySelectorAll("[data-feature]").forEach(card=>{
      const open=()=>navigate(card.dataset.feature);
      card.addEventListener("click",open);
      card.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();open();}});
    });
    container.querySelectorAll('[data-action="home"]').forEach(button=>button.addEventListener("click",()=>navigate("overview")));
    container.querySelector('[data-action="favorite"]')?.addEventListener("click",()=>toggleFavorite(activePage));
    container.querySelector('[data-action="menu"]')?.addEventListener("click",()=>{
      container.querySelector("#dnSidebar")?.classList.toggle("open");
      container.querySelector("#dnMobileOverlay")?.classList.toggle("open");
    });
    container.querySelector("#dnMobileOverlay")?.addEventListener("click",()=>{
      container.querySelector("#dnSidebar")?.classList.remove("open");
      container.querySelector("#dnMobileOverlay")?.classList.remove("open");
    });
    container.querySelector('[data-action="logout"]')?.addEventListener("click",handleLogout);
    container.querySelector("#dnNavSearch")?.addEventListener("input",event=>{
      searchQuery=event.target.value;
      const nav=container.querySelector("#dnNavigation");
      if(nav) nav.innerHTML=renderNavigation(activePage,favorites,searchQuery);
      bindNavigationEvents();
    });
  }
  function bindNavigationEvents() {
    container.querySelectorAll("[data-page]").forEach(button=>button.onclick=()=>navigate(button.dataset.page));
    container.querySelectorAll("[data-pin]").forEach(button=>button.onclick=()=>toggleFavorite(button.dataset.pin));
  }
  async function handleLogout() {
    const button=container.querySelector('[data-action="logout"]');
    if(button){button.disabled=true;button.textContent="Saindo...";}
    try { await (typeof onLogout==="function"?onLogout():logoutUser()); }
    catch(error) {
      console.error(`${MODULE_NAME}: logout failed`,error);
      if(button){button.disabled=false;button.textContent="↪ Sair da conta";}
      window.alert("Não foi possível sair da conta. Tente novamente.");
    }
  }

  render();
  return {
    navigate,
    getActivePage(){return activePage;},
    getFavorites(){return [...favorites];},
    getRecentPages(){return [...recentIds];},
    destroy(){if(destroyed)return;destroyed=true;renderVersion++;destroyActiveModule();automationRuntime?.destroy?.();automationRuntime=null;container.replaceChildren();}
  };
}
