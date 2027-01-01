import { app, db, firebaseConfigReady } from "../firebase/config.js";
import {
  collection, deleteDoc, doc, orderBy, query,
  serverTimestamp, setDoc, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
import {
  deleteObject, getBytes, getMetadata, getStorage, ref, uploadBytes
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js";
import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";

export const CAMPAIGN_FILE_LIMITS=Object.freeze({
  image:10*1024*1024,
  document:15*1024*1024,
  audioVideo:25*1024*1024,
  name:180,
  description:500
});
const MIME_GROUPS=Object.freeze({
  image:new Set(["image/png","image/jpeg","image/webp","image/gif"]),
  document:new Set(["application/pdf","text/plain","application/json"]),
  audioVideo:new Set(["audio/mpeg","audio/ogg","audio/wav","audio/webm","video/mp4","video/webm"])
});
const STYLE=`
.dn-files{display:grid;gap:14px;color:#f5f3ff}
.dn-files *{box-sizing:border-box}
.dn-files h2{margin:0 0 5px;font-size:21px}
.dn-files-muted{font-size:12px;color:#a5a2bb;line-height:1.6}
.dn-files-panel{padding:14px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-files label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-files input,.dn-files select,.dn-files textarea{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-files textarea{min-height:70px;resize:vertical}
.dn-files-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-files .full{grid-column:1/-1}
.dn-files button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-files button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-files button.danger{color:#ff9caa;border-color:#ff9caa44}
.dn-files button:disabled{opacity:.5;cursor:not-allowed}
.dn-files-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:9px}
.dn-file-card{display:grid;gap:8px;padding:12px;border:1px solid #ffffff18;border-radius:9px;background:#ffffff05;min-width:0}
.dn-file-card strong{font-size:12px;overflow-wrap:anywhere}
.dn-file-badges{display:flex;gap:5px;flex-wrap:wrap}
.dn-file-badge{padding:4px 7px;border-radius:20px;background:#ffffff0c;color:#c9c4dd;font-size:9px}
.dn-file-actions{display:flex;gap:7px;flex-wrap:wrap}
.dn-files-message{padding:10px;border-radius:8px;background:#ffffff07;color:#c9c4dd;font-size:11px;line-height:1.6;overflow-wrap:anywhere}
.dn-files-message.error{color:#ff9caa}
.dn-files-message.success{color:#8ee4b0}
@media(max-width:620px){.dn-files-form{grid-template-columns:1fr}.dn-files .full{grid-column:auto}.dn-files-panel{padding:12px}}
`;
function injectStyles(){
 if(document.getElementById("dn-files-style"))return;
 const style=document.createElement("style");style.id="dn-files-style";style.textContent=STYLE;document.head.appendChild(style);
}
function escapeHTML(value){
 return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function isManager(campaign){return ["owner","gm","co_gm"].includes(campaign?.membershipRole);}
function categoryFor(file){
 const type=String(file.type||"");
 for(const [category,mimes] of Object.entries(MIME_GROUPS))if(mimes.has(type))return category;
 return null;
}
function maxSize(category){
 return category==="image"?CAMPAIGN_FILE_LIMITS.image:
  category==="document"?CAMPAIGN_FILE_LIMITS.document:CAMPAIGN_FILE_LIMITS.audioVideo;
}
function safeFileName(name){
 const value=String(name||"arquivo").normalize("NFKC").replace(/[\\/\0-\x1f]/g,"_").trim().slice(0,CAMPAIGN_FILE_LIMITS.name);
 return value||"arquivo";
}
function formatBytes(value){
 const size=Number(value)||0;
 if(size<1024)return `${size} B`;
 if(size<1024*1024)return `${(size/1024).toFixed(1)} KB`;
 return `${(size/1024/1024).toFixed(1)} MB`;
}
function formatDate(value){
 const time=value?.toDate?.()||new Date(value);
 return Number.isFinite(time.getTime())?time.toLocaleString():"Data indisponível";
}

export function mountCampaignFiles({container,user}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Arquivos da campanha: container ou usuário inválido.");
 injectStyles();
 const storage=firebaseConfigReady&&app?getStorage(app):null;
 const functions=firebaseConfigReady&&app?getFunctions(app,"us-central1"):null;
 const finalizeUploadCall=functions?httpsCallable(functions,"finalizeCampaignFileUpload"):null;
 let campaigns=[],campaign=null,files=[],unsubscribe=null,destroyed=false,busy=false;
 let activeDownloads=new Set();
 container.innerHTML=`
 <section class="dn-files">
  <header><h2>Biblioteca de arquivos</h2><p class="dn-files-muted">Mapas, imagens, fichas, documentos e áudios da campanha. Os arquivos são privados e o acesso é validado pelas permissões da campanha.</p></header>
  <section class="dn-files-panel">
   <label>Campanha<select id="dnFilesCampaign"><option>Carregando...</option></select><span id="dnFilesStatus" class="dn-files-muted">Carregando...</span></label>
  </section>
  <section class="dn-files-panel">
   <h3 style="font-size:14px;margin:0 0 9px">Enviar arquivo</h3>
   <div class="dn-files-form">
    <label class="full">Arquivo<input id="dnFilesUpload" type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,application/json,audio/mpeg,audio/ogg,audio/wav,audio/webm,video/mp4,video/webm"></label>
    <label>Visibilidade<select id="dnFilesVisibility"><option value="campaign">Todos os membros</option><option value="gm">Somente mestres</option></select></label>
    <label>Descrição<input id="dnFilesDescription" maxlength="500" placeholder="Opcional"></label>
   </div>
   <p class="dn-files-muted">Imagens: até 10 MB. Documentos: até 15 MB. Áudio e vídeo: até 25 MB. Formatos executáveis não são aceitos.</p>
   <button class="primary" id="dnFilesSend" type="button">Enviar para a campanha</button>
  </section>
  <section class="dn-files-panel">
   <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h3 style="font-size:14px;margin:0">Arquivos disponíveis</h3><span id="dnFilesCount" class="dn-files-muted">0 arquivos</span></div>
   <div id="dnFilesList" class="dn-files-grid" style="margin-top:10px"></div>
  </section>
  <div id="dnFilesNotice" class="dn-files-message" role="status"></div>
 </section>`;
 const $=selector=>container.querySelector(selector);
 function notify(value,type=""){
  $("#dnFilesNotice").textContent=value;
  $("#dnFilesNotice").className=`dn-files-message ${type}`;
 }
 function cleanup(){unsubscribe?.();unsubscribe=null;files=[];}
 function render(){
  $("#dnFilesCount").textContent=`${files.length} arquivo(s)`;
  $("#dnFilesList").innerHTML=files.length?files.map(file=>`
   <article class="dn-file-card">
    <div class="dn-file-badges"><span class="dn-file-badge">${escapeHTML(categoryFor({type:file.contentType})||"arquivo")}</span><span class="dn-file-badge">${escapeHTML(file.visibility)}</span><span class="dn-file-badge">${formatBytes(file.size)}</span></div>
    <strong>${escapeHTML(file.name)}</strong>
    <span class="dn-files-muted">${escapeHTML(file.description||file.contentType)} · ${escapeHTML(formatDate(file.createdAt))}</span>
    <span class="dn-files-muted">Enviado por ${escapeHTML(file.uploaderId===user.uid?"você":file.uploaderName||file.uploaderId)}</span>
    <div class="dn-file-actions">
     <button data-file-action="download" data-id="${escapeHTML(file.id)}" ${activeDownloads.has(file.id)?"disabled":""}>Baixar</button>
     ${(isManager(campaign)||file.uploaderId===user.uid)?'<button class="danger" data-file-action="delete" data-id="'+escapeHTML(file.id)+'">Excluir</button>':""}
    </div>
   </article>`).join(""):'<div class="dn-files-message">Nenhum arquivo disponível nesta campanha.</div>';
 }
 function listen(){
  cleanup();
  if(!firebaseConfigReady||!campaign||!storage){
   $("#dnFilesStatus").textContent="Aguardando Firebase";
   $("#dnFilesSend").disabled=true;render();return;
  }
  const audience=isManager(campaign)?["campaign","gm"]:["campaign"];
  $("#dnFilesVisibility").disabled=!isManager(campaign);
  if(!isManager(campaign))$("#dnFilesVisibility").value="campaign";
  $("#dnFilesSend").disabled=false;
  unsubscribe=onSnapshot(query(
   collection(db,"campaignFiles"),
   where("campaignId","==",campaign.id),
   where("visibility","in",audience),
   where("status","==","ready"),
   orderBy("createdAt","desc")
  ),snapshot=>{
   if(destroyed)return;
   files=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   $("#dnFilesStatus").textContent="Sincronizado";
   render();
  },error=>{
   $("#dnFilesStatus").textContent="Indisponível";
   notify(error.message||"Falha ao carregar arquivos.","error");
  });
 }
 async function initialize(){
  if(!firebaseConfigReady){$("#dnFilesCampaign").innerHTML='<option value="">Configure Firebase</option>';return;}
  try{
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnFilesCampaign").innerHTML=campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join("")||'<option value="">Nenhuma campanha</option>';
   campaign=campaigns[0]||null;$("#dnFilesCampaign").value=campaign?.id||"";
   listen();
  }catch(error){notify(error.message||"Não foi possível carregar campanhas.","error");}
 }
 async function upload(){
  if(busy||!campaign||!storage||!firebaseConfigReady)return;
  const file=$("#dnFilesUpload").files?.[0];
  if(!file){notify("Selecione um arquivo.","error");return;}
  const category=categoryFor(file);
  if(!category){notify("Formato não permitido. Use imagem, PDF, TXT, JSON, áudio MP3/OGG/WAV/WebM ou vídeo MP4/WebM.","error");return;}
  if(file.size<=0||file.size>maxSize(category)){notify(`Arquivo excede o limite de ${formatBytes(maxSize(category))} para este formato.`,"error");return;}
  const visibility=isManager(campaign)?$("#dnFilesVisibility").value:"campaign";
  const id=crypto.randomUUID();
  const name=safeFileName(file.name);
  const path=`campaigns/${campaign.id}/${id}/${name}`;
  const fileRef=doc(db,"campaignFiles",id);
  const storageRef=ref(storage,path);
  busy=true;$("#dnFilesSend").disabled=true;
  let metadataCreated=false,uploaded=false;
  try{
   await setDoc(fileRef,{
    id,campaignId:campaign.id,ownerId:campaign.ownerId,
    uploaderId:user.uid,uploaderName:String(user.displayName||"").slice(0,80),
    name,description:String($("#dnFilesDescription").value||"").slice(0,500),
    path,contentType:file.type,size:file.size,visibility,
    status:"uploading",createdAt:serverTimestamp(),updatedAt:serverTimestamp()
   });
   metadataCreated=true;
   await uploadBytes(storageRef,file,{
    contentType:file.type,
    customMetadata:{campaignId:campaign.id,fileId:id,uploaderId:user.uid}
   });
   uploaded=true;
   if(!finalizeUploadCall)throw new Error("Serviço de validação de arquivos indisponível.");
   await finalizeUploadCall({campaignId:campaign.id,fileId:id});
   $("#dnFilesUpload").value="";$("#dnFilesDescription").value="";
   notify("Arquivo enviado e disponibilizado aos membros autorizados.","success");
  }catch(error){
   if(uploaded){try{await deleteObject(storageRef);}catch{}}
   if(metadataCreated){try{await deleteDoc(fileRef);}catch{}}
   notify(error.message||"Não foi possível enviar o arquivo.","error");
  }finally{busy=false;$("#dnFilesSend").disabled=false;}
 }
 async function downloadFile(id){
  const file=files.find(item=>item.id===id);
  if(!file||!storage||activeDownloads.has(id))return;
  activeDownloads.add(id);render();
  try{
   const metadata=await getMetadata(ref(storage,file.path));
   if(metadata.customMetadata?.fileId!==id||metadata.customMetadata?.campaignId!==campaign.id){
    throw new Error("O arquivo armazenado não corresponde ao registro da campanha.");
   }
   const bytes=await getBytes(ref(storage,file.path),Math.ceil(Number(file.size)||0));
   const blob=new Blob([bytes],{type:file.contentType||"application/octet-stream"});
   const url=URL.createObjectURL(blob),anchor=document.createElement("a");
   anchor.href=url;anchor.download=file.name;document.body.appendChild(anchor);
   anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
   notify(`Download de "${file.name}" iniciado.`,"success");
  }catch(error){notify(error.message||"Não foi possível baixar o arquivo.","error");}
  finally{activeDownloads.delete(id);render();}
 }
 async function deleteFile(id){
  const file=files.find(item=>item.id===id);
  if(!file||busy)return;
  if(!window.confirm(`Excluir "${file.name}" permanentemente?`))return;
  busy=true;
  try{
   await deleteObject(ref(storage,file.path));
   await deleteDoc(doc(db,"campaignFiles",id));
   notify("Arquivo excluído.","success");
  }catch(error){notify(error.message||"Não foi possível excluir o arquivo. Verifique se já foi removido do Storage.","error");}
  finally{busy=false;}
 }
 const onCampaignChange=()=>{campaign=campaigns.find(item=>item.id===$("#dnFilesCampaign").value)||null;listen();};
 const onUpload=()=>void upload();
 const onClick=event=>{
  const button=event.target.closest("button[data-file-action]");
  if(!button||!container.contains(button))return;
  if(button.dataset.fileAction==="download")void downloadFile(button.dataset.id);
  if(button.dataset.fileAction==="delete")void deleteFile(button.dataset.id);
 };
 $("#dnFilesCampaign").addEventListener("change",onCampaignChange);
 $("#dnFilesSend").addEventListener("click",onUpload);
 container.addEventListener("click",onClick);
 initialize();
 return{
  refresh:initialize,
  destroy(){
   if(destroyed)return;destroyed=true;cleanup();
   $("#dnFilesCampaign")?.removeEventListener("change",onCampaignChange);
   $("#dnFilesSend")?.removeEventListener("click",onUpload);
   container.removeEventListener("click",onClick);
   container.replaceChildren();
  }
 };
}
