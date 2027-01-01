import { app, db, firebaseConfigReady } from "../firebase/config.js";
import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import {
  collection, doc, onSnapshot, query, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";

const CSS=`
.dn-progression{display:grid;gap:15px;color:#f5f3ff}
.dn-progression *{box-sizing:border-box}
.dn-progression h2{margin:0 0 6px;font-size:21px}
.dn-progression-muted{font-size:12px;color:#a5a2bb;line-height:1.65}
.dn-progression-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-progression select,.dn-progression input{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-progression label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-progression-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.dn-progression-card{display:grid;gap:8px;padding:13px;border:1px solid #ffffff18;border-radius:10px;background:#ffffff05}
.dn-progression-card h3{margin:0;font-size:13px}
.dn-progression-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.dn-progression-stat{padding:9px;border-radius:8px;background:#ffffff08}
.dn-progression-stat strong{display:block;font-size:16px}
.dn-progression-stat small{font-size:9px;color:#a5a2bb}
.dn-progression button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-progression button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-progression button:disabled{opacity:.5;cursor:not-allowed}
.dn-progression-event{padding:9px;border:1px solid #ffffff15;border-radius:8px;margin-top:7px}
.dn-progression-event strong{font-size:11px}
.dn-progression-event p{margin:5px 0;font-size:10px;color:#c9c4dd}
.dn-progression-message{padding:10px;border-radius:8px;background:#ffffff07;color:#c9c4dd;font-size:11px;line-height:1.6}
.dn-progression-message.error{color:#ff9caa}
.dn-progression-message.success{color:#8ee4b0}
@media(max-width:600px){.dn-progression-panel{padding:12px}}
`;
function injectStyles(){
 if(document.getElementById("dn-progression-style"))return;
 const style=document.createElement("style");style.id="dn-progression-style";style.textContent=CSS;document.head.appendChild(style);
}
function escapeHTML(value){
 return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function isManager(campaign){return ["owner","gm","co_gm"].includes(campaign?.membershipRole);}

export function mountCharacterProgression({container,user}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Progressão: container ou usuário inválido.");
 injectStyles();
 const functions=firebaseConfigReady?getFunctions(app,"us-central1"):null;
 const adjustCall=functions?httpsCallable(functions,"adjustCharacterProgression"):null;
 let campaigns=[],campaign=null,characters=[],selected=null;
 let unsubscribers=[],historyUnsubscribe=null,destroyed=false,busy=false;
 container.innerHTML=`
 <section class="dn-progression">
  <header><h2>Progressão de personagens</h2><p class="dn-progression-muted">Acompanhe experiência e rank por personagem. Concessões e deduções feitas pela equipe ficam registradas no histórico.</p></header>
  <section class="dn-progression-panel"><label>Campanha<select id="dnProgressionCampaign"><option>Carregando...</option></select></label><div id="dnProgressionStatus" class="dn-progression-muted" style="margin-top:8px">Carregando...</div></section>
  <section class="dn-progression-grid" id="dnProgressionCharacters"><div class="dn-progression-message">Carregando personagens...</div></section>
  <section class="dn-progression-panel" id="dnProgressionDetails" hidden>
   <h3 id="dnProgressionCharacterName" style="margin:0 0 8px;font-size:14px"></h3>
   <div id="dnProgressionHistory"></div>
  </section>
  <div id="dnProgressionMessage" class="dn-progression-message" role="status"></div>
 </section>`;
 const $=selector=>container.querySelector(selector);
 function notify(value,type=""){
  $("#dnProgressionMessage").textContent=value;
  $("#dnProgressionMessage").className=`dn-progression-message ${type}`;
 }
 function cleanup(){for(const stop of unsubscribers)stop?.();unsubscribers=[];historyUnsubscribe?.();historyUnsubscribe=null;characters=[];selected=null;}
 function render(){
  const manager=isManager(campaign);
  const visible=characters.filter(character=>manager||character.ownerId===user.uid);
  $("#dnProgressionCharacters").innerHTML=visible.length?visible.map(character=>{
   const progress=character.progression||{};
   const experience=Number(progress.experience??character.experience??character.exp??0);
   const rank=String(progress.rank??character.rank??"—");
   return `
    <article class="dn-progression-card">
     <h3>${escapeHTML(character.name||"Personagem sem nome")}</h3>
     <p class="dn-progression-muted">${escapeHTML(character.concept||character.class||"")}</p>
     <div class="dn-progression-stats">
      <div class="dn-progression-stat"><strong>${experience.toLocaleString()}</strong><small>EXPERIÊNCIA</small></div>
      <div class="dn-progression-stat"><strong>${escapeHTML(rank||"—")}</strong><small>RANK</small></div>
     </div>
     <div class="dn-progression-actions" style="display:flex;gap:7px;flex-wrap:wrap">
      <button data-progression-action="history" data-id="${escapeHTML(character.id)}">Histórico</button>
      ${manager?'<button class="primary" data-progression-action="adjust" data-id="'+escapeHTML(character.id)+'">Ajustar XP / rank</button>':""}
     </div>
    </article>`;
  }).join(""):'<div class="dn-progression-message">Nenhum personagem disponível nesta campanha.</div>';
 }
 function selectCharacter(character){
  selected=character;
  $("#dnProgressionDetails").hidden=false;
  $("#dnProgressionCharacterName").textContent=`Histórico: ${character.name||character.id}`;
  $("#dnProgressionHistory").innerHTML='<div class="dn-progression-message">Carregando histórico...</div>';
  historyUnsubscribe?.();historyUnsubscribe=null;
  const path=collection(db,"characters",character.id,"progressionEvents");
  historyUnsubscribe=onSnapshot(query(path,where("campaignId","==",campaign.id)),snapshot=>{
   if(destroyed||selected?.id!==character.id)return;
   const events=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   events.sort((a,b)=>(b.createdAt?.toMillis?.()||0)-(a.createdAt?.toMillis?.()||0));
   $("#dnProgressionHistory").innerHTML=events.length?events.map(event=>`
    <article class="dn-progression-event">
     <strong>${Number(event.experienceDelta)>0?"+":""}${Number(event.experienceDelta)} XP · ${escapeHTML(event.actorId||"Mestre")}</strong>
     <p>${escapeHTML(event.reason||"Sem motivo.")}</p>
     <span class="dn-progression-muted">${Number(event.previousExperience)} → ${Number(event.nextExperience)} XP · Rank ${escapeHTML(event.nextRank||"—")}</span>
    </article>`).join(""):'<div class="dn-progression-message">Nenhum ajuste registrado.</div>';
  },error=>notify(error.message||"Falha ao carregar histórico.","error"));
 }
 async function adjust(character){
  if(busy||!adjustCall||!isManager(campaign))return;
  const deltaInput=window.prompt("Variação de experiência (+ ou -):","100");
  if(deltaInput===null)return;
  const experienceDelta=Number(deltaInput);
  if(!Number.isSafeInteger(experienceDelta)||experienceDelta===0)return;
  const reason=window.prompt("Motivo do ajuste:","Recompensa da campanha");
  if(!reason?.trim())return;
  const rankInput=window.prompt("Novo rank (deixe em branco para manter o atual):","");
  const rank=rankInput?.trim()?rankInput.trim():null;
  busy=true;
  try{
   const result=await adjustCall({
    campaignId:campaign.id,characterId:character.id,
    experienceDelta,rank,reason:reason.trim()
   });
   notify(`Progressão atualizada: ${result.data.experience.toLocaleString()} XP · Rank ${result.data.rank||"—"}.`,"success");
  }catch(error){notify(error.message||"Não foi possível ajustar a progressão.","error");}
  finally{busy=false;}
 }
 function listen(){
  cleanup();
  if(!firebaseConfigReady||!campaign){$("#dnProgressionStatus").textContent="Aguardando Firebase";render();return;}
  $("#dnProgressionStatus").textContent="Sincronizando...";
  const constraints=[where("campaignId","==",campaign.id)];
  if(!isManager(campaign))constraints.push(where("ownerId","==",user.uid));
  unsubscribers.push(onSnapshot(query(
   collection(db,"characters"),
   ...constraints
  ),snapshot=>{
   if(destroyed)return;
   characters=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   $("#dnProgressionStatus").textContent="Sincronizado";
   render();
  },error=>notify(error.message||"Falha ao carregar personagens.","error")));
 }
 async function initialize(){
  if(!firebaseConfigReady){$("#dnProgressionCampaign").innerHTML='<option value="">Configure Firebase</option>';return;}
  try{
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnProgressionCampaign").innerHTML=campaigns.length?campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join(""):'<option value="">Nenhuma campanha</option>';
   campaign=campaigns[0]||null;$("#dnProgressionCampaign").value=campaign?.id||"";
   listen();
  }catch(error){notify(error.message||"Não foi possível carregar campanhas.","error");}
 }
 const onCampaignChange=()=>{campaign=campaigns.find(item=>item.id===$("#dnProgressionCampaign").value)||null;listen();};
 const onClick=event=>{
  const button=event.target.closest("button[data-progression-action]");
  if(!button||!container.contains(button))return;
  const character=characters.find(item=>item.id===button.dataset.id);
  if(!character)return;
  if(button.dataset.progressionAction==="history")selectCharacter(character);
  if(button.dataset.progressionAction==="adjust")void adjust(character);
 };
 $("#dnProgressionCampaign").addEventListener("change",onCampaignChange);
 container.addEventListener("click",onClick);
 initialize();
 return{
  refresh:listen,
  destroy(){
   if(destroyed)return;destroyed=true;cleanup();
   $("#dnProgressionCampaign")?.removeEventListener("change",onCampaignChange);
   container.removeEventListener("click",onClick);
   container.replaceChildren();
  }
 };
}
