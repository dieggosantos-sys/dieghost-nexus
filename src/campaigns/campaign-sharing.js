import { app, db, firebaseConfigReady, CLOUD_FUNCTIONS_ENABLED } from "../firebase/config.js";
import { listCampaignsForUser } from "./campaign-firestore.js";
import {
  collection, onSnapshot, orderBy, query
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";

const ROLES=[
 ["gm","Mestre"],["co_gm","Co-mestre"],["player","Jogador"],["spectator","Espectador"]
];
const CSS=`
.dn-sharing{display:grid;gap:15px;color:#f5f3ff}
.dn-sharing *{box-sizing:border-box}
.dn-sharing h2{margin:0 0 6px;font-size:21px}
.dn-sharing-muted{font-size:12px;color:#a5a2bb;line-height:1.65}
.dn-sharing-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-sharing label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-sharing input,.dn-sharing select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-sharing-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-sharing .full{grid-column:1/-1}
.dn-sharing button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-sharing button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-sharing button.danger{color:#ff9caa;border-color:#ff9caa44}
.dn-sharing button:disabled{opacity:.5;cursor:not-allowed}
.dn-sharing-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:9px}
.dn-sharing-card{display:grid;gap:8px;padding:12px;border:1px solid #ffffff17;border-radius:9px;background:#ffffff05;min-width:0}
.dn-sharing-card strong{font-size:12px;overflow-wrap:anywhere}
.dn-sharing-badges{display:flex;gap:5px;flex-wrap:wrap}
.dn-sharing-badge{padding:4px 7px;border-radius:20px;background:#ffffff0c;color:#c9c4dd;font-size:9px}
.dn-sharing-actions{display:flex;gap:7px;flex-wrap:wrap}
.dn-sharing-token{font-family:ui-monospace,monospace;letter-spacing:.04em}
.dn-sharing-message{padding:10px;border-radius:8px;background:#ffffff07;color:#c9c4dd;font-size:11px;line-height:1.6;overflow-wrap:anywhere}
.dn-sharing-message.error{color:#ff9caa}
.dn-sharing-message.success{color:#8ee4b0}
@media(max-width:620px){.dn-sharing-form{grid-template-columns:1fr}.dn-sharing .full{grid-column:auto}.dn-sharing-panel{padding:12px}}
`;
function injectStyles(){
 if(document.getElementById("dn-sharing-style"))return;
 const style=document.createElement("style");style.id="dn-sharing-style";style.textContent=CSS;document.head.appendChild(style);
}
function escapeHTML(value){
 return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function isManager(campaign){return ["owner","gm","co_gm"].includes(campaign?.membershipRole);}
function roleName(role){return ROLES.find(([key])=>key===role)?.[1]||role||"Desconhecido";}

export function mountCampaignSharing({container,user}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Membros e convites: container ou usuário inválido.");
 injectStyles();
 const functions=firebaseConfigReady && CLOUD_FUNCTIONS_ENABLED ? getFunctions(app,"us-central1") : null;
 const createInviteCall=functions?httpsCallable(functions,"createCampaignInvitation"):null;
 const acceptInviteCall=functions?httpsCallable(functions,"acceptCampaignInvitation"):null;
 const revokeInviteCall=functions?httpsCallable(functions,"revokeCampaignInvitation"):null;
 const updateMemberCall=functions?httpsCallable(functions,"updateCampaignMember"):null;
 let campaigns=[],campaign=null,members=[],invitations=[],unsubscribers=[];
 let oneTimeToken="",destroyed=false,busy=false;
 container.innerHTML=`
 <section class="dn-sharing">
  <header><h2>Membros e convites</h2><p class="dn-sharing-muted">No plano gratuito, a lista de membros permanece disponível para consulta. Criar/aceitar convites e alterar cargos exige validação segura no servidor e fica desativado.</p></header>
  <section class="dn-sharing-panel">
   <label>Campanha<select id="dnSharingCampaign"><option>Carregando...</option></select></label>
   <div id="dnSharingStatus" class="dn-sharing-muted" style="margin-top:8px">Carregando...</div>
  </section>
  <section class="dn-sharing-panel">
   <h3 style="font-size:14px;margin:0 0 8px">Entrar em uma campanha</h3>
   <div class="dn-sharing-form">
    <label class="full">Código de convite<input id="dnSharingJoinToken" class="dn-sharing-token" maxlength="64" placeholder="Cole o código de 64 caracteres"></label>
   </div>
   <button class="primary" id="dnSharingAccept" type="button" style="margin-top:10px">Aceitar convite</button>
  </section>
  <section class="dn-sharing-panel" id="dnSharingCreatePanel">
   <h3 style="font-size:14px;margin:0 0 9px">Criar convite</h3>
   <div class="dn-sharing-form">
    <label>Cargo<select id="dnSharingRole"><option value="player">Jogador</option><option value="spectator">Espectador</option><option value="gm">Mestre</option><option value="co_gm">Co-mestre</option></select></label>
    <label>Validade<select id="dnSharingLifetime"><option value="1">1 dia</option><option value="7" selected>7 dias</option><option value="14">14 dias</option><option value="30">30 dias</option><option value="90">90 dias</option></select></label>
    <label>Usos máximos<input id="dnSharingMaxUses" type="number" min="1" max="1000" value="1"></label>
   </div>
   <button class="primary" id="dnSharingCreate" type="button" style="margin-top:10px">Gerar convite</button>
   <div id="dnSharingTokenResult" class="dn-sharing-message" hidden style="margin-top:10px"></div>
  </section>
  <section class="dn-sharing-panel">
   <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h3 style="font-size:14px;margin:0">Membros da campanha</h3><span id="dnSharingMemberCount" class="dn-sharing-muted">0 membros</span></div>
   <div id="dnSharingMembers" class="dn-sharing-grid" style="margin-top:10px"></div>
  </section>
  <section class="dn-sharing-panel" id="dnSharingInvitationsPanel">
   <h3 style="font-size:14px;margin:0 0 8px">Convites ativos e histórico</h3>
   <div id="dnSharingInvitations" class="dn-sharing-grid"></div>
  </section>
  <div id="dnSharingMessage" class="dn-sharing-message" role="status"></div>
 </section>`;
 const $=selector=>container.querySelector(selector);
 function notify(value,type=""){
  $("#dnSharingMessage").textContent=value;
  $("#dnSharingMessage").className=`dn-sharing-message ${type}`;
 }
 function cleanup(){
  for(const stop of unsubscribers)stop?.();
  unsubscribers=[];members=[];invitations=[];
 }
 function setBusy(value){
  busy=value;
  for(const selector of ["#dnSharingCreate","#dnSharingAccept"])$(selector).disabled=value;
 }
 function renderMembers(){
  const manager=isManager(campaign);
  const rows=[
   ...(campaign?.ownerId?[{userId:campaign.ownerId,role:"owner",status:"active",isOwner:true}]:[]),
   ...members
  ];
  $("#dnSharingMemberCount").textContent=`${rows.length} membro(s)`;
  $("#dnSharingMembers").innerHTML=rows.length?rows.map(member=>{
   const isSelf=member.userId===user.uid;
   const canManage=manager&&!member.isOwner&&member.userId!==user.uid;
   const canEditManager=campaign.membershipRole==="owner"||!["gm","co_gm"].includes(member.role);
   return `
    <article class="dn-sharing-card">
     <strong>${escapeHTML(member.displayName||member.userId)}</strong>
     <div class="dn-sharing-badges"><span class="dn-sharing-badge">${escapeHTML(roleName(member.role))}</span><span class="dn-sharing-badge">${escapeHTML(member.status)}</span>${isSelf?'<span class="dn-sharing-badge">Você</span>':""}</div>
     <span class="dn-sharing-muted">ID: ${escapeHTML(member.userId)}</span>
     ${canManage&&canEditManager?`
      <div class="dn-sharing-actions">
       <button data-sharing-action="role" data-id="${escapeHTML(member.userId)}">Alterar cargo</button>
       ${member.status==="active"?'<button data-sharing-action="suspend" data-id="'+escapeHTML(member.userId)+'">Suspender</button>':'<button data-sharing-action="activate" data-id="'+escapeHTML(member.userId)+'">Reativar</button>'}
       <button class="danger" data-sharing-action="remove" data-id="${escapeHTML(member.userId)}">Remover</button>
      </div>`:""}
    </article>`;
  }).join(""):'<div class="dn-sharing-message">Nenhum membro listado.</div>';
 }
 function renderInvitations(){
  const manager=isManager(campaign);
  $("#dnSharingInvitationsPanel").hidden=!manager;
  $("#dnSharingInvitations").innerHTML=invitations.length?invitations.map(invite=>`
   <article class="dn-sharing-card">
    <div class="dn-sharing-badges"><span class="dn-sharing-badge">${escapeHTML(roleName(invite.role))}</span><span class="dn-sharing-badge">${escapeHTML(invite.status)}</span></div>
    <strong>${Number(invite.uses||0)} / ${Number(invite.maxUses||1)} utilização(ões)</strong>
    <span class="dn-sharing-muted">Criado por ${escapeHTML(invite.createdBy||"—")} · Expira em ${escapeHTML(formatDate(invite.expiresAt))}</span>
    ${invite.status==="active"?'<div class="dn-sharing-actions"><button class="danger" data-sharing-action="revoke" data-id="'+escapeHTML(invite.id)+'">Revogar</button></div>':""}
   </article>`).join(""):'<div class="dn-sharing-message">Nenhum convite registrado.</div>';
 }
 function formatDate(value){
  const date=value?.toDate?.()||new Date(value);
  return Number.isFinite(date.getTime())?date.toLocaleString():"Data indisponível";
 }
 function listen(){
  cleanup();
  if(!firebaseConfigReady||!campaign){
   $("#dnSharingStatus").textContent="Aguardando Firebase";
   renderMembers();renderInvitations();return;
  }
  const manager=isManager(campaign);
  $("#dnSharingStatus").textContent=`Campanha: ${campaign.name} · ${roleName(campaign.membershipRole)}`;
  $("#dnSharingCreatePanel").hidden=!manager;
  $("#dnSharingRole").querySelector('option[value="gm"]').disabled=campaign.membershipRole!=="owner";
  $("#dnSharingRole").querySelector('option[value="co_gm"]').disabled=campaign.membershipRole!=="owner";
  const memberRef=collection(db,"campaigns",campaign.id,"members");
  if(manager){
   unsubscribers.push(onSnapshot(query(memberRef),snapshot=>{
    if(destroyed)return;
    members=snapshot.docs.map(item=>({...item.data(),userId:item.id}));
    members.sort((a,b)=>String(a.displayName||a.userId).localeCompare(String(b.displayName||b.userId)));
    renderMembers();
   },error=>notify(error.message||"Falha ao carregar membros.","error")));
   unsubscribers.push(onSnapshot(query(
    collection(db,"campaigns",campaign.id,"invitations"),orderBy("createdAt","desc")
   ),snapshot=>{
    if(destroyed)return;
    invitations=snapshot.docs.map(item=>({...item.data(),id:item.id}));
    renderInvitations();
   },error=>notify(error.message||"Falha ao carregar convites.","error")));
  }else{
   members=[];invitations=[];renderMembers();renderInvitations();
  }
 }
 async function initialize(){
  if(!firebaseConfigReady){$("#dnSharingCampaign").innerHTML='<option value="">Configure Firebase</option>';return;}
  try{
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnSharingCampaign").innerHTML=campaigns.length?campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(roleName(item.membershipRole))}</option>`).join(""):'<option value="">Nenhuma campanha disponível</option>';
   campaign=campaigns[0]||null;$("#dnSharingCampaign").value=campaign?.id||"";
   listen();
  }catch(error){notify(error.message||"Não foi possível carregar campanhas.","error");}
 }
 async function createInvitation(){
   if(busy||!campaign||!isManager(campaign))return;
   if(!createInviteCall){notify("Criar convites seguros exige Cloud Functions e está desativado no plano gratuito.", "error");return;}
  setBusy(true);
  try{
   const maxUses=Number($("#dnSharingMaxUses").value);
   if(!Number.isInteger(maxUses)||maxUses<1||maxUses>1000)throw new Error("O limite de usos precisa ficar entre 1 e 1000.");
   const response=await createInviteCall({
    campaignId:campaign.id,
    role:$("#dnSharingRole").value,
    lifetimeDays:Number($("#dnSharingLifetime").value),
    maxUses
   });
   oneTimeToken=response.data.token;
   const result=$("#dnSharingTokenResult");
   result.hidden=false;
   result.innerHTML=`<strong>Convite criado. Copie o código agora; ele não será exibido novamente.</strong><p class="dn-sharing-token">${escapeHTML(oneTimeToken)}</p><div class="dn-sharing-actions"><button id="dnSharingCopyToken" type="button">Copiar código</button></div>`;
   notify("Convite criado e salvo com hash. Compartilhe o código apenas com quem deve entrar.","success");
   result.querySelector("#dnSharingCopyToken").addEventListener("click",async()=>{
    try{await navigator.clipboard.writeText(oneTimeToken);notify("Código copiado.","success");}
    catch{notify("Não foi possível copiar automaticamente. Selecione o código e copie manualmente.","error");}
   },{once:true});
  }catch(error){notify(error.message||"Não foi possível criar o convite.","error");}
  finally{setBusy(false);}
 }
 async function acceptInvitation(){
   if(busy)return;
   if(!acceptInviteCall){notify("Aceitar convites exige validação no servidor e está desativado no plano gratuito.", "error");return;}
  const token=$("#dnSharingJoinToken").value.trim();
  if(!/^[a-f0-9]{64}$/i.test(token)){notify("Informe um código de convite válido de 64 caracteres.","error");return;}
  setBusy(true);
  try{
   const result=await acceptInviteCall({token});
   $("#dnSharingJoinToken").value="";
   notify(`Você entrou em ${result.data.campaignName||"na campanha"} como ${roleName(result.data.role)}.`,"success");
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnSharingCampaign").innerHTML=campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(roleName(item.membershipRole))}</option>`).join("");
   campaign=campaigns.find(item=>item.id===result.data.campaignId)||campaign;
   $("#dnSharingCampaign").value=campaign?.id||"";
   listen();
  }catch(error){notify(error.message||"Não foi possível aceitar o convite.","error");}
  finally{setBusy(false);}
 }
 async function performAction(button){
  if(busy||!campaign)return;
  const action=button.dataset.sharingAction,id=button.dataset.id;
  if(action==="revoke"){
    if(!isManager(campaign))return;
    if(!revokeInviteCall){notify("Revogar convites exige Cloud Functions e está desativado no plano gratuito.", "error");return;}
   if(!window.confirm("Revogar este convite?"))return;
   setBusy(true);
   try{
    await revokeInviteCall({campaignId:campaign.id,invitationId:id});
    notify("Convite revogado.","success");
   }catch(error){notify(error.message||"Não foi possível revogar o convite.","error");}
   finally{setBusy(false);}
   return;
  }
  const member=members.find(item=>item.userId===id);
  if(!member||!isManager(campaign))return;
   if(!updateMemberCall){notify("Alterar cargos e status dos membros exige Cloud Functions e está desativado no plano gratuito.", "error");return;}
  let payload={campaignId:campaign.id,targetId:id,action};
  if(action==="role"){
   const allowed=campaign.membershipRole==="owner"?ROLES:ROLES.filter(([role])=>["player","spectator"].includes(role));
   const choice=window.prompt(`Novo cargo: ${allowed.map(([,label])=>label).join(", ")}`,member.role);
   if(choice===null)return;
   if(!allowed.some(([role])=>role===choice)){notify("Cargo não permitido para seu papel.","error");return;}
   payload.role=choice;
  }else if(!["suspend","activate","remove"].includes(action))return;
  if(action==="remove"&&!window.confirm(`Remover ${id} da campanha?`))return;
  setBusy(true);
  try{
   await updateMemberCall(payload);
   notify("Participação atualizada.","success");
  }catch(error){notify(error.message||"Não foi possível atualizar o membro.","error");}
  finally{setBusy(false);}
 }
 const onCampaignChange=()=>{
  campaign=campaigns.find(item=>item.id===$("#dnSharingCampaign").value)||null;
  oneTimeToken="";
  $("#dnSharingTokenResult").hidden=true;
  listen();
 };
 const onCreate=()=>void createInvitation();
 const onAccept=()=>void acceptInvitation();
 const onClick=event=>{
  const button=event.target.closest("button[data-sharing-action]");
  if(button&&container.contains(button))void performAction(button);
 };
 $("#dnSharingCampaign").addEventListener("change",onCampaignChange);
 $("#dnSharingCreate").addEventListener("click",onCreate);
 $("#dnSharingAccept").addEventListener("click",onAccept);
 container.addEventListener("click",onClick);
 initialize();
 return{
  refresh:initialize,
  destroy(){
   if(destroyed)return;destroyed=true;cleanup();
   $("#dnSharingCampaign")?.removeEventListener("change",onCampaignChange);
   $("#dnSharingCreate")?.removeEventListener("click",onCreate);
   $("#dnSharingAccept")?.removeEventListener("click",onAccept);
   container.removeEventListener("click",onClick);
   container.replaceChildren();
  }
 };
}
