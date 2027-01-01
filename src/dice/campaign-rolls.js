import { app, db, firebaseConfigReady, CLOUD_FUNCTIONS_ENABLED } from "../firebase/config.js";
import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import {
  collection, limit, onSnapshot, orderBy, query, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";

const PRESETS=[4,6,8,10,12,20,100];
const CSS=`
.dn-rolls{display:grid;gap:15px;color:#f5f3ff}
.dn-rolls *{box-sizing:border-box}
.dn-rolls h2{margin:0 0 6px;font-size:21px}
.dn-rolls-muted{font-size:12px;color:#a5a2bb;line-height:1.65}
.dn-rolls-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-rolls-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-rolls label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-rolls input,.dn-rolls select,.dn-rolls textarea{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-rolls .full{grid-column:1/-1}
.dn-rolls button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-rolls button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-rolls button:disabled{opacity:.5;cursor:not-allowed}
.dn-rolls-presets{display:flex;gap:6px;flex-wrap:wrap}
.dn-rolls-history{display:grid;gap:8px}
.dn-roll-card{display:grid;gap:7px;padding:12px;border:1px solid #ffffff17;border-radius:9px;background:#ffffff05}
.dn-roll-card strong{font-size:13px}
.dn-roll-dice{display:flex;gap:6px;flex-wrap:wrap}
.dn-roll-die{display:grid;place-items:center;min-width:34px;height:34px;padding:0 7px;border:1px solid #ffffff20;border-radius:8px;background:#ffffff0b;font-size:12px;font-weight:900}
.dn-roll-total{font-size:18px;font-weight:900}
.dn-roll-meta{font-size:10px;color:#a5a2bb}
.dn-roll-message{padding:10px;border-radius:8px;background:#ffffff07;color:#c9c4dd;font-size:11px;line-height:1.6}
.dn-roll-message.error{color:#ff9caa}
.dn-roll-message.success{color:#8ee4b0}
@media(max-width:600px){.dn-rolls-form{grid-template-columns:1fr}.dn-rolls .full{grid-column:auto}.dn-rolls-panel{padding:12px}}
`;
function injectStyles(){
 if(document.getElementById("dn-rolls-style"))return;
 const style=document.createElement("style");style.id="dn-rolls-style";style.textContent=CSS;document.head.appendChild(style);
}
function escapeHTML(value){
 return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function isManager(campaign){return ["owner","gm","co_gm"].includes(campaign?.membershipRole);}

export function mountCampaignRolls({container,user}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Rolagens compartilhadas: container ou usuário inválido.");
 injectStyles();
 const functions=firebaseConfigReady && CLOUD_FUNCTIONS_ENABLED ? getFunctions(app,"us-central1") : null;
 const rollCall=functions?httpsCallable(functions,"rollCampaignDice"):null;
 const savePresetCall=functions?httpsCallable(functions,"saveCampaignDiePreset"):null;
 const deletePresetCall=functions?httpsCallable(functions,"deleteCampaignDiePreset"):null;
 let campaigns=[],campaign=null,rolls=[],localRolls=[],presets=[],unsubscribers=[],destroyed=false,busy=false;
 container.innerHTML=`
 <section class="dn-rolls">
  <header><h2>Rolagens da campanha</h2><p class="dn-rolls-muted">Rolagens padrão funcionam localmente sem custo. No modo gratuito, os resultados ficam apenas nesta aba e não entram no histórico compartilhado.</p></header>
  <section class="dn-rolls-panel"><label>Campanha<select id="dnRollCampaign"><option>Carregando...</option></select><span id="dnRollStatus" class="dn-rolls-muted">Carregando...</span></label></section>
  <section class="dn-rolls-panel">
   <h3 style="font-size:14px;margin:0 0 10px">Nova rolagem</h3>
   <div class="dn-rolls-presets">${PRESETS.map(sides=>`<button type="button" data-sides="${sides}">D${sides}</button>`).join("")}</div>
   <div class="dn-rolls-form" style="margin-top:12px">
    <label>Quantidade<input id="dnRollCount" type="number" min="1" max="100" value="1"></label>
    <label>Dado<select id="dnRollPreset"><option value="">D20 padrão</option>${PRESETS.filter(x=>x!==20).map(sides=>`<option value="standard:${sides}">D${sides} padrão</option>`).join("")}</select></label>
    <label>Faces<input id="dnRollSides" type="number" min="2" max="500" value="20"></label>
    <label>Modificador<input id="dnRollModifier" type="number" min="-100000" max="100000" value="0"></label>
    <label>Visibilidade<select id="dnRollVisibility"><option value="campaign">Todos os jogadores</option><option value="gm">Somente mestres</option></select></label>
    <label class="full">Motivo / teste<input id="dnRollReason" maxlength="200" placeholder="Ataque, percepção, resistência..."></label>
   </div>
   <button id="dnRollButton" class="primary" type="button" style="margin-top:10px">Rolar dados</button>
  </section>
  <section class="dn-rolls-panel" id="dnRollCustomPanel" hidden>
   <h3 style="font-size:14px;margin:0 0 9px">Dados personalizados da campanha</h3>
   <div class="dn-rolls-form">
    <label>Nome do dado<input id="dnCustomDieName" maxlength="80" placeholder="Dado de destino"></label>
    <label>Visibilidade<select id="dnCustomDieVisibility"><option value="campaign">Campanha</option><option value="gm">Somente mestres</option></select></label>
    <label class="full">Descrição<input id="dnCustomDieDescription" maxlength="500"></label>
    <label class="full">Faces em JSON<textarea id="dnCustomDieFaces" rows="7">[
  {"id":"low","label":"Baixo","result":1,"weight":5,"type":"normal","effect":""},
  {"id":"high","label":"Alto","result":10,"weight":1,"type":"critical","effect":"Receba um bônus."}
]</textarea></label>
   </div>
   <button id="dnCustomDieSave" class="primary" type="button" style="margin-top:10px">Salvar dado customizado</button>
   <div class="dn-rolls-history" id="dnCustomDieList" style="margin-top:10px"></div>
  </section>
  <section class="dn-rolls-panel">
   <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h3 style="font-size:14px;margin:0">Histórico compartilhado</h3><span class="dn-rolls-muted">Últimas 50 rolagens</span></div>
   <div class="dn-rolls-history" id="dnRollHistory" style="margin-top:12px"><div class="dn-roll-message">Aguardando rolagens...</div></div>
  </section>
  <div id="dnRollMessage" class="dn-roll-message" role="status"></div>
 </section>`;
 const $=selector=>container.querySelector(selector);
 function notify(value,type=""){
  $("#dnRollMessage").textContent=value;
  $("#dnRollMessage").className=`dn-roll-message ${type}`;
 }
 function cleanup(){for(const stop of unsubscribers)stop?.();unsubscribers=[];rolls=[];presets=[];}
 function render(){
   const visibleRolls=[...localRolls.filter(item=>item.campaignId===campaign?.id),...rolls];
   $("#dnRollHistory").innerHTML=visibleRolls.length?visibleRolls.map(roll=>`
    <article class="dn-roll-card">
     <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <strong>${escapeHTML(roll.userDisplayName||roll.userId||"Jogador")}</strong>
      <span class="dn-roll-meta">${escapeHTML(roll.formula)} · ${escapeHTML(roll.visibility)}</span>
     </div>
     <div class="dn-roll-dice">${(roll.faces||[]).map((value,index)=>`<span class="dn-roll-die" title="${escapeHTML(roll.details?.[index]?.effect||"")}">${escapeHTML(roll.details?.[index]?.label||value)}</span>`).join("")}</div>
     ${(roll.details||[]).some(detail=>detail.effect)?`<div class="dn-roll-meta">${escapeHTML(roll.details.map(detail=>detail.effect).filter(Boolean).join(" · "))}</div>`:""}
     <div class="dn-roll-total">Total: ${Number(roll.total)}</div>
     <div class="dn-roll-meta">Faces: ${Number(roll.rawTotal)} · Modificador: ${Number(roll.modifier)} · ${escapeHTML(roll.reason||"Sem descrição")}</div>
    </article>`).join(""):'<div class="dn-roll-message">Nenhuma rolagem registrada nesta campanha.</div>';
  }
function renderPresets(){
  const manager=isManager(campaign);
   $("#dnCustomDieSave").disabled=!savePresetCall;
   if(!savePresetCall) $("#dnCustomDieSave").title="Salvar dados compartilhados exige Cloud Functions.";
  $("#dnRollCustomPanel").hidden=!manager;
  $("#dnCustomDieVisibility").disabled=!manager;
  const select=$("#dnRollPreset"),current=select.value;
  select.innerHTML='<option value="">D20 padrão</option>'+PRESETS.filter(x=>x!==20).map(sides=>`<option value="standard:${sides}">D${sides} padrão</option>`).join("")+
   presets.filter(item=>item.visibility==="campaign"||manager).map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)}</option>`).join("");
  if([...select.options].some(option=>option.value===current))select.value=current;
  const preset=presets.find(item=>item.id===select.value);
  $("#dnRollSides").disabled=Boolean(preset)||select.value.startsWith("standard:");
  if(select.value.startsWith("standard:"))$("#dnRollSides").value=select.value.slice(9);
  $("#dnCustomDieList").innerHTML=presets.length?presets.map(item=>`
   <article class="dn-roll-card">
    <strong>${escapeHTML(item.name)}</strong>
    <span class="dn-roll-meta">${item.faces?.length||0} faces · ${escapeHTML(item.visibility)}</span>
    ${manager&&deletePresetCall?'<button data-roll-action="delete-die" data-id="'+escapeHTML(item.id)+'" type="button">Excluir dado</button>':""}
   </article>`).join(""):'<div class="dn-roll-message">Nenhum dado personalizado cadastrado.</div>';
 }
 function listen(){
  cleanup();
  if(!firebaseConfigReady||!campaign){$("#dnRollStatus").textContent="Aguardando Firebase";render();return;}
  const visibility=isManager(campaign)?["campaign","gm"]:["campaign"];
  unsubscribers.push(onSnapshot(query(
   collection(db,"campaigns",campaign.id,"sharedRolls"),
   where("visibility","in",visibility),
   orderBy("createdAt","desc"),
   limit(50)
  ),snapshot=>{
   if(destroyed)return;
   rolls=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   $("#dnRollStatus").textContent="Sincronizado";
   render();
  },error=>{
   $("#dnRollStatus").textContent="Indisponível";
   notify(error.message||"Não foi possível carregar rolagens.","error");
  }));
  unsubscribers.push(onSnapshot(query(
   collection(db,"campaignDice"),
   where("campaignId","==",campaign.id),
   where("visibility","in",visibility)
  ),snapshot=>{
   if(destroyed)return;
   presets=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   renderPresets();
  },error=>notify(error.message||"Não foi possível carregar dados personalizados.","error")));
  $("#dnRollVisibility").disabled=!CLOUD_FUNCTIONS_ENABLED || !isManager(campaign);
   if(!CLOUD_FUNCTIONS_ENABLED) $("#dnRollVisibility").title="Resultados locais não são compartilhados com os membros da campanha.";
  $("#dnRollButton").disabled=campaign.membershipRole==="spectator";
  if(!isManager(campaign))$("#dnRollVisibility").value="campaign";
  renderPresets();
 }
 async function initialize(){
  if(!firebaseConfigReady){$("#dnRollCampaign").innerHTML='<option value="">Configure Firebase</option>';return;}
  try{
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnRollCampaign").innerHTML=campaigns.length?campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join(""):'<option value="">Nenhuma campanha</option>';
   campaign=campaigns[0]||null;$("#dnRollCampaign").value=campaign?.id||"";
   listen();
  }catch(error){notify(error.message||"Não foi possível carregar campanhas.","error");}
 }
 async function roll(){
   if(busy||!campaign)return;
   const count=Number($("#dnRollCount").value),sides=Number($("#dnRollSides").value),modifier=Number($("#dnRollModifier").value);
   if(!Number.isInteger(count)||count<1||count>100||!Number.isInteger(sides)||sides<2||sides>500||
      !Number.isInteger(modifier)||modifier< -100000||modifier>100000){
    notify("Quantidade, faces ou modificador inválidos.","error");return;
   }
   const presetId=$("#dnRollPreset").value;
   const customPreset=presetId&&!presetId.startsWith("standard:")?presets.find(item=>item.id===presetId):null;
   const customFaces=customPreset?.faces||null;
   if(customPreset&&(!Array.isArray(customFaces)||customFaces.length<2)){
    notify("O dado personalizado selecionado não possui faces válidas.","error");return;
   }
   if(!globalThis.crypto?.getRandomValues){
    notify("Este navegador não oferece gerador aleatório seguro para a rolagem local.","error");return;
   }
   busy=true;$("#dnRollButton").disabled=true;
   try{
    const unit=()=>{const values=new Uint32Array(1);crypto.getRandomValues(values);return values[0]/4294967296;};
    const chosen=[];
    for(let index=0;index<count;index++){
     if(customFaces){
      const totalWeight=customFaces.reduce((sum,face)=>sum+Math.max(0,Number(face.weight)||0),0);
      if(!Number.isFinite(totalWeight)||totalWeight<=0)throw new Error("O dado personalizado possui pesos inválidos.");
      let cursor=unit()*totalWeight;
      let selected=customFaces[customFaces.length-1];
      for(const face of customFaces){
       cursor-=Math.max(0,Number(face.weight)||0);
       if(cursor<0){selected=face;break;}
      }
      const value=Number(selected.result);
      if(!Number.isFinite(value))throw new Error("Este dado possui resultados não numéricos e precisa da função de rolagem do servidor.");
      chosen.push({value,label:selected.label||selected.id||String(value),effect:selected.effect||""});
     }else{
      const value=Math.floor(unit()*sides)+1;
      chosen.push({value,label:String(value),effect:""});
     }
    }
    const rawTotal=chosen.reduce((sum,item)=>sum+item.value,0);
    const total=rawTotal+modifier;
    const label=customPreset?.name||`D${sides}`;
    const formula=`${count}${customPreset?"×"+label:"d"+sides}${modifier>0?" + "+modifier:modifier<0?" - "+Math.abs(modifier):""}`;
    const localResult={
     id:crypto.randomUUID(),userId:user.uid,campaignId:campaign.id,
     userDisplayName:user.displayName||user.email||"Você",
     formula,visibility:"local · não compartilhada",
     faces:chosen.map(item=>item.value),
     details:chosen.map(item=>({label:item.label,effect:item.effect})),
     total,rawTotal,modifier,
     reason:$("#dnRollReason").value.trim(),
     localOnly:true,timestamp:Date.now()
    };
    localRolls.unshift(localResult);localRolls=localRolls.slice(0,50);
    render();
    notify(`${formula}: ${localResult.faces.join(", ")} = ${total}. Resultado salvo apenas nesta sessão do navegador.`,"success");
   }catch(error){notify(error.message||"Falha ao rolar os dados localmente.","error");}
   finally{busy=false;$("#dnRollButton").disabled=campaign?.membershipRole==="spectator";}
  }
const onCampaignChange=()=>{campaign=campaigns.find(item=>item.id===$("#dnRollCampaign").value)||null;listen();};
 const onPreset=event=>{
  const button=event.target.closest("button[data-sides]");
  if(button){
   $("#dnRollSides").value=button.dataset.sides;
   $("#dnRollPreset").value=button.dataset.sides==="20"?"":"standard:"+button.dataset.sides;
   renderPresets();
  }
 };
 const onPresetChange=()=>renderPresets();
 async function saveCustomDie(){
   if(busy||!campaign||!isManager(campaign))return;
   if(!savePresetCall){notify("Salvar dados personalizados compartilhados exige Cloud Functions e está desativado no plano gratuito.","error");return;}
  let faces;
  try{faces=JSON.parse($("#dnCustomDieFaces").value);}catch{notify("O JSON de faces não é válido.","error");return;}
  if(!Array.isArray(faces)){notify("As faces precisam ser uma lista JSON.","error");return;}
  busy=true;$("#dnCustomDieSave").disabled=true;
  try{
   const response=await savePresetCall({
    campaignId:campaign.id,
    name:$("#dnCustomDieName").value,
    description:$("#dnCustomDieDescription").value,
    visibility:$("#dnCustomDieVisibility").value,
    faces
   });
   $("#dnCustomDieName").value="";
   $("#dnCustomDieDescription").value="";
   notify(`Dado "${response.data.name}" salvo com ${response.data.faces} faces.`,"success");
  }catch(error){notify(error.message||"Não foi possível salvar o dado.","error");}
  finally{busy=false;$("#dnCustomDieSave").disabled=false;}
 }
 async function deleteCustomDie(id){
   if(busy||!campaign||!isManager(campaign))return;
   if(!deletePresetCall){notify("Excluir dados compartilhados exige Cloud Functions e está desativado no plano gratuito.","error");return;}
  const preset=presets.find(item=>item.id===id);if(!preset)return;
  if(!window.confirm(`Excluir o dado "${preset.name}"? As rolagens anteriores serão preservadas.`))return;
  busy=true;
  try{
   await deletePresetCall({campaignId:campaign.id,presetId:id});
   if($("#dnRollPreset").value===id)$("#dnRollPreset").value="";
   notify("Dado personalizado excluído.","success");
  }catch(error){notify(error.message||"Não foi possível excluir o dado.","error");}
  finally{busy=false;renderPresets();}
 }
 const onCustomSave=()=>void saveCustomDie();
 const onRollAction=event=>{
  const button=event.target.closest("button[data-roll-action]");
  if(button&&container.contains(button))void deleteCustomDie(button.dataset.id);
 };
 const onRoll=()=>void roll();
 $("#dnRollCampaign").addEventListener("change",onCampaignChange);
 $("#dnRollButton").addEventListener("click",onRoll);
 $("#dnRollPreset").addEventListener("change",onPresetChange);
 $("#dnCustomDieSave").addEventListener("click",onCustomSave);
 container.addEventListener("click",onPreset);
 container.addEventListener("click",onRollAction);
 initialize();
 return{
  refresh:listen,
  destroy(){
   if(destroyed)return;destroyed=true;cleanup();
   $("#dnRollCampaign")?.removeEventListener("change",onCampaignChange);
   $("#dnRollButton")?.removeEventListener("click",onRoll);
   $("#dnRollPreset")?.removeEventListener("change",onPresetChange);
   $("#dnCustomDieSave")?.removeEventListener("click",onCustomSave);
   container.removeEventListener("click",onPreset);
   container.removeEventListener("click",onRollAction);
   container.replaceChildren();
  }
 };
}
