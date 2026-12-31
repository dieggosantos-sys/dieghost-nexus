import { listCampaignParticipants, listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import { app, db, firebaseConfigReady } from "../firebase/config.js";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const MAX_MESSAGE_LENGTH = 4000;
const MAX_HISTORY = 100;
const MAX_DICE_COUNT = 20;
const MAX_DIE_FACES = 1000;

const STYLE = `
.dn-chat{color:#f5f3ff;display:grid;gap:14px;min-height:520px}
.dn-chat *{box-sizing:border-box}
.dn-chat-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap}
.dn-chat-head h2{margin:0 0 5px;font-size:21px}
.dn-chat-muted{color:#a5a2bb;font-size:12px;line-height:1.6}
.dn-chat-controls{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:13px;border:1px solid #ffffff18;border-radius:11px;background:#191927}
.dn-chat-controls label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:700}
.dn-chat select,.dn-chat textarea,.dn-chat button{font:inherit}
.dn-chat select{min-width:0;width:100%;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font-size:12px}
.dn-chat-stream{display:flex;flex-direction:column;gap:10px;min-height:280px;max-height:58vh;overflow:auto;padding:14px;border:1px solid #ffffff18;border-radius:11px;background:linear-gradient(160deg,#12121f,#171725)}
.dn-chat-empty{margin:auto;padding:25px;text-align:center;color:#a5a2bb;font-size:12px;line-height:1.7}
.dn-chat-message{max-width:min(85%,680px);padding:10px 12px;border:1px solid #ffffff15;border-radius:10px;background:#222238;overflow-wrap:anywhere}
.dn-chat-message.mine{align-self:flex-end;background:#30284a;border-color:#9670ff35}
.dn-chat-message-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px}
.dn-chat-sender{font-size:11px;font-weight:800;color:#d9caff}
.dn-chat-time{font-size:9px;color:#a5a2bb}
.dn-chat-body{font-size:12px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}
.dn-chat-roll{margin-top:7px;padding:8px 10px;border:1px solid #a88dff42;border-radius:8px;background:#100f1d;color:#e2d8ff;font-size:11px}
.dn-chat-roll strong{font-size:17px;color:#fff}
.dn-chat-composer{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end}
.dn-chat-composer textarea{width:100%;min-height:74px;max-height:180px;resize:vertical;padding:12px;border:1px solid #ffffff22;border-radius:9px;background:#11111d;color:#fff;font-size:12px;line-height:1.5}
.dn-chat-composer textarea:focus,.dn-chat select:focus{outline:2px solid #9670ff88;outline-offset:1px}
.dn-chat-send{min-height:44px;padding:11px 18px;border:0;border-radius:8px;background:linear-gradient(110deg,#8059db,#507fe4);color:#fff;font-size:12px;font-weight:800;cursor:pointer}
.dn-chat-send:disabled{opacity:.5;cursor:not-allowed}
.dn-chat-foot{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;color:#a5a2bb;font-size:10px}
.dn-chat-error{color:#ff9caa;font-size:12px;line-height:1.5}
.dn-chat-success{color:#8ee4b0;font-size:12px}
@media(max-width:650px){.dn-chat-controls{grid-template-columns:1fr}.dn-chat-message{max-width:95%}.dn-chat-composer{grid-template-columns:1fr}.dn-chat-send{width:100%}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-chat-style")) return;
  const style = document.createElement("style");
  style.id = "dn-chat-style";
  style.textContent = STYLE;
  document.head.appendChild(style);
}

function messageTime(value) {
  const date = value?.toDate?.() || (value instanceof Date ? value : null);
  if (!date || !Number.isFinite(date.getTime())) return "agora";
  return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function parseDiceNotation(input) {
  const match = /^\s*(\d{1,2})d(\d{1,4})([+-]\d{1,5})?\s*$/i.exec(input);
  if (!match) throw new Error("Use o formato /roll 1d20, /roll 2d6+3 ou /roll 4d8-2.");
  const count = Number(match[1]);
  const faces = Number(match[2]);
  const modifier = Number(match[3] || 0);
  if (count < 1 || count > MAX_DICE_COUNT || faces < 2 || faces > MAX_DIE_FACES ||
      Math.abs(modifier) > 10000) {
    throw new RangeError("A rolagem permite até 20 dados, faces de 2 a 1000 e modificador até 10000.");
  }
  return { count, faces, modifier, notation: `${count}d${faces}${modifier ? (modifier > 0 ? "+" : "") + modifier : ""}` };
}

function secureInteger(max) {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error("O navegador não oferece um gerador seguro para rolagens.");
  }
  const range = 0x100000000;
  const cutoff = Math.floor(range / max) * max;
  const buffer = new Uint32Array(1);
  let value;
  do {
    globalThis.crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= cutoff);
  return (value % max) + 1;
}

export function rollChatDice(notation) {
  const parsed = parseDiceNotation(notation);
  const values = Array.from({ length: parsed.count }, () => secureInteger(parsed.faces));
  const subtotal = values.reduce((sum, value) => sum + value, 0);
  return {
    notation: parsed.notation,
    values,
    modifier: parsed.modifier,
    total: subtotal + parsed.modifier
  };
}

async function getThreadId(campaignId, userA, userB) {
  const ids = [userA, userB].sort();
  const value = `${campaignId}\u0000${ids[0]}\u0000${ids[1]}`;
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function renderMessage(message, userId) {
  const mine = message.senderId === userId;
  const roll = message.type === "roll" && message.roll
    ? `<div class="dn-chat-roll">
        <div><strong>${Number(message.roll.total)}</strong> <span>resultado</span></div>
        <div>${escapeHTML(message.roll.notation)} · [${(message.roll.values || []).map(Number).join(", ")}]${Number(message.roll.modifier) ? ` · modificador ${Number(message.roll.modifier) > 0 ? "+" : ""}${Number(message.roll.modifier)}` : ""}</div>
      </div>`
    : "";
  return `
    <article class="dn-chat-message ${mine ? "mine" : ""}">
      <header class="dn-chat-message-head">
        <span class="dn-chat-sender">${mine ? "Você" : escapeHTML(message.senderId || "Participante")}</span>
        <time class="dn-chat-time">${escapeHTML(messageTime(message.createdAt))}</time>
        ${message.type === "roll" ? '<span class="dn-chat-time">ROLAGEM</span>' : ""}
      </header>
      <div class="dn-chat-body">${escapeHTML(message.body)}</div>
      ${roll}
    </article>
  `;
}

export function mountChat({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Chat: container ou usuário inválido.");
  }
  injectStyles();

  let destroyed = false;
  let loading = false;
  let campaigns = [];
  let participants = [];
  let selectedCampaignId = "";
  let mode = "general";
  let recipientId = "";
  let messages = [];
  let messageError = "";
  let statusText = "";
  let messageUnsubscribe = null;
  let participantRequest = 0;

  container.innerHTML = `
    <section class="dn-chat">
      <header class="dn-chat-head">
        <div>
          <h2>Comunicação da campanha</h2>
          <p class="dn-chat-muted">Converse ao vivo com os participantes e compartilhe rolagens sem sair da mesa.</p>
        </div>
        <span class="dn-chat-muted" id="dnChatConnection">Conectando...</span>
      </header>
      <div class="dn-chat-controls">
        <label>Campanha
          <select id="dnChatCampaign"><option value="">Carregando campanhas...</option></select>
        </label>
        <label>Conversa
          <select id="dnChatMode">
            <option value="general">Chat da campanha</option>
            <option value="direct">Mensagem direta</option>
          </select>
        </label>
        <label id="dnChatRecipientWrap" hidden>Participante
          <select id="dnChatRecipient"><option value="">Selecione um participante</option></select>
        </label>
      </div>
      <div class="dn-chat-error" id="dnChatError" role="status"></div>
      <div class="dn-chat-stream" id="dnChatStream" aria-live="polite">
        <div class="dn-chat-empty">Escolha uma campanha para abrir o chat.</div>
      </div>
      <form class="dn-chat-composer" id="dnChatComposer">
        <textarea id="dnChatInput" maxlength="${MAX_MESSAGE_LENGTH}" rows="3" placeholder="Escreva uma mensagem... Use /roll 1d20 para compartilhar uma rolagem." disabled></textarea>
        <button class="dn-chat-send" id="dnChatSend" type="submit" disabled>Enviar</button>
      </form>
      <footer class="dn-chat-foot">
        <span>Enter envia · Shift+Enter quebra linha · /roll 2d6+3 rola dados</span>
        <span id="dnChatCounter">0/${MAX_MESSAGE_LENGTH}</span>
      </footer>
    </section>
  `;

  const $ = selector => container.querySelector(selector);
  const campaignSelect = $("#dnChatCampaign");
  const modeSelect = $("#dnChatMode");
  const recipientSelect = $("#dnChatRecipient");
  const input = $("#dnChatInput");

  function showError(value = "") {
    messageError = value;
    $("#dnChatError").textContent = value;
    $("#dnChatError").className = value ? "dn-chat-error" : "";
  }

  function showStatus(value = "") {
    statusText = value;
    $("#dnChatConnection").textContent = value || "Conectado";
  }

  function renderCampaigns() {
    campaignSelect.innerHTML = campaigns.length
      ? campaigns.map(campaign => `<option value="${escapeHTML(campaign.id)}">${escapeHTML(campaign.name)} · ${escapeHTML(campaign.membershipRole || "membro")}</option>`).join("")
      : '<option value="">Nenhuma campanha disponível</option>';
    campaignSelect.value = selectedCampaignId;
  }

  function renderParticipants() {
    const others = participants.filter(member => member.userId !== user.uid);
    recipientSelect.innerHTML = '<option value="">Selecione um participante</option>' +
      others.map(member => `<option value="${escapeHTML(member.userId)}">${escapeHTML(member.userId)} · ${escapeHTML(member.role)}</option>`).join("");
    if (others.some(member => member.userId === recipientId)) recipientSelect.value = recipientId;
    else recipientId = "";
  }

  function renderMessages() {
    const stream = $("#dnChatStream");
    if (!messages.length) {
      stream.innerHTML = '<div class="dn-chat-empty">Nenhuma mensagem nesta conversa. Envie a primeira.</div>';
      return;
    }
    stream.innerHTML = messages.map(message => renderMessage(message, user.uid)).join("");
    stream.scrollTop = stream.scrollHeight;
  }

  function updateComposer() {
    const ready = Boolean(selectedCampaignId) &&
      (mode === "general" || Boolean(recipientId)) &&
      !loading;
    input.disabled = !ready;
    $("#dnChatSend").disabled = !ready;
    $("#dnChatRecipientWrap").hidden = mode !== "direct";
    $("#dnChatCounter").textContent = `${input.value.length}/${MAX_MESSAGE_LENGTH}`;
  }

  function closeMessageListener() {
    messageUnsubscribe?.();
    messageUnsubscribe = null;
    messages = [];
  }

  function attachGeneralChat() {
    closeMessageListener();
    if (!selectedCampaignId || destroyed) {
      renderMessages();
      updateComposer();
      return;
    }
    showStatus("Conectando ao chat...");
    const messagesRef = collection(db, "campaigns", selectedCampaignId, "messages");
    const messageQuery = query(messagesRef, orderBy("createdAt", "asc"), limit(MAX_HISTORY));
    messageUnsubscribe = onSnapshot(messageQuery, snapshot => {
      if (destroyed) return;
      messages = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      renderMessages();
      showStatus("Chat em tempo real");
      showError("");
      updateComposer();
    }, error => {
      if (destroyed) return;
      showStatus("Chat indisponível");
      showError(error.message || "Não foi possível carregar as mensagens.");
    });
    renderMessages();
    updateComposer();
  }

  async function ensurePrivateThread() {
    const campaignId = selectedCampaignId;
    const targetId = recipientId;
    if (!campaignId || !targetId) {
      closeMessageListener();
      renderMessages();
      updateComposer();
      return;
    }
    const threadId = await getThreadId(campaignId, user.uid, targetId);
    const threadRef = doc(db, "campaigns", campaignId, "privateChats", threadId);
    await runTransaction(db, async transaction => {
      const threadSnapshot = await transaction.get(threadRef);
      if (threadSnapshot.exists()) {
        const thread = threadSnapshot.data();
        if (!Array.isArray(thread.participants) ||
            !thread.participants.includes(user.uid) ||
            !thread.participants.includes(targetId)) {
          throw new Error("Esta conversa privada não é válida.");
        }
        return;
      }
      transaction.set(threadRef, {
        campaignId,
        participants: [user.uid, targetId].sort(),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    });
    if (destroyed || campaignId !== selectedCampaignId || targetId !== recipientId) return;
    closeMessageListener();
    const messagesRef = collection(db, "campaigns", campaignId, "privateChats", threadId, "messages");
    const messageQuery = query(messagesRef, orderBy("createdAt", "asc"), limit(MAX_HISTORY));
    messageUnsubscribe = onSnapshot(messageQuery, snapshot => {
      if (destroyed) return;
      messages = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      renderMessages();
      showStatus("Mensagem direta");
      showError("");
      updateComposer();
    }, error => {
      if (destroyed) return;
      showStatus("Conversa indisponível");
      showError(error.message || "Não foi possível carregar a conversa.");
    });
    renderMessages();
    updateComposer();
  }

  async function loadParticipants() {
    const request = ++participantRequest;
    if (!selectedCampaignId) {
      participants = [];
      recipientId = "";
      renderParticipants();
      return;
    }
    try {
      const records = await listCampaignParticipants(selectedCampaignId, user.uid);
      if (destroyed || request !== participantRequest) return;
      participants = records;
      renderParticipants();
    } catch (error) {
      if (!destroyed && request === participantRequest) showError(error.message);
    }
  }

  async function selectCampaign(campaignId) {
    selectedCampaignId = campaignId;
    recipientId = "";
    closeMessageListener();
    if (!selectedCampaignId) {
      participants = [];
      renderMessages();
      updateComposer();
      return;
    }
    await loadParticipants();
    if (mode === "general") attachGeneralChat();
    else {
      renderMessages();
      updateComposer();
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (loading || !selectedCampaignId) return;
    const raw = input.value.trim();
    if (!raw) return;
    if (raw.length > MAX_MESSAGE_LENGTH) {
      showError("A mensagem ultrapassou o limite de 4.000 caracteres.");
      return;
    }
    if (mode === "direct" && !recipientId) {
      showError("Escolha um participante para enviar a mensagem direta.");
      return;
    }
    loading = true;
    updateComposer();
    showError("");
    try {
      let payload = {
        body: raw,
        type: "text"
      };
      if (raw.toLowerCase().startsWith("/roll ")) {
        const roll = rollChatDice(raw.slice(6).trim());
        payload = {
          body: `Rolou ${roll.notation}: ${roll.total} [${roll.values.join(", ")}]${roll.modifier ? ` (${roll.modifier > 0 ? "+" : ""}${roll.modifier})` : ""}`,
          type: "roll",
          notation: roll.notation,
          roll
        };
      }
      if (mode === "general") {
        await addDoc(collection(db, "campaigns", selectedCampaignId, "messages"), {
          campaignId: selectedCampaignId,
          senderId: user.uid,
          ...payload,
          createdAt: serverTimestamp()
        });
      } else {
        const threadId = await getThreadId(selectedCampaignId, user.uid, recipientId);
        await ensurePrivateThread();
        await addDoc(
          collection(db, "campaigns", selectedCampaignId, "privateChats", threadId, "messages"),
          {
            senderId: user.uid,
            recipientId,
            ...payload,
            createdAt: serverTimestamp()
          }
        );
      }
      input.value = "";
      $("#dnChatCounter").textContent = `0/${MAX_MESSAGE_LENGTH}`;
      showStatus("Mensagem enviada");
    } catch (error) {
      showError(error.message || "Não foi possível enviar a mensagem.");
    } finally {
      loading = false;
      updateComposer();
      input.focus();
    }
  }

  async function handleModeChange() {
    mode = modeSelect.value === "direct" ? "direct" : "general";
    closeMessageListener();
    renderMessages();
    updateComposer();
    if (mode === "general") attachGeneralChat();
    else if (recipientId) {
      try {
        await ensurePrivateThread();
      } catch (error) {
        showError(error.message || "Não foi possível abrir a conversa privada.");
      }
    }
  }

  campaignSelect.addEventListener("change", () => selectCampaign(campaignSelect.value));
  modeSelect.addEventListener("change", handleModeChange);
  recipientSelect.addEventListener("change", async () => {
    recipientId = recipientSelect.value;
    closeMessageListener();
    renderMessages();
    updateComposer();
    if (mode === "direct" && recipientId) {
      try {
        await ensurePrivateThread();
      } catch (error) {
        showError(error.message || "Não foi possível abrir a conversa privada.");
      }
    }
  });
  $("#dnChatComposer").addEventListener("submit", sendMessage);
  input.addEventListener("input", () => {
    $("#dnChatCounter").textContent = `${input.value.length}/${MAX_MESSAGE_LENGTH}`;
  });
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      $("#dnChatComposer").requestSubmit();
    }
  });

  async function initialize() {
    if (!firebaseConfigReady) {
      showStatus("Modo local");
      showError("O Firebase ainda não foi configurado. O chat em tempo real será ativado após a configuração.");
      campaignSelect.innerHTML = '<option value="">Configure o Firebase para listar campanhas</option>';
      return;
    }
    try {
      const rows = await listCampaignsForUser(user.uid);
      if (destroyed) return;
      campaigns = rows;
      renderCampaigns();
      if (!campaigns.length) {
        showStatus("Sem campanhas");
        showError("Entre em uma campanha ou crie uma para iniciar conversas.");
        renderMessages();
        updateComposer();
        return;
      }
      selectedCampaignId = campaigns[0].id;
      campaignSelect.value = selectedCampaignId;
      await loadParticipants();
      attachGeneralChat();
    } catch (error) {
      if (!destroyed) {
        showStatus("Conexão indisponível");
        showError(error.message || "Não foi possível carregar suas campanhas.");
      }
    }
  }

  if (!firebaseConfigReady) {
    showStatus("Aguardando Firebase");
    showError("O chat em tempo real será ativado após configurar o Firebase. Os outros módulos continuam disponíveis.");
  } else {
    initialize();
  }

  return {
    refresh() {
      if (mode === "general") attachGeneralChat();
      else if (recipientId) ensurePrivateThread().catch(error => showError(error.message));
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      closeMessageListener();
      campaignSelect.removeEventListener("change", selectCampaign);
      modeSelect.removeEventListener("change", handleModeChange);
      $("#dnChatComposer")?.removeEventListener("submit", sendMessage);
      container.replaceChildren();
    }
  };
}
