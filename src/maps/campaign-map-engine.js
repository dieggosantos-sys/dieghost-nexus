export const CAMPAIGN_MAP_LIMITS = Object.freeze({
  maps: 200,
  tokensPerMap: 500,
  title: 120,
  description: 2000,
  width: 20000,
  height: 20000,
  payloadBytes: 5 * 1024 * 1024,
  layers: 80,
  regions: 500,
  points: 1000,
  elements: 2000
});

const FORBIDDEN = new Set(["__proto__", "prototype", "constructor"]);
const MAP_KEYS = new Set([
  "id", "campaignId", "ownerId", "createdBy", "title", "name", "description",
  "width", "height", "background", "backgroundUrl", "imageUrl", "settings",
  "grid", "layers", "regions", "points", "elements", "tokens", "visibility",
  "createdAt", "updatedAt", "version"
]);

function text(value,max){
 return String(value??"").normalize("NFKC").trim().slice(0,max);
}
function safeId(value,label){
 if(typeof value!=="string"||!value.trim()||value.length>128||/[/.#?\[\]]/.test(value)){
  throw new TypeError(`${label} inválido.`);
 }
 return value.trim();
}
function finite(value,label,min,max,fallback){
 const number=Number(value??fallback);
 if(!Number.isFinite(number)||number<min||number>max)throw new RangeError(`${label} inválido.`);
 return number;
}
function safeObject(value,label){
 if(!value||typeof value!=="object"||Array.isArray(value))throw new TypeError(`${label} inválido.`);
 const prototype=Object.getPrototypeOf(value);
 if(prototype!==Object.prototype&&prototype!==null)throw new TypeError(`${label} não é um objeto simples.`);
 for(const key of Object.keys(value)){
  if(FORBIDDEN.has(key))throw new TypeError("Chave insegura no mapa.");
 }
 return value;
}
function safeClone(value,depth=0,state={count:0}){
 if(depth>20)throw new RangeError("O mapa possui profundidade excessiva.");
 state.count++;
 if(state.count>30000)throw new RangeError("O mapa possui elementos demais.");
 if(value===null||typeof value==="boolean")return value;
 if(typeof value==="string"){
  if(value.length>200000)throw new RangeError("Um texto do mapa é muito grande.");
  return value;
 }
 if(typeof value==="number"){
  if(!Number.isFinite(value))throw new TypeError("O mapa contém um número inválido.");
  return value;
 }
 if(Array.isArray(value)){
  if(value.length>5000)throw new RangeError("Uma lista do mapa é muito grande.");
  return value.map(item=>safeClone(item,depth+1,state));
 }
 safeObject(value,"Dado do mapa");
 const result={};
 for(const [key,item] of Object.entries(value))result[key]=safeClone(item,depth+1,state);
 return result;
}

function normalizeLayer(layer,index){
 safeObject(layer,"Camada");
 return {
  id:safeId(layer.id||`layer-${index+1}`,"Camada"),
  name:text(layer.name||`Camada ${index+1}`,80),
  type:text(layer.type||"object",30),
  visible:layer.visible!==false,
  opacity:finite(layer.opacity,"Opacidade",0,1,1),
  zIndex:finite(layer.zIndex,"Ordem da camada",-1000,1000,index)
 };
}
function normalizeToken(token,index,mapId){
 safeObject(token,"Token");
 return {
  id:safeId(token.id||token.tokenId||`token-${index+1}`,"Token"),
  mapId,
  name:text(token.name||token.label||"Token",80),
  imageUrl:text(token.imageUrl||token.image||"",2000),
  x:finite(token.x,"Posição X",0,CAMPAIGN_MAP_LIMITS.width,0),
  y:finite(token.y,"Posição Y",0,CAMPAIGN_MAP_LIMITS.height,0),
  width:finite(token.width,"Largura",1,2000,64),
  height:finite(token.height,"Altura",1,2000,64),
  rotation:finite(token.rotation,"Rotação",-3600,3600,0),
  locked:token.locked===true,
  visible:token.visible!==false,
  layerId:token.layerId?safeId(token.layerId,"Camada"):null,
  visibility:token.visibility==="gm"?"gm":"campaign"
 };
}
export function normalizeCampaignMap(input={},context={}){
 safeObject(input,"Mapa");
 const id=safeId(context.id||input.id,"Mapa");
 const campaignId=safeId(context.campaignId||input.campaignId,"Campanha");
 const ownerId=safeId(context.ownerId||input.ownerId,"Proprietário");
 const createdBy=safeId(context.createdBy||input.createdBy,"Criador");
 const title=text(input.title||input.name,CAMPAIGN_MAP_LIMITS.title);
 if(!title)throw new Error("O mapa precisa de um nome.");
 const width=finite(input.width,"Largura do mapa",100,CAMPAIGN_MAP_LIMITS.width,2000);
 const height=finite(input.height,"Altura do mapa",100,CAMPAIGN_MAP_LIMITS.height,1400);
 const layers=Array.isArray(input.layers)?input.layers.slice(0,CAMPAIGN_MAP_LIMITS.layers).map(normalizeLayer):[];
 const regions=Array.isArray(input.regions)?input.regions.slice(0,CAMPAIGN_MAP_LIMITS.regions):[];
 const points=Array.isArray(input.points)?input.points.slice(0,CAMPAIGN_MAP_LIMITS.points):[];
 const elements=Array.isArray(input.elements)?input.elements.slice(0,CAMPAIGN_MAP_LIMITS.elements):[];
 const tokens=Array.isArray(input.tokens)?input.tokens.slice(0,CAMPAIGN_MAP_LIMITS.tokensPerMap).map((item,index)=>normalizeToken(item,index,id)):[];
 const settings=safeObject(input.settings||{},"Configurações");
 const grid=safeObject(input.grid||settings.grid||{},"Grade");
 const record={
  id,campaignId,ownerId,createdBy,
  title,
  description:text(input.description,CAMPAIGN_MAP_LIMITS.description),
  width,height,
  background:text(input.background||input.backgroundUrl||input.imageUrl||"",2000),
  backgroundUrl:text(input.backgroundUrl||input.background||input.imageUrl||"",2000),
  settings:{...settings},
  grid:{...grid},
  layers,regions,points,elements,
  visibility:input.visibility==="gm"?"gm":"campaign",
  version:Math.max(1,Math.floor(finite(input.version,"Versão",1,1000000,1))),
  createdAt:input.createdAt??null,
  updatedAt:input.updatedAt??null
 };
 const mapBytes=new TextEncoder().encode(JSON.stringify(record)).length;
 const bytes=mapBytes+new TextEncoder().encode(JSON.stringify(tokens)).length;
 if(mapBytes>900*1024)throw new RangeError("Os dados do mapa excedem o limite de um documento do Firestore.");
 if(bytes>CAMPAIGN_MAP_LIMITS.payloadBytes)throw new RangeError("O mapa e seus tokens excedem o limite de 5 MB.");
 return {map:record,tokens};
}
export function validateCampaignMapPayload(input,context={}){
 try{
  const normalized=normalizeCampaignMap(input,context);
  return {valid:true,...normalized,errors:[]};
 }catch(error){
  return {valid:false,map:null,tokens:[],errors:[error.message||"Mapa inválido."]};
 }
}
export function mergeCampaignMapCollections(existing=[],incoming=[]){
 const merged=new Map();
 for(const map of existing)merged.set(map.id,map);
 for(const map of incoming){
  const previous=merged.get(map.id);
  if(!previous||Number(map.version||1)>=Number(previous.version||1))merged.set(map.id,map);
 }
 return [...merged.values()];
}
export function normalizeCampaignToken(input={},context={}){
 const campaignId=safeId(context.campaignId||input.campaignId,"Campanha");
 const mapId=safeId(context.mapId||input.mapId,"Mapa");
 const id=safeId(context.id||input.id,"Token");
 const createdBy=safeId(context.createdBy||input.createdBy,"Criador");
 const token=normalizeToken({...input,id},0,mapId);
 return {
  id,campaignId,mapId,ownerId:safeId(context.ownerId||input.ownerId,"Proprietário"),
  createdBy,...token,
  visibility:input.visibility==="gm"?"gm":"campaign",
  createdAt:input.createdAt??null,
  updatedAt:input.updatedAt??null
 };
}


export function canMoveCampaignToken(token,actor={}) {
 if(!token||token.locked===true||!actor.uid||actor.role==="spectator")return false;
 return ["owner","gm","co_gm"].includes(actor.role)
  || (actor.role==="player"&&token.createdBy===actor.uid);
}

export function moveCampaignToken(token,position={},context={}) {
 if(!canMoveCampaignToken(token,context.actor||{})) {
  throw new Error("Você não tem permissão para mover este token.");
 }
 const mapWidth=finite(context.mapWidth,"Largura do mapa",100,CAMPAIGN_MAP_LIMITS.width,2000);
 const mapHeight=finite(context.mapHeight,"Altura do mapa",100,CAMPAIGN_MAP_LIMITS.height,1400);
 const x=finite(position.x,"Posição X",0,mapWidth,token.x);
 const y=finite(position.y,"Posição Y",0,mapHeight,token.y);
 return {...token,x,y};
}
