import {
  collection, doc, getDocs, query, serverTimestamp, updateDoc, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "../firebase/config.js";
import {
  calculateDerivedFields, createCharacterSheetData, validateCharacterSheetData
} from "./sheet-engine.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[char]));

const CSS = "
.dn-character-sheets{color:#f5f3ff}.dn-character-sheets *{box-sizing:border-box}.dn-cs-head{margin-bottom:20px}.dn-cs-head h2{font-size:21px;margin:0 0 7px}.dn-cs-muted{color:#a5a2bb;font-size:12px;line-height:1.6}.dn-cs-selects{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:18px 0}.dn-cs-field{display:flex;flex-direction:column;gap:7px;min-width:0}.dn-cs-field label{font-size:11px;font-weight:700;color:#c9c4dd}.dn-cs-field input,.dn-cs-field select,.dn-cs-field textarea{width:100%;padding:11px;border:1px solid #ffffff20;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}.dn-cs-field textarea{min-height:90px;resize:vertical}.dn-cs-section{padding:17px;margin:14px 0;border:1px solid #9670ff35;border-radius:11px;background:#191927}.dn-cs-section h3{font-size:14px;margin:0 0 13px}.dn-cs-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.dn-cs-resource{display:flex;align-items:center;gap:8px}.dn-cs-resource input{min-width:0}.dn-cs-save{padding:11px 16px;border:0;border-radius:8px;background:linear-gradient(110deg,#8059db,#507fe4);color:white;font-weight:700;cursor:pointer}.dn-cs-save:disabled{opacity:.55;cursor:wait}.dn-cs-message{margin:12px 0;font-size:12px;color:#8ee4b0}.dn-cs-message.error{color:#ff9caa}.dn-cs-empty{padding:22px;border:1px dashed #ffffff25;border-radius:10px;color:#a5a2bb;font-size:12px;line-height:1.7}@media(max-width:650px){.dn-cs-selects,.dn-cs-grid{grid-template-columns:1fr}}
";

export function mountCharacterSheets({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Fichas de personagens: container ou usuário inválido.");
  }
  if (!document.getElementById("dn-character-sheets-style")) {
    const style = document.createElement("style");
    style.id = "dn-character-sheets-style";
    style.textContent = CSS;
    document.head.append(style);
  }

  let characters = [];
  let templates = [];
  let selectedCharacterId = "";
  let selectedTemplateId = "";
  let destroyed = false;
  let saving = false;

  container.innerHTML = '<section class="dn-character-sheets"><header class="dn-cs-head"><h2>Fichas de personagens</h2><p class="dn-cs-muted">Aplique modelos personalizados aos personagens e edite seus atributos, recursos e campos calculados.</p></header><div class="dn-cs-selects"><div class="dn-cs-field"><label for="dnCsCharacter">Personagem</label><select id="dnCsCharacter"><option value="">Carregando...</option></select></div><div class="dn-cs-field"><label for="dnCsTemplate">Modelo de ficha</label><select id="dnCsTemplate"><option value="">Selecione um modelo</option></select></div></div><div id="dnCsEditor"></div><div id="dnCsMessage" class="dn-cs-message" role="status" aria-live="polite"></div></section>';

  const $ = selector => container.querySelector(selector);
  const editor = $("#dnCsEditor");
  const characterSelect = $("#dnCsCharacter");
  const templateSelect = $("#dnCsTemplate");

  function notify(message, error = false) {
    const target = $("#dnCsMessage");
    if (!target) return;
    target.textContent = message;
    target.className = "dn-cs-message" + (error ? " error" : "");
  }

  function currentCharacter() {
    return characters.find(item => item.id === selectedCharacterId) || null;
  }

  function currentTemplate() {
    return templates.find(item => item.id === selectedTemplateId) || null;
  }

  function renderSelectors() {
    characterSelect.innerHTML = characters.length
      ? '<option value="">Selecione um personagem</option>' + characters.map(item =>
          '<option value="' + esc(item.id) + '">' + esc(item.name || "Sem nome") + '</option>'
        ).join("")
      : '<option value="">Nenhum personagem encontrado</option>';
    templateSelect.innerHTML = templates.length
      ? '<option value="">Selecione um modelo de ficha</option>' + templates.map(item =>
          '<option value="' + esc(item.id) + '">' + esc(item.name) + '</option>'
        ).join("")
      : '<option value="">Nenhum modelo disponível</option>';
    characterSelect.value = selectedCharacterId;
    templateSelect.value = selectedTemplateId;
  }

  function renderEditor() {
    const character = currentCharacter();
    const template = currentTemplate();
    if (!character || !template) {
      editor.innerHTML = '<div class="dn-cs-empty">' +
        (!characters.length ? "Crie um personagem primeiro. " : "Selecione um personagem. ") +
        (!templates.length ? "Crie um modelo no Construtor de fichas para continuar." : "Depois escolha o modelo que deseja aplicar.") +
        '</div>';
      return;
    }

    let sheet;
    try {
      const initialValues = character.sheetTemplateId === template.id
        ? character.sheetData?.values || {}
        : {};
      sheet = calculateDerivedFields(template, createCharacterSheetData(template, initialValues));
    } catch (error) {
      editor.innerHTML = '<div class="dn-cs-empty">' + esc(error.message) + '</div>';
      return;
    }

    const sections = [...template.sections].sort((a, b) => a.order - b.order);
    editor.innerHTML = '<form id="dnCsForm">' + sections.map(section => {
      const fields = template.fields.filter(field => field.sectionId === section.id);
      if (!fields.length) return "";
      return '<section class="dn-cs-section"><h3>' + esc(section.title) + '</h3>' +
        (section.description ? '<p class="dn-cs-muted">' + esc(section.description) + '</p>' : "") +
        '<div class="dn-cs-grid">' + fields.map(field => {
          const value = sheet.values[field.key];
          const id = "dnCs_" + field.key;
          const label = esc(field.label) + (field.required ? " *" : "");
          if (field.type === "derived") {
            return '<div class="dn-cs-field"><label>' + label + '</label><output id="' + id + '">' + esc(value) + '</output></div>';
          }
          if (field.type === "checkbox") {
            return '<label class="dn-cs-field"><span>' + label + '</span><input id="' + id + '" type="checkbox" ' + (value ? "checked" : "") + '></label>';
          }
          if (field.type === "textarea") {
            return '<div class="dn-cs-field"><label for="' + id + '">' + label + '</label><textarea id="' + id + '" ' + (field.required ? "required" : "") + '>' + esc(value) + '</textarea></div>';
          }
          if (field.type === "select") {
            return '<div class="dn-cs-field"><label for="' + id + '">' + label + '</label><select id="' + id + '" ' + (field.required ? "required" : "") + '>' +
              field.options.map(option => '<option value="' + esc(option) + '" ' + (String(value) === option ? "selected" : "") + '>' + esc(option) + '</option>').join("") +
              '</select></div>';
          }
          if (field.type === "resource") {
            return '<div class="dn-cs-field"><label>' + label + '</label><div class="dn-cs-resource"><input id="' + id + '_current" type="number" min="0" max="' + value.max + '" value="' + value.current + '" aria-label="' + esc(field.label) + ' atual"><span>/</span><input id="' + id + '_max" type="number" min="0" value="' + value.max + '" aria-label="' + esc(field.label) + ' máximo"></div></div>';
          }
          return '<div class="dn-cs-field"><label for="' + id + '">' + label + '</label><input id="' + id + '" type="' + (field.type === "number" ? "number" : "text") + '" ' +
            (field.min != null ? 'min="' + field.min + '" ' : "") +
            (field.max != null ? 'max="' + field.max + '" ' : "") +
            'value="' + esc(value) + '" ' + (field.required ? "required" : "") + '></div>';
        }).join("") + '</div></section>';
    }).join("") + '<div class="dn-cs-field"><button class="dn-cs-save" type="submit">Salvar ficha do personagem</button></div></form>';
    $("#dnCsForm").onsubmit = saveSheet;
  }

  async function saveSheet(event) {
    event.preventDefault();
    const character = currentCharacter();
    const template = currentTemplate();
    if (!character || !template || saving) return;
    const values = {};
    try {
      for (const field of template.fields) {
        const id = "dnCs_" + field.key;
        if (field.type === "derived") continue;
        if (field.type === "checkbox") values[field.key] = Boolean(editor.querySelector("#" + id)?.checked);
        else if (field.type === "resource") {
          values[field.key] = {
            current: Number(editor.querySelector("#" + id + "_current")?.value || 0),
            max: Number(editor.querySelector("#" + id + "_max")?.value || 0)
          };
        } else if (field.type === "number") values[field.key] = Number(editor.querySelector("#" + id)?.value || 0);
        else values[field.key] = editor.querySelector("#" + id)?.value ?? "";
      }
      let sheet = createCharacterSheetData(template, values);
      sheet = calculateDerivedFields(template, sheet);
      const validation = validateCharacterSheetData(template, sheet);
      if (!validation.valid) throw new Error(validation.errors.join(" "));
      saving = true;
      const button = editor.querySelector('[type="submit"]');
      if (button) { button.disabled = true; button.textContent = "Salvando..."; }
      await updateDoc(doc(db, "characters", character.id), {
        sheetTemplateId: template.id,
        sheetData: sheet,
        updatedAt: serverTimestamp()
      });
      const index = characters.findIndex(item => item.id === character.id);
      if (index >= 0) characters[index] = { ...characters[index], sheetTemplateId: template.id, sheetData: sheet };
      notify("Ficha salva no personagem.");
    } catch (error) {
      notify(error.message || "Não foi possível salvar a ficha.", true);
    } finally {
      saving = false;
      renderEditor();
    }
  }

  async function initialize() {
    try {
      const [characterSnapshot, templateSnapshot] = await Promise.all([
        getDocs(query(collection(db, "characters"), where("ownerId", "==", user.uid))),
        getDocs(query(collection(db, "sheets"), where("ownerId", "==", user.uid)))
      ]);
      if (destroyed) return;
      characters = characterSnapshot.docs.map(item => ({ id: item.id, ...item.data() })).filter(item => item.ownerId === user.uid);
      templates = templateSnapshot.docs.map(item => ({ id: item.id, ...item.data() })).filter(item => item.ownerId === user.uid);
      characters.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "pt-BR"));
      templates.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "pt-BR"));
      selectedCharacterId = characters[0]?.id || "";
      selectedTemplateId = templates.find(item => item.id === currentCharacter()?.sheetTemplateId)?.id || templates[0]?.id || "";
      renderSelectors();
      renderEditor();
    } catch (error) {
      notify(error.message || "Falha ao carregar personagens e modelos.", true);
      editor.innerHTML = '<div class="dn-cs-empty">Não foi possível carregar os dados. Verifique a conexão com o Firestore.</div>';
    }
  }

  characterSelect.addEventListener("change", () => {
    selectedCharacterId = characterSelect.value;
    const character = currentCharacter();
    if (character?.sheetTemplateId && templates.some(item => item.id === character.sheetTemplateId)) {
      selectedTemplateId = character.sheetTemplateId;
      templateSelect.value = selectedTemplateId;
    }
    renderEditor();
  });
  templateSelect.addEventListener("change", () => {
    selectedTemplateId = templateSelect.value;
    renderEditor();
  });

  initialize();
  return {
    refresh: initialize,
    destroy() {
      destroyed = true;
      container.replaceChildren();
    }
  };
}
