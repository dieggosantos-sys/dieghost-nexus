const STYLE = `
.dn-pwa{display:grid;gap:14px;color:#f5f3ff}
.dn-pwa *{box-sizing:border-box}
.dn-pwa h2{margin:0 0 6px;font-size:21px}
.dn-pwa-muted{color:#a5a2bb;font-size:12px;line-height:1.65}
.dn-pwa-panel{padding:16px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-pwa-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}
.dn-pwa-stat{padding:12px;border-radius:9px;background:#ffffff06}
.dn-pwa-stat strong{display:block;font-size:14px}
.dn-pwa-stat small{display:block;color:#a5a2bb;font-size:10px;margin-top:5px}
.dn-pwa-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.dn-pwa button{padding:10px 14px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:11px;font-weight:800;cursor:pointer}
.dn-pwa button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-pwa button:disabled{opacity:.5;cursor:not-allowed}
.dn-pwa-note{font-size:11px;color:#c9c4dd;line-height:1.7}
`;

function injectStyles() {
  if (document.getElementById("dn-pwa-style")) return;
  const style = document.createElement("style");
  style.id = "dn-pwa-style";
  style.textContent = STYLE;
  document.head.appendChild(style);
}

export function mountPWA({ container } = {}) {
  if (!(container instanceof HTMLElement)) throw new Error("PWA: container inválido.");
  injectStyles();

  let destroyed = false;
  let registration = window.__dieghostServiceWorker || null;
  let installPrompt = window.__dieghostInstallPrompt || null;

  container.innerHTML = `
    <section class="dn-pwa">
      <header>
        <h2>Aplicativo e modo offline</h2>
        <p class="dn-pwa-muted">Instale a DieGhost Nexus no dispositivo e mantenha os arquivos estáticos disponíveis quando a conexão cair.</p>
      </header>
      <section class="dn-pwa-panel">
        <div class="dn-pwa-grid">
          <div class="dn-pwa-stat"><strong id="dnPwaNetwork">Verificando...</strong><small>Conexão</small></div>
          <div class="dn-pwa-stat"><strong id="dnPwaInstalled">Verificando...</strong><small>Instalação</small></div>
          <div class="dn-pwa-stat"><strong id="dnPwaWorker">Verificando...</strong><small>Modo offline</small></div>
          <div class="dn-pwa-stat"><strong id="dnPwaUpdate">Não verificado</strong><small>Atualizações</small></div>
        </div>
        <div class="dn-pwa-actions">
          <button class="primary" id="dnPwaInstall" type="button">Instalar aplicativo</button>
          <button id="dnPwaUpdateCheck" type="button">Verificar atualizações</button>
        </div>
        <p class="dn-pwa-note" id="dnPwaMessage" role="status" style="margin:12px 0 0"></p>
      </section>
      <section class="dn-pwa-panel">
        <h3 style="font-size:14px;margin:0 0 8px">O que funciona offline?</h3>
        <p class="dn-pwa-note" style="margin:0">A estrutura do aplicativo e os módulos JavaScript, CSS e imagens já visitados podem ser carregados do cache. Recursos que dependem de autenticação, Firestore, Storage, voz e sincronização exigem conexão e não são copiados para o cache público do navegador.</p>
      </section>
    </section>
  `;

  const $ = selector => container.querySelector(selector);
  const isInstalled = () => window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  function refresh() {
    $("#dnPwaNetwork").textContent = navigator.onLine ? "Online" : "Offline";
    $("#dnPwaInstalled").textContent = isInstalled() ? "Instalado" : "Navegador";
    $("#dnPwaWorker").textContent = registration?.active ? "Ativo" : "Aguardando";
    $("#dnPwaInstall").disabled = isInstalled() || !installPrompt;
    $("#dnPwaInstall").textContent = isInstalled() ? "Aplicativo instalado" : "Instalar aplicativo";
    if (!("serviceWorker" in navigator)) {
      $("#dnPwaWorker").textContent = "Não suportado";
    }
  }

  async function install() {
    installPrompt = window.__dieghostInstallPrompt || installPrompt;
    if (!installPrompt) {
      $("#dnPwaMessage").textContent = "Seu navegador não disponibilizou a instalação. Use o menu do navegador e escolha Adicionar à tela inicial.";
      return;
    }
    try {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      $("#dnPwaMessage").textContent = choice?.outcome === "accepted"
        ? "Solicitação de instalação aceita."
        : "Instalação não concluída.";
    } catch {
      $("#dnPwaMessage").textContent = "Não foi possível abrir a instalação neste navegador.";
    } finally {
      window.__dieghostInstallPrompt = null;
      installPrompt = null;
      refresh();
    }
  }

  async function update() {
    const button = $("#dnPwaUpdateCheck");
    button.disabled = true;
    try {
      registration ||= await navigator.serviceWorker?.getRegistration("./");
      if (!registration) {
        $("#dnPwaUpdate").textContent = "Indisponível";
        $("#dnPwaMessage").textContent = "O service worker ainda não foi registrado.";
        return;
      }
      await registration.update();
      $("#dnPwaUpdate").textContent = registration.waiting ? "Atualização pronta" : "Atualizado";
      $("#dnPwaMessage").textContent = registration.waiting
        ? "Uma nova versão está pronta. Ela será ativada ao recarregar o aplicativo."
        : "Nenhuma atualização pendente foi encontrada.";
      refresh();
    } catch (error) {
      $("#dnPwaMessage").textContent = error.message || "Não foi possível verificar atualizações.";
    } finally {
      button.disabled = false;
    }
  }

  const onNetworkChange = () => refresh();
  const onInstallAvailable = () => {
    installPrompt = window.__dieghostInstallPrompt;
    refresh();
  };
  const onInstalled = () => {
    installPrompt = null;
    $("#dnPwaMessage").textContent = "DieGhost Nexus instalada no dispositivo.";
    refresh();
  };
  const onUpdate = () => {
    $("#dnPwaUpdate").textContent = "Atualização pronta";
    $("#dnPwaMessage").textContent = "Uma nova versão será ativada ao recarregar o aplicativo.";
  };

  window.addEventListener("online", onNetworkChange);
  window.addEventListener("offline", onNetworkChange);
  window.addEventListener("dieghost:pwa-install-available", onInstallAvailable);
  window.addEventListener("dieghost:pwa-installed", onInstalled);
  window.addEventListener("dieghost:pwa-update", onUpdate);
  $("#dnPwaInstall").addEventListener("click", install);
  $("#dnPwaUpdateCheck").addEventListener("click", update);
  refresh();
  if (!registration && "serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistration("./").then(result => {
      if (destroyed) return;
      registration = result;
      refresh();
    }).catch(() => {});
  }

  return {
    refresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      window.removeEventListener("online", onNetworkChange);
      window.removeEventListener("offline", onNetworkChange);
      window.removeEventListener("dieghost:pwa-install-available", onInstallAvailable);
      window.removeEventListener("dieghost:pwa-installed", onInstalled);
      window.removeEventListener("dieghost:pwa-update", onUpdate);
      $("#dnPwaInstall")?.removeEventListener("click", install);
      $("#dnPwaUpdateCheck")?.removeEventListener("click", update);
      container.replaceChildren();
    }
  };
}
