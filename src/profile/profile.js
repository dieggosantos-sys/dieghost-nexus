import { updateCurrentUserProfile } from "../auth/auth.js";
import { getUserSettings, saveUserSettings } from "../data/store.js";

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

export function mountProfile({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Não foi possível abrir as configurações da conta.");
  }

  let destroyed = false;
  container.innerHTML = `
    <section class="dn-profile">
      <style>
        .dn-profile{max-width:760px;color:#f5f3ff}.dn-profile-card{padding:24px;background:#202033;border:1px solid #ffffff16;border-radius:14px;margin-bottom:16px}
        .dn-profile label{display:grid;gap:8px;margin:16px 0;color:#c7c3d8;font-size:13px}
        .dn-profile input,.dn-profile select{padding:12px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:white}
        .dn-profile button{padding:11px 16px;border:0;border-radius:8px;background:linear-gradient(110deg,#7953db,#4e7fe4);color:white;cursor:pointer}
        .dn-profile button:disabled{opacity:.6;cursor:wait}.dn-profile-message{font-size:13px;margin-top:12px;min-height:18px}
      </style>
      <div class="dn-eyebrow">DIEGHOST NEXUS / CONTA</div>
      <h2 style="margin:9px 0">Meu perfil</h2>
      <p style="color:#aaa7bf;font-size:13px;line-height:1.7;margin-bottom:20px">Gerencie as informações básicas e as preferências da sua conta.</p>
      <form class="dn-profile-card" id="dnProfileForm">
        <h3>Informações pessoais</h3>
        <label>Nome de exibição<input name="displayName" maxlength="60" required></label>
        <label>E-mail da conta<input value="${escapeHTML(user.email || "")}" disabled></label>
        <button type="submit">Salvar perfil</button>
        <p class="dn-profile-message" id="dnProfileMessage" role="status" aria-live="polite"></p>
      </form>
      <form class="dn-profile-card" id="dnPreferencesForm">
        <h3>Preferências</h3>
        <label>Estilo de interface
          <select name="interfaceStyle"><option value="dark">Escuro</option><option value="system">Seguir sistema</option></select>
        </label>
        <label>Idioma
          <select name="language"><option value="pt-BR">Português (Brasil)</option><option value="en">English</option></select>
        </label>
        <button type="submit">Salvar preferências</button>
        <p class="dn-profile-message" id="dnPreferencesMessage" role="status" aria-live="polite"></p>
      </form>
    </section>`;

  const profileForm = container.querySelector("#dnProfileForm");
  const preferencesForm = container.querySelector("#dnPreferencesForm");

  profileForm.elements.displayName.value = user.displayName || user.email?.split("@")[0] || "";

  profileForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = profileForm.querySelector("button");
    const message = profileForm.querySelector(".dn-profile-message");
    button.disabled = true;
    message.textContent = "Salvando...";
    try {
      await updateCurrentUserProfile(user, {
        displayName: profileForm.elements.displayName.value
      });
      message.textContent = "Perfil atualizado. Algumas áreas podem refletir a mudança após reabrir o painel.";
      message.style.color = "#70d6a0";
    } catch (error) {
      message.textContent = error?.message || "Não foi possível atualizar o perfil.";
      message.style.color = "#ff9caa";
    } finally {
      button.disabled = false;
    }
  });

  async function loadPreferences() {
    const settings = await getUserSettings(user);
    if (destroyed) return;
    preferencesForm.elements.interfaceStyle.value = settings.interfaceStyle || "dark";
    preferencesForm.elements.language.value = settings.language || "pt-BR";
  }

  preferencesForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = preferencesForm.querySelector("button");
    const message = preferencesForm.querySelector(".dn-profile-message");
    button.disabled = true;
    message.textContent = "Salvando...";
    try {
      await saveUserSettings(user, {
        interfaceStyle: preferencesForm.elements.interfaceStyle.value,
        language: preferencesForm.elements.language.value
      });
      message.textContent = "Preferências salvas.";
      message.style.color = "#70d6a0";
    } catch (error) {
      message.textContent = error?.message || "Não foi possível salvar as preferências.";
      message.style.color = "#ff9caa";
    } finally {
      button.disabled = false;
    }
  });

  loadPreferences().catch(error => {
    const message = preferencesForm.querySelector(".dn-profile-message");
    message.textContent = error?.message || "Não foi possível carregar as preferências.";
    message.style.color = "#ff9caa";
  });

  return {
    destroy() {
      destroyed = true;
      container.replaceChildren();
    }
  };
}
