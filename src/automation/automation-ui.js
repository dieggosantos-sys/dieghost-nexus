import { db, firebaseConfigReady } from "../firebase/config.js";
import {
  setDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  AutomationEngine,
  createAction,
  createAutomation,
  runAutomation,
  validateAutomation
} from "./automation.js";

const COLLECTION = "automations";
const MAX_JSON_LENGTH = 60000;

const esc = value => String(value ?? "").replace(/[&<>"']/g, character => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}[character]));

const prettyJSON = value => JSON.stringify(value, null, 2);

const DEFAULT_CONTEXT = {
  state: {
    character: {
      name: "Personagem de teste",
      level: 1,
      xp: 0,
      health: 100,
      maxHealth: 100,
      energy: 20,
      maxEnergy: 100
    },
    inventory: { items: [] }
  }
};

const LABELS = {
  manual: "Execução manual",
  combat_start: "Início do combate",
  combat_end: "Fim do combate",
  turn_start: "Início do turno",
  turn_end: "Fim do turno",
  level_up: "Subir de nível",
  xp_gained: "Ganhar experiência",
  damage_received: "Receber dano",
  healing_received: "Receber cura",
  status_applied: "Receber condição",
  status_removed: "Remover condição",
  item_used: "Usar item",
  item_acquired: "Obter item",
  quest_completed: "Concluir missão",
  character_created: "Criar personagem",
  custom_event: "Evento personalizado"
};

const STYLE = `
.dn-automation{display:grid;gap:16px;color:#f5f3ff}
.dn-automation *{box-sizing:border-box}
.dn-auto-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.dn-auto-head h2{margin:0 0 6px;font-size:21px}
.dn-auto-muted{font-size:12px;color:#a5a2bb;line-height:1.65}
.dn-auto-btn{padding:9px 12px;border:1px solid #ffffff20;border-radius:8px;background:#29243e;color:#fff;font:inherit;font-size:11px;cursor:pointer}
.dn-auto-btn:disabled{opacity:.45;cursor:not-allowed}
.dn-auto-primary{background:linear-gradient(110deg,#8059db,#507fe4);border:0;font-weight:800}
.dn-auto-danger{color:#ff9caa}
.dn-auto-toolbar{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px}
.dn-auto input,.dn-auto select,.dn-auto textarea{width:100%;min-width:0;padding:10px;border:1px solid #ffffff20;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-auto textarea{min-height:170px;resize:vertical;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;line-height:1.5;tab-size:2}
.dn-auto label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-auto-form{padding:18px;border:1px solid #9670ff44;border-radius:12px;background:#191927}
.dn-auto-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.dn-auto-field.full{grid-column:1/-1}
.dn-auto-form h3,.dn-auto-panel h3{margin:0 0 12px;font-size:14px}
.dn-auto-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
.dn-auto-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.dn-auto-card,.dn-auto-panel{min-width:0;padding:16px;border:1px solid #ffffff17;border-radius:11px;background:linear-gradient(145deg,#222238,#191927)}
.dn-auto-card h3{margin:0 0 7px;font-size:14px;overflow-wrap:anywhere}
.dn-auto-card p{margin:5px 0;color:#aaa6bf;font-size:11px;line-height:1.6;overflow-wrap:anywhere}
.dn-auto-meta{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
.dn-auto-chip{padding:4px 7px;border:1px solid #ffffff17;border-radius:999px;color:#c9c4dd;font-size:10px}
.dn-auto-state{font-size:10px;font-weight:800}
.dn-auto-state.on{color:#8ee4b0}
.dn-auto-state.off{color:#ffadad}
.dn-auto-empty{padding:25px;border:1px dashed #ffffff25;border-radius:11px;color:#a5a2bb;text-align:center;font-size:12px;line-height:1.7}
.dn-auto-message{min-height:18px;color:#8ee4b0;font-size:12px;line-height:1.5}
.dn-auto-message.error{color:#ff9caa}
.dn-auto-note{padding:12px 14px;border:1px solid #9670ff35;border-radius:9px;background:#9670ff0c;color:#c8baff;font-size:11px;line-height:1.6}
.dn-auto-preview{display:block;max-height:340px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:13px;border-radius:8px;background:#10101a;color:#cbd5e1;font:11px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace}
@media(max-width:700px){.dn-auto-list,.dn-auto-grid{grid-template-columns:1fr}.dn-auto-field.full{grid-column:auto}.dn-auto-toolbar{grid-template-columns:1fr}}
`;

function ensureStyles() {
  if (document.getElementById("dn-automation-style")) return;
  const style = document.createElement("style");
  style.id = "dn-automation-style";
  style.textContent = STYLE;
  document.head.append(style);
}

function parseJSON(value, label, fallback) {
  const source = String(value ?? "").trim();
  if (!source) return fallback;
  if (source.length > MAX_JSON_LENGTH) {
    throw new RangeError(`${label} excede o limite de tamanho.`);
  }
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch (error) {
    throw new Error(`${label}: JSON inválido. ${error.message}`);
  }
  return parsed;
}

function normalizeStoredAutomation(snapshot) {
  const data = snapshot.data() || {};
  const normalized = createAutomation({ ...data, id: snapshot.id });
  return {
    ...normalized,
    ownerId: data.ownerId,
    createdBy: data.createdBy,
    createdAt: data.createdAt ?? normalized.createdAt,
    updatedAt: data.updatedAt ?? normalized.updatedAt
  };
}

export function mountAutomationUI({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Automações: usuário inválido.");
  }

  ensureStyles();

  let rows = [];
  let editingId = null;
  let destroyed = false;
  let requestNumber = 0;
  let searchTerm = "";

  const $ = selector => container.querySelector(selector);
  const setMessage = (message, isError = false) => {
    const element = $("#dnAutomationMessage");
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("error", isError);
  };

  function render() {
    container.innerHTML = `
      <section class="dn-automation dn-auto">
        <header class="dn-auto-head">
          <div>
            <h2>Automações e gatilhos</h2>
            <p class="dn-auto-muted">Configure gatilhos, condições e sequências de ações; valide cada regra com uma simulação local.</p>
          </div>
          <button class="dn-auto-btn dn-auto-primary" type="button" data-act="new">＋ Nova automação</button>
        </header>
        <div class="dn-auto-note">
          As regras ficam privadas na sua conta e o runtime é iniciado pelo dashboard. Os gatilhos integrados incluem combate, turnos, dano, cura, condições, XP, níveis, criação de personagens, aquisição e uso de itens e conclusão de missões. Recompensas automáticas podem atualizar o perfil de progressão selecionado; ações de inventário salvam o inventário e o perfil associado. A simulação continua local e não altera dados salvos.
        </div>
        <div id="dnAutomationEditor"></div>
        <div id="dnAutomationMessage" class="dn-auto-message" role="status" aria-live="polite"></div>
        <div class="dn-auto-toolbar">
          <input id="dnAutomationSearch" type="search" value="${esc(searchTerm)}" placeholder="Buscar automações por nome, gatilho ou descrição...">
          <button class="dn-auto-btn" type="button" data-act="refresh">Atualizar lista</button>
        </div>
        <div id="dnAutomationList" class="dn-auto-list"></div>
        <section class="dn-auto-panel">
          <h3>Contexto de simulação</h3>
          <p class="dn-auto-muted">Informe os dados que a regra deve receber. O campo "trigger" pode ser omitido; nesse caso, será usado o gatilho configurado na automação.</p>
          <label for="dnAutomationContext">Contexto em JSON</label>
          <textarea id="dnAutomationContext" spellcheck="false">${esc(prettyJSON(DEFAULT_CONTEXT))}</textarea>
          <pre id="dnAutomationPreview" class="dn-auto-preview" aria-live="polite">O resultado da simulação aparecerá aqui.</pre>
        </section>
      </section>`;
    renderList();
  }

  function renderForm(record = null) {
    editingId = record?.id || null;
    const target = $("#dnAutomationEditor");
    if (!target) return;

    const rule = record || createAutomation({
      name: "Nova automação",
      trigger: "manual",
      conditionMode: "all",
      conditions: [],
      actions: [createAction("add_xp", { amount: 10 })]
    });

    target.innerHTML = `
      <form id="dnAutomationForm" class="dn-auto-form">
        <h3>${editingId ? "Editar automação" : "Criar automação"}</h3>
        <div class="dn-auto-grid">
          <div class="dn-auto-field full">
            <label>Nome
              <input name="name" required maxlength="100" value="${esc(rule.name)}" placeholder="Ex.: Recompensa por missão">
            </label>
          </div>
          <div class="dn-auto-field full">
            <label>Descrição
              <textarea name="description" maxlength="1000" style="min-height:72px;font-family:inherit">${esc(rule.description)}</textarea>
            </label>
          </div>
          <div class="dn-auto-field">
            <label>Gatilho
              <select name="trigger">
                ${AutomationEngine.triggers.map(trigger => `<option value="${esc(trigger)}" ${rule.trigger === trigger ? "selected" : ""}>${esc(LABELS[trigger] || trigger)}</option>`).join("")}
              </select>
            </label>
          </div>
          <div class="dn-auto-field">
            <label>Prioridade
              <input name="priority" type="number" min="-100000" max="100000" step="1" value="${Number(rule.priority) || 0}">
            </label>
          </div>
          <div class="dn-auto-field">
            <label>Tempo de espera (cooldown, em segundos)
              <input name="cooldown" type="number" min="0" max="86400" step="1" value="${Number(rule.cooldown) || 0}">
            </label>
          </div>
          <div class="dn-auto-field">
            <label>Combinação das condições
              <select name="conditionMode">
                <option value="all" ${rule.conditionMode === "all" ? "selected" : ""}>Todas precisam ser verdadeiras</option>
                <option value="any" ${rule.conditionMode === "any" ? "selected" : ""}>Pelo menos uma precisa ser verdadeira</option>
              </select>
            </label>
          </div>
          <div class="dn-auto-field full">
            <label>Condições (JSON)
              <textarea name="conditions" spellcheck="false" placeholder='[]'>${esc(prettyJSON(rule.conditions || []))}</textarea>
            </label>
          </div>
          <div class="dn-auto-field full">
            <label>Ações (JSON)
              <textarea name="actions" required spellcheck="false">${esc(prettyJSON(rule.actions || []))}</textarea>
            </label>
          </div>
        </div>
        <div class="dn-auto-note">Cada ação usa um tipo aceito pelo motor (por exemplo, <code>add_xp</code>, <code>heal</code>, <code>apply_damage</code> ou <code>apply_status</code>) e seus parâmetros em <code>params</code>. Caminhos de condição usam notação por pontos, como <code>event.damage</code>.</div>
        <div class="dn-auto-actions">
          <button class="dn-auto-btn dn-auto-primary" type="submit">Salvar automação</button>
          <button class="dn-auto-btn" type="button" data-act="cancel">Cancelar</button>
          <button class="dn-auto-btn" type="button" data-act="example">Carregar exemplo</button>
        </div>
      </form>`;
  }

  function filteredRows() {
    const term = searchTerm.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (!term) return rows;
    return rows.filter(row => [
      row.name,
      row.description,
      LABELS[row.trigger] || row.trigger
    ].join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(term));
  }

  function renderList() {
    const target = $("#dnAutomationList");
    if (!target) return;
    const list = filteredRows();
    if (!list.length) {
      target.innerHTML = '<div class="dn-auto-empty">Nenhuma automação encontrada. Crie uma regra para começar.</div>';
      return;
    }

    target.innerHTML = list.map(row => `
      <article class="dn-auto-card">
        <div class="dn-auto-head">
          <h3>${esc(row.name)}</h3>
          <span class="dn-auto-state ${row.enabled ? "on" : "off"}">${row.enabled ? "ATIVA" : "PAUSADA"}</span>
        </div>
        <p>${esc(row.description || "Sem descrição.")}</p>
        <div class="dn-auto-meta">
          <span class="dn-auto-chip">${esc(LABELS[row.trigger] || row.trigger)}</span>
          <span class="dn-auto-chip">${row.conditions.length} condição(ões)</span>
          <span class="dn-auto-chip">${row.actions.length} ação(ões)</span>
          <span class="dn-auto-chip">Prioridade ${Number(row.priority) || 0}</span>
        </div>
        <p>Execuções registradas: ${Number(row.executionCount) || 0}</p>
        <div class="dn-auto-actions">
          <button class="dn-auto-btn" type="button" data-act="edit" data-id="${esc(row.id)}">Editar</button>
          <button class="dn-auto-btn" type="button" data-act="test" data-id="${esc(row.id)}">Simular</button>
          <button class="dn-auto-btn" type="button" data-act="toggle" data-id="${esc(row.id)}">${row.enabled ? "Pausar" : "Ativar"}</button>
          <button class="dn-auto-btn dn-auto-danger" type="button" data-act="delete" data-id="${esc(row.id)}">Excluir</button>
        </div>
      </article>`).join("");
  }

  async function refresh() {
    if (destroyed) return [];
    if (!firebaseConfigReady) {
      rows = [];
      renderList();
      setMessage("Configure o Firebase para salvar e carregar suas automações.", true);
      return [];
    }

    const current = ++requestNumber;
    try {
      const snapshot = await getDocs(query(
        collection(db, COLLECTION),
        where("ownerId", "==", user.uid)
      ));
      if (destroyed || current !== requestNumber) return rows;
      rows = snapshot.docs.map(normalizeStoredAutomation)
        .sort((a, b) => String(a.name).localeCompare(String(b.name), "pt-BR"));
      renderList();
      setMessage(`${rows.length} automação(ões) carregada(s).`);
      return rows;
    } catch (error) {
      if (!destroyed && current === requestNumber) {
        setMessage(error.message || "Não foi possível carregar as automações.", true);
      }
      return rows;
    }
  }

  async function save(event) {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.id !== "dnAutomationForm") return;
    if (!firebaseConfigReady) {
      setMessage("Configure o Firebase antes de salvar automações.", true);
      return;
    }

    const data = new FormData(form);
    try {
      const conditions = parseJSON(data.get("conditions"), "Condições", []);
      const actions = parseJSON(data.get("actions"), "Ações", []);
      if (!Array.isArray(conditions)) throw new TypeError("Condições precisam ser uma lista JSON.");
      if (!Array.isArray(actions)) throw new TypeError("Ações precisam ser uma lista JSON.");
      if (conditions.length > 50 || actions.length > 100) {
        throw new RangeError("Limite de 50 condições e 100 ações por automação.");
      }

      const previous = rows.find(row => row.id === editingId);
      const rule = createAutomation({
        id: editingId || undefined,
        name: data.get("name"),
        description: data.get("description"),
        trigger: data.get("trigger"),
        priority: Number(data.get("priority")),
        cooldown: Number(data.get("cooldown")),
        conditionMode: data.get("conditionMode"),
        conditions,
        actions,
        enabled: previous?.enabled ?? true,
        executionCount: previous?.executionCount ?? 0,
        createdAt: previous?.createdAt
      });

      const validation = validateAutomation(rule);
      if (!validation.valid) throw new Error(validation.errors.join(" "));
      const payload = {
        ...rule,
        ownerId: user.uid,
        createdBy: previous?.createdBy || user.uid,
        visibility: "private",
        createdAt: previous?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      if (editingId) {
        await updateDoc(doc(db, COLLECTION, editingId), payload);
      } else {
        await setDoc(doc(db, COLLECTION, rule.id), payload);
      }

      editingId = null;
      $("#dnAutomationEditor").replaceChildren();
      await refresh();
      setMessage("Automação salva com sucesso.");
    } catch (error) {
      setMessage(error.message || "Não foi possível salvar a automação.", true);
    }
  }

  async function toggle(id) {
    const row = rows.find(item => item.id === id);
    if (!row || !firebaseConfigReady) return;
    try {
      await updateDoc(doc(db, COLLECTION, id), {
        enabled: !row.enabled,
        updatedAt: serverTimestamp()
      });
      await refresh();
    } catch (error) {
      setMessage(error.message || "Não foi possível alterar o estado.", true);
    }
  }

  async function remove(id) {
    const row = rows.find(item => item.id === id);
    if (!row || !firebaseConfigReady) return;
    if (!window.confirm(`Excluir a automação "${row.name}"?`)) return;
    try {
      await deleteDoc(doc(db, COLLECTION, id));
      await refresh();
      if (editingId === id) {
        editingId = null;
        $("#dnAutomationEditor")?.replaceChildren();
      }
    } catch (error) {
      setMessage(error.message || "Não foi possível excluir a automação.", true);
    }
  }

  function simulate(id) {
    const row = rows.find(item => item.id === id);
    if (!row) return;
    const preview = $("#dnAutomationPreview");
    try {
      const input = parseJSON($("#dnAutomationContext")?.value, "Contexto", {});
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new TypeError("O contexto precisa ser um objeto JSON.");
      }
      const context = structuredClone(input);
      context.trigger ||= row.trigger;
      const result = runAutomation(row, context);
      preview.textContent = prettyJSON({
        executed: result.executed,
        reason: result.reason || null,
        results: result.results || [],
        context: result.context || context,
        automation: result.automation
          ? { id: result.automation.id, executionCount: result.automation.executionCount }
          : null
      });
      setMessage(result.executed
        ? "Simulação concluída. Nenhum dado salvo foi alterado."
        : `A automação não executou: ${result.reason}`);
    } catch (error) {
      preview.textContent = error.message || "Erro na simulação.";
      setMessage(error.message || "Não foi possível simular a automação.", true);
    }
  }

  function loadExample() {
    const form = $("#dnAutomationForm");
    if (!form) return;
    form.elements.conditions.value = prettyJSON([
      { id: "condition-1", path: "event.damage", operator: "greater_equal", value: 10 }
    ]);
    form.elements.actions.value = prettyJSON([
      createAction("add_xp", { amount: 25 }),
      createAction("send_message", { message: "Bônus de experiência concedido." })
    ]);
    form.elements.trigger.value = "damage_received";
    setMessage("Exemplo carregado. Revise as condições e ações antes de salvar.");
  }

  function handleClick(event) {
    const button = event.target.closest("button[data-act]");
    if (!button || !container.contains(button)) return;
    const { act, id } = button.dataset;

    if (act === "new") renderForm();
    else if (act === "cancel") {
      editingId = null;
      $("#dnAutomationEditor")?.replaceChildren();
    } else if (act === "example") loadExample();
    else if (act === "edit") {
      const row = rows.find(item => item.id === id);
      if (row) renderForm(row);
    } else if (act === "delete") remove(id);
    else if (act === "toggle") toggle(id);
    else if (act === "test") simulate(id);
    else if (act === "refresh") refresh();
  }

  function handleInput(event) {
    if (event.target?.id !== "dnAutomationSearch") return;
    searchTerm = event.target.value;
    renderList();
  }

  container.addEventListener("submit", save);
  container.addEventListener("click", handleClick);
  container.addEventListener("input", handleInput);

  render();
  refresh();

  return {
    refresh,
    getRows: () => filteredRows(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      requestNumber++;
      rows = [];
      container.removeEventListener("submit", save);
      container.removeEventListener("click", handleClick);
      container.removeEventListener("input", handleInput);
      container.replaceChildren();
    }
  };
}
