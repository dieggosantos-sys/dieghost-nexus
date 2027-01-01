
import {
  createRecord,
  deleteRecord,
  listRecords,
  updateRecord
} from "../data/store.js";
import { publishContent } from "../data/sharing.js";

const COLLECTION = "dicePresets";
const MAX_FACES = 500;
const MAX_DICE = 100;
const MAX_HISTORY = 100;

const HISTORY = [];

function cleanText(value, max = 100) {
  return String(value ?? "").trim().slice(0, max);
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function secureRandom() {
  if (globalThis.crypto?.getRandomValues) {
    const values = new Uint32Array(1);
    globalThis.crypto.getRandomValues(values);
    return values[0] / 4294967296;
  }

  return Math.random();
}

function randomInteger(min, max) {
  return Math.floor(secureRandom() * (max - min + 1)) + min;
}

function validateFaces(faces) {
  if (!Array.isArray(faces) || faces.length < 2) {
    throw new Error("Um dado precisa ter pelo menos 2 faces.");
  }

  if (faces.length > MAX_FACES) {
    throw new Error(`O limite é de ${MAX_FACES} faces.`);
  }

  return faces.map((face, index) => {
    const result = cleanText(face.result, 100);

    const weight = Number(face.weight ?? 1);

    if (!result) {
      throw new Error(`A face ${index + 1} não possui resultado.`);
    }

    if (!Number.isFinite(weight) || weight <= 0 || weight > 1000000) {
      throw new Error(`Peso inválido na face ${index + 1}.`);
    }

    return {
      result,
      weight,
      type: cleanText(face.type || "custom", 30),
      effect: cleanText(face.effect || "", 300)
    };
  });
}

function validateDie(data) {
  const name = cleanText(data.name, 70);

  if (name.length < 2) {
    throw new Error("O nome do dado precisa ter pelo menos 2 caracteres.");
  }

  return {
    name,
    description: cleanText(data.description, 500),
    color: /^#[0-9a-fA-F]{6}$/.test(data.color)
      ? data.color
      : "#7965e8",
    faces: validateFaces(data.faces),
    visibility: ["private", "public"].includes(data.visibility)
      ? data.visibility
      : "private"
  };
}

function selectWeightedFace(faces) {
  const total = faces.reduce((sum, face) => sum + face.weight, 0);
  let position = secureRandom() * total;

  for (const face of faces) {
    position -= face.weight;

    if (position < 0) {
      return face;
    }
  }

  return faces[faces.length - 1];
}

export function createDie(data) {
  const validated = validateDie(data);

  return {
    id: crypto.randomUUID(),
    ...validated,
    createdAt: Date.now()
  };
}

export function rollDie(die) {
  if (!die?.faces) {
    throw new Error("Dado inválido.");
  }

  const faces = validateFaces(die.faces);
  const selected = selectWeightedFace(faces);

  return {
    dieId: die.id || null,
    dieName: die.name || "Dado personalizado",
    result: selected.result,
    type: selected.type,
    effect: selected.effect,
    timestamp: Date.now()
  };
}

export function rollStandard(sides) {
  const allowed = [2, 3, 4, 6, 8, 10, 12, 20, 30, 100];

  if (!allowed.includes(Number(sides))) {
    throw new Error("Tipo de dado tradicional não permitido.");
  }

  const result = randomInteger(1, Number(sides));

  return {
    dieName: `D${sides}`,
    result,
    type: "numeric",
    effect: "",
    timestamp: Date.now()
  };
}

export function rollMultiple(die, quantity = 1, options = {}) {
  quantity = Number(quantity);

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_DICE) {
    throw new Error(`A quantidade deve estar entre 1 e ${MAX_DICE}.`);
  }

  const rolls = Array.from(
    { length: quantity },
    () => rollDie(die)
  );

  const numeric = rolls.every(item =>
    /^-?\d+(\.\d+)?$/.test(item.result)
  );

  let total = null;

  if (numeric) {
    total = rolls.reduce((sum, item) => sum + Number(item.result), 0);
  }

  const modifier = Number(options.modifier || 0);

  if (!Number.isFinite(modifier)) {
    throw new Error("Modificador inválido.");
  }

  if (numeric) {
    total += modifier;
  }

  return {
    dieName: die.name,
    quantity,
    rolls,
    numeric,
    total,
    modifier,
    timestamp: Date.now()
  };
}

export function rollAdvantage(die, mode = "advantage") {
  if (!["advantage", "disadvantage"].includes(mode)) {
    throw new Error("Modo de rolagem inválido.");
  }

  const first = rollDie(die);
  const second = rollDie(die);

  const numeric =
    /^-?\d+(\.\d+)?$/.test(first.result) &&
    /^-?\d+(\.\d+)?$/.test(second.result);

  if (!numeric) {
    throw new Error("Vantagem e desvantagem exigem resultados numéricos.");
  }

  const a = Number(first.result);
  const b = Number(second.result);

  const selected = mode === "advantage"
    ? (a >= b ? first : second)
    : (a <= b ? first : second);

  return {
    mode,
    rolls: [first, second],
    selected,
    result: Number(selected.result),
    timestamp: Date.now()
  };
}

export function getHistory() {
  return [...HISTORY];
}

export function clearHistory() {
  HISTORY.length = 0;
}

function saveHistory(entry) {
  HISTORY.unshift(entry);

  if (HISTORY.length > MAX_HISTORY) {
    HISTORY.length = MAX_HISTORY;
  }
}

export const DiceEngine = {
  createDie,
  rollDie,
  rollStandard,
  rollMultiple,
  rollAdvantage,
  getHistory,
  clearHistory
};

export async function saveDiePreset(userId, data) {
  if (!userId) throw new Error("Usuário não autenticado.");
  return createRecord(userId, "dice", validateDie(data));
}

export async function getDiePresets(userId) {
  if (!userId) throw new Error("Usuário não autenticado.");
  return listRecords(userId, "dice");
}

export async function updateDiePreset(userId, id, data) {
  if (!userId || !id) throw new Error("Dados de atualização inválidos.");
  return updateRecord(userId, "dice", id, validateDie(data));
}

export async function deleteDiePreset(userId, id) {
  if (!userId || !id) throw new Error("Dados de exclusão inválidos.");
  return deleteRecord(userId, "dice", id);
}

export function mountDice({ container, user }) {
  if (!container) throw new Error("Container não informado.");

  if (!user?.uid) {
    container.textContent = "Faça login para utilizar os dados.";
    return { destroy() {} };
  }

  let presets = [];
  let destroyed = false;

  const style = document.createElement("style");

  style.textContent = `
    .dn-dice { color:#e8eaf2; font-family:inherit; }
    .dn-dice * { box-sizing:border-box; }
    .dn-dice h2 { margin:0 0 6px; }
    .dn-dice p { color:#a5adbf; font-size:13px; }
    .dn-dice-panel {
      background:#171a27;
      border:1px solid #30354a;
      border-radius:12px;
      padding:16px;
      margin:14px 0;
    }
    .dn-dice-grid {
      display:grid;
      grid-template-columns:repeat(auto-fit,minmax(220px,1fr));
      gap:12px;
    }
    .dn-dice-field { display:flex; flex-direction:column; gap:6px; margin-bottom:12px; }
    .dn-dice-field input,.dn-dice-field textarea {
      background:#10131e;
      border:1px solid #363c52;
      color:white;
      border-radius:8px;
      padding:10px;
      width:100%;
      font:inherit;
    }
    .dn-dice button {
      background:#5947ba;
      color:white;
      border:0;
      border-radius:8px;
      padding:10px 13px;
      margin:3px;
      cursor:pointer;
    }
    .dn-dice button.secondary { background:#30364c; }
    .dn-dice button.danger { background:#823744; }
    .dn-dice-result {
      font-size:25px;
      font-weight:700;
      color:#c4b8ff;
      overflow-wrap:anywhere;
    }
    .dn-dice-face {
      display:flex;
      gap:8px;
      align-items:center;
      margin:6px 0;
    }
    .dn-dice-face input { min-width:0; }
    .dn-dice-message { color:#b8e9c5; margin:10px 0; }
    .dn-dice-card {
      border:1px solid #30354a;
      border-radius:10px;
      padding:13px;
      background:#171a27;
    }
    .dn-dice-card h3 { margin:0; }
  `;

  const root = document.createElement("section");
  root.className = "dn-dice";

  container.replaceChildren(style, root);

  root.innerHTML = `
    <h2>Motor Universal de Dados</h2>
    <p>Crie, personalize e role dados para qualquer sistema de RPG.</p>

    <div class="dn-dice-panel">
      <h3>Dados tradicionais</h3>
      <div>
        ${[4,6,8,10,12,20,100].map(n =>
          `<button data-standard="${n}">D${n}</button>`
        ).join("")}
      </div>
    </div>

    <div class="dn-dice-panel">
      <h3>Editor de dados personalizados</h3>

      <form id="dnDiceForm">
        <div class="dn-dice-field">
          <label>Nome do dado</label>
          <input id="dnDiceName" required maxlength="70"
            placeholder="Ex.: Dado de magia">
        </div>

        <div class="dn-dice-field">
          <label>Descrição</label>
          <input id="dnDiceDescription" maxlength="500">
        </div>

        <div class="dn-dice-field">
          <label>Cor</label>
          <input id="dnDiceColor" type="color" value="#7965e8">
        </div>

        <div class="dn-dice-field">
          <label>Faces e resultados</label>
          <div id="dnDiceFaces"></div>
          <button type="button" id="dnDiceAddFace" class="secondary">
            + Adicionar face
          </button>
        </div>

        <button type="submit">Salvar dado</button>
      </form>
    </div>

    <div class="dn-dice-panel">
      <h3>Biblioteca de dados</h3>
      <div id="dnDiceLibrary" class="dn-dice-grid">
        Carregando...
      </div>
    </div>

    <div class="dn-dice-panel">
      <h3>Resultado da rolagem</h3>
      <div id="dnDiceResult" class="dn-dice-result">
        Nenhuma rolagem realizada.
      </div>
      <div id="dnDiceDetails"></div>
    </div>

    <div class="dn-dice-panel">
      <h3>Histórico desta sessão</h3>
      <div id="dnDiceHistory">Nenhuma rolagem realizada.</div>
      <button type="button" class="secondary" id="dnDiceClear">
        Limpar histórico
      </button>
    </div>

    <div id="dnDiceMessage" class="dn-dice-message"
      role="status" aria-live="polite"></div>
  `;

  const $ = selector => root.querySelector(selector);

  const facesContainer = $("#dnDiceFaces");
  const library = $("#dnDiceLibrary");
  const result = $("#dnDiceResult");
  const details = $("#dnDiceDetails");
  const history = $("#dnDiceHistory");
  const message = $("#dnDiceMessage");

  function showMessage(value, error = false) {
    message.textContent = value;
    message.style.color = error ? "#ff8995" : "#b8e9c5";
  }

  function addFace(resultValue = "", weight = 1, type = "custom", effect = "") {
    if (facesContainer.children.length >= MAX_FACES) {
      showMessage("Limite de faces atingido.", true);
      return;
    }

    const face = document.createElement("div");
    face.className = "dn-dice-face";

    face.innerHTML = `
      <input class="face-result" placeholder="Resultado" maxlength="100">
      <input class="face-weight" type="number" min="0.001"
        max="1000000" step="any" value="1" aria-label="Peso">
      <button type="button" class="danger remove-face">×</button>
    `;

    face.querySelector(".face-result").value = resultValue;
    face.querySelector(".face-weight").value = weight;

    face.querySelector(".remove-face").addEventListener("click", () => {
      face.remove();
    });

    facesContainer.append(face);
  }

  function readFaces() {
    return [...facesContainer.querySelectorAll(".dn-dice-face")].map(face => ({
      result: face.querySelector(".face-result").value,
      weight: Number(face.querySelector(".face-weight").value)
    }));
  }

  function renderHistory() {
    const entries = getHistory();

    history.innerHTML = entries.length
      ? entries.map(item => `
          <p>
            ${escapeHTML(item.dieName)}:
            <strong>${escapeHTML(item.result)}</strong>
          </p>
        `).join("")
      : "Nenhuma rolagem realizada.";
  }

  function showRoll(roll) {
    result.textContent = String(roll.result);

    details.textContent = roll.effect
      ? `Efeito: ${roll.effect}`
      : `Dado: ${roll.dieName}`;

    saveHistory(roll);
    renderHistory();
  }

  function renderLibrary() {
    library.innerHTML = presets.length
      ? presets.map(item => `
          <article class="dn-dice-card">
            <h3>${escapeHTML(item.name)}</h3>
            <p>${escapeHTML(item.description || "Sem descrição")}</p>
            <p>${item.faces.length} faces</p>
            <button data-roll="${escapeHTML(item.id)}">Rolar</button>
            <button class="secondary" data-share="${escapeHTML(item.id)}">Compartilhar</button>
            <button class="secondary" data-delete="${escapeHTML(item.id)}">
              Excluir
            </button>
          </article>
        `).join("")
      : "<p>Nenhum dado personalizado salvo.</p>";
  }

  async function refresh() {
    try {
      presets = await getDiePresets(user.uid);
      if (!destroyed) renderLibrary();
    } catch (error) {
      console.error("Erro ao carregar dados:", error);
      library.textContent = "Não foi possível carregar a biblioteca. Verifique as permissões do Firestore.";
    }
  }

  function handleStandardClick(event) {
    const button = event.target.closest("[data-standard]");
    if (!button) return;

    try {
      const roll = rollStandard(Number(button.dataset.standard));
      showRoll(roll);
    } catch (error) {
      showMessage(error.message, true);
    }
  }

  async function handleFormSubmit(event) {
    event.preventDefault();

    try {
      const data = {
        name: $("#dnDiceName").value,
        description: $("#dnDiceDescription").value,
        color: $("#dnDiceColor").value,
        faces: readFaces(),
        visibility: "private"
      };

      const validated = validateDie(data);

      await saveDiePreset(user.uid, validated);

      $("#dnDiceForm").reset();
      $("#dnDiceColor").value = "#7965e8";
      facesContainer.replaceChildren();
      addFace();
      addFace();

      showMessage("Dado personalizado salvo com sucesso!");
      await refresh();
    } catch (error) {
      console.error("Erro ao salvar dado:", error);
      showMessage(error.message || "Erro ao salvar dado.", true);
    }
  }

  async function handleLibraryClick(event) {
    const rollButton = event.target.closest("[data-roll]");
    const deleteButton = event.target.closest("[data-delete]");
    const shareButton = event.target.closest("[data-share]");

    if (rollButton) {
      const die = presets.find(item => item.id === rollButton.dataset.roll);
      if (!die) return;

      try {
        showRoll(rollDie(die));
      } catch (error) {
        showMessage(error.message, true);
      }
    }

    if (shareButton) {
      const die = presets.find(item => item.id === shareButton.dataset.share);
      if (!die) return;
      shareButton.disabled = true;
      shareButton.textContent = "Publicando...";
      try {
        await publishContent(user, "dice", "dice", die.id, {
          title: die.name,
          description: die.description
        });
        showMessage("Dado publicado na comunidade!");
        shareButton.textContent = "Publicado";
      } catch (error) {
        showMessage(error.message || "Não foi possível compartilhar o dado.", true);
        shareButton.disabled = false;
        shareButton.textContent = "Compartilhar";
      }
    }

    if (deleteButton) {
      const id = deleteButton.dataset.delete;
      const die = presets.find(item => item.id === id);

      if (!die || !confirm(`Excluir o dado "${die.name}"?`)) return;

      try {
        await deleteDiePreset(user.uid, id);
        showMessage("Dado excluído.");
        await refresh();
      } catch (error) {
        console.error(error);
        showMessage("Não foi possível excluir o dado.", true);
      }
    }
  }

  function handleClearHistory() {
    clearHistory();
    renderHistory();
    result.textContent = "Histórico limpo.";
    details.textContent = "";
  }

  root.addEventListener("click", handleStandardClick);
  $("#dnDiceForm").addEventListener("submit", handleFormSubmit);
  library.addEventListener("click", handleLibraryClick);
  $("#dnDiceAddFace").addEventListener("click", () => addFace());
  $("#dnDiceClear").addEventListener("click", handleClearHistory);

  addFace();
  addFace();

  refresh();

  return {
    refresh,

    destroy() {
      destroyed = true;
      root.removeEventListener("click", handleStandardClick);
      $("#dnDiceForm").removeEventListener("submit", handleFormSubmit);
      library.removeEventListener("click", handleLibraryClick);
      container.replaceChildren();
    }
  };
}
