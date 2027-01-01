import { app, db, firebaseConfigReady } from "../firebase/config.js";
import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import {
  collection, onSnapshot, query, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
import {
  advanceNPCBrain, buildNPCContext, createNPCBrain,
  normalizeNPCPersonality, recordNPCMemory, updateNPCRelationship
} from "./npc-brain.js";

const CSS=`
.dn-npcbrain{display:grid;gap:15px;color:#f5f3ff}
.dn-npcbrain *{box-sizing:border-box}
.dn-npcbrain h2{margin:0 0 6px;font-size:21px}
.dn-npcbrain-muted{font-size:12px;color:#a5a2bb;line-height:1.65}
.dn-npcbrain-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-npcbrain label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-npcbrain input,.dn-npcbrain select,.dn-npcbrain textarea{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-npcbrain textarea{min-height:300px;resize:vertical;font-family:ui-monospace,monospace;line-height:1.5}
.dn-npcbrain-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-npcbrain .full{grid-column:1/-1}
.dn-npcbrain button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-npcbrain button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-npcbrain button:disabled{opacity:.5;cursor:not-allowed}
.dn-npcbrain-result{padding:12px;border:1px solid #ffffff18;border-radius:9px;background:#ffffff06;line-height:1.7;font-size:12px}
.dn-npcbrain-code{white-space:pre-wrap;overflow-wrap:anywhere;font:11px/1.6 ui-monospace,monospace;color:#ddd7f2}
.dn-npcbrain-message{padding:10px;border-radius:8px;background:#ffffff07;color:#c9c4dd;font-size:11px;line-height:1.65}
.dn-npcbrain-message.error{color:#ff9caa}
.dn-npcbrain-message.success{color:#8ee4b0}
@media(max-width:620px){.dn-npcbrain-form{grid-template-columns:1fr}.dn-npcbrain .full{grid-column:auto}.dn-npcbrain-panel{padding:12px}.dn-npcbrain textarea{min-height:230px}}
`;
function injectStyles(){
 if(document.getElementById("dn-npcbrain-style"))return;
 const style=document.createElement("style");style.id="dn-npcbrain-style";style.textContent=CSS;document.head.appendChild(style);
}
function escapeHTML(value){
 return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function isManager(campaign){return ["owner","gm","co_gm"].includes(campaign?.membershipRole);}

export function mountNPCBehavior({container,user}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Comportamento de NPC: container ou usuário inválido.");
 injectStyles();
 const functions=firebaseConfigReady?getFunctions(app,"us-central1"):null;
 const saveCall=functions?httpsCallable(functions,"saveCampaignNPCBrain"):null;
 let campaigns=[],campaign=null,npcs=[],brains=new Map(),selectedNPC=null;
 let unsubscribers=[],destroyed=false,busy=false,dirty=false,decision=null,contextPreview=null;
 container.innerHTML=`
 <section class="dn-npcbrain">
  <header><h2>Comportamento de NPCs</h2><p class="dn-npcbrain-muted">Personalidade, objetivos, vínculos, memórias e decisões sugeridas. Memórias privadas e segredos ficam restritos à equipe de mestres.</p></header>
  <section class="dn-npcbrain-panel">
   <label>Campanha<select id="dnNPCBrainCampaign"><option>Carregando...</option></select></label>
   <div id="dnNPCBrainStatus" class="dn-npcbrain-muted" style="margin-top:8px">Carregando...</div>
  </section>
  <section class="dn-npcbrain-panel" id="dnNPCBrainWorkspace" hidden>
   <div class="dn-npcbrain-form">
    <label class="full">NPC<select id="dnNPCBrainSelect"><option value="">Selecione</option></select></label>
    <label>Ameaça (0–100)<input id="dnNPCThreat" type="number" min="0" max="100" value="0"></label>
    <label>Recompensa (0–100)<input id="dnNPCReward" type="number" min="0" max="100" value="0"></label>
    <label>Urgência (0–100)<input id="dnNPCUrgency" type="number" min="0" max="100" value="0"></label>
    <label>Alvo do relacionamento<input id="dnNPCTarget" maxlength="128" placeholder="ID de personagem ou NPC"></label>
    <label class="full"><span><input id="dnNPCUnknown" type="checkbox" style="width:auto;margin-right:6px">Situação desconhecida para o NPC</span></label>
   </div>
   <div class="dn-npcbrain-form" style="margin-top:14px;padding-top:12px;border-top:1px solid #ffffff15">
    <label class="full">Nova memória<input id="dnNPCMemoryText" maxlength="1000" placeholder="O NPC lembra de algo que aconteceu..."></label>
    <label>Tags separadas por vírgula<input id="dnNPCMemoryTags" maxlength="300" placeholder="personagem, resgate, segredo"></label>
    <label>Importância (1–10)<input id="dnNPCMemoryImportance" type="number" min="1" max="10" value="5"></label>
    <label>Visibilidade<select id="dnNPCMemoryVisibility"><option value="public">Pública</option><option value="gm">Somente mestres</option></select></label>
    <div class="full"><button id="dnNPCMemoryAdd" type="button">Adicionar memória</button></div>
   </div>
   <div class="dn-npcbrain-form" style="margin-top:12px;padding-top:12px;border-top:1px solid #ffffff15">
    <label>Alvo do vínculo<input id="dnNPCRelationTarget" maxlength="128" placeholder="ID do alvo"></label>
    <label>Confiança Δ<input id="dnNPCRelationTrust" type="number" min="-100" max="100" value="0"></label>
    <label>Respeito Δ<input id="dnNPCRelationRespect" type="number" min="-100" max="100" value="0"></label>
    <label>Afeto Δ<input id="dnNPCRelationAffection" type="number" min="-100" max="100" value="0"></label>
    <label>Medo Δ<input id="dnNPCRelationFear" type="number" min="-100" max="100" value="0"></label>
    <label>Suspeita Δ<input id="dnNPCRelationSuspicion" type="number" min="-100" max="100" value="0"></label>
    <div class="full"><button id="dnNPCRelationUpdate" type="button">Atualizar relacionamento</button></div>
   </div>
   <div class="dn-npcbrain-form" style="margin-top:10px">
    <label class="full">Estado do cérebro (JSON)<textarea id="dnNPCBrainJSON" spellcheck="false"></textarea></label>
   </div>
   <div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:10px">
    <button id="dnNPCBrainSimulate" class="primary" type="button">Simular próxima reação</button>
    <button id="dnNPCBrainContext" type="button">Gerar contexto</button>
    <button id="dnNPCBrainSave" class="primary" type="button">Salvar no Firestore</button>
    <button id="dnNPCBrainExport" type="button">Exportar JSON</button>
   </div>
   <div id="dnNPCBrainDecision" class="dn-npcbrain-result" style="margin-top:12px" hidden></div>
   <div id="dnNPCBrainContextPreview" class="dn-npcbrain-result" style="margin-top:10px" hidden></div>
  </section>
  <div id="dnNPCBrainMessage" class="dn-npcbrain-message" role="status"></div>
 </section>`;
 const $=selector=>container.querySelector(selector);
 function notify(value,type=""){
  $("#dnNPCBrainMessage").textContent=value;
  $("#dnNPCBrainMessage").className=`dn-npcbrain-message ${type}`;
 }
 function cleanup(){for(const stop of unsubscribers)stop?.();unsubscribers=[];npcs=[];brains=new Map();selectedNPC=null;}
 function currentBrain(){
  if(!selectedNPC)throw new Error("Selecione um NPC.");
  let value;
  try{value=JSON.parse($("#dnNPCBrainJSON").value);}
  catch{throw new Error("O JSON do cérebro não é válido.");}
  return createNPCBrain({...value,npcId:selectedNPC.id,name:selectedNPC.name||selectedNPC.title||"NPC"});
 }
 function setEditor(value){
  $("#dnNPCBrainJSON").value=JSON.stringify(value,null,2);
  dirty=false;
 }
 function downloadJSON(name,value){
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
  const anchor=document.createElement("a");anchor.href=url;anchor.download=(name||"npc-brain").replace(/[^\p{L}\p{N}._-]/gu,"_")+".json";
  document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 function renderNPCs(){
  $("#dnNPCBrainSelect").innerHTML=npcs.length?'<option value="">Selecione um NPC</option>'+npcs.map(npc=>`<option value="${escapeHTML(npc.id)}">${escapeHTML(npc.name||npc.title||npc.id)}</option>`).join(""):'<option value="">Nenhum NPC nesta campanha</option>';
 }
 function loadSelected(){
  const npc=npcs.find(item=>item.id===$("#dnNPCBrainSelect").value)||null;
  selectedNPC=npc;decision=null;contextPreview=null;
  $("#dnNPCBrainDecision").hidden=true;$("#dnNPCBrainContextPreview").hidden=true;
  if(!npc){$("#dnNPCBrainJSON").value="";return;}
  const saved=brains.get(npc.id)?.brain;
  const brain=saved||createNPCBrain({npcId:npc.id,name:npc.name||npc.title});
  setEditor(brain);
 }
 function renderBrainStatus(){
  const count=brains.size;
  $("#dnNPCBrainStatus").textContent=`${npcs.length} NPC(s) · ${count} cérebro(s) salvo(s) · acesso exclusivo aos mestres`;
 }
 function listen(){
  cleanup();
  if(!firebaseConfigReady||!campaign){$("#dnNPCBrainWorkspace").hidden=true;return;}
  if(!isManager(campaign)){
   $("#dnNPCBrainWorkspace").hidden=true;
   notify("Somente proprietário, mestre ou co-mestre pode consultar e editar memórias e comportamento de NPCs.","error");
   return;
  }
  $("#dnNPCBrainWorkspace").hidden=false;
  const npcQuery=query(collection(db,"npcs"),where("campaignId","==",campaign.id));
  unsubscribers.push(onSnapshot(npcQuery,snapshot=>{
   if(destroyed)return;
   const previous=selectedNPC?.id;
   npcs=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   renderNPCs();
   if(previous&&npcs.some(item=>item.id===previous))$("#dnNPCBrainSelect").value=previous;
   loadSelected();
   renderBrainStatus();
  },error=>notify(error.message||"Não foi possível carregar NPCs.","error")));
  unsubscribers.push(onSnapshot(collection(db,"campaigns",campaign.id,"npcBrains"),snapshot=>{
   if(destroyed)return;
   brains=new Map(snapshot.docs.map(item=>[item.id,{...item.data(),id:item.id}]));
   if(selectedNPC&&!dirty){
    const saved=brains.get(selectedNPC.id)?.brain;
    if(saved)setEditor(saved);
   }
   renderBrainStatus();
  },error=>notify(error.message||"Não foi possível carregar cérebros salvos.","error")));
 }
 async function initialize(){
  if(!firebaseConfigReady){$("#dnNPCBrainCampaign").innerHTML='<option value="">Configure Firebase</option>';return;}
  try{
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnNPCBrainCampaign").innerHTML=campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join("")||'<option value="">Nenhuma campanha</option>';
   campaign=campaigns[0]||null;$("#dnNPCBrainCampaign").value=campaign?.id||"";
   listen();
  }catch(error){notify(error.message||"Não foi possível carregar campanhas.","error");}
 }
 function simulate(){
  try{
   const brain=currentBrain();
   const next=advanceNPCBrain(brain,{
    threat:Number($("#dnNPCThreat").value),
    reward:Number($("#dnNPCReward").value),
    urgency:Number($("#dnNPCUrgency").value),
    targetId:$("#dnNPCTarget").value.trim()||null,
    unknown:$("#dnNPCUnknown").checked
   });
   decision=next.decision;
   setEditor(next);
   dirty=true;
   $("#dnNPCBrainDecision").hidden=false;
   $("#dnNPCBrainDecision").innerHTML=`
    <strong>Decisão sugerida: ${escapeHTML(decision.action)}</strong>
    <div>Emoção: ${escapeHTML(decision.emotion)} · Confiança: ${Number(decision.confidence)}%</div>
    <p>${escapeHTML(decision.reason)}</p>
    <div>Alternativas: ${decision.alternatives.map(item=>`${escapeHTML(item.action)} (${Number(item.score)})`).join(" · ")||"Nenhuma"}</div>
   `;
   notify("Reação simulada. Revise o estado e salve para persistir a mudança.","success");
  }catch(error){notify(error.message||"Não foi possível simular a reação.","error");}
 }
 function previewContext(){
  try{
   const brain=currentBrain();
   contextPreview=buildNPCContext(brain,{
    targetId:$("#dnNPCTarget").value.trim()||null,
    viewerRole:"gm",memoryLimit:10
   });
   $("#dnNPCBrainContextPreview").hidden=false;
   $("#dnNPCBrainContextPreview").innerHTML=`<strong>Contexto do NPC</strong><pre class="dn-npcbrain-code">${escapeHTML(JSON.stringify(contextPreview,null,2))}</pre>`;
  }catch(error){notify(error.message||"Não foi possível gerar o contexto.","error");}
 }
 function addMemory(){
  try{
   const textValue=$("#dnNPCMemoryText").value.trim();
   if(!textValue)throw new Error("Escreva o conteúdo da memória.");
   const brain=currentBrain();
   const next=recordNPCMemory(brain,{
    id:crypto.randomUUID(),text:textValue,
    tags:$("#dnNPCMemoryTags").value.split(","),
    importance:Number($("#dnNPCMemoryImportance").value),
    visibility:$("#dnNPCMemoryVisibility").value,
    source:"manual"
   });
   setEditor(next);dirty=true;
   $("#dnNPCMemoryText").value="";$("#dnNPCMemoryTags").value="";
   notify("Memória adicionada ao rascunho do NPC. Salve para persistir.","success");
  }catch(error){notify(error.message||"Não foi possível adicionar a memória.","error");}
 }
 function updateRelationship(){
  try{
   const targetId=$("#dnNPCRelationTarget").value.trim();
   if(!targetId)throw new Error("Informe o ID do alvo do relacionamento.");
   const next=updateNPCRelationship(currentBrain(),{
    targetId,
    trustDelta:Number($("#dnNPCRelationTrust").value),
    respectDelta:Number($("#dnNPCRelationRespect").value),
    affectionDelta:Number($("#dnNPCRelationAffection").value),
    fearDelta:Number($("#dnNPCRelationFear").value),
    suspicionDelta:Number($("#dnNPCRelationSuspicion").value)
   });
   setEditor(next);dirty=true;
   notify("Relacionamento atualizado no rascunho. Salve para persistir.","success");
  }catch(error){notify(error.message||"Não foi possível atualizar o relacionamento.","error");}
 }
 async function save(){
  if(busy||!campaign||!selectedNPC||!saveCall)return;
  let brain;
  try{brain=currentBrain();}catch(error){notify(error.message||"Estado inválido.","error");return;}
  busy=true;$("#dnNPCBrainSave").disabled=true;
  try{
   const result=await saveCall({campaignId:campaign.id,npcId:selectedNPC.id,brain});
   dirty=false;
   notify(`Cérebro salvo: ${result.data.memories} memória(s), ${result.data.relationships} relacionamento(s).`,"success");
  }catch(error){notify(error.message||"Não foi possível salvar o cérebro do NPC.","error");}
  finally{busy=false;$("#dnNPCBrainSave").disabled=false;}
 }
 function onEditorInput(){dirty=true;}
 const onCampaignChange=()=>{campaign=campaigns.find(item=>item.id===$("#dnNPCBrainCampaign").value)||null;listen();};
 const onNPCChange=()=>loadSelected();
 const onSimulate=()=>simulate();
 const onContext=()=>previewContext();
 const onSave=()=>void save();
 const onExport=()=>{
  try{downloadJSON(selectedNPC?.name||"npc-brain",currentBrain());}
  catch(error){notify(error.message||"JSON inválido.","error");}
 };
 const onAddMemory=()=>addMemory();
 const onUpdateRelation=()=>updateRelationship();
 $("#dnNPCBrainCampaign").addEventListener("change",onCampaignChange);
 $("#dnNPCBrainSelect").addEventListener("change",onNPCChange);
 $("#dnNPCBrainJSON").addEventListener("input",onEditorInput);
 $("#dnNPCBrainSimulate").addEventListener("click",onSimulate);
 $("#dnNPCBrainContext").addEventListener("click",onContext);
 $("#dnNPCBrainSave").addEventListener("click",onSave);
 $("#dnNPCBrainExport").addEventListener("click",onExport);
 $("#dnNPCMemoryAdd").addEventListener("click",onAddMemory);
 $("#dnNPCRelationUpdate").addEventListener("click",onUpdateRelation);
 initialize();
 return{
  refresh:initialize,
  destroy(){
   if(destroyed)return;destroyed=true;cleanup();
   $("#dnNPCBrainCampaign")?.removeEventListener("change",onCampaignChange);
   $("#dnNPCBrainSelect")?.removeEventListener("change",onNPCChange);
   $("#dnNPCBrainJSON")?.removeEventListener("input",onEditorInput);
   $("#dnNPCBrainSimulate")?.removeEventListener("click",onSimulate);
   $("#dnNPCBrainContext")?.removeEventListener("click",onContext);
   $("#dnNPCBrainSave")?.removeEventListener("click",onSave);
   $("#dnNPCBrainExport")?.removeEventListener("click",onExport);
   $("#dnNPCMemoryAdd")?.removeEventListener("click",onAddMemory);
   $("#dnNPCRelationUpdate")?.removeEventListener("click",onUpdateRelation);
   container.replaceChildren();
  }
 };
}
