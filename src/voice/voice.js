import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import { db, firebaseConfigReady } from "../firebase/config.js";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  VOICE_LIMITS,
  canJoinVoiceRoom,
  createPeerKey,
  isStaleVoiceParticipant,
  normalizeVoiceError,
  shouldInitiateOffer
} from "./voice-engine.js";

const RTC_CONFIGURATION = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }
  ]
};

const CSS = `
.dn-voice{display:grid;gap:16px;color:#f5f3ff}
.dn-voice *{box-sizing:border-box}
.dn-voice-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.dn-voice-head h2{margin:0 0 6px;font-size:21px}
.dn-voice-muted{color:#a5a2bb;font-size:12px;line-height:1.6}
.dn-voice-panel{padding:17px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-voice-controls{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:10px;align-items:end}
.dn-voice-controls label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-voice select{width:100%;min-width:0;padding:11px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-voice button{padding:11px 15px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:11px;font-weight:800;cursor:pointer}
.dn-voice button.primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4)}
.dn-voice button.danger{color:#ff9caa;border-color:#ff9caa44}
.dn-voice button:disabled{opacity:.5;cursor:not-allowed}
.dn-voice-status{display:flex;align-items:center;gap:10px;padding:11px 13px;border-radius:9px;background:#ffffff08;color:#c9c4dd;font-size:11px}
.dn-voice-dot{width:8px;height:8px;flex:0 0 8px;border-radius:50%;background:#8a849b}
.dn-voice-dot.connected{background:#61d69a;box-shadow:0 0 12px #61d69a88}
.dn-voice-dot.error{background:#ff899b}
.dn-voice-participants{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:9px}
.dn-voice-person{display:flex;align-items:center;gap:10px;padding:12px;border:1px solid #ffffff16;border-radius:9px;background:#ffffff05}
.dn-voice-avatar{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:#7055c8;font-size:13px;font-weight:900}
.dn-voice-person strong{display:block;font-size:11px;overflow-wrap:anywhere}
.dn-voice-person small{display:block;margin-top:4px;color:#a5a2bb;font-size:9px}
.dn-voice-actions{display:flex;gap:9px;flex-wrap:wrap}
.dn-voice-error{color:#ff9caa;font-size:12px;line-height:1.6}
.dn-voice-note{color:#a5a2bb;font-size:10px;line-height:1.7}
@media(max-width:620px){.dn-voice-controls{grid-template-columns:1fr}.dn-voice-panel{padding:13px}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-voice-style")) return;
  const style = document.createElement("style");
  style.id = "dn-voice-style";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function participantLastSeen(participant) {
  if (participant?.lastSeen?.toMillis) return participant.lastSeen.toMillis();
  return Number(participant?.lastSeen || 0);
}

export function mountVoice({ container, user } = {}) {
  if (!(container instanceof HTMLElement) || !user?.uid) {
    throw new Error("Voz: container ou usuário inválido.");
  }
  injectStyles();

  let campaigns = [];
  let selectedCampaignId = "";
  let participants = [];
  let localStream = null;
  let roomSessionId = "";
  let heartbeat = null;
  let participantUnsubscribe = null;
  let destroyed = false;
  let joining = false;
  let joined = false;
  let muted = false;
  let status = "Desconectado";
  let errorMessage = "";
  let campaignRole = "";
  const peers = new Map();
  const startingPeers = new Set();
  const activeAudioElements = new Map();

  container.innerHTML = `
    <section class="dn-voice">
      <header class="dn-voice-head">
        <div>
          <h2>Sala de voz</h2>
          <p class="dn-voice-muted">Converse por áudio com os participantes da campanha. O microfone só é ativado quando você entra na sala.</p>
        </div>
        <span class="dn-voice-muted" id="dnVoiceCount">0 participantes</span>
      </header>
      <section class="dn-voice-panel">
        <div class="dn-voice-controls">
          <label>Campanha
            <select id="dnVoiceCampaign"><option value="">Carregando campanhas...</option></select>
          </label>
          <button class="primary" id="dnVoiceJoin" type="button">Entrar na sala</button>
          <button class="danger" id="dnVoiceLeave" type="button" disabled>Sair</button>
        </div>
        <div class="dn-voice-status" style="margin-top:14px">
          <span class="dn-voice-dot" id="dnVoiceDot"></span>
          <span id="dnVoiceStatus">Desconectado</span>
        </div>
        <div class="dn-voice-error" id="dnVoiceError" role="status" style="margin-top:9px"></div>
      </section>
      <section class="dn-voice-panel">
        <div class="dn-voice-head"><h3 style="margin:0;font-size:14px">Participantes</h3><span class="dn-voice-muted" id="dnVoiceRoomName">Nenhuma sala ativa</span></div>
        <div class="dn-voice-participants" id="dnVoiceParticipants" style="margin-top:12px">
          <div class="dn-voice-muted">Entre em uma sala para ver os participantes.</div>
        </div>
      </section>
      <section class="dn-voice-panel">
        <div class="dn-voice-actions">
          <button id="dnVoiceMute" type="button" disabled>Silenciar microfone</button>
        </div>
        <p class="dn-voice-note" style="margin:12px 0 0">A chamada usa áudio ponto a ponto (WebRTC). Em algumas redes, será necessário um servidor TURN, que será configurado junto com a infraestrutura Firebase.</p>
      </section>
      <div id="dnVoiceAudio" aria-hidden="true"></div>
    </section>
  `;

  const $ = selector => container.querySelector(selector);
  const campaignSelect = $("#dnVoiceCampaign");

  function setStatus(value, connection = "") {
    status = value;
    $("#dnVoiceStatus").textContent = value;
    $("#dnVoiceDot").className = `dn-voice-dot ${connection}`;
  }

  function setError(value = "") {
    errorMessage = value;
    $("#dnVoiceError").textContent = value;
  }

  function renderParticipants() {
    const visible = participants.filter(participant =>
      participant.sessionId === roomSessionId &&
      !isStaleVoiceParticipant({ lastSeen: participantLastSeen(participant) })
    );
    $("#dnVoiceCount").textContent = `${visible.length} participante(s)`;
    $("#dnVoiceRoomName").textContent = joined ? "Sala ao vivo" : "Nenhuma sala ativa";
    $("#dnVoiceParticipants").innerHTML = visible.length
      ? visible.map(participant => `
        <article class="dn-voice-person">
          <div class="dn-voice-avatar">${escapeHTML((participant.userId || "?").slice(0, 1).toUpperCase())}</div>
          <div>
            <strong>${escapeHTML(participant.userId)} ${participant.userId === user.uid ? "(você)" : ""}</strong>
            <small>${participant.muted ? "Microfone silenciado" : "Microfone ativo"}</small>
          </div>
        </article>
      `).join("")
      : '<div class="dn-voice-muted">Nenhum participante conectado.</div>';
  }

  function updateControls() {
    $("#dnVoiceJoin").disabled = joining || joined || !selectedCampaignId;
    $("#dnVoiceJoin").textContent = joining ? "Entrando..." : "Entrar na sala";
    $("#dnVoiceLeave").disabled = !joined;
    $("#dnVoiceMute").disabled = !joined;
    $("#dnVoiceMute").textContent = muted ? "Ativar microfone" : "Silenciar microfone";
    campaignSelect.disabled = joined || joining;
  }

  function roomRefs() {
    const room = doc(db, "campaigns", selectedCampaignId, "voiceRooms", "main");
    const presence = collection(db, "campaigns", selectedCampaignId, "voiceRooms", "main", "participants");
    return { room, presence };
  }

  function closePeer(remoteUid) {
    const peer = peers.get(remoteUid);
    if (!peer) return;
    peer.connectionUnsubscribe?.();
    peer.candidateUnsubscribe?.();
    peer.pc.ontrack = null;
    peer.pc.onicecandidate = null;
    peer.pc.close();
    const audio = activeAudioElements.get(remoteUid);
    audio?.remove();
    activeAudioElements.delete(remoteUid);
    peers.delete(remoteUid);
    startingPeers.delete(remoteUid);
  }

  function renderPeerAudio(remoteUid, stream) {
    let audio = activeAudioElements.get(remoteUid);
    if (!audio) {
      audio = document.createElement("audio");
      audio.autoplay = true;
      audio.playsInline = true;
      audio.dataset.peer = remoteUid;
      $("#dnVoiceAudio").appendChild(audio);
      activeAudioElements.set(remoteUid, audio);
    }
    audio.srcObject = stream;
    audio.play().catch(() => {
      setError("Clique na página para permitir a reprodução do áudio recebido.");
    });
  }

  async function flushCandidates(peer) {
    if (!peer.pc.remoteDescription) return;
    const pending = peer.pendingCandidates.splice(0);
    for (const candidate of pending) {
      try { await peer.pc.addIceCandidate(candidate); } catch {}
    }
  }

  async function sendLocalCandidate(peer, remoteUid, candidate) {
    if (!candidate || destroyed) return;
    if (!peer.connectionReady) {
      peer.pendingLocalCandidates.push(candidate);
      return;
    }
    await addDoc(collection(peer.connectionRef, "candidates"), {
      fromUid: user.uid,
      toUid: remoteUid,
      candidate: candidate.toJSON(),
      createdAt: serverTimestamp()
    });
  }

  async function flushLocalCandidates(peer, remoteUid) {
    if (!peer.connectionReady) return;
    const pending = peer.pendingLocalCandidates.splice(0);
    for (const candidate of pending) {
      await sendLocalCandidate(peer, remoteUid, candidate);
    }
  }

  async function ensurePeer(remoteUid) {
    if (!joined || destroyed || remoteUid === user.uid ||
        peers.has(remoteUid) || startingPeers.has(remoteUid)) return;
    if (peers.size >= VOICE_LIMITS.maxParticipants - 1) {
      setError(`A sala suporta até ${VOICE_LIMITS.maxParticipants} participantes.`);
      return;
    }
    startingPeers.add(remoteUid);
    try {
      const connectionId = `${roomSessionId}_${createPeerKey(user.uid, remoteUid)}`;
      const connectionRef = doc(db, "campaigns", selectedCampaignId, "voiceRooms", "main", "connections", connectionId);
      const candidateCollection = collection(connectionRef, "candidates");
      const pc = new RTCPeerConnection(RTC_CONFIGURATION);
      const peer = {
        pc,
        connectionRef,
        pendingCandidates: [],
        pendingLocalCandidates: [],
        connectionReady: false,
        seenCandidates: new Set(),
        connectionUnsubscribe: null,
        candidateUnsubscribe: null
      };
      peers.set(remoteUid, peer);
      for (const track of localStream.getTracks()) {
        pc.addTrack(track, localStream);
      }
      pc.ontrack = event => {
        const stream = event.streams?.[0] || new MediaStream([event.track]);
        renderPeerAudio(remoteUid, stream);
      };
      pc.onicecandidate = async event => {
        if (!event.candidate || destroyed) return;
        try {
          await sendLocalCandidate(peer, remoteUid, event.candidate);
        } catch (error) {
          if (!destroyed) setError(error.message || "Falha ao enviar candidato de rede.");
        }
      };
      pc.onconnectionstatechange = () => {
        if (destroyed || !peers.has(remoteUid)) return;
        if (pc.connectionState === "failed") {
          setError(`Não foi possível conectar o áudio com ${remoteUid}. A rede pode exigir TURN.`);
        }
      };

      const isOfferer = shouldInitiateOffer(user.uid, remoteUid);
      function watchPeerCandidates() {
        if (peer.candidateUnsubscribe || destroyed) return;
        peer.candidateUnsubscribe = onSnapshot(
          query(candidateCollection, where("toUid", "==", user.uid), limit(100)),
          snapshot => {
            for (const item of snapshot.docs) {
              if (peer.seenCandidates.has(item.id)) continue;
              peer.seenCandidates.add(item.id);
              const data = item.data();
              if (data.fromUid !== remoteUid || !data.candidate) continue;
              const candidate = new RTCIceCandidate(data.candidate);
              if (pc.remoteDescription) {
                pc.addIceCandidate(candidate).catch(() => {});
              } else {
                peer.pendingCandidates.push(candidate);
              }
            }
          },
          error => {
            if (!destroyed) setError(error.message || "Falha ao receber dados de conexão.");
          }
        );
      }

      peer.connectionUnsubscribe = onSnapshot(connectionRef, async snapshot => {
        if (destroyed || !peers.has(remoteUid) || !snapshot.exists()) return;
        watchPeerCandidates();
        const data = snapshot.data();
        try {
          if (isOfferer) {
            if (data.offerer !== user.uid || data.answerer !== remoteUid) return;
            if (data.answer && !pc.remoteDescription) {
              await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
              await flushCandidates(peer);
            }
          } else {
            if (data.offerer !== remoteUid || data.answerer !== user.uid) return;
            if (data.offer && !pc.remoteDescription) {
              await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
              await flushCandidates(peer);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await updateDoc(connectionRef, {
                answer: pc.localDescription.toJSON(),
                answeredAt: serverTimestamp()
              });
              peer.connectionReady = true;
              await flushLocalCandidates(peer, remoteUid);
            }
          }
        } catch (error) {
          if (!destroyed) setError(error.message || "Falha ao negociar áudio.");
        }
      }, error => {
        if (!destroyed) setError(error.message || "Falha ao acompanhar conexão.");
      });

      if (isOfferer) {
        const existing = await getDoc(connectionRef);
        if (!existing.exists()) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await setDoc(connectionRef, {
            campaignId: selectedCampaignId,
            roomId: "main",
            sessionId: roomSessionId,
            offerer: user.uid,
            answerer: remoteUid,
            offer: pc.localDescription.toJSON(),
            createdAt: serverTimestamp()
          });
        }
        peer.connectionReady = true;
        await flushLocalCandidates(peer, remoteUid);
      }
    } catch (error) {
      closePeer(remoteUid);
      if (!destroyed) setError(error.message || "Não foi possível preparar a conexão de áudio.");
    } finally {
      startingPeers.delete(remoteUid);
    }
  }

  function watchParticipants(presence) {
    participantUnsubscribe?.();
    const participantQuery = query(
      presence,
      where("sessionId", "==", roomSessionId)
    );
    participantUnsubscribe = onSnapshot(participantQuery, snapshot => {
      if (destroyed || !joined) return;
      const now = Date.now();
      participants = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      const active = participants.filter(item =>
        !isStaleVoiceParticipant({ lastSeen: participantLastSeen(item) }, now)
      );
      renderParticipants();
      const activeIds = new Set(active.map(item => item.userId));
      for (const remoteUid of peers.keys()) {
        if (!activeIds.has(remoteUid)) closePeer(remoteUid);
      }
      for (const remoteUid of activeIds) {
        if (remoteUid !== user.uid) ensurePeer(remoteUid);
      }
    }, error => {
      if (!destroyed) setError(error.message || "Não foi possível carregar a sala de voz.");
    });
  }

  async function cleanupStalePresence(presence) {
    const snapshot = await getDocs(presence);
    const stale = snapshot.docs.filter(item =>
      isStaleVoiceParticipant({ lastSeen: participantLastSeen(item.data()) })
    );
    await Promise.all(stale.map(item => deleteDoc(item.ref).catch(() => {})));
  }

  async function join() {
    if (joining || joined || !selectedCampaignId || destroyed) return;
    if (!firebaseConfigReady) {
      setError("Configure o Firebase antes de entrar em uma sala de voz.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      setError("Este navegador não oferece suporte a WebRTC ou acesso ao microfone.");
      return;
    }
    joining = true;
    updateControls();
    setError("");
    setStatus("Solicitando acesso ao microfone...");
    try {
      const { room, presence } = roomRefs();
      const [campaignSnapshot, membershipSnapshot] = await Promise.all([
        getDoc(doc(db, "campaigns", selectedCampaignId)),
        getDoc(doc(db, "campaigns", selectedCampaignId, "members", user.uid))
      ]);
      const campaignData = campaignSnapshot.data();
      const membership = membershipSnapshot.data();
      if (!canJoinVoiceRoom({
        userId: user.uid,
        campaign: campaignData,
        membership
      })) {
        throw new Error("Somente membros ativos podem entrar na sala.");
      }
      campaignRole = membership.role;
      await cleanupStalePresence(presence);

      const media = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });
      if (destroyed) {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      localStream = media;

      roomSessionId = await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(room);
        const now = Date.now();
        const current = snapshot.exists() ? snapshot.data() : null;
        const updatedAt = current?.updatedAt?.toMillis?.() || 0;
        const currentSessionActive = current?.status === "active" &&
          current?.sessionId && now - updatedAt <= VOICE_LIMITS.staleAfterMs;
        const sessionId = currentSessionActive
          ? current.sessionId
          : globalThis.crypto.randomUUID();
        transaction.set(room, {
          campaignId: selectedCampaignId,
          createdBy: current?.createdBy || user.uid,
          status: "active",
          sessionId,
          updatedAt: serverTimestamp()
        }, { merge: true });
        return sessionId;
      });

      const currentParticipants = await getDocs(query(
        presence,
        where("sessionId", "==", roomSessionId)
      ));
      const otherParticipantCount = currentParticipants.docs.filter(item => item.id !== user.uid).length;
      if (otherParticipantCount >= VOICE_LIMITS.maxParticipants - 1) {
        throw new Error(`A sala já atingiu o limite de ${VOICE_LIMITS.maxParticipants} participantes.`);
      }
      const participantRef = doc(presence, user.uid);
      await setDoc(participantRef, {
        userId: user.uid,
        role: campaignRole,
        sessionId: roomSessionId,
        muted: false,
        joinedAt: serverTimestamp(),
        lastSeen: serverTimestamp()
      });
      joined = true;
      muted = false;
      watchParticipants(presence);
      heartbeat = window.setInterval(async () => {
        if (!joined || destroyed) return;
        try {
          await updateDoc(participantRef, { lastSeen: serverTimestamp() });
          await updateDoc(room, { updatedAt: serverTimestamp() });
        } catch (error) {
          if (!destroyed) setError(error.message || "A conexão da sala foi interrompida.");
        }
      }, VOICE_LIMITS.heartbeatMs);
      setStatus("Conectado à sala de voz", "connected");
      updateControls();
      renderParticipants();
    } catch (error) {
      localStream?.getTracks().forEach(track => track.stop());
      localStream = null;
      joined = false;
      setStatus("Desconectado", "error");
      setError(normalizeVoiceError(error));
    } finally {
      joining = false;
      updateControls();
    }
  }

  async function leave() {
    if (!joined && !localStream) return;
    const { presence, room } = roomRefs();
    joined = false;
    if (heartbeat !== null) window.clearInterval(heartbeat);
    heartbeat = null;
    participantUnsubscribe?.();
    participantUnsubscribe = null;
    for (const remoteUid of [...peers.keys()]) closePeer(remoteUid);
    localStream?.getTracks().forEach(track => track.stop());
    localStream = null;
    try {
      await deleteDoc(doc(presence, user.uid));
      const remaining = await getDocs(query(
        presence,
        where("sessionId", "==", roomSessionId)
      ));
      if (remaining.empty) {
        await updateDoc(room, {
          status: "idle",
          updatedAt: serverTimestamp()
        });
      } else {
        await updateDoc(room, { updatedAt: serverTimestamp() });
      }
    } catch {}
    participants = [];
    participantIndex.clear();
    roomSessionId = "";
    muted = false;
    setStatus("Desconectado");
    updateControls();
    renderParticipants();
  }

  async function toggleMute() {
    if (!joined || !localStream) return;
    muted = !muted;
    for (const track of localStream.getAudioTracks()) track.enabled = !muted;
    try {
      await updateDoc(doc(db, "campaigns", selectedCampaignId, "voiceRooms", "main", "participants", user.uid), {
        muted
      });
    } catch (error) {
      setError(error.message || "Não foi possível atualizar o microfone.");
    }
    updateControls();
    renderParticipants();
  }

  async function initialize() {
    if (!firebaseConfigReady) {
      campaignSelect.innerHTML = '<option value="">Configure o Firebase para ativar a voz</option>';
      setStatus("Aguardando Firebase");
      setError("A sala de voz será ativada após a configuração do Firebase.");
      updateControls();
      return;
    }
    try {
      campaigns = await listCampaignsForUser(user.uid);
      if (destroyed) return;
      campaignSelect.innerHTML = campaigns.length
        ? campaigns.map(campaign => `<option value="${escapeHTML(campaign.id)}">${escapeHTML(campaign.name)}</option>`).join("")
        : '<option value="">Nenhuma campanha disponível</option>';
      selectedCampaignId = campaigns[0]?.id || "";
      campaignSelect.value = selectedCampaignId;
      updateControls();
      if (!campaigns.length) {
        setError("Crie ou entre em uma campanha para iniciar uma sala de voz.");
      }
    } catch (error) {
      setError(error.message || "Não foi possível carregar as campanhas.");
      setStatus("Conexão indisponível", "error");
    }
  }

  const handleCampaignChange = () => {
    selectedCampaignId = campaignSelect.value;
    const campaign = campaigns.find(item => item.id === selectedCampaignId);
    campaignRole = campaign?.membershipRole || "";
    updateControls();
  };
  const handleBeforeUnload = () => {
    localStream?.getTracks().forEach(track => track.stop());
    if (heartbeat !== null) window.clearInterval(heartbeat);
  };

  $("#dnVoiceJoin").addEventListener("click", join);
  $("#dnVoiceLeave").addEventListener("click", leave);
  $("#dnVoiceMute").addEventListener("click", toggleMute);
  campaignSelect.addEventListener("change", handleCampaignChange);
  window.addEventListener("beforeunload", handleBeforeUnload);
  initialize();

  return {
    async leave() {
      await leave();
    },
    destroy() {
      if (destroyed) return;
      void leave();
      destroyed = true;
      if (heartbeat !== null) window.clearInterval(heartbeat);
      participantUnsubscribe?.();
      for (const remoteUid of [...peers.keys()]) closePeer(remoteUid);
      localStream?.getTracks().forEach(track => track.stop());
      campaignSelect.removeEventListener("change", handleCampaignChange);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      container.replaceChildren();
    }
  };
}
