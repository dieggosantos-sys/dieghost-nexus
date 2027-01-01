export const TIMELINE_LIMITS = Object.freeze({
  title: 120,
  summary: 2000,
  location: 120,
  tags: 20,
  participants: 100
});

const TYPES = new Set([
  "chapter", "story", "battle", "discovery", "decision",
  "travel", "milestone", "secret", "world_event"
]);

function cleanText(value,max){
 return String(value??"").normalize("NFKC").trim().slice(0,max);
}
function safeId(value,label){
 if(typeof value!=="string"||!value.trim()||value.length>128||/[/.#?\[\]]/.test(value)){
  throw new TypeError(`${label} inválido.`);
 }
 return value.trim();
}
function safeDate(value,label){
 if(value==null||value==="")return null;
 if(value instanceof Date){
  if(!Number.isFinite(value.getTime()))throw new TypeError(`${label} inválida.`);
  return value.toISOString();
 }
 if(typeof value==="string"&&Number.isFinite(Date.parse(value)))return new Date(value).toISOString();
 if(typeof value==="number"&&Number.isFinite(value))return new Date(value).toISOString();
 if(value&&typeof value.toDate==="function")return value.toDate().toISOString();
 throw new TypeError(`${label} inválida.`);
}
function uniqueIds(values,label,max){
 if(!Array.isArray(values))return [];
 if(values.length>max)throw new RangeError(`Limite de ${label} excedido.`);
 return [...new Set(values.map(value=>safeId(value,label)))];
}
export function createTimelineEntry(input={}){
 const campaignId=safeId(input.campaignId,"Campanha");
 const ownerId=safeId(input.ownerId,"Proprietário");
 const createdBy=safeId(input.createdBy,"Criador");
 const title=cleanText(input.title,TIMELINE_LIMITS.title);
 const summary=cleanText(input.summary,TIMELINE_LIMITS.summary);
 const type=TYPES.has(input.type)?input.type:"story";
 if(!title)throw new Error("O acontecimento precisa de título.");
 if(!summary)throw new Error("O acontecimento precisa de uma descrição.");
 const sequence=Number(input.sequence??0);
 if(!Number.isSafeInteger(sequence)||sequence<0||sequence>1000000)throw new RangeError("Ordem da linha do tempo inválida.");
 const worldTime=cleanText(input.worldTime,100);
 const tags=Array.isArray(input.tags)
  ?[...new Set(input.tags.map(tag=>cleanText(tag,32).toLowerCase()).filter(Boolean))].slice(0,TIMELINE_LIMITS.tags)
  :[];
 return {
  id:safeId(input.id,"Acontecimento"),
  campaignId,ownerId,createdBy,
  type,title,summary,
  chapter:cleanText(input.chapter,100),
  location:cleanText(input.location,TIMELINE_LIMITS.location),
  worldTime,
  realTime:safeDate(input.realTime,"Data real"),
  sequence,
  visibility:input.visibility==="gm"?"gm":"campaign",
  tags,
  participants:uniqueIds(input.participants,"Participante",TIMELINE_LIMITS.participants),
  sessionId:input.sessionId?safeId(input.sessionId,"Sessão"):null,
  questId:input.questId?safeId(input.questId,"Missão"):null,
  pinned:input.pinned===true,
  createdAt:input.createdAt??null,
  updatedAt:input.updatedAt??null
 };
}
export function updateTimelineEntry(existing,patch={}){
 if(!existing||typeof existing!=="object")throw new TypeError("Acontecimento não encontrado.");
 const merged={...existing,...patch,
  id:existing.id,campaignId:existing.campaignId,ownerId:existing.ownerId,
  createdBy:existing.createdBy,createdAt:existing.createdAt
 };
 return createTimelineEntry(merged);
}
export function sortTimelineEntries(entries=[],options={}){
 const direction=options.direction==="desc"?-1:1;
 const key=options.key==="realTime"?"realTime":"sequence";
 return [...entries].sort((a,b)=>{
  const left=key==="realTime"?(a.realTime?Date.parse(a.realTime):0):Number(a.sequence||0);
  const right=key==="realTime"?(b.realTime?Date.parse(b.realTime):0):Number(b.sequence||0);
  if(left!==right)return (left-right)*direction;
  return String(a.id).localeCompare(String(b.id))*direction;
 });
}
export function filterTimelineEntries(entries=[],filters={}){
 const query=cleanText(filters.query,120).toLocaleLowerCase();
 const type=filters.type||"all";
 const chapter=cleanText(filters.chapter,100).toLocaleLowerCase();
 const tag=cleanText(filters.tag,32).toLocaleLowerCase();
 return entries.filter(entry=>{
  if(type!=="all"&&entry.type!==type)return false;
  if(chapter&&String(entry.chapter||"").toLocaleLowerCase()!==chapter)return false;
  if(tag&&!entry.tags?.includes(tag))return false;
  if(query){
   const haystack=[entry.title,entry.summary,entry.location,entry.chapter,...(entry.tags||[])]
    .join(" ").toLocaleLowerCase();
   if(!haystack.includes(query))return false;
  }
  return true;
 });
}
export function getTimelineChapters(entries=[]){
 const chapters=new Map();
 for(const entry of entries){
  if(entry.type!=="chapter"&&!entry.chapter)continue;
  const title=entry.type==="chapter"?entry.title:entry.chapter;
  if(!chapters.has(title))chapters.set(title,{
   title,
   entries:[],
   firstSequence:Number(entry.sequence||0),
   pinned:false
  });
  const chapter=chapters.get(title);
  chapter.entries.push(entry);
  chapter.firstSequence=Math.min(chapter.firstSequence,Number(entry.sequence||0));
  chapter.pinned ||= entry.pinned===true;
 }
 return [...chapters.values()].sort((a,b)=>a.firstSequence-b.firstSequence);
}
