import {
  addDoc, collection, deleteDoc, doc, getDocs, query,
  serverTimestamp, updateDoc, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "../firebase/config.js";
import {
  createRandomTable, drawRandomEntry, exportRandomTable,
  validateRandomTable
} from "./random-table-engine.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[char]));
const CSS = ".dn-random{color:#f5f3ff}.dn-random *{box-sizing:border-box}.dn-random-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:17px}.dn-random-head h2{font-size:21px;margin:0 0 6px}.dn-random-muted{font-size:12px;color:#a5a2bb;line-height:1.6}.dn-random-btn{padding:9px 12px;border:1px solid #ffffff20;border-radius:8px;background:#28243c;color:#fff;font-size:11px;cursor:pointer}.dn-random-primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4);font-weight:700}.dn-random-danger{color:#ff9caa}.dn-random-form{padding:18px;margin-bottom:17px;border:1px solid #9670ff44;border-radius:12px;background:#1b1b2b}.dn-random-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px}.dn-random-field{display:flex;flex-direction:column;gap:6px;min-width:0}.dn-random-field.full{grid-column:1/-1}.dn-random-field label{font-size:11px;color:#c9c4dd;font-weight:700}.dn-random-field input,.dn-random-field select,.dn-random-field textarea{width:100%;padding:10px;border:1px solid #ffffff20;border-radius:8px;background:#11111d;color:white;font:inherit;font-size:12px}.dn-random-field textarea{min-height:150px;resize:vertical}.dn-random-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.dn-random-card{padding:17px;border:1px solid #ffffff16;border-radius:11px;background:linear-gradient(145deg,#222238,#191927)}.dn-random-card h3{font-size:14px;margin:0 0 7px}.dn-random-card p{font-size:11px;color:#a5a2bb;line-height:1.6}.dn-random-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}.dn-random-result{margin-top:10px;padding:10px;border:1px solid #9670ff33;border-radius:8px;background:#9670ff10;color:#d9caff;font-size:12px;line-height:1.6}.dn-random-message{font-size:12px;margin:12px 0;color:#8ee4b0}.dn-random-message.error{color:#ff9caa}.dn-random-empty{padding:22px;border:1px dashed #ffffff25;border-radius:10px;color:#a5a2bb;font-size:12px;text-align:center}@media(max-width:650px){.dn-random-grid,.dn-random-list{grid-template-columns:1fr}.dn-random-field.full{grid-column:auto}}";

export function mountRandomTables({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) throw new Error("Tabelas aleatórias: usuário inválido.");
  if (!document.getElementById("dn-random-style")) {
    const style = document.createElement("style");
    style.id = "dn-random-style";
    style.textContent = CSS;
    document.head.append(style);
  }
  let tables = [], editingId = null, destroyed = false, busy = false, search = "";
  const drawnByTable = new Map();
  const $ = selector => container.querySelector(selector);
  container.innerHTML = '<section class="dn-random"><header class="dn-random-head"><div><h2>Tabelas aleatórias</h2><p class="dn-random-muted">Crie sorteios ponderados para encontros, recompensas, rumores, eventos e descobertas.</p></div><button class="dn-random-btn dn-random-primary" data-act="new">＋ Nova tabela</button></header><div id="dnRandomEditor"></div><div id="dnRandomMessage" class="dn-random-message"></div><div class="dn-random-field"><label for="dnRandomSearch">Buscar tabelas</label><input id="dnRandomSearch" type="search" placeholder="Nome ou descrição..."></div><div id="dnRandomList" class="dn-random-list"></div></section>';

  function notify(message, error = false) {
    const target = $("#dnRandomMessage");
    if (!target) return;
    target.textContent = message;
    target.className = "dn-random-message" + (error ? " error" : "");
  }

  function renderList() {
    const target = $("#dnRandomList");
    const term = search.trim().toLocaleLowerCase("pt-BR");
    const visible = tables.filter(table => !term || (table.name + " " + table.description).toLocaleLowerCase("pt-BR").includes(term));
    target.innerHTML = busy ? '<div class="dn-random-empty">Carregando tabelas...</div>' :
      visible.length ? visible.map(table => '<article class="dn-random-card"><h3>' + esc(table.name) + '</h3><p>' + esc(table.description || "Sem descrição.") + '</p><p>' + table.entries.length + ' resultado(s) · ' + (table.drawMode === "without-replacement" ? "Sem reposição" : "Com reposição") + '</p><div class="dn-random-actions"><button class="dn-random-btn dn-random-primary" data-act="roll" data-id="' + esc(table.id) + '">⚄ Sortear</button><button class="dn-random-btn" data-act="edit" data-id="' + esc(table.id) + '">Editar</button><button class="dn-random-btn" data-act="export" data-id="' + esc(table.id) + '">Exportar</button><button class="dn-random-btn dn-random-danger" data-act="delete" data-id="' + esc(table.id) + '">Excluir</button></div><div class="dn-random-result" data-result="' + esc(table.id) + '">Resultado aparecerá aqui.</div></article>').join("") :
      '<div class="dn-random-empty">Nenhuma tabela encontrada. Crie sua primeira tabela de sorteio.</div>';
    target.querySelectorAll('[data-act="roll"]').forEach(button => button.onclick = () => roll(button.dataset.id));
    target.querySelectorAll('[data-act="edit"]').forEach(button => button.onclick = () => openEditor(tables.find(item => item.id === button.dataset.id)));
    target.querySelectorAll('[data-act="export"]').forEach(button => button.onclick = () => exportTable(button.dataset.id));
    target.querySelectorAll('[data-act="delete"]').forEach(button => button.onclick = () => remove(button.dataset.id));
  }

  function openEditor(table = null) {
    editingId = table?.id || null;
    const source = table || createRandomTable({ name: "", entries: [] });
    const entryText = (source.entries || []).map(entry =>
      [entry.result, entry.weight, (entry.tags || []).join(","), entry.nestedTableId || ""].join(" | ")
    ).join("\n");
    $("#dnRandomEditor").innerHTML = '<form class="dn-random-form" id="dnRandomForm"><h3>' + (editingId ? "Editar tabela" : "Nova tabela") + '</h3><div class="dn-random-grid"><div class="dn-random-field full"><label>Nome *</label><input name="name" required maxlength="140" value="' + esc(source.name) + '"></div><div class="dn-random-field"><label>Modo de sorteio</label><select name="drawMode"><option value="with-replacement" ' + (source.drawMode !== "without-replacement" ? "selected" : "") + '>Com reposição</option><option value="without-replacement" ' + (source.drawMode === "without-replacement" ? "selected" : "") + '>Sem reposição</option></select></div><div class="dn-random-field full"><label>Descrição</label><textarea name="description">' + esc(source.description) + '</textarea></div><div class="dn-random-field full"><label>Resultados — um por linha</label><textarea name="entries" required placeholder="Resultado | Peso | etiquetas separadas por vírgula | ID de tabela aninhada">' + esc(entryText) + '</textarea><small class="dn-random-muted">Exemplo: Encontro com mercador | 3 | social, cidade |</small></div></div><div class="dn-random-actions"><button class="dn-random-btn dn-random-primary" type="submit">Salvar tabela</button><button class="dn-random-btn" type="button" data-act="cancel">Cancelar</button></div></form>';
    const form = $("#dnRandomForm");
    form.querySelector('[data-act="cancel"]').onclick = () => { editingId = null; $("#dnRandomEditor").innerHTML = ""; };
    form.onsubmit = async event => {
      event.preventDefault();
      const lines = String(form.elements.entries.value).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      const entries = lines.map(line => {
        const parts = line.split("|").map(part => part.trim());
        return { result: parts[0] || "", weight: parts[1] === undefined ? 1 : Number(parts[1]), tags: (parts[2] || "").split(",").map(tag => tag.trim()).filter(Boolean), nestedTableId: parts[3] || "" };
      });
      const table = createRandomTable({
        id: source.id, name: form.elements.name.value.trim(),
        description: form.elements.description.value.trim(),
        drawMode: form.elements.drawMode.value, entries
      });
      const validation = validateRandomTable(table);
      if (!validation.valid) { notify(validation.errors.join(" "), true); return; }
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        const data = { name: table.name, description: table.description, drawMode: table.drawMode, entries: table.entries, ownerId: user.uid, updatedAt: serverTimestamp() };
        if (editingId) {
          const existing = tables.find(item => item.id === editingId);
          if (!existing || existing.ownerId !== user.uid) throw new Error("Você não pode editar esta tabela.");
          await updateDoc(doc(db, "randomTables", editingId), data);
        } else {
          await addDoc(collection(db, "randomTables"), { ...data, createdAt: serverTimestamp() });
        }
        editingId = null;
        $("#dnRandomEditor").innerHTML = "";
        await refresh();
        notify("Tabela salva.");
      } catch (error) {
        submit.disabled = false;
        notify(error.message || "Não foi possível salvar.", true);
      }
    };
  }

  function roll(id) {
    const table = tables.find(item => item.id === id);
    if (!table) return;
    try {
      const alreadyDrawn = drawnByTable.get(id) || [];
      let available = table.entries.filter(entry => Number(entry.weight) > 0 &&
        (table.drawMode !== "without-replacement" || !alreadyDrawn.includes(entry.id)));
      if (!available.length && table.drawMode === "without-replacement") {
        drawnByTable.set(id, []);
        available = table.entries.filter(entry => Number(entry.weight) > 0);
        notify("Todos os resultados saíram. A tabela foi reiniciada.");
      }
      const result = drawRandomEntry(table, { entries: available }).entry;
      if (table.drawMode === "without-replacement") drawnByTable.set(id, [...(drawnByTable.get(id) || []), result.id]);
      const target = container.querySelector('[data-result="' + id.replace(/["\\]/g, "") + '"]');
      if (target) target.textContent = result.result;
    } catch (error) { notify(error.message, true); }
  }

  function exportTable(id) {
    const table = tables.find(item => item.id === id);
    if (!table) return;
    try {
      const blob = new Blob([exportRandomTable(table)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "dieghost-random-table-" + table.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".json";
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) { notify(error.message, true); }
  }

  async function remove(id) {
    const table = tables.find(item => item.id === id);
    if (!table || table.ownerId !== user.uid) return;
    if (!globalThis.confirm("Excluir esta tabela?")) return;
    try {
      await deleteDoc(doc(db, "randomTables", id));
      await refresh();
      notify("Tabela excluída.");
    } catch (error) { notify(error.message, true); }
  }

  async function refresh() {
    if (destroyed) return;
    busy = true;
    renderList();
    try {
      const snapshot = await getDocs(query(collection(db, "randomTables"), where("ownerId", "==", user.uid)));
      if (destroyed) return;
      tables = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
        .filter(item => item.ownerId === user.uid)
        .map(item => createRandomTable({ ...item, id: item.id }));
    } catch (error) {
      notify(error.message || "Falha ao carregar tabelas.", true);
    } finally {
      busy = false;
      if (!destroyed) renderList();
    }
  }

  $('[data-act="new"]').onclick = () => openEditor();
  $("#dnRandomSearch").addEventListener("input", event => { search = event.target.value; renderList(); });
  renderList();
  refresh();
  return { refresh, destroy() { destroyed = true; tables = []; container.replaceChildren(); } };
}
