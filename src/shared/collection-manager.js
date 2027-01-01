import { publishContent } from "../data/sharing.js";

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

function normalizeText(value, max = 120) {
  return String(value ?? "").trim().slice(0, max);
}

export function mountCollectionManager({
  container,
  user,
  collection,
  title,
  description,
  icon = "◈",
  fields = [],
  emptyMessage = "Nenhum registro criado ainda.",
  shareType = null
} = {}) {
  if (!(container instanceof HTMLElement)) throw new Error("Área do módulo inválida.");
  if (!user?.uid) throw new Error("Faça login para acessar este módulo.");
  if (!collection || !title) throw new Error("Configuração do módulo incompleta.");

  let records = [];
  let editingId = null;
  let destroyed = false;
  let busy = false;

  const fieldMarkup = fields.map(field => {
    const required = field.required ? "required" : "";
    const type = field.type === "textarea" ? "textarea" : "input";
    if (type === "textarea") {
      return `<label class="dn-cm-field"><span>${escapeHTML(field.label)}</span><textarea name="${escapeHTML(field.key)}" maxlength="${field.maxLength || 3000}" ${required}></textarea></label>`;
    }
    return `<label class="dn-cm-field"><span>${escapeHTML(field.label)}</span><input name="${escapeHTML(field.key)}" type="${field.type === "date" ? "date" : "text"}" maxlength="${field.maxLength || 180}" ${required}></label>`;
  }).join("");

  function render() {
    if (destroyed) return;
    container.innerHTML = `
      <style>
        .dn-cm{color:#f5f3ff}.dn-cm-toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:18px}
        .dn-cm-button{border:1px solid #ffffff20;background:#28243e;color:#fff;padding:10px 14px;border-radius:9px;cursor:pointer}
        .dn-cm-button.primary{background:linear-gradient(110deg,#7953db,#4e7fe4);border:0}
        .dn-cm-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px}
        .dn-cm-card{padding:19px;background:#202033;border:1px solid #ffffff14;border-radius:12px;min-width:0}
        .dn-cm-card h3{font-size:16px;margin-bottom:8px;overflow-wrap:anywhere}.dn-cm-card p{font-size:12px;color:#aaa7bf;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}
        .dn-cm-actions{display:flex;gap:8px;margin-top:15px}.dn-cm-field{display:grid;gap:7px;margin:13px 0;font-size:12px;color:#c7c3d8}
        .dn-cm-field input,.dn-cm-field textarea{width:100%;padding:11px;border:1px solid #ffffff20;border-radius:8px;background:#11111d;color:white;font:inherit}
        .dn-cm-field textarea{min-height:95px;resize:vertical}.dn-cm-form{max-width:620px;padding:20px;margin-bottom:20px;background:#191927;border:1px solid #9670ff44;border-radius:13px}
        .dn-cm-muted{color:#aaa7bf;font-size:13px;line-height:1.7}.dn-cm-error{color:#ff9caa;margin:12px 0;font-size:13px}
      </style>
      <section class="dn-cm">
        <div class="dn-cm-toolbar">
          <div><div class="dn-eyebrow">${escapeHTML(icon)} DIEGHOST NEXUS</div><h2 style="margin:8px 0">${escapeHTML(title)}</h2><p class="dn-cm-muted">${escapeHTML(description || "")}</p></div>
          <button class="dn-cm-button primary" data-action="new">＋ Criar novo</button>
        </div>
        <form class="dn-cm-form" data-form hidden>
          <h3 data-form-title>Novo registro</h3>
          ${fieldMarkup}
          <div class="dn-cm-actions"><button class="dn-cm-button primary" type="submit">Salvar</button><button class="dn-cm-button" type="button" data-action="cancel">Cancelar</button></div>
          <p class="dn-cm-error" data-error role="alert"></p>
        </form>
        <div class="dn-cm-list" data-list><div class="dn-empty">Carregando...</div></div>
      </section>`;

    container.querySelector('[data-action="new"]').addEventListener("click", () => openForm());
    container.querySelector('[data-action="cancel"]').addEventListener("click", closeForm);
    container.querySelector("[data-form]").addEventListener("submit", submitForm);
    container.querySelector("[data-list]").addEventListener("click", handleListAction);
  }

  function openForm(record = null) {
    const form = container.querySelector("[data-form]");
    editingId = record?.id || null;
    form.hidden = false;
    form.querySelector("[data-form-title]").textContent = editingId ? "Editar registro" : "Novo registro";
    fields.forEach(field => {
      const input = form.elements.namedItem(field.key);
      if (input) input.value = record?.[field.key] ?? "";
    });
    form.querySelector("[data-error]").textContent = "";
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function closeForm() {
    const form = container.querySelector("[data-form]");
    if (!form) return;
    form.reset();
    form.hidden = true;
    editingId = null;
  }

  async function submitForm(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const payload = {};
    fields.forEach(field => {
      const input = form.elements.namedItem(field.key);
      payload[field.key] = normalizeText(input?.value, field.maxLength || 3000);
    });
    const missing = fields.find(field => field.required && !payload[field.key]);
    if (missing) {
      form.querySelector("[data-error]").textContent = `Preencha o campo: ${missing.label}.`;
      return;
    }
    busy = true;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Salvando...";
    try {
      if (editingId) await updateRecord(user, collection, editingId, payload);
      else await createRecord(user, collection, payload);
      closeForm();
      await refresh();
    } catch (error) {
      form.querySelector("[data-error]").textContent = error?.message || "Não foi possível salvar.";
    } finally {
      busy = false;
      if (submit.isConnected) {
        submit.disabled = false;
        submit.textContent = "Salvar";
      }
    }
  }

  async function handleListAction(event) {
    const button = event.target.closest("[data-record-action]");
    if (!button || busy) return;
    const record = records.find(item => item.id === button.dataset.id);
    if (!record) return;
    if (button.dataset.recordAction === "edit") openForm(record);
    if (button.dataset.recordAction === "share") {
      busy = true;
      button.disabled = true;
      button.textContent = "Publicando...";
      try {
        const shareId = await publishContent(user, shareType, collection, record.id);
        button.textContent = "Publicado";
        const notice = document.createElement("p");
        notice.className = "dn-cm-muted";
        notice.textContent = `Conteúdo publicado na comunidade (código: ${shareId}).`;
        button.closest(".dn-cm-card")?.append(notice);
      } catch (error) {
        window.alert(error?.message || "Não foi possível compartilhar.");
        button.disabled = false;
        button.textContent = "Compartilhar";
      } finally {
        busy = false;
      }
    }
    if (button.dataset.recordAction === "delete") {
      if (!window.confirm("Excluir este registro permanentemente?")) return;
      busy = true;
      button.disabled = true;
      try {
        await deleteRecord(user, collection, record.id);
        await refresh();
      } catch (error) {
        window.alert(error?.message || "Não foi possível excluir o registro.");
      } finally {
        busy = false;
      }
    }
  }

  async function refresh() {
    const list = container.querySelector("[data-list]");
    if (!list) return;
    list.innerHTML = '<div class="dn-empty">Atualizando...</div>';
    try {
      records = await listRecords(user, collection);
      if (destroyed) return;
      list.innerHTML = records.length ? records.map(record => {
        const nameField = fields[0]?.key;
        const summaryField = fields[1]?.key;
        const heading = record[nameField] || "Sem título";
        const summary = record[summaryField] || "Sem descrição.";
        return `<article class="dn-cm-card"><h3>${escapeHTML(heading)}</h3><p>${escapeHTML(summary)}</p><div class="dn-cm-actions"><button class="dn-cm-button" data-record-action="edit" data-id="${escapeHTML(record.id)}">Editar</button><button class="dn-cm-button" data-record-action="delete" data-id="${escapeHTML(record.id)}">Excluir</button>${shareType ? `<button class="dn-cm-button" data-record-action="share" data-id="${escapeHTML(record.id)}">Compartilhar</button>` : ""}</div></article>`;
      }).join("") : `<div class="dn-empty">${escapeHTML(emptyMessage)}</div>`;
    } catch (error) {
      list.innerHTML = `<div class="dn-module-error">Não foi possível carregar os dados. ${escapeHTML(error?.message || "")}</div>`;
    }
  }

  render();
  refresh();

  return {
    refresh,
    destroy() {
      destroyed = true;
      container.replaceChildren();
    }
  };
}
