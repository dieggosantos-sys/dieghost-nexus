import { db, firebaseConfigReady } from "../firebase/config.js";
import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  normalizeCampaignMap,
  normalizeCampaignToken
} from "./campaign-map-engine.js";

const CSS=`
.dn-map-sync{display:grid;gap:15px;color:#f5f3ff}
.dn-map-sync *{box-sizing:border-box}
.dn-map-sync h2{margin:0 0 6px;font-size:21px}
.dn-map-muted{font-size:12px;color:#a5a2bb;line-height:1.65}
.dn-map-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-map-sync label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-map-sync input,.dn-map-sync select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-map-sync button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-map-sync button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-map-sync button.danger{color:#ff9caa;border-color:#ff9caa44}
.dn-map-sync button:disabled{opacity:.5;cursor:not-allowed}
.dn-map-sync-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.dn-map-card{display:grid;gap:8px;padding:13px;border:1px solid #ffffff18;border-radius:10px;background:#ffffff05;min-width:0}
.dn-map-card h3{margin:0;font-size:13px;overflow-wrap:anywhere}
.dn-map-badges{display:flex;gap:5px;flex-wrap:wrap}
.dn-map-badge{padding:4px 7px;border-radius:20px;background:#ffffff0c;color:#c9c4dd;font-size:9px}
.dn-map-actions{display:flex;gap:7px;flex-wrap:wrap}
.dn-map-message{padding:10px;border-radius:8px;background:#ffffff07;color:#c9c4dd;font-size:11px;line-height:1.65}
.dn-map-message.error{color:#ff9caa}
.dn-map-message.success{color:#8ee4b0}
.dn-map-empty{padding:22px;border:1px dashed #ffffff24;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px}
.dn-map-sync-info{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-top:10px}
.dn-map-sync-info div{padding:10px;border-radius:8px;background:#ffffff06;font-size:10px;color:#c9c4dd}
.dn-map-sync-info strong{display:block;font-size:15px;color:#fff}
@media(max-width:620px){.dn-map-panel{padding:12px}}
`;
function injectStyles(){
 if(document.getElementById("dn-map-sync-style"))return;
 const style=document.createElement("style");style.id="dn-map-sync-style";style.textContent=CSS;document.head.appendChild(style);
}
function escapeHTML(value){
 return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function isManager(campaign){return ["owner","gm","co_gm"].includes(campaign?.membershipRole);}
function cacheKey(kind,userId,campaignId){return `dieghost-nexus:v1:campaign-${kind}:${userId}:${campaignId}`;}
function saveCache(kind,userId,campaignId,records){
 try{localStorage.setItem(cacheKey(kind,userId,campaignId),JSON.stringify(records));}catch{}
}
function readCache(kind,userId,campaignId){
 try{return JSON.parse(localStorage.getItem(cacheKey(kind,userId,campaignId))||"[]");}catch{return [];}
}
function downloadJSON(name,value){
 const blob=new Blob([JSON.stringify(value,null,2)],{type:"application/json"});
 const url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download=name.replace(/[^\p{L}\p{N}._-]/gu,"_").slice(0,80)+".json";
 document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}

export function mountCampaignMapSync({container,user}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Sincronização de mapas: container ou usuário inválido.");
 injectStyles();
 let campaigns=[],campaign=null,maps=[],tokens=[],selectedMapId="",unsubscribers=[];
 let destroyed=false,busy=false;
 container.innerHTML=`
 <section class="dn-map-sync">
  <header><h2>Mapas compartilhados</h2><p class="dn-map-muted">Publique mapas e tokens da mesa virtual na campanha. As alterações sincronizadas ficam disponíveis aos membros autorizados em todos os dispositivos.</p></header>
  <section class="dn-map-panel">
   <label>Campanha<select id="dnMapSyncCampaign"><option>Carregando...</option></select></label>
   <div class="dn-map-sync-info" id="dnMapSyncStats"></div>
  </section>
  <section class="dn-map-panel" id="dnMapUpload">
   <h3 style="font-size:14px;margin:0 0 6px">Publicar mapa da mesa virtual</h3>
   <p class="dn-map-muted" style="margin:0 0 10px">Importe um JSON exportado do editor de mapas. Regiões, pontos, camadas, objetos, anotações e tokens são validados antes do envio.</p>
   <label>Arquivo de mapa JSON<input id="dnMapSyncFile" type="file" accept=".json,application/json"></label>
   <div class="dn-map-actions" style="margin-top:10px"><button class="primary" id="dnMapSyncPublish" type="button">Publicar na campanha</button></div>
  </section>
  <section class="dn-map-panel">
   <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
    <div><h3 style="font-size:14px;margin:0 0 5px">Mapas da campanha</h3><p class="dn-map-muted" style="margin:0">A lista atualiza em tempo real.</p></div>
    <span id="dnMapSyncStatus" class="dn-map-muted">Aguardando...</span>
   </div>
   <div id="dnMapSyncList" class="dn-map-sync-grid" style="margin-top:12px"><div class="dn-map-empty">Carregando mapas...</div></div>
  </section>
  <section class="dn-map-panel">
   <h3 style="font-size:13px;margin:0 0 7px">Cache deste dispositivo</h3>
   <p class="dn-map-muted" style="margin:0">A sincronização mantém uma cópia local dos mapas e tokens desta campanha. O cache permite leitura dos dados já sincronizados quando a conexão estiver indisponível; alterações offline são identificadas como locais e precisam ser publicadas quando a conexão voltar.</p>
   <div class="dn-map-actions" style="margin-top:10px"><button id="dnMapSyncExportCache" type="button">Exportar cache local</button></div>
  </section>
  <div id="dnMapSyncMessage" class="dn-map-message" role="status"></div>
 </section>`;
 const $=selector=>container.querySelector(selector);
 function notify(value,type=""){
  $("#dnMapSyncMessage").textContent=value;
  $("#dnMapSyncMessage").className=`dn-map-message ${type}`;
 }
 function setBusy(value){busy=value;$("#dnMapSyncPublish").disabled=value||!campaign||!isManager(campaign)||!firebaseConfigReady;}
 function cleanup(){for(const unsubscribe of unsubscribers)unsubscribe?.();unsubscribers=[];}
 function renderStats(){
  $("#dnMapSyncStats").innerHTML=`
   <div><strong>${maps.length}</strong>Mapas sincronizados</div>
   <div><strong>${tokens.length}</strong>Tokens sincronizados</div>
   <div><strong>${readCache("maps",user.uid,campaign?.id||"").length}</strong>Mapas no cache</div>
  `;
 }
 function renderMaps(){
  $("#dnMapSyncList").innerHTML=maps.length?maps.map(map=>`
   <article class="dn-map-card">
    <div class="dn-map-badges"><span class="dn-map-badge">${escapeHTML(map.visibility)}</span><span class="dn-map-badge">v${Number(map.version||1)}</span></div>
    <h3>${escapeHTML(map.title||map.name)}</h3>
    <p class="dn-map-muted">${escapeHTML(map.description||"Sem descrição.")}</p>
    <p class="dn-map-muted">${Number(map.width)} × ${Number(map.height)} · ${tokens.filter(token=>token.mapId===map.id).length} tokens</p>
    <div class="dn-map-actions">
     <button data-map-action="download" data-id="${escapeHTML(map.id)}">Baixar JSON</button>
     <button data-map-action="cache" data-id="${escapeHTML(map.id)}">Guardar no dispositivo</button>
     ${isManager(campaign)?'<button class="danger" data-map-action="delete" data-id="'+escapeHTML(map.id)+'">Excluir</button>':""}
    </div>
   </article>`).join(""):'<div class="dn-map-empty">Nenhum mapa publicado nesta campanha.</div>';
  renderStats();
 }
 function listen(){
  cleanup();maps=[];tokens=[];selectedMapId="";
  if(!firebaseConfigReady||!campaign){
   maps=readCache("maps",user.uid,campaign?.id||"");
   tokens=readCache("tokens",user.uid,campaign?.id||"");
   $("#dnMapSyncStatus").textContent="Cache local";
   renderMaps();return;
  }
  const visibility=isManager(campaign)?["campaign","gm"]:["campaign"];
  $("#dnMapSyncStatus").textContent="Sincronizando...";
  unsubscribers.push(onSnapshot(query(
   collection(db,"campaignMaps"),
   where("campaignId","==",campaign.id),
   where("visibility","in",visibility)
  ),snapshot=>{
   if(destroyed)return;
   maps=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   saveCache("maps",user.uid,campaign.id,maps);
   window.dispatchEvent(new CustomEvent("dieghost:nexus:campaign-maps-updated",{
    detail:{campaignId:campaign.id,maps,tokens}
   }));
   $("#dnMapSyncStatus").textContent="Sincronizado";
   renderMaps();
  },error=>{
   $("#dnMapSyncStatus").textContent="Indisponível";
   maps=readCache("maps",user.uid,campaign.id);
   notify(error.message||"Falha ao sincronizar mapas.","error");
   renderMaps();
  }));
  unsubscribers.push(onSnapshot(query(
   collection(db,"campaignTokens"),
   where("campaignId","==",campaign.id),
   where("visibility","in",visibility)
  ),snapshot=>{
   if(destroyed)return;
   tokens=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   saveCache("tokens",user.uid,campaign.id,tokens);
   window.dispatchEvent(new CustomEvent("dieghost:nexus:campaign-tokens-updated",{
    detail:{campaignId:campaign.id,maps,tokens}
   }));
   renderMaps();
  },error=>notify(error.message||"Falha ao sincronizar tokens.","error")));
 }
 async function initialize(){
  if(!firebaseConfigReady){
   $("#dnMapSyncCampaign").innerHTML='<option value="">Configure o Firebase</option>';
   $("#dnMapUpload").hidden=true;
   $("#dnMapSyncStatus").textContent="Aguardando Firebase";
   notify("O módulo está pronto. Configure Firebase para publicar e sincronizar os mapas.");
   return;
  }
  try{
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnMapSyncCampaign").innerHTML=campaigns.length?campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join(""):'<option value="">Nenhuma campanha disponível</option>';
   campaign=campaigns[0]||null;$("#dnMapSyncCampaign").value=campaign?.id||"";
   $("#dnMapUpload").hidden=!isManager(campaign);
   listen();
  }catch(error){notify(error.message||"Não foi possível carregar campanhas.","error");}
 }
 async function publish(){
  if(busy||!campaign||!isManager(campaign)||!firebaseConfigReady)return;
  const file=$("#dnMapSyncFile").files?.[0];
  if(!file){notify("Selecione um arquivo JSON de mapa.","error");return;}
  if(file.size>5*1024*1024){notify("O arquivo ultrapassa o limite de 5 MB.","error");return;}
  setBusy(true);notify("Validando mapa...");
  let mapRef=null;
  try{
   const imported=JSON.parse(await file.text());
   const rawMap=imported.map||imported;
   const rawTokens=Array.isArray(imported.tokens)?imported.tokens:(Array.isArray(rawMap.tokens)?rawMap.tokens:[]);
   mapRef=doc(collection(db,"campaignMaps"));
   const normalized=normalizeCampaignMap({...rawMap,tokens:rawTokens},{
    id:mapRef.id,campaignId:campaign.id,ownerId:campaign.ownerId,createdBy:user.uid
   });
   const batch=writeBatch(db);
   batch.set(mapRef,{
    ...normalized.map,
    createdAt:serverTimestamp(),
    updatedAt:serverTimestamp()
   });
   await batch.commit();
   let uploaded=0;
   for(let offset=0;offset<normalized.tokens.length;offset+=450){
    const tokenBatch=writeBatch(db);
    for(const token of normalized.tokens.slice(offset,offset+450)){
     const tokenRef=doc(collection(db,"campaignTokens"));
     const data=normalizeCampaignToken(token,{
      id:tokenRef.id,campaignId:campaign.id,mapId:mapRef.id,
      ownerId:campaign.ownerId,createdBy:user.uid
     });
     tokenBatch.set(tokenRef,{
      ...data,createdAt:serverTimestamp(),updatedAt:serverTimestamp()
     });
    }
    await tokenBatch.commit();
    uploaded+=Math.min(450,normalized.tokens.length-offset);
   }
   $("#dnMapSyncFile").value="";
   notify(`Mapa publicado com ${uploaded} tokens.`,"success");
  }catch(error){
   notify(mapRef
    ?`Falha ao publicar tokens depois da criação do mapa. O mapa ${mapRef.id} pode já estar publicado; revise antes de repetir. ${error.message}`
    :error.message||"Não foi possível publicar o mapa.","error");
  }finally{setBusy(false);}
 }
 function exportMap(mapId){
  const map=maps.find(item=>item.id===mapId);
  if(!map)return;
  const linkedTokens=tokens.filter(token=>token.mapId===mapId);
  downloadJSON(`DieGhost-${map.title||map.name}`,{
   format:"dieghost-nexus-map",
   schemaVersion:1,
   map:{...map,tokens:linkedTokens}
  });
 }
 function cacheMap(mapId){
  const map=maps.find(item=>item.id===mapId);
  if(!map||!campaign)return;
  const cachedMaps=readCache("maps",user.uid,campaign.id).filter(item=>item.id!==mapId);
  const cachedTokens=readCache("tokens",user.uid,campaign.id).filter(item=>item.mapId!==mapId);
  cachedMaps.push(map);
  cachedTokens.push(...tokens.filter(token=>token.mapId===mapId));
  saveCache("maps",user.uid,campaign.id,cachedMaps);
  saveCache("tokens",user.uid,campaign.id,cachedTokens);
  window.dispatchEvent(new CustomEvent("dieghost:nexus:campaign-maps-updated",{
   detail:{campaignId:campaign.id,maps:cachedMaps,tokens:cachedTokens}
  }));
  notify("Mapa e tokens guardados no cache deste dispositivo.","success");
  renderStats();
 }
 async function deleteMap(mapId){
  if(!campaign||!isManager(campaign)||busy)return;
  const map=maps.find(item=>item.id===mapId);
  if(!map)return;
  if(!window.confirm(`Excluir o mapa "${map.title||map.name}" e seus tokens compartilhados?`))return;
  setBusy(true);
  try{
   const linked=tokens.filter(token=>token.mapId===mapId);
   for(let offset=0;offset<linked.length;offset+=450){
    const batch=writeBatch(db);
    for(const token of linked.slice(offset,offset+450)){
     batch.delete(doc(db,"campaignTokens",token.id));
    }
    await batch.commit();
   }
   await deleteDoc(doc(db,"campaignMaps",mapId));
   notify("Mapa compartilhado e tokens excluídos.","success");
  }catch(error){notify(error.message||"Não foi possível excluir o mapa.","error");}
  finally{setBusy(false);}
 }
 const onCampaignChange=()=>{
  campaign=campaigns.find(item=>item.id===$("#dnMapSyncCampaign").value)||null;
  $("#dnMapUpload").hidden=!isManager(campaign);
  listen();
 };
 const onClick=event=>{
  const button=event.target.closest("button[data-map-action]");
  if(!button||!container.contains(button))return;
  if(button.dataset.mapAction==="download")exportMap(button.dataset.id);
  if(button.dataset.mapAction==="cache")cacheMap(button.dataset.id);
  if(button.dataset.mapAction==="delete")void deleteMap(button.dataset.id);
 };
 const onPublish=()=>void publish();
 const onExportCache=()=>{
  if(!campaign)return;
  downloadJSON(`DieGhost-${campaign.name}-map-cache`,{
   campaignId:campaign.id,
   maps:readCache("maps",user.uid,campaign.id),
   tokens:readCache("tokens",user.uid,campaign.id),
   exportedAt:new Date().toISOString()
  });
 };
 $("#dnMapSyncCampaign").addEventListener("change",onCampaignChange);
 $("#dnMapSyncPublish").addEventListener("click",onPublish);
 $("#dnMapSyncExportCache").addEventListener("click",onExportCache);
 container.addEventListener("click",onClick);
 initialize();
 return{
  refresh:listen,
  destroy(){
   if(destroyed)return;destroyed=true;cleanup();
   $("#dnMapSyncCampaign")?.removeEventListener("change",onCampaignChange);
   $("#dnMapSyncPublish")?.removeEventListener("click",onPublish);
   $("#dnMapSyncExportCache")?.removeEventListener("click",onExportCache);
   container.removeEventListener("click",onClick);
   container.replaceChildren();
  }
 };
}
