import {
  AMBIENCE_PRESETS,
  normalizeAmbienceSettings
} from "./ambience-engine.js";

const STYLE = `
.dn-ambience{display:grid;gap:15px;color:#f5f3ff}
.dn-ambience *{box-sizing:border-box}
.dn-ambience h2{margin:0 0 6px;font-size:21px}
.dn-ambience-muted{font-size:12px;color:#a5a2bb;line-height:1.65}
.dn-ambience-panel{padding:17px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-ambience-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}
.dn-ambience-field{display:grid;gap:7px}
.dn-ambience-field label{font-size:10px;font-weight:800;color:#c9c4dd}
.dn-ambience select{padding:11px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-ambience input[type=range]{width:100%;accent-color:#9670ff}
.dn-ambience-buttons{display:flex;gap:9px;flex-wrap:wrap;margin-top:15px}
.dn-ambience button{padding:11px 16px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:11px;font-weight:800;cursor:pointer}
.dn-ambience button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-ambience button:disabled{opacity:.5;cursor:not-allowed}
.dn-ambience-status{display:flex;align-items:center;gap:9px;margin-top:13px;padding:11px;border-radius:9px;background:#ffffff08;font-size:11px;color:#c9c4dd}
.dn-ambience-dot{width:8px;height:8px;border-radius:50%;background:#807b91}
.dn-ambience-dot.playing{background:#5dd89a;box-shadow:0 0 10px #5dd89a88}
.dn-ambience-scene{display:grid;place-items:center;min-height:170px;border-radius:10px;background:radial-gradient(circle at 50% 20%,#4d3e80 0,#24213d 40%,#11111d 100%);overflow:hidden;position:relative}
.dn-ambience-scene:before,.dn-ambience-scene:after{content:"";position:absolute;border:1px solid #ffffff1a;border-radius:50%;width:190px;height:190px;animation:dnAmbiencePulse 8s ease-in-out infinite}
.dn-ambience-scene:after{width:260px;height:260px;animation-delay:-4s}
.dn-ambience-scene span{position:relative;z-index:1;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#eee5ff}
@keyframes dnAmbiencePulse{0%,100%{transform:scale(.8);opacity:.1}50%{transform:scale(1.2);opacity:.5}}
@media(prefers-reduced-motion:reduce){.dn-ambience-scene:before,.dn-ambience-scene:after{animation:none}}
@media(max-width:600px){.dn-ambience-controls{grid-template-columns:1fr}.dn-ambience-panel{padding:13px}}
`;

function injectStyles() {
  if (document.getElementById("dn-ambience-style")) return;
  const style = document.createElement("style");
  style.id = "dn-ambience-style";
  style.textContent = STYLE;
  document.head.appendChild(style);
}

function createNoiseBuffer(context) {
  const length = context.sampleRate * 5;
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const channel = buffer.getChannelData(0);
  let previous = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    previous = (previous + 0.02 * white) / 1.02;
    channel[i] = previous * 3.5;
  }
  return buffer;
}

export function mountAmbience({ container } = {}) {
  if (!(container instanceof HTMLElement)) throw new Error("Ambientes: container inválido.");
  injectStyles();

  let context = null;
  let master = null;
  let activeNodes = [];
  let timers = [];
  let playing = false;
  let destroyed = false;
  let settings = normalizeAmbienceSettings(readSettings());

  container.innerHTML = `
    <section class="dn-ambience">
      <header>
        <h2>Ambientes sonoros</h2>
        <p class="dn-ambience-muted">Atmosferas geradas em tempo real pelo navegador. Nenhum áudio externo é baixado ou armazenado.</p>
      </header>
      <section class="dn-ambience-panel">
        <div class="dn-ambience-controls">
          <div class="dn-ambience-field">
            <label for="dnAmbiencePreset">Ambiente</label>
            <select id="dnAmbiencePreset">${Object.entries(AMBIENCE_PRESETS).map(([key,value])=>`<option value="${key}">${value.label}</option>`).join("")}</select>
          </div>
          <div class="dn-ambience-field">
            <label for="dnAmbienceVolume">Volume <span id="dnAmbienceVolumeText"></span></label>
            <input id="dnAmbienceVolume" type="range" min="0" max="1" step="0.01">
          </div>
          <div class="dn-ambience-field">
            <label for="dnAmbienceRate">Velocidade / variação <span id="dnAmbienceRateText"></span></label>
            <input id="dnAmbienceRate" type="range" min="0.5" max="1.5" step="0.05">
          </div>
          <label class="dn-ambience-field" style="grid-template-columns:auto 1fr;align-items:center">
            <input id="dnAmbienceMuted" type="checkbox" style="width:auto">
            <span>Silenciar</span>
          </label>
        </div>
        <div class="dn-ambience-buttons">
          <button id="dnAmbiencePlay" class="primary" type="button">Iniciar ambiente</button>
          <button id="dnAmbienceStop" type="button" disabled>Parar</button>
        </div>
        <div class="dn-ambience-status"><span class="dn-ambience-dot" id="dnAmbienceDot"></span><span id="dnAmbienceStatus">Áudio parado</span></div>
      </section>
      <div class="dn-ambience-scene"><span id="dnAmbienceSceneLabel">Aguardando ambiente</span></div>
      <section class="dn-ambience-panel">
        <h3 style="margin:0 0 7px;font-size:13px">Dica para o mestre</h3>
        <p class="dn-ambience-muted" style="margin:0">Ajuste o volume geral e mantenha a aba aberta durante a sessão. O áudio usa Web Audio API e pode pausar quando o navegador suspender a aba. Clique em Iniciar para liberar o áudio após a interação do usuário.</p>
      </section>
    </section>
  `;

  const $ = selector => container.querySelector(selector);
  $("#dnAmbiencePreset").value = settings.preset;
  $("#dnAmbienceVolume").value = settings.volume;
  $("#dnAmbienceRate").value = settings.rate;
  $("#dnAmbienceMuted").checked = settings.muted;

  function readSettings() {
    try { return JSON.parse(localStorage.getItem("dieghost-nexus:v1:ambience") || "{}"); }
    catch { return {}; }
  }

  function persist() {
    try { localStorage.setItem("dieghost-nexus:v1:ambience", JSON.stringify(settings)); } catch {}
  }

  function renderStatus() {
    const label = AMBIENCE_PRESETS[settings.preset].label;
    $("#dnAmbienceStatus").textContent = playing ? `Reproduzindo: ${label}` : "Áudio parado";
    $("#dnAmbienceDot").className = `dn-ambience-dot ${playing ? "playing" : ""}`;
    $("#dnAmbienceSceneLabel").textContent = playing ? label : "Aguardando ambiente";
    $("#dnAmbiencePlay").disabled = playing || destroyed;
    $("#dnAmbienceStop").disabled = !playing;
    $("#dnAmbiencePlay").textContent = playing ? "Ambiente ativo" : "Iniciar ambiente";
    $("#dnAmbienceVolumeText").textContent = `${Math.round(settings.volume * 100)}%`;
    $("#dnAmbienceRateText").textContent = `${settings.rate.toFixed(2)}×`;
  }

  function registerNode(node) {
    activeNodes.push(node);
    return node;
  }

  function attachNoise({ filterType = "lowpass", frequency = 1000, gain = 0.08, q = 0.7, rate = 1 } = {}) {
    const source = registerNode(context.createBufferSource());
    source.buffer = createNoiseBuffer(context);
    source.loop = true;
    source.playbackRate.value = rate;
    const filter = registerNode(context.createBiquadFilter());
    filter.type = filterType;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const level = registerNode(context.createGain());
    level.gain.value = gain;
    source.connect(filter).connect(level).connect(master);
    source.start();
  }

  function attachDrone({ frequency = 80, type = "sine", gain = 0.035, rate = 1 } = {}) {
    const osc = registerNode(context.createOscillator());
    osc.type = type;
    osc.frequency.value = frequency;
    const filter = registerNode(context.createBiquadFilter());
    filter.type = "lowpass";
    filter.frequency.value = 700;
    const level = registerNode(context.createGain());
    level.gain.value = gain;
    osc.connect(filter).connect(level).connect(master);
    osc.start();
    const lfo = registerNode(context.createOscillator());
    lfo.frequency.value = 0.08 * rate;
    const lfoGain = registerNode(context.createGain());
    lfoGain.gain.value = frequency * 0.08;
    lfo.connect(lfoGain).connect(osc.frequency);
    lfo.start();
  }

  function shortTone({ frequency = 500, duration = 0.3, gain = 0.025, type = "sine" } = {}) {
    if (!playing || !context || !master) return;
    const osc = context.createOscillator();
    const level = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, context.currentTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, frequency * 0.65), context.currentTime + duration);
    level.gain.setValueAtTime(0.0001, context.currentTime);
    level.gain.exponentialRampToValueAtTime(gain, context.currentTime + 0.025);
    level.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
    osc.connect(level).connect(master);
    osc.start();
    osc.stop(context.currentTime + duration + 0.03);
    osc.onended = () => {
      osc.disconnect();
      level.disconnect();
    };
  }

  function addAmbientEvents(preset) {
    if (preset === "forest") {
      timers.push(window.setInterval(() => {
        shortTone({
          frequency: 1400 + Math.random() * 1500,
          duration: 0.18 + Math.random() * 0.28,
          gain: 0.018 + Math.random() * 0.012,
          type: "sine"
        });
      }, 4200 / settings.rate));
    }
    if (preset === "rain" || preset === "ocean" || preset === "dungeon") {
      timers.push(window.setInterval(() => {
        shortTone({
          frequency: 300 + Math.random() * 1100,
          duration: 0.12 + Math.random() * 0.22,
          gain: preset === "rain" ? 0.012 : 0.008,
          type: "sine"
        });
      }, 650 / settings.rate));
    }
    if (preset === "fire" || preset === "tavern") {
      timers.push(window.setInterval(() => {
        shortTone({
          frequency: 90 + Math.random() * 300,
          duration: 0.035 + Math.random() * 0.08,
          gain: 0.035 + Math.random() * 0.02,
          type: "triangle"
        });
      }, 180 / settings.rate));
    }
  }

  function clearAudio() {
    for (const timer of timers) window.clearInterval(timer);
    timers = [];
    for (const node of activeNodes) {
      try { node.stop?.(); } catch {}
      try { node.disconnect?.(); } catch {}
    }
    activeNodes = [];
    if (master) {
      try { master.disconnect(); } catch {}
      master = null;
    }
  }

  function buildPreset(preset) {
    const config = AMBIENCE_PRESETS[preset];
    master = context.createGain();
    master.gain.value = settings.muted ? 0 : settings.volume;
    master.connect(context.destination);

    if (preset === "rain") {
      attachNoise({ filterType: "highpass", frequency: 450, gain: 0.16, rate: settings.rate });
      attachNoise({ filterType: "lowpass", frequency: 1400, gain: 0.08, rate: settings.rate });
    } else if (preset === "forest") {
      attachNoise({ filterType: "bandpass", frequency: 380, gain: 0.13, rate: settings.rate });
      attachNoise({ filterType: "lowpass", frequency: 1300, gain: 0.035, rate: settings.rate * 0.8 });
      attachDrone({ frequency: 62, gain: 0.015, rate: settings.rate });
    } else if (preset === "wind") {
      attachNoise({ filterType: "lowpass", frequency: 600, gain: 0.17, rate: settings.rate });
      attachDrone({ frequency: 48, gain: 0.035, rate: settings.rate });
    } else if (preset === "fire") {
      attachNoise({ filterType: "bandpass", frequency: 2200, gain: 0.12, q: 1.1, rate: settings.rate });
      attachNoise({ filterType: "lowpass", frequency: 800, gain: 0.04, rate: settings.rate });
    } else if (preset === "ocean") {
      attachNoise({ filterType: "lowpass", frequency: 500, gain: 0.18, rate: settings.rate * 0.55 });
      attachDrone({ frequency: 55, gain: 0.025, rate: settings.rate });
    } else if (preset === "space") {
      attachDrone({ frequency: 42, type: "sine", gain: 0.045, rate: settings.rate });
      attachDrone({ frequency: 84, type: "triangle", gain: 0.018, rate: settings.rate * 0.7 });
    } else if (preset === "dungeon") {
      attachNoise({ filterType: "lowpass", frequency: 420, gain: 0.11, rate: settings.rate });
      attachDrone({ frequency: 36, gain: 0.03, rate: settings.rate });
    } else if (preset === "tavern") {
      attachNoise({ filterType: "bandpass", frequency: 650, gain: 0.07, rate: settings.rate });
      attachNoise({ filterType: "lowpass", frequency: 1500, gain: 0.03, rate: settings.rate * 0.8 });
    }
    addAmbientEvents(preset);
    master.gain.setTargetAtTime(settings.muted ? 0 : settings.volume, context.currentTime, 0.15);
  }

  async function start() {
    if (playing || destroyed) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      $("#dnAmbienceStatus").textContent = "Web Audio API não suportada.";
      return;
    }
    try {
      context ||= new AudioContextClass();
      await context.resume();
      playing = true;
      buildPreset(settings.preset);
      renderStatus();
    } catch (error) {
      playing = false;
      $("#dnAmbienceStatus").textContent = error.message || "Não foi possível iniciar o áudio.";
      renderStatus();
    }
  }

  async function stop() {
    if (!playing && !context) return;
    playing = false;
    clearAudio();
    if (context?.state === "running") {
      try { await context.suspend(); } catch {}
    }
    renderStatus();
  }

  async function changePreset() {
    settings = normalizeAmbienceSettings({ ...settings, preset: $("#dnAmbiencePreset").value });
    persist();
    if (playing) {
      clearAudio();
      buildPreset(settings.preset);
    }
    renderStatus();
  }

  function updateControls() {
    const previousRate = settings.rate;
    settings = normalizeAmbienceSettings({
      ...settings,
      volume: Number($("#dnAmbienceVolume").value),
      rate: Number($("#dnAmbienceRate").value),
      muted: $("#dnAmbienceMuted").checked
    });
    persist();
    if (master && context) {
      master.gain.setTargetAtTime(settings.muted ? 0 : settings.volume, context.currentTime, 0.08);
    }
    if (playing && settings.rate !== previousRate) {
      clearAudio();
      buildPreset(settings.preset);
    }
    renderStatus();
  }

  const onPreset = () => { void changePreset(); };
  const onSettings = () => updateControls();
  $("#dnAmbiencePlay").addEventListener("click", start);
  $("#dnAmbienceStop").addEventListener("click", stop);
  $("#dnAmbiencePreset").addEventListener("change", onPreset);
  $("#dnAmbienceVolume").addEventListener("input", onSettings);
  $("#dnAmbienceRate").addEventListener("input", onSettings);
  $("#dnAmbienceMuted").addEventListener("change", onSettings);
  renderStatus();

  return {
    async stop() { await stop(); },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      playing = false;
      clearAudio();
      context?.close?.().catch(() => {});
      context = null;
      $("#dnAmbiencePlay")?.removeEventListener("click", start);
      $("#dnAmbienceStop")?.removeEventListener("click", stop);
      $("#dnAmbiencePreset")?.removeEventListener("change", onPreset);
      $("#dnAmbienceVolume")?.removeEventListener("input", onSettings);
      $("#dnAmbienceRate")?.removeEventListener("input", onSettings);
      $("#dnAmbienceMuted")?.removeEventListener("change", onSettings);
      container.replaceChildren();
    }
  };
}
