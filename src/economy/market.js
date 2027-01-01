import { app, db, firebaseConfigReady, CLOUD_FUNCTIONS_ENABLED } from "../firebase/config.js";
import { listCampaignsForUser } from "../campaigns/campaign-firestore.js";
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  getFunctions,
  httpsCallable
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
import {
  createShop,
  restockShop
} from "./market-engine.js";

const CSS=`
.dn-market{display:grid;gap:15px;color:#f5f3ff}.dn-market [hidden]{display:none!important}
.dn-market *{box-sizing:border-box}
.dn-market h2{margin:0 0 6px;font-size:21px}
.dn-market h3{margin:0 0 8px;font-size:14px}
.dn-market-muted{font-size:12px;color:#a5a2bb;line-height:1.65}
.dn-market-panel{padding:15px;border:1px solid #ffffff18;border-radius:12px;background:#191927}
.dn-market input,.dn-market textarea,.dn-market select{width:100%;min-width:0;padding:10px;border:1px solid #ffffff22;border-radius:8px;background:#11111d;color:#fff;font:inherit;font-size:12px}
.dn-market textarea{min-height:110px;resize:vertical;font-family:ui-monospace,monospace;line-height:1.5}
.dn-market label{display:grid;gap:6px;color:#c9c4dd;font-size:10px;font-weight:800}
.dn-market-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-market-field.full{grid-column:1/-1}
.dn-market button{padding:9px 12px;border:1px solid #ffffff22;border-radius:8px;background:#ffffff0a;color:#fff;font:inherit;font-size:10px;font-weight:800;cursor:pointer}
.dn-market button.primary{border:0;background:linear-gradient(110deg,#8059db,#507de3)}
.dn-market button.danger{color:#ff9caa;border-color:#ff9caa44}
.dn-market button:disabled{opacity:.5;cursor:not-allowed}
.dn-market-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.dn-market-card{display:grid;gap:9px;padding:13px;border:1px solid #ffffff18;border-radius:10px;background:#ffffff05;min-width:0}
.dn-market-card h4{margin:0;font-size:13px;overflow-wrap:anywhere}
.dn-market-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.dn-market-badges{display:flex;gap:5px;flex-wrap:wrap}
.dn-market-badge{padding:4px 7px;border-radius:20px;background:#ffffff0c;color:#c9c4dd;font-size:9px}
.dn-market-item{padding:9px;border:1px solid #ffffff16;border-radius:8px;background:#ffffff04;display:grid;gap:6px}
.dn-market-item strong{font-size:11px}
.dn-market-item small{font-size:10px;color:#a5a2bb}
.dn-market-actions{display:flex;gap:7px;flex-wrap:wrap}
.dn-market-wallet{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:9px}
.dn-market-wallet-item{padding:11px;border-radius:9px;background:#ffffff07}
.dn-market-wallet-item strong{display:block;font-size:14px}
.dn-market-wallet-item small{display:block;color:#a5a2bb;font-size:10px;margin-top:4px}
.dn-market-msg{padding:10px;border-radius:8px;background:#ffffff07;font-size:11px;line-height:1.6;color:#c9c4dd;margin-top:9px}
.dn-market-msg.error{color:#ff9caa}
.dn-market-msg.success{color:#8ee4b0}
.dn-market-empty{padding:23px;border:1px dashed #ffffff24;border-radius:10px;color:#a5a2bb;text-align:center;font-size:12px;line-height:1.6}
@media(max-width:620px){.dn-market-form{grid-template-columns:1fr}.dn-market-field.full{grid-column:auto}.dn-market-panel{padding:12px}}
`;

function injectStyles(){
 if(document.getElementById("dn-market-style"))return;
 const style=document.createElement("style");style.id="dn-market-style";style.textContent=CSS;document.head.appendChild(style);
}
function escapeHTML(value){
 return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function manager(campaign){return ["owner","gm","co_gm"].includes(campaign?.membershipRole);}
function parseJSON(selector,label){
 try{return JSON.parse(document.querySelector(selector).value);}
 catch{throw new Error(`${label}: JSON inválido.`);}
}

export function mountMarket({container,user,section=""}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Mercado: container ou usuário inválido.");
 injectStyles();
 const functions=firebaseConfigReady && CLOUD_FUNCTIONS_ENABLED ? getFunctions(app,"us-central1") : null;
 const purchaseCall=functions?httpsCallable(functions,"purchaseShopItem"):null;
 const createTradeCall=functions?httpsCallable(functions,"createPlayerTradeOffer"):null;
 const respondTradeCall=functions?httpsCallable(functions,"respondToPlayerTradeOffer"):null;
 const adjustCall=functions?httpsCallable(functions,"adjustCampaignMarketCurrency"):null;
 const createAuctionCall=functions?httpsCallable(functions,"createCampaignAuction"):null;
 const placeBidCall=functions?httpsCallable(functions,"placeCampaignAuctionBid"):null;
 const settleAuctionCall=functions?httpsCallable(functions,"settleCampaignAuction"):null;

 let campaigns=[],campaign=null,shops=[],wallet={balances:{},items:[]},offers=[],auctions=[];
 let listeners=[],destroyed=false,busy=false;
 container.innerHTML=`
 <section class="dn-market">
  <header><h2>Economia e mercado</h2><p class="dn-market-muted">No plano gratuito, você pode consultar e organizar lojas. Compras, alterações de carteiras, trocas e leilões ficam bloqueados porque exigem transações confiáveis no servidor.</p></header>
  <section class="dn-market-panel"><label>Campanha<select id="dnMarketCampaign"><option>Carregando...</option></select></label><div id="dnMarketStatus" class="dn-market-muted" style="margin-top:8px">Sincronizando...</div></section>
  <section class="dn-market-panel">
   <h3>Minha carteira</h3>
   <div id="dnMarketWallet" class="dn-market-wallet"><div class="dn-market-empty">Carregando carteira...</div></div>
  </section>
  <section class="dn-market-panel" data-market-section="shops">
   <div class="dn-market-row"><div><h3>Mercadores e lojas</h3><p class="dn-market-muted">Os estoques e preços são gerenciados pela equipe da campanha.</p></div><span id="dnMarketShopCount" class="dn-market-muted">0 lojas</span></div>
   <div id="dnMarketShops" class="dn-market-grid"><div class="dn-market-empty">Carregando lojas...</div></div>
  </section>
  <section class="dn-market-panel" data-market-section="auctions">
   <h3>Leilões da campanha</h3>
   <div id="dnMarketAuctions" class="dn-market-grid"><div class="dn-market-empty">Carregando leilões...</div></div>
   <div style="border-top:1px solid #ffffff16;margin-top:14px;padding-top:13px">
    <h4 style="font-size:12px;margin:0 0 9px">Anunciar um item</h4>
    <div class="dn-market-form">
     <label>Item<select id="marketAuctionItem"><option value="">Sua carteira está vazia</option></select></label>
     <label>Quantidade<input id="marketAuctionQuantity" type="number" min="1" step="1" value="1"></label>
     <label>Moeda<input id="marketAuctionCurrency" maxlength="40" value="gold"></label>
     <label>Lance inicial<input id="marketAuctionStart" type="number" min="1" step="1" value="10"></label>
     <label>Incremento mínimo<input id="marketAuctionIncrement" type="number" min="1" step="1" value="1"></label>
     <label>Duração (horas)<input id="marketAuctionHours" type="number" min="1" max="720" value="24"></label>
    </div>
    <button id="marketAuctionCreate" class="primary" type="button" style="margin-top:10px">Anunciar item em leilão</button>
   </div>
  </section>
  <section class="dn-market-panel" id="dnMarketShopForm" data-market-section="shops">
   <h3>Criar loja</h3>
   <div class="dn-market-form">
    <label>Nome<input id="marketShopName" maxlength="100"></label>
    <label>Localização<input id="marketShopLocation" maxlength="100"></label>
    <label>Visibilidade<select id="marketShopVisibility"><option value="campaign">Campanha</option><option value="gm">Somente mestres</option></select></label>
    <label>Desconto máximo (%)<input id="marketShopDiscount" type="number" min="0" max="50" step="1" value="0"></label>
    <label>Permitir barganha<select id="marketShopBargain"><option value="false">Não</option><option value="true">Sim</option></select></label>
    <label class="dn-market-field full">Descrição<input id="marketShopDescription" maxlength="1000"></label>
    <label class="dn-market-field full">Itens em JSON<textarea id="marketShopItems">[
  {"itemId":"potion","name":"Poção de cura","quantity":1,"unitPrice":{"gold":25},"stock":10,"maxStock":20,"restockAmount":5,"restockHours":24}
]</textarea></label>
   </div>
   <div class="dn-market-actions" style="margin-top:10px"><button class="primary" id="marketShopCreate" type="button">Criar loja</button></div>
  </section>
  <section class="dn-market-panel" id="dnMarketWalletAdmin" data-market-section="shops">
   <h3>Administrar carteira de jogador</h3>
   <p class="dn-market-muted">Créditos e débitos ficam registrados no livro-razão da campanha.</p>
   <div class="dn-market-form">
    <label>ID do jogador<input id="marketWalletTarget" maxlength="128"></label>
    <label>Moeda<input id="marketWalletCurrency" maxlength="40" placeholder="gold"></label>
    <label>Variação (+ ou -)<input id="marketWalletDelta" type="number" step="1" min="-1000000000" max="1000000000"></label>
    <label>Motivo<input id="marketWalletReason" maxlength="300"></label>
   </div>
   <button class="primary" id="marketWalletAdjust" type="button" style="margin-top:10px">Aplicar ajuste</button>
  </section>
  <section class="dn-market-panel" data-market-section="trading">
   <h3>Propor uma troca</h3>
   <p class="dn-market-muted">A outra pessoa só recebe a troca depois de aceitar. Os dois inventários e as duas carteiras são atualizados na mesma transação.</p>
   <div class="dn-market-form">
    <label>ID do jogador destinatário<input id="marketTradeTarget" maxlength="128"></label>
    <label>Validade (horas)<input id="marketTradeHours" type="number" min="1" max="720" value="24"></label>
    <label>Itens oferecidos (JSON)<textarea id="marketTradeOfferedItems">[]</textarea></label>
    <label>Itens solicitados (JSON)<textarea id="marketTradeRequestedItems">[]</textarea></label>
    <label>Moedas oferecidas (JSON)<textarea id="marketTradeOfferedCurrency">{"gold":0}</textarea></label>
    <label>Moedas solicitadas (JSON)<textarea id="marketTradeRequestedCurrency">{"gold":0}</textarea></label>
    <label class="dn-market-field full">Mensagem<input id="marketTradeNote" maxlength="500"></label>
   </div>
   <button class="primary" id="marketTradeCreate" type="button" style="margin-top:10px">Enviar oferta de troca</button>
   <div id="marketTradeMessage" class="dn-market-msg" role="status"></div>
  </section>
  <section class="dn-market-panel" data-market-section="trading"><h3>Minhas ofertas de troca</h3><div id="dnMarketTrades" class="dn-market-grid"><div class="dn-market-empty">Carregando ofertas...</div></div></section>
  <div class="dn-market-msg" id="dnMarketMessage" role="status"></div>
 </section>`;
 const $=selector=>container.querySelector(selector);
 if(section){
  container.querySelectorAll("[data-market-section]").forEach(panel=>{
   panel.hidden=panel.dataset.marketSection!==section;
  });
 }
 function notify(value,type=""){
  $("#dnMarketMessage").textContent=value;
  $("#dnMarketMessage").className=`dn-market-msg ${type}`;
 }
 function tradeMessage(value,type=""){
  $("#marketTradeMessage").textContent=value;
  $("#marketTradeMessage").className=`dn-market-msg ${type}`;
 }
 function stopListeners(){for(const stop of listeners)stop?.();listeners=[];}
 function setBusy(value){busy=value;for(const selector of ["#marketShopCreate","#marketWalletAdjust","#marketTradeCreate","#marketAuctionCreate"])$(selector).disabled=value;}
 function renderWallet(){
  const currencies=Object.entries(wallet.balances||{});
  const items=Array.isArray(wallet.items)?wallet.items:[];
  const data=[
   ...currencies.map(([name,value])=>({name,value,kind:"Moeda"})),
   ...items.map(item=>({name:item.name||item.itemId,value:item.quantity,kind:"Item"}))
  ];
  $("#dnMarketWallet").innerHTML=data.length?data.map(item=>`
   <div class="dn-market-wallet-item"><strong>${Number(item.value).toLocaleString()}</strong><small>${escapeHTML(item.kind)} · ${escapeHTML(item.name)}</small></div>
  `).join(""):'<div class="dn-market-empty">Sua carteira está vazia. Peça ao mestre para registrar suas moedas iniciais.</div>';
  $("#marketAuctionItem").innerHTML=items.length
   ?items.map(item=>`<option value="${escapeHTML(item.itemId)}">${escapeHTML(item.name||item.itemId)} · ${Number(item.quantity)}</option>`).join("")
   :'<option value="">Sua carteira está vazia</option>';
 }
 function renderShops(){
  $("#dnMarketShopCount").textContent=`${shops.length} loja(s)`;
  $("#dnMarketShops").innerHTML=shops.length?shops.map(shop=>`
   <article class="dn-market-card">
    <div class="dn-market-badges"><span class="dn-market-badge">${escapeHTML(shop.visibility)}</span><span class="dn-market-badge">${shop.active?"Aberta":"Fechada"}</span></div>
    <h4>${escapeHTML(shop.name)}</h4>
    <p class="dn-market-muted">${escapeHTML(shop.description||"Sem descrição.")}</p>
    <p class="dn-market-muted">${escapeHTML(shop.location||"Local não definido")} · Barganha até ${Number(shop.maxDiscountBasisPoints||0)/100}%</p>
    ${(shop.items||[]).filter(item=>item.enabled!==false).map(item=>`
     <div class="dn-market-item">
      <div class="dn-market-row"><strong>${escapeHTML(item.name)}</strong><small>Estoque: ${Number(item.stock)}</small></div>
      <small>${Object.entries(item.unitPrice||{}).map(([currency,amount])=>`${Number(amount)} ${escapeHTML(currency)}`).join(" · ")}</small>
      <div class="dn-market-actions">
       <button data-market-action="buy" data-shop="${escapeHTML(shop.id)}" data-item="${escapeHTML(item.itemId)}" ${!shop.active||item.stock<1?"disabled":""}>Comprar</button>
       ${manager(campaign)?'<button data-market-action="restock" data-shop="'+escapeHTML(shop.id)+'">Repor</button>':""}
      </div>
     </div>`).join("")}
    ${manager(campaign)?`<div class="dn-market-actions"><button data-market-action="toggle" data-shop="${escapeHTML(shop.id)}">${shop.active?"Fechar loja":"Abrir loja"}</button></div>`:""}
   </article>
  `).join(""):'<div class="dn-market-empty">Nenhuma loja disponível nesta campanha.</div>';
 }
 function renderAuctions(){
  const now=Date.now();
  $("#dnMarketAuctions").innerHTML=auctions.length?auctions.map(auction=>{
   const ended=auction.status==="open"&&Number(auction.endsAt)<=now;
   const time=Number(auction.endsAt);
   return `
    <article class="dn-market-card">
     <div class="dn-market-badges"><span class="dn-market-badge">${escapeHTML(auction.status)}</span><span class="dn-market-badge">${escapeHTML(auction.currency)}</span></div>
     <h4>${escapeHTML(auction.itemName)} · ${Number(auction.quantity)}</h4>
     <p class="dn-market-muted">Vendedor: ${escapeHTML(auction.sellerId)}</p>
     <p class="dn-market-muted">Maior lance: ${Number(auction.highestBidderId?auction.highestBid:auction.startPrice)} ${escapeHTML(auction.currency)} · ${Number(auction.bidsCount)} lance(s)</p>
     <p class="dn-market-muted">${Number.isFinite(time)?new Date(time).toLocaleString():"Prazo não definido"} · ${auction.highestBidderId?"Líder: "+escapeHTML(auction.highestBidderId):"Sem lances"}</p>
     <div class="dn-market-actions">
      ${auction.status==="open"&&!ended&&auction.sellerId!==user.uid
       ?'<button data-auction-action="bid" data-id="'+escapeHTML(auction.id)+'">Dar lance</button>':""}
      ${ended?'<button class="primary" data-auction-action="settle" data-id="'+escapeHTML(auction.id)+'">Liquidar leilão</button>':""}
      ${auction.status==="sold"?'<span class="dn-market-badge">Vendido por '+Number(auction.finalPrice)+' '+escapeHTML(auction.currency)+'</span>':""}
      ${auction.status==="unsold"?'<span class="dn-market-badge">Sem lances · item devolvido</span>':""}
     </div>
    </article>`;
  }).join(""):'<div class="dn-market-empty">Nenhum leilão cadastrado nesta campanha.</div>';
 }
 function renderTrades(){
  $("#dnMarketTrades").innerHTML=offers.length?offers.map(offer=>{
   const incoming=offer.targetId===user.uid;
   const mine=offer.makerId===user.uid;
   return `
    <article class="dn-market-card">
     <div class="dn-market-badges"><span class="dn-market-badge">${incoming?"Recebida":"Enviada"}</span><span class="dn-market-badge">${escapeHTML(offer.status)}</span></div>
     <h4>${incoming?"Oferta recebida de":"Oferta enviada para"} ${escapeHTML(incoming?offer.makerId:offer.targetId)}</h4>
     <p class="dn-market-muted">Oferece: ${(offer.offeredItems||[]).map(item=>`${Number(item.quantity)}× ${escapeHTML(item.name)}`).join(", ")||"nenhum item"}; moedas ${escapeHTML(JSON.stringify(offer.offeredCurrency||{} ) )}</p>
     <p class="dn-market-muted">Solicita: ${(offer.requestedItems||[]).map(item=>`${Number(item.quantity)}× ${escapeHTML(item.name)}`).join(", ")||"nenhum item"}; moedas ${escapeHTML(JSON.stringify(offer.requestedCurrency||{} ) )}</p>
     <p class="dn-market-muted">${escapeHTML(offer.note||"Sem mensagem.")}</p>
     <div class="dn-market-actions">
      ${offer.status==="pending"&&incoming?'<button class="primary" data-trade-action="accept" data-id="'+escapeHTML(offer.id)+'">Aceitar</button><button data-trade-action="decline" data-id="'+escapeHTML(offer.id)+'">Recusar</button>':""}
      ${offer.status==="pending"&&mine?'<button class="danger" data-trade-action="cancel" data-id="'+escapeHTML(offer.id)+'">Cancelar oferta</button>':""}
     </div>
    </article>`;
  }).join(""):'<div class="dn-market-empty">Você ainda não possui ofertas de troca.</div>';
 }
 function subscribe(){
  stopListeners();shops=[];offers=[];auctions=[];wallet={balances:{},items:[]};
  if(!firebaseConfigReady||!campaign){renderWallet();renderShops();renderTrades();renderAuctions();return;}
  const allowed=manager(campaign)?["campaign","gm"]:["campaign"];
  listeners.push(onSnapshot(query(
   collection(db,"shops"),
   where("campaignId","==",campaign.id),
   where("visibility","in",allowed)
  ),snapshot=>{
   if(destroyed)return;shops=snapshot.docs.map(item=>({...item.data(),id:item.id}));renderShops();
  },error=>notify(error.message||"Falha ao carregar lojas.","error")));
  const walletRef=doc(db,"campaigns",campaign.id,"marketWallets",user.uid);
  listeners.push(onSnapshot(walletRef,snapshot=>{
   if(destroyed)return;wallet=snapshot.exists()?snapshot.data():{balances:{},items:[]};renderWallet();
  },error=>notify(error.message||"Falha ao carregar carteira.","error")));
  const offersRef=collection(db,"tradeOffers");
  listeners.push(onSnapshot(query(
   offersRef,where("campaignId","==",campaign.id),where("makerId","==",user.uid)
  ),snapshot=>mergeOffers(snapshot.docs.map(item=>({...item.data(),id:item.id}))),error=>notify(error.message||"Falha ao carregar trocas.","error")));
  listeners.push(onSnapshot(query(
   offersRef,where("campaignId","==",campaign.id),where("targetId","==",user.uid)
  ),snapshot=>mergeOffers(snapshot.docs.map(item=>({...item.data(),id:item.id}))),error=>notify(error.message||"Falha ao carregar trocas.","error")));
  $("#dnMarketStatus").textContent=`Campanha: ${campaign.name} · ${campaign.membershipRole}`;
  $("#dnMarketShopForm").hidden=!manager(campaign);
  $("#dnMarketWalletAdmin").hidden=!manager(campaign);
  listeners.push(onSnapshot(query(
   collection(db,"auctions"),
   where("campaignId","==",campaign.id),
   where("visibility","==","campaign")
  ),snapshot=>{
   if(destroyed)return;auctions=snapshot.docs.map(item=>({...item.data(),id:item.id}));
   auctions.sort((a,b)=>Number(a.endsAt)-Number(b.endsAt));renderAuctions();
  },error=>notify(error.message||"Falha ao carregar leilões.","error")));
  renderWallet();renderShops();renderTrades();renderAuctions();
 }
 function mergeOffers(incoming){
  if(destroyed)return;
  const map=new Map(offers.map(item=>[item.id,item]));
  for(const item of incoming)map.set(item.id,item);
  offers=[...map.values()].sort((a,b)=>(b.updatedAt?.toMillis?.()||0)-(a.updatedAt?.toMillis?.()||0));
  renderTrades();
 }
 async function initialize(){
  if(!firebaseConfigReady){$("#dnMarketStatus").textContent="Aguardando Firebase";$("#dnMarketShopForm").hidden=true;$("#dnMarketWalletAdmin").hidden=true;notify("O motor de economia está preparado. Configure Firebase para sincronizar carteiras e operações.");return;}
  try{
   campaigns=await listCampaignsForUser(user.uid);
   $("#dnMarketCampaign").innerHTML=campaigns.length?campaigns.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.membershipRole)}</option>`).join(""):'<option value="">Nenhuma campanha disponível</option>';
   campaign=campaigns[0]||null;$("#dnMarketCampaign").value=campaign?.id||"";
   subscribe();
  }catch(error){notify(error.message||"Não foi possível carregar campanhas.","error");}
 }
 async function createShopAction(){
  if(busy||!campaign||!manager(campaign))return;
  setBusy(true);
  try{
   const items=parseJSON("#marketShopItems","Itens");
   if(!Array.isArray(items))throw new Error("Os itens da loja precisam ser uma lista JSON.");
   const reference=doc(collection(db,"shops"));
   const shop=createShop({
    id:reference.id,campaignId:campaign.id,ownerId:campaign.ownerId,createdBy:user.uid,
    name:$("#marketShopName").value,description:$("#marketShopDescription").value,
    location:$("#marketShopLocation").value,visibility:$("#marketShopVisibility").value,
    maxDiscountBasisPoints:Number($("#marketShopDiscount").value)*100,
    bargainingEnabled:$("#marketShopBargain").value==="true",items,
    createdAt:serverTimestamp(),updatedAt:serverTimestamp()
   });
   await setDoc(reference,shop);
   notify("Loja criada.","success");
  }catch(error){notify(error.message||"Não foi possível criar a loja.","error");}
  finally{setBusy(false);}
 }
 async function buy(shopId,itemId){
  if(busy)return;
  if(!purchaseCall){notify("Compras estão desativadas no modo gratuito: a confirmação segura de saldo e estoque exige Cloud Functions.", "error");return;}
  const quantity=Number(window.prompt("Quantidade:", "1"));
  if(!Number.isSafeInteger(quantity)||quantity<1)return;
  const shop=shops.find(item=>item.id===shopId);
  let discount=0;
  if(shop?.bargainingEnabled){
   const discountInput=window.prompt("Desconto negociado em pontos percentuais (0 até o limite da loja):","0");
   if(discountInput===null)return;
   discount=Number(discountInput);
  }
  if(!Number.isFinite(discount)||discount<0||discount>Number(shop?.maxDiscountBasisPoints||0)/100)return;
  setBusy(true);
  try{
   const response=await purchaseCall({shopId,lines:[{itemId,quantity}],discountBasisPoints:Math.round(discount*100)});
   notify(`Compra realizada. Total: ${JSON.stringify(response.data.total)}.`,"success");
  }catch(error){notify(error.message||"Não foi possível concluir a compra.","error");}
  finally{setBusy(false);}
 }
 async function shopAction(button){
  const shop=shops.find(item=>item.id===button.dataset.shop);
  if(!shop)return;
  if(button.dataset.marketAction==="buy")return buy(shop.id,button.dataset.item);
  if(!manager(campaign))return;
  setBusy(true);
  try{
   if(button.dataset.marketAction==="toggle"){
    await updateDoc(doc(db,"shops",shop.id),{active:!shop.active,updatedAt:serverTimestamp()});
    notify(shop.active?"Loja fechada.":"Loja aberta.","success");
   }else if(button.dataset.marketAction==="restock"){
    const next=restockShop(shop,{now:Date.now()});
    await updateDoc(doc(db,"shops",shop.id),{
     items:next.items,
     ...(next.lastRestockAt?{lastRestockAt:next.lastRestockAt}:{}),
     updatedAt:serverTimestamp()
    });
    notify("Reposição verificada.","success");
   }
  }catch(error){notify(error.message||"Não foi possível atualizar a loja.","error");}
  finally{setBusy(false);}
 }
 async function adjustWallet(){
  if(busy||!manager(campaign))return;
  if(!adjustCall){notify("Alterações de saldo exigem Cloud Functions e estão desativadas no modo gratuito.", "error");return;}
  setBusy(true);
  try{
   const response=await adjustCall({
    campaignId:campaign.id,
    targetId:$("#marketWalletTarget").value.trim(),
    currency:$("#marketWalletCurrency").value.trim(),
    delta:Number($("#marketWalletDelta").value),
    reason:$("#marketWalletReason").value
   });
   notify(`Saldo ajustado. Novo total: ${response.data.balance} ${response.data.currency}.`,"success");
  }catch(error){notify(error.message||"Não foi possível ajustar o saldo.","error");}
  finally{setBusy(false);}
 }
 async function createTrade(){
  if(busy||!campaign)return;
  if(!createTradeCall){tradeMessage("Trocas entre jogadores exigem validação transacional no servidor e estão desativadas no modo gratuito.", "error");return;}
  setBusy(true);
  try{
   const hours=Number($("#marketTradeHours").value);
   if(!Number.isInteger(hours)||hours<1||hours>720)throw new Error("A validade deve ficar entre 1 e 720 horas.");
   const response=await createTradeCall({
    campaignId:campaign.id,
    targetId:$("#marketTradeTarget").value.trim(),
    offeredItems:parseJSON("#marketTradeOfferedItems","Itens oferecidos"),
    requestedItems:parseJSON("#marketTradeRequestedItems","Itens solicitados"),
    offeredCurrency:parseJSON("#marketTradeOfferedCurrency","Moedas oferecidas"),
    requestedCurrency:parseJSON("#marketTradeRequestedCurrency","Moedas solicitadas"),
    note:$("#marketTradeNote").value,
    expiresAt:Date.now()+hours*3600000
   });
   tradeMessage(`Oferta enviada: ${response.data.offerId}.`,"success");
  }catch(error){tradeMessage(error.message||"Não foi possível enviar a oferta.","error");}
  finally{setBusy(false);}
 }
 async function createAuctionAction(){
  if(busy||!campaign)return;
  if(!createAuctionCall){notify("Leilões exigem Cloud Functions e estão desativados no modo gratuito.", "error");return;}
  setBusy(true);
  try{
   const hours=Number($("#marketAuctionHours").value);
   const quantity=Number($("#marketAuctionQuantity").value);
   if(!Number.isInteger(hours)||hours<1||hours>720)throw new Error("A duração precisa ficar entre 1 e 720 horas.");
   if(!Number.isSafeInteger(quantity)||quantity<1)throw new Error("Quantidade inválida.");
   const response=await createAuctionCall({
    campaignId:campaign.id,
    itemId:$("#marketAuctionItem").value,
    quantity,
    currency:$("#marketAuctionCurrency").value.trim(),
    startPrice:Number($("#marketAuctionStart").value),
    minimumIncrement:Number($("#marketAuctionIncrement").value),
    endsAt:Date.now()+hours*3600000
   });
   notify(`Item anunciado. Leilão: ${response.data.auctionId}.`,"success");
  }catch(error){notify(error.message||"Não foi possível anunciar o item.","error");}
  finally{setBusy(false);}
 }
 async function auctionAction(button){
  if(busy)return;
  if(!placeBidCall||!settleAuctionCall){notify("Lances e liquidação de leilões exigem Cloud Functions e estão desativados no modo gratuito.", "error");return;}
  const auction=auctions.find(item=>item.id===button.dataset.id);
  if(!auction)return;
  setBusy(true);
  try{
   if(button.dataset.auctionAction==="bid"){
    const minimum=auction.highestBidderId
     ?Number(auction.highestBid)+Number(auction.minimumIncrement)
     :Number(auction.startPrice);
    const bid=Number(window.prompt(`Próximo lance mínimo: ${minimum} ${auction.currency}`,String(minimum)));
    if(!Number.isSafeInteger(bid)||bid<1)return;
    const response=await placeBidCall({auctionId:auction.id,amount:bid});
    notify(`Lance registrado: ${response.data.highestBid} ${auction.currency}.`,"success");
   }else if(button.dataset.auctionAction==="settle"){
    const response=await settleAuctionCall({auctionId:auction.id});
    notify(response.data.status==="sold"
     ?`Leilão encerrado. Vencedor: ${response.data.winnerId}; total: ${response.data.finalPrice} ${auction.currency}.`
     :"Leilão encerrado sem lances; o item retornou ao vendedor.","success");
   }
  }catch(error){notify(error.message||"Não foi possível concluir a operação do leilão.","error");}
  finally{setBusy(false);}
 }
 async function respondTrade(button){
  if(busy)return;
  if(!respondTradeCall){tradeMessage("Aceitar ou recusar trocas exige Cloud Functions e está desativado no modo gratuito.", "error");return;}
  setBusy(true);
  try{
   const response=await respondTradeCall({offerId:button.dataset.id,action:button.dataset.tradeAction});
   tradeMessage(`Oferta atualizada: ${response.data.status}.`,"success");
  }catch(error){tradeMessage(error.message||"Não foi possível responder à oferta.","error");}
  finally{setBusy(false);}
 }
 const onClick=event=>{
  const shopButton=event.target.closest("button[data-market-action]");
  const tradeButton=event.target.closest("button[data-trade-action]");
  const auctionButton=event.target.closest("button[data-auction-action]");
  if(shopButton&&container.contains(shopButton))void shopAction(shopButton);
  else if(tradeButton&&container.contains(tradeButton))void respondTrade(tradeButton);
  else if(auctionButton&&container.contains(auctionButton))void auctionAction(auctionButton);
 };
 const onCampaignChange=()=>{
  campaign=campaigns.find(item=>item.id===$("#dnMarketCampaign").value)||null;
  subscribe();
 };
 $("#dnMarketCampaign").addEventListener("change",onCampaignChange);
 $("#marketShopCreate").addEventListener("click",createShopAction);
 $("#marketWalletAdjust").addEventListener("click",adjustWallet);
 $("#marketTradeCreate").addEventListener("click",createTrade);
 $("#marketAuctionCreate").addEventListener("click",createAuctionAction);
 container.addEventListener("click",onClick);
 initialize();
 return{
  refresh:initialize,
  destroy(){
   if(destroyed)return;destroyed=true;stopListeners();
   $("#dnMarketCampaign")?.removeEventListener("change",onCampaignChange);
   $("#marketShopCreate")?.removeEventListener("click",createShopAction);
   $("#marketWalletAdjust")?.removeEventListener("click",adjustWallet);
   $("#marketTradeCreate")?.removeEventListener("click",createTrade);
   container.removeEventListener("click",onClick);
   container.replaceChildren();
  }
 };
}


export const mountMarketShops = options => mountMarket({ ...options, section: "shops" });
export const mountMarketTrading = options => mountMarket({ ...options, section: "trading" });
export const mountMarketAuctions = options => mountMarket({ ...options, section: "auctions" });
