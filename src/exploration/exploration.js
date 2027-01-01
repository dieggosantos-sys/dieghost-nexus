import { db, firebaseConfigReady } from "../firebase/config.js";
import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  addJourneyEvent,
  advanceJourney,
  createJourney,
  failJourney,
  rollWeightedEncounter,
  startJourney
} from "./exploration-engine.js";

const CSS=`
.dn-explore{display:grid;gap:15px;color:#f5f3ff}
.dn-explore *{box-sizing:border-box}
.dn-explore h2{margin:0 0 6px;font-size:21px}
.dn-explore-muted{font-size:12px;color:#a5a2bb;line-height:1.65}
.dn-explore-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-explore label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-explore input,.dn-explore textarea,.dn-explore select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-explore textarea{min-height:120px;resize:vertical;font-family:ui-monospace,monospace;line-height:1.5}
.dn-explore-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-explore .full{grid-column:1/-1}
.dn-explore button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-explore button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-explore button.danger{color:#ff9caa;border-color:#ff9caa44}
.dn-explore button:disabled{opacity:.5;cursor:not-allowed}
.dn-explore-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.dn-explore-card{display:grid;gap:9px;padding:13px;border:1px solid #ffffff18;border-radius:10px;background:#ffffff05;min-width:0}
.dn-explore-card h3{margin:0;font-size:13px;overflow-wrap:anywhere}
.dn-explore-meta{font-size:10px;color:#a5a2bb;line-height:1.6}
.dn-explore-actions{display:flex;gap:7px;flex-wrap:wrap}
.dn-explore-event{padding:10px;border:1px solid #ffffff14;border-radius:8px;background:#ffffff05;margin-top:7px}
.dn-explore-event strong{display:block;font-size:11px}
.dn-explore-event p{font-size:11px;color:#c9c4dd;line-height:1.6;white-space:pre-wrap}
.dn-explore-badges{display:flex;gap:5px;flex-wrap:wrap}
.dn-explore-badge{padding:4px 7px;border-radius:20px;background:#ffffff0c;color:#c9c4dd;font-size:9px}
.dn-explore-message{padding:10px;border-radius:8px;background:#ffffff07;color:#c9c4dd;font-size:11px;line-height:1.65}
.dn-explore-message.error{color:#ff9caa}
.dn-explore-message.success{color:#8ee4b0}
@media(max-width:620px){.dn-explore-form{grid-template-columns:1fr}.dn-explore .full{grid-column:auto}.dn-explore-panel{padding:12px}}
`;
function injectStyles(){
 if(document.getElementById("dn-explore-style"))return;
 const style=document.createElement("style");style.id="dn-explore-style";style.textContent=CSS;document.head.appendChild(style);
}
function escapeHTML(value){
 return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function isManager(campaign){return ["owner","gm","co_gm"].includes(campaign?.membershipRole);}

export function mountExploration({container,user}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Exploração: container ou usuário inválido.");
 injectStyles();
 let campaigns=[],campaign=null,journeys=[],selected=null,events=[],unsubscribe=null,eventUnsubscribe=null,destroyed=false,busy=false;
 container.innerHTML=`
 <section class="dn-explore">
  <header><h2>Exploração e jornadas</h2><p class="dn-explore-muted">Planeje rotas, estime duração e suprimentos, acompanhe deslocamentos e registre encontros e descobertas.</p></header>
  <section class="dn-explore-panel">
   <label>Campanha<select id="dnExploreCampaign"><option>Carregando...</option></select></label>
   <div id="dnExploreStatus" class="dn-explore-muted" style="margin-top:8px">Carregando...</div>
  </section>
  <section class="dn-explore-panel" id="dnExploreCreate">
   <h3 style="font-size:14px;margin:0 0 9px">Planejar uma jornada</h3>
   <div class="dn-explore-form">
    <label>Título<input id="journeyTitle" maxlength="120" placeholder="Travessia das Montanhas"></label>
    <label>Ritmo<select id="journeyPace"><option value="slow">Lento</option><option value="normal" selected>Normal</option><option value="fast">Apressado</option></select></label>
    <label>Velocidade base por dia<input id="journeySpeed" type="number" min="0.01" max="100000" step="0.1" value="30"></label>
    <label>Horas de deslocamento por dia<input id="journeyHours" type="number" min="0.1" max="24" step="0.5" value="8"></label>
    <label>Clima<select id="journeyWeather"><option value="clear">Céu limpo</option><option value="cloudy">Nublado</option><option value="rain">Chuva</option><option value="storm">Tempestade</option><option value="snow">Neve</option><option value="blizzard">Nevasca</option><option value="heatwave">Onda de calor</option><option value="fog">Névoa</option></select></label>
    <label>Suprimentos por dia<input id="journeySupplies" type="number" min="0" max="1000000" step="1" value="1"></label>
    <label class="full">Pontos da rota (JSON)<textarea id="journeyWaypoints">[
  {"id":"start","name":"Aldeia","distanceFromPrevious":0,"terrain":"road"},
  {"id":"forest","name":"Floresta Antiga","distanceFromPrevious":35,"terrain":"forest"},
  {"id":"mountain","name":"Passagem da Montanha","distanceFromPrevious":50,"terrain":"mountain"},
  {"id":"end","name":"Cidade","distanceFromPrevious":30,"terrain":"road"}
]</textarea></label>
    <label class="full">Descrição<input id="journeyDescription" maxlength="2000" placeholder="Objetivo, perigos conhecidos e observações"></label>
    <label>Visibilidade<select id="journeyVisibility"><option value="campaign">Campanha</option><option value="gm">Somente mestres</option></select></label>
   </div>
   <button class="primary" id="journeyCreate" type="button" style="margin-top:10px">Criar plano de viagem</button>
  </section>
  <section class="dn-explore-grid" id="dnJourneyList"><div class="dn-explore-message">Carregando jornadas...</div></section>
  <section class="dn-explore-panel" id="dnJourneyDetails" hidden>
   <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><h3 id="dnJourneyTitle" style="margin:0;font-size:15px"></h3><p id="dnJourneyMeta" class="dn-explore-muted"></p></div><span id="dnJourneyProgress" class="dn-explore-badge"></span></div>
   <div id="dnJourneyStops" class="dn-explore-meta" style="margin-top:8px"></div>
   <div class="dn-explore-actions" id="dnJourneyActions" style="margin-top:12px"></div>
   <div id="dnJourneyEventLog" style="margin-top:15px"><h4 style="font-size:12px;margin:0 0 8px">Diário da jornada</h4></div>
   <div id="dnJourneyEventForm" style="border-top:1px solid #ffffff16;margin-top:13px;padding-top:13px">
    <h4 style="font-size:12px;margin:0 0 8px">Registrar acontecimento</h4>
    <div class="dn-explore-form">
     <label>Título<input id="journeyEventTitle" maxlength="100"></label>
     <label>Tipo<select id="journeyEventType"><option value="encounter">Encontro</option><option value="discovery">Descoberta</option><option value="weather">Clima</option><option value="resource">Recurso</option><option value="combat">Combate</option><option value="milestone">Marco</option><option value="note">Anotação</option></select></label>
     <label class="full">Descrição<input id="journeyEventDescription" maxlength="1000"></label>
     <label>Visibilidade<select id="journeyEventVisibility"><option value="campaign">Campanha</option><option value="gm">Somente mestres</option></select></label>
    </div>
    <button id="journeyEventAdd" class="primary" type="button" style="margin-top:9px">Adicionar ao diário</button>
   </div>
   <div id="dnEncounterTool" style="border-top:1px solid #ffffff16;margin-top:13px;padding-top:13px">
    <h4 style="font-size:12px;margin:0 0 8px">Encontro aleatório ponderado</h4>
    <label>Tabela de encontros (JSON)<textarea id="journeyEncounterTable">[
  {"id":"travellers","title":"Viajantes","weight":5,"description":"Um grupo de viajantes cruza a rota."},
  {"id":"bandits","title":"Bandidos","weight":2,"description":"Uma emboscada se prepara na estrada."},
  {"id":"ruins","title":"Ruínas","weight":1,"description":"Você encontra ruínas esquecidas."}
]</textarea></label>
    <button id="journeyEncounterRoll" type="button" style="margin-top:9px">Sortear encontro e registrar</button>
   </div>
  </section>
  <div id="dnExploreMessage" class="dn-explore-message" role="status"></div>
 </section>`;
 const $=selector=>container.querySelector(selector);
 function notify(value,type=""){
  $("#dnExploreMessage").textContent=value;
  $("#dnExploreMessage").className=`dn-explore-message ${type}`;
 }
 function stopEvents(){eventUnsubscribe?.();eventUnsubscribe=null;events=[];}
 function stop(){unsubscribe?.();unsubscribe=null;stopEvents();journeys=[];selected=null;}
 function render(){
  const manager=isManager(campaign);
  $("#dnExploreCreate").hidden=!manager;
  const visible=journeys.filter(item=>item.visibility==="campaign"||manager||item.createdBy===user.uid);
  $("#dnJourneyList").innerHTML=visible.length?visible.map(item=>`
   <article class="dn-explore-card">
    <div class="dn-explore-badges"><span class="dn-explore-badge">${escapeHTML(item.status)}</span><span class="dn-explore-badge">${escapeHTML(item.visibility)}</span></div>
    <h3>${escapeHTML(item.title)}</h3>
    <p class="dn-explore-muted">${escapeHTML(item.waypoints?.[0]?.name||"Origem")} → ${escapeHTML(item.waypoints?.at(-1)?.name||"Destino")}</p>
    <div class="dn-explore-meta">${Number(item.distanceTravelled||0).toFixed(1)} / ${Number(item.totalDistance||0).toFixed(1)} unidades · ${Number(item.elapsedDays||0).toFixed(1)} / ${Number(item.estimatedDays||0).toFixed(1)} dias</div>
    <div class="dn-explore-actions"><button data-journey-action="open" data-id="${escapeHTML(item.id)}">Abrir</button></div>
   </article>`).join(""):'<div class="dn-explore-message">Nenhuma jornada criada nesta campanha.</div>';
  renderDetails();
 }
 function renderDetails(){
  if(!selected){$("#dnJourneyDetails").hidden=true;return;}
  $("#dnJourneyDetails").hidden=false;
  $("#dnJourneyTitle").textContent=selected.title;
  $("#dnJourneyMeta").textContent=`${selected.status} · ${selected.pace} · ${selected.weather}`;
  const percent=selected.totalDistance?Math.min(100,selected.distanceTravelled/selected.totalDistance*100):0;
  $("#dnJourneyProgress").textContent=`${percent.toFixed(1)}%`;
  $("#dnJourneyStops").textContent=(selected.waypoints||[]).map((point,index)=>`${index+1}. ${point.name} (${point.terrain})`).join(" → ");
  const manager=isManager(campaign);
  $("#dnJourneyActions").innerHTML=manager?(
   selected.status==="planned"?'<button class="primary" data-journey-action="start">Iniciar jornada</button>':
   selected.status==="travelling"?'<button class="primary" data-journey-action="advance">Avançar viagem</button><button class="danger" data-journey-action="fail">Encerrar como falha</button>':
   '<span class="dn-explore-badge">Jornada encerrada</span>'
  ):"";
  $("#dnJourneyEventForm").hidden=!manager;
  $("#dnEncounterTool").hidden=!manager;
  $("#journeyEventVisibility").disabled=!manager;
  $("#dnJourneyEventLog").innerHTML='<h4 style="font-size:12px;margin:0 0 8px">Diário da jornada</h4>'+
   (events.length?events.map(event=>`
    <article class="dn-explore-event">
     <div class="dn-explore-badges"><span class="dn-explore-badge">${escapeHTML(event.type)}</span><span class="dn-explore-badge">${escapeHTML(event.visibility)}</span></div>
     <strong>${escapeHTML(event.title)}</strong>
     <p>${escapeHTML(event.description)}</p>
     <span class="dn-explore-meta">Dia ${Number(event.day||0)}</span>
    </article>`).join(""):'<p class="dn-explore-muted">Nenhum acontecimento registrado.</p>');
 }
 function listenEvents(journey){
  stopEvents();
  if(!firebaseConfigReady||!journey)return;
  const allowed=isManager(campaign)?["campaign","gm"]:["campaign"];
  eventUnsubscribe=onSnapshot(query(
   collection(db,"campaignJourneys",journey.id,"events"),
   where("visibility","in",allowed)
  ),snapshot=>{
   if(destroyed||selected?.id!==journey.id)return;
   events=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   renderDetails();
  },error=>notify(error.message||"Falha ao carregar o diário da jornada.","error"));
 }
 function selectJourney(journey){selected=journey;renderDetails();listenEvents(journey);}
 function listen(){
  stop();
  if(!firebaseConfigReady||!campaign){$("#dnExploreStatus").textContent="Aguardando Firebase";render();return;}
  const allowed=isManager(campaign)?["campaign","gm"]:["campaign"];
  unsubscribe=onSnapshot(query(
   collection(db,"campaignJourneys"),
   where("campaignId","==",campaign.id),
   where("visibility","in",allowed)
  ),snapshot=>{
   if(destroyed)return;
   journeys=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   $("#dnExploreStatus").textContent="Sincronizado";
   render();
  },error=>notify(error.message||"Falha ao carregar jornadas.","error"));
 }
 async function initialize(){
  if(!firebaseConfigReady){
   $("#dnExploreCampaign").innerHTML='<option value="">Configure Firebase</option>';
   $("#dnExploreCreate").hidden=true;
   listen();return;
  }
  try{
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnExploreCampaign").innerHTML=campaigns.length?campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join(""):'<option value="">Nenhuma campanha disponível</option>';
   campaign=campaigns[0]||null;$("#dnExploreCampaign").value=campaign?.id||"";
   listen();
  }catch(error){notify(error.message||"Não foi possível carregar campanhas.","error");}
 }
 async function create(){
  if(busy||!campaign||!isManager(campaign))return;
  busy=true;$("#journeyCreate").disabled=true;
  try{
   const waypoints=JSON.parse($("#journeyWaypoints").value);
   if(!Array.isArray(waypoints))throw new Error("A rota precisa ser uma lista JSON.");
   const reference=doc(collection(db,"campaignJourneys"));
   const journey=createJourney({
    id:reference.id,campaignId:campaign.id,ownerId:campaign.ownerId,createdBy:user.uid,
    title:$("#journeyTitle").value,description:$("#journeyDescription").value,
    waypoints,baseSpeed:Number($("#journeySpeed").value),
    travelHoursPerDay:Number($("#journeyHours").value),
    pace:$("#journeyPace").value,weather:$("#journeyWeather").value,
    suppliesPerDay:Number($("#journeySupplies").value),
    visibility:$("#journeyVisibility").value,
    createdAt:serverTimestamp(),updatedAt:serverTimestamp()
   });
   await setDoc(reference,journey);
   notify("Plano de jornada criado.","success");
  }catch(error){notify(error.message||"Não foi possível criar a jornada.","error");}
  finally{busy=false;$("#journeyCreate").disabled=false;}
 }
 async function transition(action){
  if(!selected||busy||!isManager(campaign))return;
  let advancement=null;
  if(action==="advance"){
   const distanceInput=window.prompt(`Distância a avançar (restam ${Math.max(0,selected.totalDistance-selected.distanceTravelled).toFixed(1)}):`,"10");
   if(distanceInput===null)return;
   const distance=Number(distanceInput);
   if(!Number.isFinite(distance)||distance<0)return;
   const daysInput=window.prompt("Dias decorridos:","1");
   if(daysInput===null)return;
   const days=Number(daysInput);
   if(!Number.isFinite(days)||days<=0)return;
   const defaultSupplies=Math.max(0,Math.ceil((selected.elapsedDays+days)*selected.suppliesPerDay)-selected.suppliesConsumed);
   const suppliesInput=window.prompt(`Suprimentos consumidos (mínimo ${defaultSupplies}):`,String(defaultSupplies));
   if(suppliesInput===null)return;
   const supplies=Number(suppliesInput);
   if(!Number.isFinite(supplies)||supplies<defaultSupplies)return;
   advancement={distance,days,suppliesConsumed:supplies};
  }
  busy=true;
  try{
   const reference=doc(db,"campaignJourneys",selected.id);
   await runTransaction(db,async transaction=>{
    const snapshot=await transaction.get(reference);
    if(!snapshot.exists())throw new Error("Jornada não encontrada.");
    const latest={...snapshot.data(),id:snapshot.id};
    let updated;
    if(action==="start")updated=startJourney(latest,serverTimestamp());
    else if(action==="fail")updated=failJourney(latest,"Jornada encerrada pela equipe.",serverTimestamp());
    else{
     updated=advanceJourney(latest,{
      ...advancement,now:serverTimestamp()
     });
    }
    transaction.update(reference,{
     status:updated.status,
     currentWaypointIndex:updated.currentWaypointIndex,
     distanceTravelled:updated.distanceTravelled,
     elapsedDays:updated.elapsedDays,
     suppliesConsumed:updated.suppliesConsumed,
     startedAt:updated.startedAt,
     completedAt:updated.completedAt,
     updatedAt:serverTimestamp(),
     ...(updated.failureReason?{failureReason:updated.failureReason}:{})
    });
   });
   notify(action==="start"?"Jornada iniciada.":action==="fail"?"Jornada encerrada.":"Progresso da jornada atualizado.","success");
  }catch(error){notify(error.message||"Não foi possível atualizar a jornada.","error");}
  finally{busy=false;}
 }
 async function addEvent(input){
  if(!selected||busy||!isManager(campaign))return;
  busy=true;
  try{
   const eventRef=doc(collection(db,"campaignJourneys",selected.id,"events"));
   const updated=addJourneyEvent(selected,{
    id:eventRef.id,type:input.type,title:input.title,description:input.description,
    visibility:input.visibility,day:selected.elapsedDays,createdAt:serverTimestamp()
   });
   const event=updated.events.at(-1);
   await setDoc(eventRef,{
    id:event.id,campaignId:campaign.id,journeyId:selected.id,
    ownerId:campaign.ownerId,createdBy:user.uid,
    type:event.type,title:event.title,description:event.description,
    visibility:event.visibility,day:event.day,
    createdAt:serverTimestamp()
   });
   notify("Acontecimento registrado na jornada.","success");
  }catch(error){notify(error.message||"Não foi possível registrar o acontecimento.","error");}
  finally{busy=false;}
 }
 async function addManualEvent(){
  await addEvent({
   type:$("#journeyEventType").value,title:$("#journeyEventTitle").value,
   description:$("#journeyEventDescription").value,
   visibility:$("#journeyEventVisibility").value
  });
  $("#journeyEventTitle").value="";$("#journeyEventDescription").value="";
 }
 async function rollEncounter(){
  if(!selected||busy||!isManager(campaign))return;
  try{
   const table=JSON.parse($("#journeyEncounterTable").value);
   const selectedEntry=rollWeightedEncounter(table);
   await addEvent({
    type:"encounter",
    title:selectedEntry.title||selectedEntry.name||"Encontro",
    description:selectedEntry.description||"",
    visibility:"campaign"
   });
  }catch(error){notify(error.message||"Tabela de encontros inválida.","error");}
 }
 function onClick(event){
  const button=event.target.closest("button[data-journey-action]");
  if(!button||!container.contains(button))return;
  if(button.dataset.journeyAction==="open"){
   const journey=journeys.find(item=>item.id===button.dataset.id);if(journey)selectJourney(journey);
  }else void transition(button.dataset.journeyAction);
 }
 const onCampaignChange=()=>{campaign=campaigns.find(item=>item.id===$("#dnExploreCampaign").value)||null;listen();};
 const onCreate=()=>void create();
 const onAddEvent=()=>void addManualEvent();
 const onRoll=()=>void rollEncounter();
 $("#dnExploreCampaign").addEventListener("change",onCampaignChange);
 $("#journeyCreate").addEventListener("click",onCreate);
 $("#journeyEventAdd").addEventListener("click",onAddEvent);
 $("#journeyEncounterRoll").addEventListener("click",onRoll);
 container.addEventListener("click",onClick);
 initialize();
 return{
  refresh:listen,
  destroy(){
   if(destroyed)return;destroyed=true;stop();
   $("#dnExploreCampaign")?.removeEventListener("change",onCampaignChange);
   $("#journeyCreate")?.removeEventListener("click",onCreate);
   $("#journeyEventAdd")?.removeEventListener("click",onAddEvent);
   $("#journeyEncounterRoll")?.removeEventListener("click",onRoll);
   container.removeEventListener("click",onClick);
   container.replaceChildren();
  }
 };
}
