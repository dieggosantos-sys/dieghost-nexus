import {
  AutomationEngine,
  createAutomation,
  createCondition,
  createAction,
  validateAutomation
} from "./automation.js";
import {
  createRecord,
  deleteRecord,
  listRecords,
  updateRecord
} from "../data/store.js";

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

const TRIGGER_LABELS = {
  manual: "Manual",
  combat_start: "Início do combate",
  combat_end: "Fim do combate",
  turn_start: "Início do turno",
  turn_end: "Fim do turno",
  level_up: "Subir de nível",
  xp_gained: "Receber XP",
  damage_received: "Receber dano",
  healing_received: "Receber cura",
  status_applied: "Condição aplicada",
  status_removed: "Condição removida",
  item_used: "Item utilizado",
  item_acquired: "Item adquirido",
  mission_completed: "Missão concluída",
  quest_completed: "Objetivo concluído",
  character_created: "Personagem criado",
  custom_event: "Evento personalizado"
};

const ACTION_LABELS = {
  add_xp: "Adicionar XP",
  remove_xp: "Remover XP",
  set_level: "Definir nível",
  apply_damage: "Aplicar dano",
  heal: "Curar",
  add_energy: "Adicionar energia",
  remove_energy: "Remover energia",
  apply_status: "Aplicar condição",
  remove_status: "Remover condição",
  add_item: "Adicionar item",
  remove_item: "Remover item",
  set_attribute: "Definir atributo",
  modify_attribute: "Modificar atributo",
  send_message: "Enviar mensagem",
  emit_event: "Emitir evento"
};

export function mountAutomation({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Faça login para gerenciar automações.");
  }

  let records = [];
  let busy = false;
  let destroyed = false;

  container.innerHTML = `
    <section class="dn-automation">
      <style>
        .dn-automation{color:#f5f3ff}.dn-auto-toolbar{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}
        .dn-auto-form,.dn-auto-card{background:#202033;border:1px solid #ffffff16;border-radius:12px;padding:18px}
        .dn-auto-form{max-width:760px;margin-bottom:18px}.dn-auto-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
        .dn-automation label{display:grid;gap:7px;font-size:12px;color:#c7c3d8;margin:10px 0}
        .dn-automation input,.dn-automation select,.dn-automation textarea{width:100%;padding:10px;border:1px solid #ffffff20;border-radius:8px;background:#11111d;color:white}
        .dn-automation button{padding:10px 13px;border:1px solid #ffffff20;border-radius:8px;background:#292640;color:white;cursor:pointer}
        .dn-automation button.primary{background:linear-gradient(110deg,#7953db,#4e7fe4);border:0}
        .dn-automation button:disabled{opacity:.55;cursor:wait}
        .dn-auto-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:13px}
        .dn-auto-card h3{margin:8px 0}.dn-auto-muted{color:#aaa7bf;font-size:12px;line-height:1.7}
        .dn-auto-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.dn-auto-message{min-height:20px;font-size:13px;margin:12px 0}
      </style>
      <div class="dn-eyebrow">DIEGHOST NEXUS / AUTOMAÇÕES</div>
      <h2 style="margin:8px 0">Motor de automações</h2>
      <p class="dn-auto-muted">Configure gatilhos e ações para automatizar eventos das suas campanhas.</p>
      <div class="dn-auto-toolbar">
        <button class="primary" data-new>＋ Nova automação</button>
        <button data-refresh>Atualizar</button>
      </div>
      <form class="dn-auto-form" data-form hidden>
        <h3 data-form-title>Nova automação</h3>
        <label>Nome<input name="name" maxlength="100" required placeholder="Ex.: Recompensa por missão"></label>
        <label>Descrição<textarea name="description" maxlength="1000" rows="2"></textarea></label>
        <div class="dn-auto-grid">
          <label>Gatilho<select name="trigger">${AutomationEngine.triggers.map(value => `<option value="${value}">${escapeHTML(TRIGGER_LABELS[value] || value)}</option>`).join("")}</select></label>
          <label>Ação<select name="actionType">${AutomationEngine.actions.map(value => `<option value="${value}">${escapeHTML(ACTION_LABELS[value] || value)}</option>`).join("")}</select></label>
          <label>Valor numérico<input name="amount" type="number" value="10" step="1"></label>
          <label>Prioridade<input name="priority" type="number" value="0" min="-1000" max="1000"></label>
        </div>
        <h4 style="margin-top:14px">Condição opcional</h4>
        <div class="dn-auto-grid">
          <label>Caminho do contexto<input name="conditionPath" maxlength="160" placeholder="Ex.: character.level"></label>
          <label>Operador<select name="conditionOperator"><option value="equals">Igual a</option>${AutomationEngine.operators.map(value => `<option value="${value}">${escapeHTML(value)}</option>`).join("")}</select></label>
          <label>Valor esperado<input name="conditionValue" maxlength="180" placeholder="Ex.: 5"></label>
        </div>
        <label>Alvo / nome / mensagem<input name="target" maxlength="180" placeholder="Ex.: Força, Poção, mensagem..."></label>
        <div class="dn-auto-actions">
          <button class="primary" type="submit">Salvar automação</button>
          <button type="button" data-cancel>Cancelar</button>
        </div>
        <p class="dn-auto-message" data-form-message role="alert"></p>
      </form>
      <p class="dn-auto-message" data-message role="status" aria-live="polite"></p>
      <div class="dn-auto-list" data-list><p class="dn-auto-muted">Carregando...</p></div>
    </section>`;

  const form = container.querySelector("[data-form]");
  const list = container.querySelector("[data-list]");
  const message = container.querySelector("[data-message]");
  let editingId = null;

  function notify(text, error = false) {
    message.textContent = text;
    message.style.color = error ? "#ff9caa" : "#70d6a0";
  }

  function formValue(name) {
    return form.elements.namedItem(name)?.value ?? "";
  }

  function openForm(record = null) {
    editingId = record?.id || null;
    form.hidden = false;
    form.reset();
    form.elements.name.value = record?.name || "";
    form.elements.description.value = record?.description || "";
    form.elements.trigger.value = record?.trigger || "manual";
    form.elements.actionType.value = record?.actions?.[0]?.type || "add_xp";
    form.elements.amount.value = record?.actions?.[0]?.params?.amount ?? 10;
    form.elements.priority.value = record?.priority ?? 0;
    form.elements.conditionPath.value = record?.conditions?.[0]?.path || "";
    form.elements.conditionOperator.value = record?.conditions?.[0]?.operator || "equals";
    form.elements.conditionValue.value = record?.conditions?.[0]?.value ?? "";
    form.elements.target.value = record?.actions?.[0]?.params?.target || record?.actions?.[0]?.params?.message || "";
    form.querySelector("[data-form-title]").textContent = editingId ? "Editar automação" : "Nova automação";
    form.querySelector("[data-form-message]").textContent = "";
  }

  function closeForm() {
    form.reset();
    form.hidden = true;
    editingId = null;
  }

  async function refresh() {
    list.innerHTML = '<p class="dn-auto-muted">Carregando automações...</p>';
    try {
      records = await listRecords(user, "automation");
      if (!destroyed) renderList();
    } catch (error) {
      list.textContent = error.message || "Não foi possível carregar automações.";
    }
  }

  function renderList() {
    if (!records.length) {
      list.innerHTML = '<p class="dn-auto-muted">Nenhuma automação criada. Crie a primeira para começar.</p>';
      return;
    }
    list.innerHTML = records.map(record => `
      <article class="dn-auto-card">
        <span class="dn-auto-muted">${escapeHTML(TRIGGER_LABELS[record.trigger] || record.trigger)}</span>
        <h3>${escapeHTML(record.name)}</h3>
        <p class="dn-auto-muted">${escapeHTML(record.description || "Sem descrição.")}</p>
        <p class="dn-auto-muted">Ação: ${escapeHTML(ACTION_LABELS[record.actions?.[0]?.type] || record.actions?.[0]?.type || "Não definida")}</p>
        <p class="dn-auto-muted">Prioridade: ${Number(record.priority) || 0} · Execuções: ${Number(record.executionCount) || 0}</p>
        <div class="dn-auto-actions">
          <button data-action="toggle" data-id="${escapeHTML(record.id)}">${record.enabled === false ? "Ativar" : "Desativar"}</button>
          <button data-action="edit" data-id="${escapeHTML(record.id)}">Editar</button>
          <button data-action="run" data-id="${escapeHTML(record.id)}">Testar</button>
          <button data-action="delete" data-id="${escapeHTML(record.id)}">Excluir</button>
        </div>
      </article>`).join("");
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    const actionType = formValue("actionType");
    const params = {};
    const amount = Number(formValue("amount"));
    const target = formValue("target").trim();
    if (["add_xp","remove_xp","set_level","apply_damage","heal","add_energy","remove_energy","set_attribute","modify_attribute"].includes(actionType)) {
      params.amount = Number.isFinite(amount) ? amount : 0;
      params.value = params.amount;
    }
    if (target) {
      params.target = target;
      params.attribute = target;
      params.message = target;
      params.status = target;
      params.item = target;
      params.event = target;
    }
    const conditionPath = formValue("conditionPath").trim();
    const conditionOperator = formValue("conditionOperator");
    const rawConditionValue = formValue("conditionValue").trim();
    let conditionValue = rawConditionValue;
    if (rawConditionValue === "true") conditionValue = true;
    else if (rawConditionValue === "false") conditionValue = false;
    else if (rawConditionValue !== "" && Number.isFinite(Number(rawConditionValue))) {
      conditionValue = Number(rawConditionValue);
    }
    const conditions = conditionPath
      ? [createCondition(conditionPath, conditionOperator, conditionValue)]
      : [];

    const data = createAutomation({
      id: editingId || undefined,
      name: formValue("name").trim(),
      description: formValue("description").trim(),
      trigger: formValue("trigger"),
      priority: Number(formValue("priority")) || 0,
      conditions,
      actions: [createAction(actionType, params)]
    });
    const validation = validateAutomation(data);
    if (!validation.valid) {
      form.querySelector("[data-form-message]").textContent = validation.errors.join(" ");
      return;
    }
    busy = true;
    try {
      if (editingId) await updateRecord(user, "automation", editingId, data);
      else await createRecord(user, "automation", data);
      closeForm();
      notify("Automação salva.");
      await refresh();
    } catch (error) {
      form.querySelector("[data-form-message]").textContent = error.message || "Não foi possível salvar.";
    } finally {
      busy = false;
    }
  });

  list.addEventListener("click", async event => {
    const button = event.target.closest("[data-action]");
    if (!button || busy) return;
    const record = records.find(item => item.id === button.dataset.id);
    if (!record) return;
    const action = button.dataset.action;
    if (action === "edit") return openForm(record);
    busy = true;
    button.disabled = true;
    try {
      if (action === "toggle") {
        await updateRecord(user, "automation", record.id, { enabled: record.enabled === false });
        notify("Estado da automação atualizado.");
      } else if (action === "delete") {
        if (!window.confirm(`Excluir "${record.name}"?`)) return;
        await deleteRecord(user, "automation", record.id);
        notify("Automação excluída.");
      } else if (action === "run") {
        const state = { character: { xp: 0, level: 1, energy: 0, attributes: {} } };
        const result = AutomationEngine.run(record, { state, trigger: record.trigger });
        if (result.executed) {
          await updateRecord(user, "automation", record.id, {
            executionCount: result.automation.executionCount
          });
        }
        notify(result.executed ? "Teste executado. Resultado: " + JSON.stringify(state) : result.reason, !result.executed);
      }
      await refresh();
    } catch (error) {
      notify(error.message || "Ação não concluída.", true);
    } finally {
      busy = false;
      if (button.isConnected) button.disabled = false;
    }
  });

  container.querySelector("[data-new]").addEventListener("click", () => openForm());
  container.querySelector("[data-cancel]").addEventListener("click", closeForm);
  container.querySelector("[data-refresh]").addEventListener("click", refresh);
  refresh();

  return {
    refresh,
    destroy() {
      destroyed = true;
      container.replaceChildren();
    }
  };
}
