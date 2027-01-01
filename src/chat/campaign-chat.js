import { db, firebaseConfigReady } from "../firebase/config.js";
import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import {
  addDoc, collection, limit, onSnapshot, orderBy, query,
  serverTimestamp, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const CHANNELS=[
 ["general","Geral"],["in-character","Em personagem"],["ooc","Fora do personagem"]
];
const CSS=`
.dn-chat{display:grid;grid-template-rows:auto auto minmax(260px,1fr) auto;gap:12px;min-height:520px;color:#f5f3ff}
.dn-chat *{box-sizing:border-box}
.dn-chat h2{margin:0 0 5px;font-size:21px}
.dn-chat-muted{font-size:12px;color:#a5a2bb;line-height:1.6}
.dn-chat-panel{padding:13px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-chat label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-chat input,.dn-chat select,.dn-chat textarea{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-chat textarea{min-height:65px;max-height:180px;resize:vertical}
.dn-chat-bar{display:grid;grid-template-columns:1fr auto;gap:9px;align-items:end}
.dn-chat-feed{display:flex;flex-direction:column;gap:9px;min-height:260px;max-height:58vh;overflow:auto;padding:12px;border:1px solid #ffffff18;border-radius:12px;background:#11111b}
.dn-chat-message{max-width:min(88%,700px);align-self:flex-start;padding:10px;border:1px solid #ffffff16;border-radius:10px;background:#ffffff07;overflow-wrap:anywhere}
.dn-chat-message.mine{align-self:flex-end;background:#6a54a51c;border-color:#8f79d344}
.dn-chat-message.secret{border-color:#bf9d6044;background:#bf9d6010}
.dn-chat-message strong{font-size:11px}
.dn-chat-message p{margin:6px 0 3px;font-size:12px;line-height:1.6;white-space:pre-wrap}
.dn-chat-time{font-size:9px;color:#9a96b1}
.dn-chat-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.dn-chat button{padding:9px 13px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-chat button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-chat button:disabled{opacity:.5;cursor:not-allowed}
.dn-chat-notice{padding:9px;border-radius:8px;background:#ffffff07;color:#c9c4dd;font-size:11px;line-height:1.5}
.dn-chat-notice.error{color:#ff9caa}
.dn-chat-notice.success{color:#8ee4b0}
@media(max-width:600px){.dn-chat-bar{grid-template-columns:1fr}.dn-chat-message{max-width:96%}.dn-chat{min-height:480px}}
`;
function injectStyles(){
 if(document.getElementById("dn-chat-style"))return;
 const style=document.createElement("style");style.id="dn-chat-style";style.textContent=CSS;document.head.appendChild(style);
}
function escapeHTML(value){
 return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function roleIsManager(campaign){return ["owner","gm","co_gm"].includes(campaign?.membershipRole);}
function timestampValue(value){return value?.toMillis?.()??(value instanceof Date?value.getTime():0);}
function formatTime(value){
 const time=timestampValue(value);
 return time?new Date(time).toLocaleString():"agora";
}

export function mountCampaignChat({container,user}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Chat: container ou usuário inválido.");
 injectStyles();
 let campaigns=[],campaign=null,channel="general",messages=[],unsubscribers=[];
 let destroyed=false,busy=false;
 container.innerHTML=`
 <section class="dn-chat">
  <header><h2>Chat da campanha</h2><p class="dn-chat-muted">Conversa em tempo real, canais de interpretação e mensagens reservadas à equipe de mestres.</p></header>
  <section class="dn-chat-panel">
   <div class="dn-chat-bar">
    <label>Campanha<select id="dnChatCampaign"><option>Carregando...</option></select></label>
    <label>Canal<select id="dnChatChannel">${CHANNELS.map(([value,label])=>`<option value="${value}">${label}</option>`).join("")}</select></label>
   </div>
   <div class="dn-chat-actions" style="margin-top:9px">
    <label style="display:flex;align-items:center;gap:6px"><input id="dnChatGMOnly" type="checkbox" style="width:auto"> Mensagens somente para mestres</label>
    <span id="dnChatStatus" class="dn-chat-muted">Carregando...</span>
   </div>
  </section>
  <section id="dnChatFeed" class="dn-chat-feed" aria-live="polite"><div class="dn-chat-notice">Carregando mensagens...</div></section>
  <section class="dn-chat-panel">
   <label>Mensagem<textarea id="dnChatInput" maxlength="2000" placeholder="Escreva sua mensagem..."></textarea></label>
   <div class="dn-chat-actions" style="justify-content:space-between;margin-top:8px">
    <span class="dn-chat-muted" id="dnChatCounter">0 / 2000</span>
    <button class="primary" id="dnChatSend" type="button">Enviar mensagem</button>
   </div>
  </section>
  <div id="dnChatNotice" class="dn-chat-notice" role="status"></div>
 </section>`;
 const $=selector=>container.querySelector(selector);
 function notify(value,type=""){
  $("#dnChatNotice").textContent=value;
  $("#dnChatNotice").className=`dn-chat-notice ${type}`;
 }
 function cleanup(){for(const stop of unsubscribers)stop?.();unsubscribers=[];messages=[];}
 function render({scroll=false}={}){
  const feed=$("#dnChatFeed");
  const wasNearBottom=feed.scrollHeight-feed.scrollTop-feed.clientHeight<70;
  feed.innerHTML=messages.length?messages.map(message=>{
   const mine=message.userId===user.uid;
   const secret=message.visibility==="gm";
   return `
    <article class="dn-chat-message ${mine?"mine":""} ${secret?"secret":""}">
     <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <strong>${escapeHTML(message.displayName||"Jogador")}</strong>
      <span class="dn-chat-time">${escapeHTML(formatTime(message.createdAt))}${secret?" · Mestres":""}</span>
     </div>
     <p>${escapeHTML(message.text)}</p>
    </article>`;
  }).join(""):'<div class="dn-chat-notice">Ainda não há mensagens neste canal.</div>';
  if(scroll||wasNearBottom)feed.scrollTop=feed.scrollHeight;
 }
 function listen(){
  cleanup();
  if(!firebaseConfigReady||!campaign){$("#dnChatStatus").textContent="Aguardando Firebase";render();return;}
  const messagesRef=collection(db,"campaigns",campaign.id,"messages");
  const audiences=roleIsManager(campaign)?["campaign","gm"]:["campaign"];
  const selectedChannel=channel;
  const audienceMessages=new Map();
  for(const visibility of audiences){
   const unsubscribe=onSnapshot(query(
    messagesRef,
    where("channel","==",selectedChannel),
    where("visibility","==",visibility),
    orderBy("createdAt","asc"),
    limit(100)
   ),snapshot=>{
    if(destroyed||channel!==selectedChannel)return;
    audienceMessages.set(visibility,new Map(snapshot.docs.map(item=>[item.id,{...item.data(),id:item.id}])));
    const combined=new Map();
    for(const rows of audienceMessages.values())for(const [id,message] of rows)combined.set(id,message);
    messages=[...combined.values()].sort((a,b)=>timestampValue(a.createdAt)-timestampValue(b.createdAt));
    render();
    $("#dnChatStatus").textContent="Sincronizado";
   },error=>{
    $("#dnChatStatus").textContent="Indisponível";
    notify(error.message||"Falha ao carregar mensagens.","error");
   });
   unsubscribers.push(unsubscribe);
  }
  const manager=roleIsManager(campaign);
  $("#dnChatGMOnly").disabled=!manager;
  if(!manager)$("#dnChatGMOnly").checked=false;
 }
 async function initialize(){
  if(!firebaseConfigReady){$("#dnChatCampaign").innerHTML='<option value="">Configure Firebase</option>';return;}
  try{
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnChatCampaign").innerHTML=campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join("")||'<option value="">Nenhuma campanha</option>';
   campaign=campaigns[0]||null;$("#dnChatCampaign").value=campaign?.id||"";
   listen();
  }catch(error){notify(error.message||"Não foi possível carregar campanhas.","error");}
 }
 async function send(){
  if(busy||!campaign||!firebaseConfigReady)return;
  const textValue=$("#dnChatInput").value.trim();
  if(!textValue){notify("Escreva uma mensagem antes de enviar.","error");return;}
  if(textValue.length>2000){notify("A mensagem ultrapassa 2000 caracteres.","error");return;}
  const gmOnly=$("#dnChatGMOnly").checked;
  if(gmOnly&&!roleIsManager(campaign)){notify("Somente mestres podem enviar mensagens reservadas.","error");return;}
  busy=true;$("#dnChatSend").disabled=true;
  try{
   await addDoc(collection(db,"campaigns",campaign.id,"messages"),{
    campaignId:campaign.id,
    ownerId:campaign.ownerId,
    userId:user.uid,
    displayName:String(user.displayName||user.email||"Jogador").slice(0,80),
    channel,
    visibility:gmOnly?"gm":"campaign",
    type:"text",
    text:textValue,
    createdAt:serverTimestamp()
   });
   $("#dnChatInput").value="";
   $("#dnChatCounter").textContent="0 / 2000";
   notify("Mensagem enviada.","success");
  }catch(error){notify(error.message||"Não foi possível enviar a mensagem.","error");}
  finally{busy=false;$("#dnChatSend").disabled=false;}
 }
 const onCampaignChange=()=>{campaign=campaigns.find(item=>item.id===$("#dnChatCampaign").value)||null;listen();};
 const onChannelChange=()=>{channel=$("#dnChatChannel").value;listen();};
 const onSend=()=>void send();
 const onInput=()=>$("#dnChatCounter").textContent=`${$("#dnChatInput").value.length} / 2000`;
 const onKeyDown=event=>{if(event.key==="Enter"&&(event.ctrlKey||event.metaKey)){event.preventDefault();void send();}};
 $("#dnChatCampaign").addEventListener("change",onCampaignChange);
 $("#dnChatChannel").addEventListener("change",onChannelChange);
 $("#dnChatSend").addEventListener("click",onSend);
 $("#dnChatInput").addEventListener("input",onInput);
 $("#dnChatInput").addEventListener("keydown",onKeyDown);
 initialize();
 return{
  refresh:initialize,
  destroy(){
   if(destroyed)return;destroyed=true;cleanup();
   $("#dnChatCampaign")?.removeEventListener("change",onCampaignChange);
   $("#dnChatChannel")?.removeEventListener("change",onChannelChange);
   $("#dnChatSend")?.removeEventListener("click",onSend);
   $("#dnChatInput")?.removeEventListener("input",onInput);
   $("#dnChatInput")?.removeEventListener("keydown",onKeyDown);
   container.replaceChildren();
  }
 };
}
