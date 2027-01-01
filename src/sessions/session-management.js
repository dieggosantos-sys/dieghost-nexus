import { db, firebaseConfigReady } from "../firebase/config.js";
import {
  ensureOwnerMembership,
  listCampaignsForUser
} from "../campaigns/campaign-firestore.js";
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  createSession,
  createSessionEvent,
  setAttendance,
  transitionSession
} from "./session-management-engine.js";

const LOCAL_PREFIX="dieghost-nexus:v1:sessions:";
const CSS=`
.dn-sessions{display:grid;gap:15px;color:#f5f3ff}
.dn-sessions *{box-sizing:border-box}
.dn-sessions h2{margin:0 0 6px;font-size:21px}
.dn-sessions-muted{color:#a5a2bb;font-size:12px;line-height:1.65}
.dn-sessions-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-sessions input,.dn-sessions textarea,.dn-sessions select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-sessions textarea{min-height:80px;resize:vertical;line-height:1.55}
.dn-sessions label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-sessions-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-sessions-field.full{grid-column:1/-1}
.dn-sessions button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-sessions button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-sessions button.danger{color:#ff9caa;border-color:#ff9caa44}
.dn-sessions button:disabled{opacity:.5;cursor:not-allowed}
.dn-sessions-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px}
.dn-session-card{display:grid;gap:9px;padding:14px;border:1px solid #ffffff18;border-radius:11px;background:#ffffff05;min-width:0}
.dn-session-card h3{margin:0;font-size:14px;overflow-wrap:anywhere}
.dn-session-badges{display:flex;gap:5px;flex-wrap:wrap}
.dn-session-badge{padding:4px 7px;border-radius:20px;background:#ffffff0c;color:#c9c4dd;font-size:9px}
.dn-session-actions{display:flex;gap:7px;flex-wrap:wrap}
.dn-session-event{padding:10px;border:1px solid #ffffff16;border-radius:9px;background:#ffffff05;margin-top:8px}
.dn-session-event strong{display:block;font-size:11px}
.dn-session-event p{margin:5px 0 0;font-size:11px;color:#c9c4dd;line-height:1.6}
.dn-sessions-msg{font-size:12px;line-height:1.6;margin-top:8px}
.dn-sessions-msg.error{color:#ff9caa}
.dn-sessions-msg.success{color:#8ee4b0}
.dn-sessions-empty{padding:24px;border:1px dashed #ffffff24;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px;line-height:1.6}
@media(max-width:620px){.dn-sessions-form{grid-template-columns:1fr}.dn-sessions-field.full{grid-column:auto}.dn-sessions-panel{padding:12px}}
`;

function injectStyles(){
 if(document.getElementById("dn-sessions-style"))return;
 const style=document.createElement("style");style.id="dn-sessions-style";style.textContent=CSS;document.head.appendChild(style);
}
function escapeHTML(value){
 return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function isManager(campaign){return ["owner","gm","co_gm"].includes(campaign?.membershipRole);}
function readLocal(uid){try{return JSON.parse(localStorage.getItem(LOCAL_PREFIX+uid)||"[]");}catch{return [];}}
function writeLocal(uid,records){try{localStorage.setItem(LOCAL_PREFIX+uid,JSON.stringify(records));}catch{}}

export function mountSessions({container,user}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Sessões: container ou usuário inválido.");
 injectStyles();
 let campaigns=[],campaignId="",campaign=null,sessions=[],selected=null,events=[];
 let sessionUnsubscribe=null,eventUnsubscribe=null,destroyed=false,busy=false;
 let localRecords=readLocal(user.uid);

 container.innerHTML=`
 <section class="dn-sessions">
  <header style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap">
   <div><h2>Sessões de jogo</h2><p class="dn-sessions-muted">Agenda, presença, capítulos e diário de acontecimentos da campanha.</p></div>
   <span class="dn-sessions-muted" id="dnSessionsStatus">Carregando...</span>
  </header>
  <section class="dn-sessions-panel">
   <label>Campanha<select id="dnSessionsCampaign"><option value="">Carregando campanhas...</option></select></label>
  </section>
  <section class="dn-sessions-panel" id="dnSessionsCreate">
   <h3 style="margin:0 0 10px;font-size:15px">Agendar sessão</h3>
   <div class="dn-sessions-form">
    <label>Título<input id="sessionTitle" maxlength="100" placeholder="Sessão 01 — O chamado" required></label>
    <label>Capítulo<input id="sessionChapter" maxlength="100" placeholder="Capítulo I"></label>
    <label>Data e hora<input id="sessionDate" type="datetime-local"></label>
    <label>Local<input id="sessionLocation" maxlength="120" placeholder="Local físico ou virtual"></label>
    <label class="dn-sessions-field full">Resumo / preparação<textarea id="sessionSummary" maxlength="2000"></textarea></label>
    <label>Visibilidade<select id="sessionVisibility"><option value="campaign">Campanha</option><option value="gm">Somente mestres</option></select></label>
   </div>
   <button class="primary" id="sessionCreate" type="button" style="margin-top:10px">Criar sessão</button>
   <div id="dnSessionsMessage" class="dn-sessions-msg" role="status"></div>
  </section>
  <section class="dn-sessions-grid" id="dnSessionsList"><div class="dn-sessions-empty">Carregando sessões...</div></section>
  <section class="dn-sessions-panel" id="dnSessionDetails" hidden>
   <header style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
    <div><h3 id="dnSessionTitle" style="margin:0;font-size:15px"></h3><p id="dnSessionMeta" class="dn-sessions-muted"></p></div>
    <button id="sessionExport" type="button">Exportar diário JSON</button>
   </header>
   <div id="dnSessionAttendance" style="margin-top:12px"></div>
   <div id="dnSessionAddAttendee" style="margin-top:10px"></div>
   <div id="dnSessionEvents" style="margin-top:14px"></div>
   <div id="dnSessionEventForm" style="margin-top:15px;padding-top:13px;border-top:1px solid #ffffff16">
    <h4 style="font-size:12px;margin:0 0 9px">Registrar acontecimento</h4>
    <div class="dn-sessions-form">
     <label>Título<input id="sessionEventTitle" maxlength="100"></label>
     <label>Categoria<select id="sessionEventCategory"><option value="event">Acontecimento</option><option value="combat">Combate</option><option value="discovery">Descoberta</option><option value="decision">Decisão</option><option value="reward">Recompensa</option><option value="note">Anotação</option></select></label>
     <label class="dn-sessions-field full">Descrição<textarea id="sessionEventDescription" maxlength="1500"></textarea></label>
     <label>Visibilidade<select id="sessionEventVisibility"><option value="campaign">Campanha</option><option value="gm">Somente mestres</option></select></label>
    </div>
    <button class="primary" id="sessionEventCreate" type="button" style="margin-top:9px">Adicionar ao diário</button>
   </div>
  </section>
 </section>`;

 const $=selector=>container.querySelector(selector);
 function notify(value,type=""){
  $("#dnSessionsMessage").textContent=value;
  $("#dnSessionsMessage").className=`dn-sessions-msg ${type}`;
 }
 function stopEventListener(){eventUnsubscribe?.();eventUnsubscribe=null;events=[];}
 function render(){
  const manager=isManager(campaign);
  $("#dnSessionsCreate").hidden=!manager;
  const visible=sessions.filter(item=>item.visibility==="campaign"||manager||item.createdBy===user.uid);
  $("#dnSessionsList").innerHTML=visible.length?visible.map(item=>{
   const date=item.startsAt?new Date(item.startsAt).toLocaleString():"Data não definida";
   return `
    <article class="dn-session-card">
     <div class="dn-session-badges"><span class="dn-session-badge">${escapeHTML(item.status)}</span><span class="dn-session-badge">${escapeHTML(item.visibility)}</span></div>
     <h3>${escapeHTML(item.title)}</h3>
     <p class="dn-sessions-muted">${escapeHTML(date)} · ${escapeHTML(item.location||"Local não definido")}</p>
     <p class="dn-sessions-muted">${escapeHTML(item.summary||"Sem resumo.")}</p>
     <div class="dn-session-badges"><span class="dn-session-badge">${(item.attendees||[]).filter(a=>a.status==="present").length} presentes</span><span class="dn-session-badge">${(item.attendees||[]).length} convidados</span></div>
     <div class="dn-session-actions">
      <button data-action="details" data-id="${escapeHTML(item.id)}">Abrir diário</button>
      ${manager&&item.status==="scheduled"?'<button class="primary" data-action="start" data-id="'+escapeHTML(item.id)+'">Iniciar</button>':""}
      ${manager&&item.status==="active"?'<button data-action="complete" data-id="'+escapeHTML(item.id)+'">Encerrar</button><button class="danger" data-action="cancel" data-id="'+escapeHTML(item.id)+'">Cancelar</button>':""}

     </div>
    </article>`;
  }).join(""):'<div class="dn-sessions-empty">Nenhuma sessão cadastrada nesta campanha.</div>';
  renderDetails();
 }
 function renderDetails(){
  if(!selected){$("#dnSessionDetails").hidden=true;return;}
  $("#dnSessionDetails").hidden=false;
  $("#dnSessionTitle").textContent=selected.title;
  $("#dnSessionMeta").textContent=[selected.chapter,selected.location,selected.status].filter(Boolean).join(" · ");
  const attendees=selected.attendees||[];
  $("#dnSessionAttendance").innerHTML='<h4 style="font-size:12px;margin:0 0 8px">Presença</h4>'+
   (attendees.length?attendees.map(person=>`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px;border-bottom:1px solid #ffffff12">
     <span class="dn-sessions-muted">${escapeHTML(person.userId)} · ${escapeHTML(person.status)}</span>
     ${isManager(campaign)?`<select data-attendance-user="${escapeHTML(person.userId)}" aria-label="Presença de ${escapeHTML(person.userId)}"><option value="invited" ${person.status==="invited"?"selected":""}>Convidado</option><option value="present" ${person.status==="present"?"selected":""}>Presente</option><option value="late" ${person.status==="late"?"selected":""}>Atrasado</option><option value="absent" ${person.status==="absent"?"selected":""}>Ausente</option></select>`:""}
    </div>`).join(""):'<p class="dn-sessions-muted">Nenhum participante registrado.</p>');
  $("#dnSessionAddAttendee").innerHTML=isManager(campaign)?`
   <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
    <label style="flex:1;min-width:180px">ID do participante<input id="sessionAttendeeId" maxlength="128" placeholder="UID da conta"></label>
    <button id="sessionAddAttendeeButton" type="button">Adicionar convidado</button>
   </div>`:"";
  $("#dnSessionEventForm").hidden=!isManager(campaign);
  $("#sessionEventVisibility").disabled=!isManager(campaign);
  $("#dnSessionEvents").innerHTML='<h4 style="font-size:12px;margin:0 0 8px">Diário da sessão</h4>'+
   (events.length?events.map(event=>`
    <article class="dn-session-event">
     <div class="dn-session-badges"><span class="dn-session-badge">${escapeHTML(event.category)}</span><span class="dn-session-badge">${escapeHTML(event.visibility)}</span></div>
     <strong>${escapeHTML(event.title)}</strong><p>${escapeHTML(event.description)}</p>
    </article>`).join(""):'<p class="dn-sessions-muted">Nenhum acontecimento registrado.</p>');
 }
 function listenEvents(session){
  stopEventListener();
  if(!firebaseConfigReady||!session?.id)return;
  const ref=collection(db,"campaignSessions",session.id,"events");
  const allowed=isManager(campaign)?["campaign","gm"]:["campaign"];
  eventUnsubscribe=onSnapshot(query(ref,where("visibility","in",allowed)),snapshot=>{
   if(destroyed||selected?.id!==session.id)return;
   events=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   renderDetails();
  },error=>notify(error.message||"Não foi possível carregar o diário.","error"));
 }
 function selectSession(session){selected=session;renderDetails();listenEvents(session);}
 function listenSessions(){
  sessionUnsubscribe?.();sessionUnsubscribe=null;stopEventListener();selected=null;
  if(!firebaseConfigReady||!campaignId){
   sessions=localRecords.filter(item=>item.campaignId===campaignId);
   $("#dnSessionsStatus").textContent="Modo local";
   render();return;
  }
  const allowed=isManager(campaign)?["campaign","gm"]:["campaign"];
  sessionUnsubscribe=onSnapshot(query(
   collection(db,"campaignSessions"),
   where("campaignId","==",campaignId),
   where("visibility","in",allowed)
  ),snapshot=>{
   if(destroyed)return;
   sessions=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   if(selected){
    selected=sessions.find(item=>item.id===selected.id)||null;
    if(!selected)stopEventListener();
   }
   $("#dnSessionsStatus").textContent="Sincronizado";
   render();
   if(selected)renderDetails();
  },error=>{
   $("#dnSessionsStatus").textContent="Indisponível";
   notify(error.message||"Não foi possível carregar sessões.","error");
  });
 }
 async function initialize(){
  if(!firebaseConfigReady){
   $("#dnSessionsCampaign").innerHTML='<option value="">Configure o Firebase</option>';
   $("#dnSessionsStatus").textContent="Aguardando Firebase";
   $("#dnSessionsCreate").hidden=true;render();return;
  }
  try{
   campaigns=await listCampaignsForUser(user.uid);
   for(const item of campaigns.filter(row=>row.ownerId===user.uid)){
    await ensureOwnerMembership(item.id,user.uid);
   }
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnSessionsCampaign").innerHTML=campaigns.length
    ?campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join("")
    :'<option value="">Nenhuma campanha disponível</option>';
   campaignId=campaigns[0]?.id||"";
   campaign=campaigns.find(item=>item.id===campaignId)||null;
   $("#dnSessionsCampaign").value=campaignId;
   listenSessions();
  }catch(error){
   $("#dnSessionsStatus").textContent="Indisponível";
   notify(error.message||"Não foi possível carregar campanhas.","error");
  }
 }
 async function create(){
  if(busy||!campaign||!isManager(campaign))return;
  busy=true;$("#sessionCreate").disabled=true;
  try{
   const dateValue=$("#sessionDate").value;
   const startsAt=dateValue?new Date(dateValue).toISOString():null;
   const record=createSession({
    campaignId:campaign.id,ownerId:campaign.ownerId,createdBy:user.uid,
    title:$("#sessionTitle").value,chapter:$("#sessionChapter").value,
    location:$("#sessionLocation").value,summary:$("#sessionSummary").value,
    visibility:$("#sessionVisibility").value,startsAt,
    createdAt:serverTimestamp(),updatedAt:serverTimestamp()
   });
   if(firebaseConfigReady)await addDoc(collection(db,"campaignSessions"),record);
   else{
    record.id=crypto.randomUUID();localRecords=[...localRecords,record];writeLocal(user.uid,localRecords);sessions=localRecords.filter(item=>item.campaignId===campaignId);render();
   }
   $("#sessionTitle").value="";$("#sessionSummary").value="";
   notify("Sessão criada.","success");
  }catch(error){notify(error.message||"Não foi possível criar a sessão.","error");}
  finally{busy=false;$("#sessionCreate").disabled=false;}
 }
 async function updateStatus(session,next){
  if(busy||!isManager(campaign))return;
  busy=true;
  try{
   if(firebaseConfigReady){
    await runTransaction(db,async transaction=>{
     const reference=doc(db,"campaignSessions",session.id);
     const snapshot=await transaction.get(reference);
     if(!snapshot.exists())throw new Error("Sessão não encontrada.");
     const updated=transitionSession({...snapshot.data(),id:snapshot.id},next,serverTimestamp());
     transaction.update(reference,{status:updated.status,startedAt:updated.startedAt,endedAt:updated.endedAt,updatedAt:serverTimestamp()});
    });
   }else{
    const updated=transitionSession(session,next,new Date().toISOString());
    localRecords=localRecords.map(item=>item.id===session.id?updated:item);writeLocal(user.uid,localRecords);sessions=localRecords.filter(item=>item.campaignId===campaignId);render();
   }
  }catch(error){notify(error.message||"Não foi possível alterar a sessão.","error");}
  finally{busy=false;}
 }
 async function addAttendee(){
  if(!selected||busy||!isManager(campaign))return;
  const field=$("#sessionAttendeeId");
  const userId=field.value.trim();
  if(!userId){notify("Informe o ID da conta que será convidada.","error");return;}
  busy=true;
  try{
   if(firebaseConfigReady){
    const reference=doc(db,"campaignSessions",selected.id);
    await runTransaction(db,async transaction=>{
     const snapshot=await transaction.get(reference);
     if(!snapshot.exists())throw new Error("Sessão não encontrada.");
     const updated=setAttendance({...snapshot.data(),id:snapshot.id},userId,"invited",{
      canManage:true,now:serverTimestamp()
     });
     transaction.update(reference,{attendees:updated.attendees,updatedAt:serverTimestamp()});
    });
   }else{
    selected=setAttendance(selected,userId,"invited",{canManage:true,now:new Date().toISOString()});
   }
   field.value="";
   notify("Participante adicionado à sessão.","success");
  }catch(error){notify(error.message||"Não foi possível adicionar o participante.","error");}
  finally{busy=false;}
 }
 async function attendance(userId,status){
  if(!selected||busy||!isManager(campaign))return;
  busy=true;
  try{
   if(firebaseConfigReady){
    const reference=doc(db,"campaignSessions",selected.id);
    await runTransaction(db,async transaction=>{
     const snapshot=await transaction.get(reference);
     if(!snapshot.exists())throw new Error("Sessão não encontrada.");
     const updated=setAttendance({...snapshot.data(),id:snapshot.id},userId,status,{canManage:true,now:serverTimestamp()});
     transaction.update(reference,{attendees:updated.attendees,updatedAt:serverTimestamp()});
    });
   }else{
    selected=setAttendance(selected,userId,status,{canManage:true,now:new Date().toISOString()});
   }
  }catch(error){notify(error.message||"Não foi possível atualizar presença.","error");}
  finally{busy=false;}
 }
 async function addEvent(){
  if(!selected||busy||!isManager(campaign))return;
  busy=true;$("#sessionEventCreate").disabled=true;
  try{
   const event=createSessionEvent({
    sessionId:selected.id,campaignId:selected.campaignId,ownerId:selected.ownerId,
    createdBy:user.uid,title:$("#sessionEventTitle").value,
    description:$("#sessionEventDescription").value,
    category:$("#sessionEventCategory").value,
    visibility:$("#sessionEventVisibility").value,
    now:serverTimestamp()
   });
   await addDoc(collection(db,"campaignSessions",selected.id,"events"),event);
   $("#sessionEventTitle").value="";$("#sessionEventDescription").value="";
   notify("Acontecimento adicionado ao diário.","success");
  }catch(error){notify(error.message||"Não foi possível adicionar o acontecimento.","error");}
  finally{busy=false;$("#sessionEventCreate").disabled=false;}
 }
 function exportJournal(){
  if(!selected)return;
  const blob=new Blob([JSON.stringify({session:selected,events},null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob);const link=document.createElement("a");
  link.href=url;link.download=`sessao-${selected.title.replace(/[^\p{L}\p{N}._-]/gu,"_")}.json`;
  document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 function handleClick(event){
  const button=event.target.closest("button[data-action]");
  if(!button||!container.contains(button))return;
  const session=sessions.find(item=>item.id===button.dataset.id);if(!session)return;
  if(button.dataset.action==="details")selectSession(session);
  if(button.dataset.action==="start")void updateStatus(session,"active");
  if(button.dataset.action==="complete")void updateStatus(session,"completed");
  if(button.dataset.action==="cancel")void updateStatus(session,"cancelled");
 }
 const onCampaignChange=()=>{
  campaignId=$("#dnSessionsCampaign").value;
  campaign=campaigns.find(item=>item.id===campaignId)||null;
  listenSessions();
 };
 const onAttendanceChange=event=>{
  const select=event.target.closest("select[data-attendance-user]");
  if(select&&container.contains(select))void attendance(select.dataset.attendanceUser,select.value);
 };
 const onAddAttendee=event=>{
  if(event.target.closest("#sessionAddAttendeeButton"))void addAttendee();
 };
 $("#dnSessionsCampaign").addEventListener("change",onCampaignChange);
 $("#sessionCreate").addEventListener("click",create);
 $("#sessionEventCreate").addEventListener("click",addEvent);
 $("#sessionExport").addEventListener("click",exportJournal);
 container.addEventListener("click",handleClick);
 container.addEventListener("change",onAttendanceChange);
 container.addEventListener("click",onAddAttendee);
 initialize();

 return {
  refresh:listenSessions,
  destroy(){
   if(destroyed)return;destroyed=true;
   sessionUnsubscribe?.();stopEventListener();
   $("#dnSessionsCampaign")?.removeEventListener("change",onCampaignChange);
   $("#sessionCreate")?.removeEventListener("click",create);
   $("#sessionEventCreate")?.removeEventListener("click",addEvent);
   $("#sessionExport")?.removeEventListener("click",exportJournal);
   container.removeEventListener("click",handleClick);
   container.removeEventListener("change",onAttendanceChange);
   container.removeEventListener("click",onAddAttendee);
   container.replaceChildren();
  }
 };
}
