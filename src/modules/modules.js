import { addDoc, collection, deleteDoc, doc, getDocs, query, serverTimestamp, updateDoc, where } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db, firebaseConfigReady } from "../firebase/config.js";
import {
  ensureOwnerMembership,
  listCampaignsForUser
} from "../campaigns/campaign-firestore.js";
import {
  buildModuleWriteMetadata,
  canEditModuleRecord,
  getModuleVisibilityValues,
  isModuleRecordInScope,
  normalizeModuleRecordData
} from "./module-scope-engine.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const STYLE = `
.dn-workspace{color:#f5f3ff}.dn-workspace *{box-sizing:border-box}.dn-w-head{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:20px}.dn-w-head h2{font-size:21px;margin:0 0 6px}.dn-w-muted{color:#a5a2bb;font-size:12px;line-height:1.6}.dn-w-btn{border:1px solid #ffffff20;border-radius:8px;padding:10px 14px;background:#29243e;color:#fff;cursor:pointer}.dn-w-primary{background:linear-gradient(110deg,#8059db,#507fe4);border:0;font-weight:700}.dn-w-danger{color:#ff9caa}.dn-w-form{padding:20px;border:1px solid #9670ff44;border-radius:12px;background:#1b1b2b;margin-bottom:18px}.dn-w-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.dn-w-field{display:flex;flex-direction:column;gap:6px}.dn-w-field.full{grid-column:1/-1}.dn-w-field label{font-size:11px;color:#c9c4dd;font-weight:700}.dn-w-field input,.dn-w-field textarea,.dn-w-field select{width:100%;padding:11px;border-radius:8px;border:1px solid #ffffff20;background:#11111d;color:white;font:inherit;font-size:12px}.dn-w-field textarea{min-height:84px;resize:vertical}.dn-w-search{margin:0 0 14px}.dn-w-search input{width:100%;padding:11px 13px;border:1px solid #ffffff20;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px;outline:none}.dn-w-search input:focus{border-color:#9670ff88}.dn-w-btn:disabled{opacity:.45;cursor:not-allowed}.dn-w-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}.dn-w-card{padding:18px;border:1px solid #ffffff16;border-radius:12px;background:linear-gradient(145deg,#222238,#191927);min-width:0}.dn-w-card h3{font-size:15px;margin:0 0 8px;overflow-wrap:anywhere}.dn-w-card p{font-size:12px;color:#a5a2bb;line-height:1.6;overflow-wrap:anywhere}.dn-w-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.dn-w-empty{padding:25px;border:1px dashed #ffffff25;border-radius:12px;color:#a5a2bb;text-align:center;font-size:13px;line-height:1.7}.dn-w-msg{font-size:12px;margin:12px 0;color:#8ee4b0}.dn-w-msg.error{color:#ff9caa}@media(max-width:650px){.dn-w-list,.dn-w-grid{grid-template-columns:1fr}.dn-w-field.full{grid-column:auto}}
`;
function styles(){if(document.getElementById("dn-workspace-style"))return;const s=document.createElement("style");s.id="dn-workspace-style";s.textContent=STYLE;document.head.append(s)}
const SCHEMAS = {
 systems:{title:"Sistemas de RPG",collection:"systems",description:"Crie sistemas próprios, híbridos ou adapte regras existentes.",fields:[["name","Nome do sistema","text",true],["genre","Gênero","text"],["version","Versão","text"],["description","Descrição e proposta","textarea"]]},
 sheets:{title:"Fichas personalizadas",collection:"sheets",description:"Defina modelos de ficha reutilizáveis para suas campanhas.",fields:[["name","Nome do modelo","text",true],["system","Sistema associado","text"],["attributes","Atributos e campos (um por linha)","textarea"],["description","Descrição","textarea"]]},
 attributes:{title:"Atributos",collection:"customAttributes",description:"Cadastre atributos, escalas e descrições para seus sistemas.",fields:[["name","Nome do atributo","text",true],["category","Categoria","text"],["defaultValue","Valor inicial","number"],["description","Descrição","textarea"]]},
 skills:{title:"Perícias e habilidades",collection:"customSkills",description:"Organize perícias, competências e especializações.",fields:[["name","Nome","text",true],["category","Categoria","text"],["governingAttribute","Atributo relacionado","text"],["description","Descrição","textarea"]]},
 abilities:{title:"Poderes e habilidades especiais",collection:"abilities",description:"Crie poderes, técnicas, magias e talentos.",fields:[["name","Nome do poder","text",true],["type","Tipo","text"],["cost","Custo ou recurso","text"],["description","Efeito e regras","textarea"]]},
 inventory:{title:"Inventário",collection:"inventories",description:"Registre itens e recursos dos personagens.",fields:[["name","Nome do item","text",true],["quantity","Quantidade","number"],["category","Categoria","text"],["description","Detalhes","textarea"]]},
 equipment:{title:"Equipamentos",collection:"equipment",description:"Gerencie armas, armaduras, acessórios e equipamentos.",fields:[["name","Nome do equipamento","text",true],["type","Tipo","text"],["weight","Peso","text"],["description","Propriedades","textarea"]]},
 items:{title:"Itens",collection:"items",description:"Crie itens comuns, raros, mágicos ou tecnológicos.",fields:[["name","Nome do item","text",true],["rarity","Raridade","text"],["type","Tipo","text"],["description","Descrição e efeitos","textarea"]]},
 missions:{title:"Missões e objetivos",collection:"missions",description:"Planeje objetivos, recompensas, capítulos e ganchos.",fields:[["name","Nome da missão","text",true],["status","Estado","text"],["reward","Recompensa","text"],["description","Objetivos e detalhes","textarea"]]},
 sessions:{title:"Sessões de campanha",collection:"campaignSessions",description:"Planeje sessões, datas, status, participantes e resumos.",fields:[["name","Nome da sessão","text",true],["status","Estado","text"],["scheduledAt","Data e horário","text"],["participants","Participantes (JSON ou texto)","textarea"],["description","Resumo e preparação","textarea"]]},
 journal:{title:"Diário e segredos",collection:"journalEntries",description:"Registre lore, pistas, capítulos, recaps e segredos da campanha.",fields:[["name","Título da anotação","text",true],["type","Tipo de conteúdo","text"],["visibility","Visibilidade","text"],["tags","Etiquetas","text"],["content","Conteúdo","textarea"]]},
 calendar:{title:"Calendário do mundo",collection:"campaignCalendars",description:"Configure meses, estações, dias e relógio do cenário.",fields:[["name","Nome do calendário","text",true],["yearName","Nome do ano","text"],["epochName","Era","text"],["months","Meses e duração (JSON ou texto)","textarea"],["description","Dias da semana e regras de tempo","textarea"]]},
 randomTables:{title:"Tabelas aleatórias",collection:"randomTables",description:"Crie tabelas ponderadas para encontros, loot, rumores e eventos.",fields:[["name","Nome da tabela","text",true],["category","Categoria","text"],["drawMode","Sorteio com/sem reposição","text"],["entries","Resultados e pesos (JSON ou texto)","textarea"],["description","Descrição e uso","textarea"]]},
 encounters:{title:"Encontros e iniciativa",collection:"encounters",description:"Prepare equipes, adversários, ambiente, iniciativa e recompensas.",fields:[["name","Nome do encontro","text",true],["status","Estado","text"],["environment","Ambiente","text"],["combatants","Combatentes (JSON ou texto)","textarea"],["description","Estratégia e recompensas","textarea"]]},
 npcs:{title:"Personagens não jogáveis",collection:"npcs",description:"Cadastre NPCs, aliados, rivais e contatos.",fields:[["name","Nome","text",true],["role","Papel ou função","text"],["location","Localização","text"],["description","Personalidade e histórico","textarea"]]},
 creatures:{title:"Criaturas",collection:"creatures",description:"Crie criaturas e adversários para qualquer cenário.",fields:[["name","Nome","text",true],["type","Espécie ou tipo","text"],["threat","Ameaça ou nível","text"],["description","Características e habilidades","textarea"]]},
 bestiary:{title:"Bestiário",collection:"bestiary",description:"Organize suas criaturas em um catálogo de campanha.",fields:[["name","Nome da entrada","text",true],["habitat","Habitat","text"],["behavior","Comportamento","text"],["description","Descrição","textarea"]]},
 exploration:{title:"Exploração",collection:"explorationEntries",description:"Registre regiões, descobertas, viagens e recursos.",fields:[["name","Região ou descoberta","text",true],["type","Tipo","text"],["difficulty","Perigo ou dificuldade","text"],["description","Detalhes","textarea"]]},
 journeys:{title:"Viagens e jornadas",collection:"journeys",description:"Acompanhe rotas, distância, suprimentos, participantes e acontecimentos.",fields:[["name","Nome da jornada","text",true],["origin","Origem","text"],["destination","Destino","text"],["status","Estado","text"],["distance","Distância","number"],["description","Suprimentos e acontecimentos","textarea"]]},
 events:{title:"Eventos",collection:"worldEvents",description:"Planeje acontecimentos, encontros e eventos dinâmicos.",fields:[["name","Nome do evento","text",true],["date","Data ou marco","text"],["type","Tipo","text"],["description","Descrição e consequências","textarea"]]},
 environment:{title:"Ambientes e clima",collection:"environments",description:"Configure terreno, clima, visibilidade, iluminação e perigos.",fields:[["name","Nome do ambiente","text",true],["biome","Bioma","text"],["terrain","Tipo de terreno","text"],["weather","Clima","text"],["lighting","Iluminação","text"],["hazards","Perigos ambientais","textarea"],["description","Notas e efeitos","textarea"]]},
 world:{title:"Mundo e cenários",collection:"worlds",description:"Construa cenários, regiões, facções e lore.",fields:[["name","Nome do cenário","text",true],["genre","Gênero","text"],["era","Era ou período","text"],["description","História e detalhes","textarea"]]},
 factions:{title:"Facções e reputação",collection:"factions",description:"Gerencie organizações, membros, influência e relações diplomáticas.",fields:[["name","Nome da facção","text",true],["category","Tipo de organização","text"],["influence","Influência","number"],["alignment","Ideologia ou alinhamento","text"],["members","Membros e cargos (JSON ou texto)","textarea"],["description","História e objetivos","textarea"]]},
 relationships:{title:"Relações entre personagens",collection:"characterRelationships",description:"Registre confiança, afeição, medo, respeito e vínculos entre personagens e NPCs.",fields:[["name","Nome do vínculo","text",true],["fromId","Personagem de origem","text"],["toId","Personagem de destino","text"],["type","Tipo de relação","text"],["values","Valores sociais (JSON ou texto)","textarea"],["description","Histórico e observações","textarea"]]},
 timeline:{title:"Linha do tempo",collection:"timelineEntries",description:"Mantenha os acontecimentos importantes em ordem.",fields:[["name","Acontecimento","text",true],["when","Quando ocorreu","text"],["importance","Importância","text"],["description","Detalhes","textarea"]]},
 economy:{title:"Economia",collection:"economyEntries",description:"Registre recursos, valores e regras econômicas.",fields:[["name","Recurso ou regra","text",true],["currency","Moeda","text"],["value","Valor","text"],["description","Detalhes","textarea"]]},
 crafting:{title:"Criação e fabricação",collection:"craftingRecipes",description:"Cadastre receitas, materiais e resultados.",fields:[["name","Receita","text",true],["materials","Materiais necessários","textarea"],["result","Resultado","text"],["description","Processo e regras","textarea"]]},
 shops:{title:"Lojas e comerciantes",collection:"shops",description:"Crie lojas, vendedores, estoque e serviços.",fields:[["name","Nome da loja","text",true],["merchant","Comerciante","text"],["location","Localização","text"],["description","Estoque e serviços","textarea"]]},
 currencies:{title:"Moedas",collection:"currencies",description:"Configure moedas e unidades econômicas da campanha.",fields:[["name","Nome da moeda","text",true],["symbol","Símbolo","text"],["exchange","Conversão","text"],["description","Descrição","textarea"]]},
 templates:{title:"Modelos",collection:"templates",description:"Salve estruturas reutilizáveis para suas campanhas.",fields:[["name","Nome do modelo","text",true],["category","Categoria","text"],["content","Conteúdo do modelo","textarea"],["description","Descrição","textarea"]]},
 library:{title:"Biblioteca",collection:"libraryEntries",description:"Guarde referências, regras, handouts e conteúdos próprios.",fields:[["name","Nome do conteúdo","text",true],["category","Categoria","text"],["link","Link externo (opcional)","url"],["description","Notas e conteúdo","textarea"]]},
 scenes:{title:"Cenas",collection:"scenes",description:"Organize cenas, ambientes e momentos da sessão.",fields:[["name","Nome da cena","text",true],["location","Local","text"],["mood","Clima ou atmosfera","text"],["description","Descrição da cena","textarea"]]},
 layers:{title:"Camadas do mapa",collection:"mapLayers",description:"Cadastre camadas e anotações associadas aos mapas.",fields:[["name","Nome da camada","text",true],["mapName","Mapa associado","text"],["visibility","Visibilidade","text"],["description","Conteúdo e observações","textarea"]]},
 fog:{title:"Névoa de guerra",collection:"fogZones",description:"Planeje zonas ocultas e áreas reveladas do mapa.",fields:[["name","Nome da área","text",true],["mapName","Mapa associado","text"],["state","Estado (oculta/revelada)","text"],["description","Notas","textarea"]]},
 messages:{title:"Mensagens",collection:"campaignMessages",description:"Registre comunicados e anotações da campanha.",fields:[["name","Assunto","text",true],["recipient","Destinatário","text"],["category","Categoria","text"],["description","Mensagem","textarea"]]},

 notifications:{title:"Notificações",collection:"notifications",description:"Organize lembretes e avisos da campanha.",fields:[["name","Título","text",true],["date","Data ou prazo","text"],["priority","Prioridade","text"],["description","Detalhes","textarea"]]},
 trading:{title:"Trocas e comércio",collection:"tradeOffers",description:"Registre propostas de troca e negociações entre personagens.",fields:[["name","Oferta ou negociação","text",true],["offered","O que está sendo oferecido","textarea"],["requested","O que está sendo solicitado","textarea"],["description","Condições e estado","textarea"]]},
 auctions:{title:"Leilões",collection:"auctions",description:"Organize leilões, lances e itens disputados.",fields:[["name","Item em leilão","text",true],["startingBid","Lance inicial","text"],["currentBid","Lance atual","text"],["description","Regras, prazo e participante líder","textarea"]]},
 reports:{title:"Relatórios",collection:"campaignReports",description:"Registre resumos de sessão, decisões e acontecimentos.",fields:[["name","Título do relatório","text",true],["session","Sessão ou capítulo","text"],["date","Data","text"],["description","Resumo e observações","textarea"]]},
 documents:{title:"Documentos",collection:"documents",description:"Organize documentos, handouts e referências textuais.",fields:[["name","Nome do documento","text",true],["category","Categoria","text"],["content","Conteúdo","textarea"],["description","Notas","textarea"]]},
 media:{title:"Mídia e referências",collection:"mediaReferences",description:"Catalogue links de imagens, mapas, áudio e referências visuais.",fields:[["name","Nome da mídia","text",true],["type","Tipo de mídia","text"],["url","URL da mídia","url"],["description","Descrição e créditos","textarea"]]},
 themes:{title:"Temas visuais",collection:"visualThemes",description:"Salve paletas e referências de identidade visual para campanhas.",fields:[["name","Nome do tema","text",true],["primaryColor","Cor principal (hex)","text"],["accentColor","Cor de destaque (hex)","text"],["description","Notas visuais","textarea"]]},
 customization:{title:"Personalização",collection:"customizationPresets",description:"Guarde configurações e preferências de apresentação.",fields:[["name","Nome da configuração","text",true],["category","Área","text"],["settings","Configurações (JSON ou texto)","textarea"],["description","Descrição","textarea"]]},
 backups:{title:"Registros de backup",collection:"backupRecords",description:"Mantenha um inventário de cópias e pontos de restauração registrados.",fields:[["name","Nome do backup","text",true],["scope","O que foi copiado","text"],["location","Local de armazenamento","text"],["description","Observações e data","textarea"]]}
};
export function mountCollectionModule({ container, user, moduleKey } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Módulo: container ou usuário inválido.");
  }
  const cfg = SCHEMAS[moduleKey];
  if (!cfg) throw new Error("Configuração do módulo não encontrada.");

  styles();

  let rows = [];
  let campaigns = [];
  let selectedCampaignId = "";
  let editingId = null;
  let destroyed = false;
  let busy = false;
  let loadError = "";
  let searchTerm = "";
  let currentRequest = 0;

  const fields = cfg.fields;
  const $ = selector => container.querySelector(selector);
  const currentCampaign = () =>
    campaigns.find(campaign => campaign.id === selectedCampaignId) || null;
  const canCreate = () => {
    const campaign = currentCampaign();
    return !campaign || ["owner", "gm", "co_gm", "player"].includes(campaign.membershipRole);
  };
  const canEditRow = row => canEditModuleRecord(row, {
    userId: user.uid,
    campaign: currentCampaign()
  });
  const inScope = row => isModuleRecordInScope(row, {
    userId: user.uid,
    campaign: currentCampaign()
  });

  function fieldInput(field, row = {}) {
    const [key, label, type = "text", required = false] = field;
    const value = row[key] ?? "";
    const id = `dnw-${key}`;
    return `
      <div class="dn-w-field ${type === "textarea" ? "full" : ""}">
        <label for="${esc(id)}">${esc(label)}${required ? " *" : ""}</label>
        ${type === "textarea"
          ? `<textarea id="${esc(id)}" name="${esc(key)}" ${required ? "required" : ""} maxlength="5000">${esc(value)}</textarea>`
          : `<input id="${esc(id)}" name="${esc(key)}" type="${esc(type)}" value="${esc(value)}" ${required ? "required" : ""} maxlength="500" ${type === "number" ? 'step="any"' : ""}>`}
      </div>
    `;
  }

  function filteredRows() {
    const term = searchTerm.trim().toLocaleLowerCase("pt-BR");
    const scoped = rows.filter(inScope);
    if (!term) return scoped;
    return scoped.filter(row =>
      fields.some(([key]) =>
        String(row[key] ?? "").toLocaleLowerCase("pt-BR").includes(term)
      )
    );
  }

  function renderCards() {
    const list = $("#dnw-list");
    if (!list) return;
    const visible = filteredRows();
    list.innerHTML = busy
      ? '<div class="dn-w-empty">Carregando registros...</div>'
      : visible.length
        ? visible.map(row => {
            const editable = canEditRow(row);
            const metadata = fields
              .filter(([key]) => key !== "name" && key !== "description" &&
                String(row[key] ?? "").trim())
              .slice(0, 2)
              .map(([key, label]) => `${label}: ${String(row[key]).slice(0, 90)}`)
              .join(" · ");
            return `
              <article class="dn-w-card">
                <h3>${esc(row.name || "Sem título")}</h3>
                <p>${esc(row.description || row.content || "Sem descrição.")}</p>
                <div class="dn-w-muted">${esc(metadata)}</div>
                <div class="dn-w-muted">${esc(row.createdBy === user.uid && row.campaignId ? "Criado por você" : "")}</div>
                <div class="dn-w-actions">
                  ${editable ? `
                    <button class="dn-w-btn" type="button" data-act="edit" data-id="${esc(row.id)}">Editar</button>
                    <button class="dn-w-btn" type="button" data-act="duplicate" data-id="${esc(row.id)}">Duplicar</button>
                    <button class="dn-w-btn dn-w-danger" type="button" data-act="delete" data-id="${esc(row.id)}">Excluir</button>
                  ` : '<span class="dn-w-muted">Somente leitura</span>'}
                </div>
              </article>
            `;
          }).join("")
        : rows.length
          ? '<div class="dn-w-empty">Nenhum registro corresponde à busca ou ao escopo escolhido.</div>'
          : '<div class="dn-w-empty">Nenhum registro ainda. Crie o primeiro para começar.</div>';
  }

  function render() {
    if (destroyed) return;
    const campaign = currentCampaign();
    container.innerHTML = `
      <section class="dn-workspace">
        <header class="dn-w-head">
          <div>
            <h2>${esc(cfg.title)}</h2>
            <p class="dn-w-muted">${esc(cfg.description)}</p>
            <p class="dn-w-muted" id="dnw-count">${filteredRows().length} registro(s)</p>
          </div>
          <div class="dn-w-actions">
            <button class="dn-w-btn" type="button" data-act="import" ${canCreate() ? "" : "disabled"}>↑ Importar JSON</button>
            <input id="dnw-import-file" type="file" accept="application/json,.json" hidden>
            <button class="dn-w-btn" type="button" data-act="export" ${filteredRows().length ? "" : "disabled"}>↓ Exportar JSON</button>
            <button class="dn-w-btn dn-w-primary" type="button" data-act="new" ${canCreate() ? "" : "disabled"}>＋ Novo registro</button>
          </div>
        </header>
        <div class="dn-w-form" style="margin-bottom:14px;padding:13px">
          <div class="dn-w-grid">
            <div class="dn-w-field">
              <label for="dnw-campaign">Escopo dos registros</label>
              <select id="dnw-campaign" ${firebaseConfigReady ? "" : "disabled"}>
                <option value="">Meus registros pessoais</option>
                ${campaigns.map(item => `
                  <option value="${esc(item.id)}" ${item.id === selectedCampaignId ? "selected" : ""}>
                    ${esc(item.name)} · ${esc(item.membershipRole)}
                  </option>
                `).join("")}
              </select>
            </div>
            <div class="dn-w-field">
              <label for="dnw-search">Buscar registros</label>
              <input id="dnw-search" type="search" aria-label="Buscar registros"
                placeholder="Buscar neste módulo..." value="${esc(searchTerm)}">
            </div>
          </div>
          <p class="dn-w-muted" style="margin:9px 0 0">
            ${campaign
              ? (["owner", "gm", "co_gm"].includes(campaign.membershipRole)
                ? "Dados compartilhados da campanha. Gestores podem editar todos os registros."
                : campaign.membershipRole === "player"
                  ? "Você pode criar registros e editar somente os que criou."
                  : "Você está em modo de leitura nesta campanha.")
              : "Este espaço contém apenas registros pessoais da sua conta."}
          </p>
        </div>
        <div id="dnw-form"></div>
        <div id="dnw-msg" class="dn-w-msg ${loadError ? "error" : ""}">${esc(loadError)}</div>
        <div class="dn-w-list" id="dnw-list"></div>
      </section>
    `;
    renderCards();
  }

  function setMessage(message, isError = false) {
    const element = $("#dnw-msg");
    if (!element) return;
    element.className = `dn-w-msg ${isError ? "error" : ""}`;
    element.textContent = message;
  }

  function showForm(row = null) {
    if (!canCreate() && !row) return;
    if (row && !canEditRow(row)) {
      setMessage("Você não tem permissão para editar este registro.", true);
      return;
    }
    editingId = row?.id || null;
    const area = $("#dnw-form");
    if (!area) return;
    area.innerHTML = `
      <form id="dnw-data-form" class="dn-w-form">
        <h3>${editingId ? "Editar" : "Novo"} registro</h3>
        <div class="dn-w-grid">${fields.map(field => fieldInput(field, row || {})).join("")}</div>
        <div class="dn-w-actions">
          <button class="dn-w-btn dn-w-primary" type="submit">Salvar</button>
          <button class="dn-w-btn" type="button" data-act="cancel-form">Cancelar</button>
        </div>
      </form>
    `;
    $("#dnw-data-form")?.elements?.[0]?.focus?.();
  }

  async function refresh() {
    if (destroyed || !firebaseConfigReady) {
      if (!firebaseConfigReady) loadError = "Configure o Firebase para carregar os registros. A estrutura do módulo está pronta.";
      render();
      return;
    }
    const request = ++currentRequest;
    busy = true;
    loadError = "";
    render();
    try {
      const campaign = currentCampaign();
      const base = collection(db, cfg.collection);
      const recordQuery = campaign
        ? query(
            base,
            where("campaignId", "==", campaign.id),
            where("visibility", "in", getModuleVisibilityValues(campaign.membershipRole))
          )
        : query(base, where("ownerId", "==", user.uid));

      const snapshot = await getDocs(recordQuery);
      if (destroyed || request !== currentRequest) return;
      rows = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
        .filter(inScope)
        .sort((a, b) =>
          (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
        );
    } catch (error) {
      console.error(cfg.title, error);
      if (destroyed || request !== currentRequest) return;
      loadError = error.code === "permission-denied"
        ? "Acesso negado pelo Firestore. Verifique o cargo e a visibilidade deste conteúdo."
        : error.message || "Não foi possível carregar os registros.";
    } finally {
      if (!destroyed && request === currentRequest) {
        busy = false;
        render();
      }
    }
  }

  async function saveForm(event) {
    const form = event.target;
    if (form?.id !== "dnw-data-form") return;
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const raw = Object.fromEntries(new FormData(form).entries());
      const data = normalizeModuleRecordData(raw, fields);
      const campaign = currentCampaign();

      if (editingId) {
        const existing = rows.find(row => row.id === editingId);
        if (!existing || !canEditRow(existing)) {
          throw new Error("Você não tem permissão para editar este registro.");
        }
        await updateDoc(doc(db, cfg.collection, editingId), {
          ...data,
          updatedAt: serverTimestamp()
        });
      } else {
        if (!canCreate()) throw new Error("Seu cargo não pode criar registros nesta campanha.");
        const metadata = buildModuleWriteMetadata({ user, campaign });
        await addDoc(collection(db, cfg.collection), {
          ...data,
          ...metadata,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }

      editingId = null;
      await refresh();
      setMessage("Registro salvo com sucesso.");
    } catch (error) {
      button.disabled = false;
      setMessage(error.message || "Não foi possível salvar o registro.", true);
    }
  }

  async function duplicate(id) {
    const row = rows.find(item => item.id === id);
    if (!row || !canEditRow(row) || !canCreate()) return;
    try {
      const data = Object.fromEntries(fields.map(([key]) => [key, row[key] ?? ""]));
      const metadata = buildModuleWriteMetadata({ user, campaign: currentCampaign() });
      await addDoc(collection(db, cfg.collection), {
        ...data,
        ...metadata,
        name: `${String(row.name || "Registro").slice(0, 450)} (cópia)`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      await refresh();
      setMessage("Registro duplicado.");
    } catch (error) {
      setMessage(error.message || "Não foi possível duplicar.", true);
    }
  }

  async function remove(id) {
    const row = rows.find(item => item.id === id);
    if (!row || !canEditRow(row)) return;
    if (!window.confirm("Excluir este registro? Esta ação não pode ser desfeita.")) return;
    try {
      await deleteDoc(doc(db, cfg.collection, id));
      await refresh();
      setMessage("Registro excluído.");
    } catch (error) {
      setMessage(error.message || "Não foi possível excluir.", true);
    }
  }

  function exportJSON() {
    try {
      const payload = {
        format: "dieghost-nexus-collection",
        version: 1,
        module: moduleKey,
        scope: selectedCampaignId || "personal",
        exportedAt: new Date().toISOString(),
        records: filteredRows().map(row =>
          Object.fromEntries(fields.map(([key]) => [key, row[key] ?? ""]))
        )
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `dieghost-${moduleKey}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMessage(`${payload.records.length} registro(s) exportado(s).`);
    } catch (error) {
      setMessage(error.message || "Falha ao exportar.", true);
    }
  }

  async function importJSON(file) {
    if (!canCreate()) {
      setMessage("Seu cargo não pode importar registros neste escopo.", true);
      return;
    }
    if (file.size > 2_000_000) {
      setMessage("O arquivo ultrapassa o limite de 2 MB.", true);
      return;
    }
    let payload;
    try {
      payload = JSON.parse(await file.text());
    } catch {
      setMessage("O arquivo não contém JSON válido.", true);
      return;
    }
    if (payload?.format !== "dieghost-nexus-collection" ||
        payload?.version !== 1 ||
        payload?.module !== moduleKey ||
        !Array.isArray(payload.records)) {
      setMessage("Este arquivo não pertence a este módulo ou possui formato incompatível.", true);
      return;
    }
    if (payload.records.length > 200) {
      setMessage("Importe no máximo 200 registros por arquivo.", true);
      return;
    }

    const metadata = buildModuleWriteMetadata({
      user,
      campaign: currentCampaign()
    });
    let imported = 0;
    try {
      for (const record of payload.records) {
        if (!record || typeof record !== "object" || Array.isArray(record)) continue;
        const data = normalizeModuleRecordData(record, fields);
        await addDoc(collection(db, cfg.collection), {
          ...data,
          ...metadata,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        imported++;
      }
      await refresh();
      setMessage(`${imported} registro(s) importado(s) com sucesso.`);
    } catch (error) {
      await refresh();
      setMessage(`Importação interrompida após ${imported} registro(s): ${error.message || "erro desconhecido"}`, true);
    }
  }

  async function initialize() {
    if (!firebaseConfigReady) {
      loadError = "O Firebase ainda não foi configurado. Os dados deste módulo serão carregados após a configuração.";
      render();
      return;
    }
    try {
      campaigns = await listCampaignsForUser(user.uid);
      for (const item of campaigns.filter(row => row.ownerId === user.uid)) {
        await ensureOwnerMembership(item.id, user.uid);
      }
      campaigns = await listCampaignsForUser(user.uid);
      if (destroyed) return;
      render();
      await refresh();
    } catch (error) {
      if (destroyed) return;
      loadError = error.message || "Não foi possível carregar campanhas.";
      render();
    }
  }

  function handleClick(event) {
    const button = event.target.closest("button[data-act]");
    if (!button || !container.contains(button)) return;
    const action = button.dataset.act;
    if (action === "new") showForm();
    else if (action === "edit") showForm(rows.find(row => row.id === button.dataset.id));
    else if (action === "duplicate") duplicate(button.dataset.id);
    else if (action === "delete") remove(button.dataset.id);
    else if (action === "export") exportJSON();
    else if (action === "import") $("#dnw-import-file")?.click();
    else if (action === "cancel-form") {
      editingId = null;
      const formArea = $("#dnw-form");
      if (formArea) formArea.innerHTML = "";
    }
  }

  function handleInput(event) {
    if (event.target?.id !== "dnw-search") return;
    searchTerm = event.target.value;
    renderCards();
    const counter = $("#dnw-count");
    if (counter) counter.textContent = `${filteredRows().length} registro(s)`;
  }

  async function handleChange(event) {
    if (event.target?.id === "dnw-campaign") {
      selectedCampaignId = event.target.value;
      editingId = null;
      await refresh();
    } else if (event.target?.id === "dnw-import-file") {
      const file = event.target.files?.[0];
      if (file) await importJSON(file);
      event.target.value = "";
    }
  }

  container.addEventListener("submit", saveForm);
  container.addEventListener("click", handleClick);
  container.addEventListener("input", handleInput);
  container.addEventListener("change", handleChange);

  render();
  initialize();

  return {
    refresh,
    getRows: () => filteredRows(),
    getCampaign: () => currentCampaign(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      currentRequest++;
      rows = [];
      container.removeEventListener("submit", saveForm);
      container.removeEventListener("click", handleClick);
      container.removeEventListener("input", handleInput);
      container.removeEventListener("change", handleChange);
      container.replaceChildren();
    }
  };
}
const make=key=>options=>mountCollectionModule({...options,moduleKey:key});
export const mountSystems = make("systems");
export const mountSheets = make("sheets");
export const mountAttributes = make("attributes");
export const mountSkills = make("skills");
export const mountAbilities = make("abilities");
export const mountInventory = make("inventory");
export const mountEquipment = make("equipment");
export const mountItems = make("items");
export const mountMissions = make("missions");
export const mountSessions = make("sessions");
export const mountJournal = make("journal");
export const mountCalendar = make("calendar");
export const mountRandomTables = make("randomTables");
export const mountEncounters = make("encounters");
export const mountNPCs = make("npcs");
export const mountFactions = make("factions");
export const mountCreatures = make("creatures");
export const mountBestiary = make("bestiary");
export const mountExploration = make("exploration");
export const mountJourneys = make("journeys");
export const mountEvents = make("events");
export const mountEnvironment = make("environment");
export const mountWorld = make("world");
export const mountRelationships = make("relationships");
export const mountTimeline = make("timeline");
export const mountEconomy = make("economy");
export const mountCrafting = make("crafting");
export const mountShops = make("shops");
export const mountCurrencies = make("currencies");
export const mountTemplates = make("templates");
export const mountLibrary = make("library");
export const mountScenes = make("scenes");
export const mountLayers = make("layers");
export const mountFog = make("fog");
export const mountMessages = make("messages");
export const mountNotifications = make("notifications");
export const mountTrading = make("trading");
export const mountAuctions = make("auctions");
export const mountReports = make("reports");
export const mountDocuments = make("documents");
export const mountMedia = make("media");
export const mountThemes = make("themes");
export const mountCustomization = make("customization");
export const mountBackups = make("backups");
