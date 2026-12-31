import {
  listCampaignMembers,
  changeCampaignMemberRole,
  changeCampaignMemberStatus,
  removeCampaignMember,
  createCampaignInvitation,
  listCampaignInvitations,
  revokeCampaignInvitation
} from "./campaign-firestore.js";

const ROLE_LABELS = {
  owner: "Proprietário",
  gm: "Mestre",
  co_gm: "Co-mestre",
  player: "Jogador",
  spectator: "Espectador"
};
const STATUS_LABELS = { active: "Ativo", suspended: "Suspenso" };

const CSS = `
.dn-members-panel{color:#f5f3ff;width:100%;padding:18px;border:1px solid #ffffff18;border-radius:14px;background:#191927;margin-bottom:20px;box-sizing:border-box}
.dn-members-panel *{box-sizing:border-box}
.dn-members-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:18px}
.dn-members-header h3{margin:0 0 6px;font-size:18px}
.dn-members-muted{color:#a5a2bb;font-size:12px;line-height:1.6}
.dn-members-section{margin-top:18px;padding-top:16px;border-top:1px solid #ffffff18}
.dn-members-section h4{margin:0 0 12px;font-size:14px}
.dn-member-list{display:grid;gap:9px}
.dn-member-row,.dn-invite-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px;border:1px solid #ffffff14;border-radius:9px;background:#ffffff06}
.dn-member-identity{min-width:150px;flex:1}
.dn-member-identity strong{display:block;font-size:12px;overflow-wrap:anywhere}
.dn-member-identity small{display:block;margin-top:4px;color:#a5a2bb;font-size:10px}
.dn-member-controls{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.dn-members-panel select,.dn-members-panel input{min-width:0;padding:9px;border:1px solid #ffffff20;border-radius:7px;background:#11111d;color:#fff;font:inherit;font-size:11px}
.dn-members-panel button{padding:9px 11px;border:1px solid #ffffff22;border-radius:7px;background:#ffffff0a;color:#fff;font-size:11px;cursor:pointer}
.dn-members-panel button.primary{background:#7055c8;border-color:#8066dc}
.dn-members-panel button.danger{color:#ff9caa;border-color:#ff9caa44}
.dn-members-panel button:disabled{opacity:.55;cursor:wait}
.dn-members-form{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;align-items:end}
.dn-members-form label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:700}
.dn-members-form button{min-height:34px}
.dn-members-message{margin:10px 0;font-size:12px;line-height:1.6}
.dn-members-message.error{color:#ff9caa}
.dn-members-message.success{color:#8ee4b0}
.dn-members-empty{padding:18px;border:1px dashed #ffffff22;border-radius:9px;color:#a5a2bb;font-size:12px;text-align:center}
.dn-invite-link{display:grid;gap:7px;margin-top:12px}
.dn-invite-link input{width:100%;font-size:10px}
.dn-invite-meta{color:#a5a2bb;font-size:10px}
@media(max-width:620px){.dn-members-form{grid-template-columns:1fr}.dn-members-panel{padding:13px}.dn-member-controls{width:100%}.dn-member-controls select{flex:1}}
`;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function injectStyles() {
  if (document.getElementById("dn-members-styles")) return;
  const style = document.createElement("style");
  style.id = "dn-members-styles";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function formatDate(value) {
  const date = new Date(Number(value));
  return Number.isFinite(date.getTime()) ? date.toLocaleString("pt-BR") : "Data indisponível";
}

function invitationStatus(invite) {
  if (invite.status === "active" && Number(invite.expiresAt) <= Date.now()) return "Expirado";
  return ({ active: "Ativo", revoked: "Revogado", exhausted: "Esgotado" })[invite.status] || "Inválido";
}

export function buildCampaignInvitationUrl(baseUrl, invitation) {
  const url = new URL(baseUrl);
  url.searchParams.set("dnCampaign", invitation.campaignId);
  url.searchParams.set("dnInvite", invitation.invitationId);
  url.searchParams.set("dnToken", invitation.token);
  return url.toString();
}

export function mountCampaignMembers({ container, campaign, user, onBack } = {}) {
  if (!(container instanceof HTMLElement)) throw new Error("Área de membros inválida.");
  if (!campaign?.id || !user?.uid) throw new Error("Campanha ou usuário inválido.");
  injectStyles();

  let members = [];
  let invitations = [];
  let actor = null;
  let latestLink = "";
  let busy = false;
  let destroyed = false;
  let message = "";
  let messageType = "success";

  function setMessage(value, type = "success") {
    message = value;
    messageType = type;
    render();
  }

  function roleOptions() {
    return actor?.role === "owner"
      ? ["gm", "co_gm", "player", "spectator"]
      : ["player", "spectator"];
  }

  function renderMember(member) {
    const isSelf = member.userId === user.uid;
    const isOwner = member.role === "owner";
    const canEdit = !isSelf && !isOwner;
    const options = roleOptions().map(role => `
      <option value="${role}" ${member.role === role ? "selected" : ""}>${ROLE_LABELS[role]}</option>
    `).join("");
    return `
      <article class="dn-member-row">
        <div class="dn-member-identity">
          <strong>${escapeHTML(member.userId)} ${isSelf ? "(você)" : ""}</strong>
          <small>${escapeHTML(ROLE_LABELS[member.role] || member.role)} · ${escapeHTML(STATUS_LABELS[member.status] || member.status)}</small>
        </div>
        ${canEdit ? `
          <div class="dn-member-controls">
            <select aria-label="Cargo de ${escapeHTML(member.userId)}" data-role-id="${escapeHTML(member.userId)}">${options}</select>
            <button type="button" data-action="save-role" data-id="${escapeHTML(member.userId)}">Salvar cargo</button>
            <button type="button" data-action="toggle-status" data-id="${escapeHTML(member.userId)}" data-status="${member.status === "active" ? "suspended" : "active"}">${member.status === "active" ? "Suspender" : "Reativar"}</button>
            <button type="button" class="danger" data-action="remove-member" data-id="${escapeHTML(member.userId)}">Remover</button>
          </div>
        ` : ""}
      </article>
    `;
  }

  function renderInvitation(invite) {
    const status = invitationStatus(invite);
    return `
      <article class="dn-invite-row">
        <div class="dn-member-identity">
          <strong>${escapeHTML(ROLE_LABELS[invite.role] || invite.role)} · ${escapeHTML(status)}</strong>
          <small>${Number(invite.uses || 0)}/${Number(invite.maxUses || 0)} usos · Expira em ${escapeHTML(formatDate(invite.expiresAt))}</small>
        </div>
        <div class="dn-member-controls">
          ${invite.status === "active" && (actor?.role === "owner" || invite.createdBy === user.uid) ? `<button type="button" class="danger" data-action="revoke-invite" data-id="${escapeHTML(invite.id)}">Revogar convite</button>` : ""}
        </div>
      </article>
    `;
  }

  function render() {
    if (destroyed) return;
    const canCreateGm = actor?.role === "owner";
    container.innerHTML = `
      <section class="dn-members-panel">
        <div class="dn-members-header">
          <div>
            <h3>Gerenciar campanha</h3>
            <div class="dn-members-muted">${escapeHTML(campaign.name)} · Membros, cargos e convites.</div>
          </div>
          <button type="button" data-action="back">← Voltar às campanhas</button>
        </div>

        ${message ? `<div class="dn-members-message ${messageType}">${escapeHTML(message)}</div>` : ""}
        <section class="dn-members-section">
          <h4>Membros (${members.length})</h4>
          <div class="dn-member-list">
            ${members.length ? members.map(renderMember).join("") : '<div class="dn-members-empty">Nenhum membro encontrado.</div>'}
          </div>
        </section>

        <section class="dn-members-section">
          <h4>Criar convite</h4>
          <form class="dn-members-form" id="dnCreateInviteForm">
            <label>Cargo
              <select name="role">
                ${(canCreateGm ? ["gm", "co_gm", "player", "spectator"] : ["player", "spectator"]).map(role => `<option value="${role}">${ROLE_LABELS[role]}</option>`).join("")}
              </select>
            </label>
            <label>Quantidade de usos
              <input name="maxUses" type="number" min="1" max="1000" value="1" required>
            </label>
            <label>Validade (dias)
              <input name="ttlDays" type="number" min="1" max="90" value="7" required>
            </label>
            <button class="primary" type="submit">Gerar convite</button>
          </form>
          ${latestLink ? `
            <div class="dn-invite-link">
              <div class="dn-members-muted">Link pronto para compartilhar. O token aparece somente nesta tela; guarde o link antes de sair.</div>
              <input id="dnLatestInviteLink" readonly value="${escapeHTML(latestLink)}" aria-label="Link do convite">
              <div class="dn-member-controls"><button type="button" class="primary" data-action="copy-link">Copiar link</button></div>
            </div>
          ` : ""}
        </section>

        <section class="dn-members-section">
          <h4>Convites emitidos (${invitations.length})</h4>
          <div class="dn-member-list">
            ${invitations.length ? invitations.map(renderInvitation).join("") : '<div class="dn-members-empty">Nenhum convite criado.</div>'}
          </div>
        </section>
      </section>
    `;
  }

  async function refresh() {
    if (destroyed || busy) return;
    busy = true;
    try {
      const [memberRows, inviteRows] = await Promise.all([
        listCampaignMembers(campaign.id, user.uid),
        listCampaignInvitations(campaign.id, user.uid)
      ]);
      if (destroyed) return;
      members = memberRows;
      invitations = inviteRows;
      actor = members.find(member => member.userId === user.uid) || null;
      render();
    } catch (error) {
      setMessage(error.message || "Não foi possível carregar membros e convites.", "error");
    } finally {
      busy = false;
    }
  }

  async function perform(button, task, successMessage) {
    if (busy || destroyed) return;
    busy = true;
    button.disabled = true;
    try {
      await task();
      message = successMessage;
      messageType = "success";
      await refreshWhileBusy();
    } catch (error) {
      message = error.message || "A operação não foi concluída.";
      messageType = "error";
    } finally {
      busy = false;
      render();
    }
  }

  async function refreshWhileBusy() {
    const [memberRows, inviteRows] = await Promise.all([
      listCampaignMembers(campaign.id, user.uid),
      listCampaignInvitations(campaign.id, user.uid)
    ]);
    members = memberRows;
    invitations = inviteRows;
    actor = members.find(member => member.userId === user.uid) || null;
  }

  async function handleClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button || !container.contains(button)) return;
    const action = button.dataset.action;
    if (action === "back") {
      onBack?.();
      return;
    }
    if (action === "copy-link") {
      const input = container.querySelector("#dnLatestInviteLink");
      input?.select();
      try {
        await navigator.clipboard.writeText(latestLink);
        setMessage("Link copiado.", "success");
      } catch {
        setMessage("Selecione e copie o link exibido no campo.", "error");
      }
      return;
    }
    const targetId = button.dataset.id;
    if (action === "save-role") {
      const select = container.querySelector(`[data-role-id="${CSS.escape(targetId)}"]`);
      const role = select?.value;
      await perform(button, () => changeCampaignMemberRole(campaign.id, user.uid, targetId, role), "Cargo atualizado.");
    } else if (action === "toggle-status") {
      await perform(button, () => changeCampaignMemberStatus(campaign.id, user.uid, targetId, button.dataset.status), button.dataset.status === "active" ? "Membro reativado." : "Membro suspenso.");
    } else if (action === "remove-member") {
      if (!window.confirm("Remover este membro da campanha?")) return;
      await perform(button, () => removeCampaignMember(campaign.id, user.uid, targetId), "Membro removido.");
    } else if (action === "revoke-invite") {
      if (!window.confirm("Revogar este convite?")) return;
      await perform(button, () => revokeCampaignInvitation(campaign.id, user.uid, targetId), "Convite revogado.");
    }
  }

  async function handleSubmit(event) {
    if (event.target?.id !== "dnCreateInviteForm") return;
    event.preventDefault();
    const form = event.target;
    const values = new FormData(form);
    const button = form.querySelector('[type="submit"]');
    if (busy) return;
    busy = true;
    button.disabled = true;
    try {
      const result = await createCampaignInvitation({
        campaignId: campaign.id,
        actorId: user.uid,
        role: String(values.get("role") || "player"),
        maxUses: Number(values.get("maxUses")),
        ttlDays: Number(values.get("ttlDays"))
      });
      latestLink = buildCampaignInvitationUrl(window.location.href, result);
      message = "Convite criado. Compartilhe o link com os participantes.";
      messageType = "success";
      const inviteRows = await listCampaignInvitations(campaign.id, user.uid);
      invitations = inviteRows;
    } catch (error) {
      message = error.message || "Não foi possível criar o convite.";
      messageType = "error";
    } finally {
      busy = false;
      render();
    }
  }

  container.addEventListener("click", handleClick);
  container.addEventListener("submit", handleSubmit);
  render();
  refresh();

  return {
    refresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      container.removeEventListener("click", handleClick);
      container.removeEventListener("submit", handleSubmit);
      container.replaceChildren();
    }
  };
}
