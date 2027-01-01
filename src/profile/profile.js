import { db, firebaseConfigReady } from "../firebase/config.js";
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  updateProfile
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  createProfileDocument,
  normalizePreferences,
  normalizeProfile,
  validateProfile
} from "./profile-engine.js";

const STYLE = `
.dn-profile{display:grid;gap:17px;color:#f5f3ff}
.dn-profile *{box-sizing:border-box}
.dn-profile-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dn-profile-head h2{margin:0 0 6px;font-size:22px}
.dn-profile-muted{font-size:12px;color:#a5a2bb;line-height:1.65}
.dn-profile-card{padding:18px;border:1px solid #ffffff18;border-radius:13px;background:#191927}
.dn-profile-grid{display:grid;grid-template-columns:180px minmax(0,1fr);gap:17px}
.dn-profile-avatar{display:flex;align-items:center;flex-direction:column;gap:10px}
.dn-profile-avatar img{width:112px;height:112px;object-fit:cover;border-radius:50%;background:#29283e;border:2px solid #9670ff66}
.dn-profile-avatar-fallback{display:grid;place-items:center;width:112px;height:112px;border-radius:50%;background:linear-gradient(145deg,#8059db,#507fe4);font-size:37px;font-weight:900}
.dn-profile-fields{display:grid;gap:12px}
.dn-profile-field{display:grid;gap:6px}
.dn-profile-field label{font-size:10px;font-weight:800;color:#c9c4dd}
.dn-profile input,.dn-profile textarea,.dn-profile select{width:100%;min-width:0;padding:11px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-profile textarea{min-height:100px;resize:vertical;line-height:1.55}
.dn-profile input:focus,.dn-profile textarea:focus,.dn-profile select:focus{outline:2px solid #9670ff88;outline-offset:1px}
.dn-profile-prefs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.dn-profile-check{display:flex;align-items:flex-start;gap:9px;padding:11px;border:1px solid #ffffff15;border-radius:9px;background:#ffffff05}
.dn-profile-check input{accent-color:#9670ff;margin:2px 0 0}
.dn-profile-check strong{display:block;font-size:11px}
.dn-profile-check small{display:block;color:#a5a2bb;font-size:10px;line-height:1.5;margin-top:4px}
.dn-profile-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:14px}
.dn-profile button{padding:10px 15px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:11px;font-weight:800;cursor:pointer}
.dn-profile button.primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4)}
.dn-profile button:disabled{opacity:.5;cursor:not-allowed}
.dn-profile-msg{font-size:12px;line-height:1.6;margin-top:10px}
.dn-profile-msg.error{color:#ff9caa}
.dn-profile-msg.success{color:#8ee4b0}
.dn-profile-meta{display:grid;gap:5px;padding:12px;border-radius:9px;background:#ffffff05;font-size:10px;color:#a5a2bb;overflow-wrap:anywhere}
@media(max-width:620px){.dn-profile-grid{grid-template-columns:1fr}.dn-profile-prefs{grid-template-columns:1fr}.dn-profile-card{padding:13px}}
`;

const LOCAL_KEY_PREFIX = "dieghost-nexus:v1:profile:";

function injectStyles() {
  if (document.getElementById("dn-profile-style")) return;
  const style = document.createElement("style");
  style.id = "dn-profile-style";
  style.textContent = STYLE;
  document.head.appendChild(style);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function readLocalProfile(userId) {
  try {
    const value = localStorage.getItem(LOCAL_KEY_PREFIX + userId);
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function saveLocalProfile(userId, profile, preferences) {
  try {
    localStorage.setItem(LOCAL_KEY_PREFIX + userId, JSON.stringify({ profile, preferences }));
  } catch {
    // The cloud profile remains the source of truth when local storage is unavailable.
  }
}

export function mountProfile({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Perfil: container ou usuário inválido.");
  }
  injectStyles();

  let profile = normalizeProfile(readLocalProfile(user.uid).profile || {}, user);
  let preferences = normalizePreferences(readLocalProfile(user.uid).preferences || {});
  let unsubscribe = null;
  let destroyed = false;
  let saving = false;
  let cloudReady = false;

  container.innerHTML = `
    <section class="dn-profile">
      <header class="dn-profile-head">
        <div>
          <h2>Perfil e preferências</h2>
          <p class="dn-profile-muted">Personalize sua identidade, aparência e experiência na DieGhost Nexus.</p>
        </div>
        <span class="dn-profile-muted" id="dnProfileSyncState">Carregando...</span>
      </header>
      <section class="dn-profile-card">
        <div class="dn-profile-grid">
          <div class="dn-profile-avatar">
            <div id="dnProfileAvatarFallback" class="dn-profile-avatar-fallback">${escapeHTML((profile.displayName || "A").slice(0,1).toUpperCase())}</div>
            <img id="dnProfileAvatar" alt="Imagem do perfil" hidden>
            <span class="dn-profile-muted">Imagem pública do perfil</span>
          </div>
          <div class="dn-profile-fields">
            <div class="dn-profile-field">
              <label for="dnProfileName">Nome de exibição</label>
              <input id="dnProfileName" maxlength="48" required value="${escapeHTML(profile.displayName)}" autocomplete="nickname">
            </div>
            <div class="dn-profile-field">
              <label for="dnProfileAvatarUrl">Imagem (URL HTTPS)</label>
              <input id="dnProfileAvatarUrl" maxlength="2048" type="url" placeholder="https://..." value="${escapeHTML(profile.avatarUrl)}">
            </div>
            <div class="dn-profile-field">
              <label for="dnProfileBio">Biografia</label>
              <textarea id="dnProfileBio" maxlength="500" placeholder="Conte um pouco sobre você e seus estilos de RPG...">${escapeHTML(profile.bio)}</textarea>
            </div>
          </div>
        </div>
        <div class="dn-profile-actions">
          <button class="primary" id="dnProfileSave" type="button">Salvar perfil</button>
        </div>
        <div class="dn-profile-msg" id="dnProfileMessage" role="status"></div>
      </section>

      <section class="dn-profile-card">
        <h3 style="margin:0 0 6px;font-size:15px">Aparência</h3>
        <p class="dn-profile-muted" style="margin:0 0 13px">As preferências serão sincronizadas na conta quando o Firebase estiver configurado.</p>
        <div class="dn-profile-prefs">
          <div class="dn-profile-field">
            <label for="dnProfileTheme">Tema</label>
            <select id="dnProfileTheme">
              <option value="dark">Escuro</option>
              <option value="light">Claro</option>
              <option value="system">Seguir sistema</option>
            </select>
          </div>
          <div class="dn-profile-field">
            <label for="dnProfileDensity">Densidade da interface</label>
            <select id="dnProfileDensity">
              <option value="comfortable">Confortável</option>
              <option value="compact">Compacta</option>
            </select>
          </div>
          <div class="dn-profile-field">
            <label for="dnProfileDice">Estilo dos dados</label>
            <select id="dnProfileDice">
              <option value="classic">Clássico</option>
              <option value="2d">2D</option>
              <option value="3d">3D</option>
            </select>
          </div>
          <div class="dn-profile-field">
            <label for="dnProfileLanguage">Idioma</label>
            <select id="dnProfileLanguage">
              <option value="pt-BR">Português (Brasil)</option>
              <option value="en">English</option>
              <option value="es">Español</option>
            </select>
          </div>
        </div>
      </section>

      <section class="dn-profile-card">
        <h3 style="margin:0 0 6px;font-size:15px">Acessibilidade e privacidade</h3>
        <p class="dn-profile-muted" style="margin:0 0 13px">Controles individuais para reduzir movimento, sons e presença pública.</p>
        <div class="dn-profile-prefs">
          <label class="dn-profile-check"><input id="dnProfileMotion" type="checkbox"><span><strong>Reduzir animações</strong><small>Respeita a preferência de movimento reduzido.</small></span></label>
          <label class="dn-profile-check"><input id="dnProfileSound" type="checkbox"><span><strong>Efeitos sonoros</strong><small>Permite sons de dados e da interface.</small></span></label>
          <label class="dn-profile-check"><input id="dnProfileNotifications" type="checkbox"><span><strong>Notificações no desktop</strong><small>Autoriza notificações quando suportadas pelo navegador.</small></span></label>
          <label class="dn-profile-check"><input id="dnProfileOnline" type="checkbox"><span><strong>Mostrar status online</strong><small>Permite que contatos vejam sua disponibilidade.</small></span></label>
        </div>
        <div class="dn-profile-actions">
          <button class="primary" id="dnProfileSavePrefs" type="button">Salvar preferências</button>
        </div>
        <div class="dn-profile-msg" id="dnProfilePrefsMessage" role="status"></div>
      </section>

      <section class="dn-profile-card">
        <h3 style="margin:0 0 10px;font-size:15px">Dados da conta</h3>
        <div class="dn-profile-meta">
          <span>Identificador: ${escapeHTML(user.uid)}</span>
          <span>E-mail: ${escapeHTML(user.email || "Não informado")}</span>
          <span>Provedor: ${escapeHTML((user.providerData || []).map(item => item.providerId).join(", ") || "Não informado")}</span>
        </div>
      </section>
    </section>
  `;

  const $ = selector => container.querySelector(selector);
  function setMessage(selector, value, type = "") {
    const element = $(selector);
    element.textContent = value;
    element.className = `dn-profile-msg ${type}`;
  }

  function renderAvatar() {
    const image = $("#dnProfileAvatar");
    const fallback = $("#dnProfileAvatarFallback");
    if (profile.avatarUrl) {
      image.src = profile.avatarUrl;
      image.hidden = false;
      fallback.hidden = true;
      image.onerror = () => {
        image.hidden = true;
        fallback.hidden = false;
      };
    } else {
      image.removeAttribute("src");
      image.hidden = true;
      fallback.hidden = false;
      fallback.textContent = (profile.displayName || "A").slice(0, 1).toUpperCase();
    }
  }

  function renderForm() {
    $("#dnProfileName").value = profile.displayName;
    $("#dnProfileAvatarUrl").value = profile.avatarUrl;
    $("#dnProfileBio").value = profile.bio;
    $("#dnProfileTheme").value = preferences.theme;
    $("#dnProfileDensity").value = preferences.density;
    $("#dnProfileDice").value = preferences.diceStyle;
    $("#dnProfileLanguage").value = preferences.language;
    $("#dnProfileMotion").checked = preferences.reducedMotion;
    $("#dnProfileSound").checked = preferences.soundEffects;
    $("#dnProfileNotifications").checked = preferences.desktopNotifications;
    $("#dnProfileOnline").checked = preferences.showOnlineStatus;
    renderAvatar();
  }

  function readPreferences() {
    return normalizePreferences({
      theme: $("#dnProfileTheme").value,
      density: $("#dnProfileDensity").value,
      diceStyle: $("#dnProfileDice").value,
      language: $("#dnProfileLanguage").value,
      reducedMotion: $("#dnProfileMotion").checked,
      soundEffects: $("#dnProfileSound").checked,
      desktopNotifications: $("#dnProfileNotifications").checked,
      showOnlineStatus: $("#dnProfileOnline").checked
    });
  }

  function applyPreferences(next) {
    preferences = normalizePreferences(next);
    document.documentElement.dataset.theme = preferences.theme === "system"
      ? (window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark")
      : preferences.theme;
    document.documentElement.dataset.density = preferences.density;
    document.documentElement.dataset.reducedMotion = String(preferences.reducedMotion);
    document.documentElement.lang = preferences.language;
  }

  async function saveProfile() {
    if (saving || destroyed) return;
    const nextProfile = normalizeProfile({
      displayName: $("#dnProfileName").value,
      avatarUrl: $("#dnProfileAvatarUrl").value,
      bio: $("#dnProfileBio").value
    }, user);
    const validation = validateProfile(nextProfile);
    if (!validation.valid) {
      setMessage("#dnProfileMessage", validation.errors.join(" "), "error");
      return;
    }
    saving = true;
    $("#dnProfileSave").disabled = true;
    try {
      profile = nextProfile;
      saveLocalProfile(user.uid, profile, preferences);
      if (firebaseConfigReady) {
        await updateProfile(user, {
          displayName: profile.displayName,
          photoURL: profile.avatarUrl || null
        });
        await setDoc(doc(db, "profiles", user.uid), {
          ...createProfileDocument({
            userId: user.uid,
            profile,
            preferences,
            now: serverTimestamp()
          }),
          updatedAt: serverTimestamp()
        }, { merge: true });
      }
      renderAvatar();
      setMessage("#dnProfileMessage",
        firebaseConfigReady ? "Perfil salvo e sincronizado com sua conta." : "Perfil salvo no dispositivo. A sincronização será ativada após configurar o Firebase.",
        "success");
      $("#dnProfileSyncState").textContent = firebaseConfigReady ? "Sincronizado" : "Salvo localmente";
    } catch (error) {
      setMessage("#dnProfileMessage", error.message || "Não foi possível salvar o perfil.", "error");
    } finally {
      saving = false;
      $("#dnProfileSave").disabled = false;
    }
  }

  async function savePreferences() {
    if (saving || destroyed) return;
    saving = true;
    $("#dnProfileSavePrefs").disabled = true;
    try {
      preferences = readPreferences();
      applyPreferences(preferences);
      saveLocalProfile(user.uid, profile, preferences);
      if (firebaseConfigReady) {
        await setDoc(doc(db, "profiles", user.uid), {
          ownerId: user.uid,
          preferences,
          updatedAt: serverTimestamp()
        }, { merge: true });
      }
      setMessage("#dnProfilePrefsMessage",
        firebaseConfigReady ? "Preferências salvas e sincronizadas." : "Preferências salvas neste dispositivo; sincronização em nuvem pendente.",
        "success");
      $("#dnProfileSyncState").textContent = firebaseConfigReady ? "Sincronizado" : "Salvo localmente";
    } catch (error) {
      setMessage("#dnProfilePrefsMessage", error.message || "Não foi possível salvar as preferências.", "error");
    } finally {
      saving = false;
      $("#dnProfileSavePrefs").disabled = false;
    }
  }

  $("#dnProfileSave").addEventListener("click", saveProfile);
  $("#dnProfileSavePrefs").addEventListener("click", savePreferences);
  $("#dnProfileAvatarUrl").addEventListener("change", () => {
    const preview = sanitizePreviewUrl($("#dnProfileAvatarUrl").value);
    profile = { ...profile, avatarUrl: preview };
    renderAvatar();
  });

  function sanitizePreviewUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" ? url.toString() : "";
    } catch {
      return "";
    }
  }

  applyPreferences(preferences);
  renderForm();
  $("#dnProfileSyncState").textContent = firebaseConfigReady ? "Conectando..." : "Modo local";

  if (firebaseConfigReady) {
    unsubscribe = onSnapshot(doc(db, "profiles", user.uid), snapshot => {
      if (destroyed || !snapshot.exists()) return;
      const data = snapshot.data();
      if (data.ownerId !== user.uid) return;
      profile = normalizeProfile(data, user);
      preferences = normalizePreferences(data.preferences || preferences);
      saveLocalProfile(user.uid, profile, preferences);
      applyPreferences(preferences);
      renderForm();
      $("#dnProfileSyncState").textContent = "Sincronizado";
    }, error => {
      if (!destroyed) {
        $("#dnProfileSyncState").textContent = "Conexão indisponível";
        setMessage("#dnProfileMessage", error.message || "Não foi possível sincronizar o perfil.", "error");
      }
    });
  } else {
    $("#dnProfileSyncState").textContent = "Aguardando Firebase";
  }

  return {
    refresh() {},
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe?.();
      container.replaceChildren();
    }
  };
}
