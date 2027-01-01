export const NPC_BRAIN_LIMITS=Object.freeze({
  name:80,
  memories:500,
  memoryText:1000,
  relationships:200,
  goals:50,
  ageTurns:1000000
});
const TRAITS=[
 "courage","empathy","curiosity","greed","loyalty","caution",
 "aggression","honesty","ambition","discipline"
];
const ACTIONS=new Set([
 "talk","observe","help","negotiate","investigate","attack",
 "defend","flee","withdraw","follow","refuse","hide"
]);
const EMOTIONS=new Set([
 "calm","curious","hopeful","fearful","angry","suspicious",
 "sad","confident","desperate","grateful"
]);
const BLOCKED=new Set(["__proto__","prototype","constructor"]);
function clamp(value,min,max,fallback=min){
 const number=Number(value??fallback);
 if(!Number.isFinite(number))throw new TypeError("Valor numérico inválido.");
 return Math.max(min,Math.min(max,number));
}
function cleanText(value,max){
 return String(value??"").normalize("NFKC").trim().slice(0,max);
}
function safeObject(value,label){
 if(!value||typeof value!=="object"||Array.isArray(value))throw new TypeError(`${label} inválido.`);
 for(const key of Object.keys(value))if(BLOCKED.has(key))throw new TypeError("Chave insegura.");
 return value;
}
function safeId(value,label){
 const id=cleanText(value,128);
 if(!id||/[/.#?\[\]]/.test(id))throw new TypeError(`${label} inválido.`);
 return id;
}
export function normalizeNPCPersonality(input={}){
 safeObject(input,"Personalidade");
 const traits={};
 for(const trait of TRAITS)traits[trait]=Math.round(clamp(input[trait],0,100,50));
 return {
  traits,
  temperament:cleanText(input.temperament,100)||"equilibrado",
  values:Array.isArray(input.values)?input.values.map(x=>cleanText(x,60)).filter(Boolean).slice(0,12):[],
  fears:Array.isArray(input.fears)?input.fears.map(x=>cleanText(x,80)).filter(Boolean).slice(0,12):[],
  taboos:Array.isArray(input.taboos)?input.taboos.map(x=>cleanText(x,80)).filter(Boolean).slice(0,12):[]
 };
}
export function normalizeNPCGoal(input={},index=0){
 safeObject(input,"Objetivo");
 const priority=Math.round(clamp(input.priority,1,10,5));
 const progress=Math.round(clamp(input.progress,0,100,0));
 return {
  id:safeId(input.id||`goal-${index+1}`,"Objetivo"),
  title:cleanText(input.title,100),
  description:cleanText(input.description,500),
  priority,progress,
  status:["active","blocked","completed","abandoned"].includes(input.status)?input.status:"active",
  secret:input.secret===true
 };
}
export function normalizeNPCRelationship(input={},index=0){
 safeObject(input,"Relacionamento");
 return {
  id:safeId(input.id||`relation-${index+1}`,"Relacionamento"),
  targetId:safeId(input.targetId,"Alvo do relacionamento"),
  name:cleanText(input.name,80),
  trust:Math.round(clamp(input.trust,-100,100,0)),
  respect:Math.round(clamp(input.respect,-100,100,0)),
  fear:Math.round(clamp(input.fear,-100,100,0)),
  affection:Math.round(clamp(input.affection,-100,100,0)),
  suspicion:Math.round(clamp(input.suspicion,-100,100,0)),
  debt:Math.round(clamp(input.debt,-100,100,0)),
  notes:cleanText(input.notes,500)
 };
}
export function normalizeNPCMemory(input={},index=0){
 safeObject(input,"Memória");
 const importance=Math.round(clamp(input.importance,1,10,5));
 return {
  id:safeId(input.id||`memory-${index+1}`,"Memória"),
  text:cleanText(input.text,NPC_BRAIN_LIMITS.memoryText),
  tags:Array.isArray(input.tags)?[...new Set(input.tags.map(x=>cleanText(x,32)).filter(Boolean))].slice(0,12):[],
  importance,
  emotionalWeight:Math.round(clamp(input.emotionalWeight,-100,100,0)),
  turn:Math.round(clamp(input.turn,0,NPC_BRAIN_LIMITS.ageTurns,0)),
  visibility:input.visibility==="gm"?"gm":"public",
  source:cleanText(input.source,80)
 };
}
export function createNPCBrain(input={}){
 safeObject(input,"Cérebro do NPC");
 const personality=normalizeNPCPersonality(input.personality||{});
 const goals=(input.goals||[]).slice(0,NPC_BRAIN_LIMITS.goals).map(normalizeNPCGoal);
 const relationships=(input.relationships||[]).slice(0,NPC_BRAIN_LIMITS.relationships).map(normalizeNPCRelationship);
 const memories=(input.memories||[]).slice(0,NPC_BRAIN_LIMITS.memories).map(normalizeNPCMemory);
 if(new Set(goals.map(x=>x.id)).size!==goals.length)throw new Error("Existem objetivos duplicados.");
 if(new Set(relationships.map(x=>x.targetId)).size!==relationships.length)throw new Error("Existem relacionamentos duplicados.");
 if(new Set(memories.map(x=>x.id)).size!==memories.length)throw new Error("Existem memórias duplicadas.");
 return {
  npcId:safeId(input.npcId,"NPC"),
  name:cleanText(input.name,NPC_BRAIN_LIMITS.name)||"NPC",
  personality,goals,relationships,memories,
  emotion:EMOTIONS.has(input.emotion)?input.emotion:"calm",
  stress:Math.round(clamp(input.stress,0,100,0)),
  alertness:Math.round(clamp(input.alertness,0,100,30)),
  lastAction:ACTIONS.has(input.lastAction)?input.lastAction:"observe",
  turn:Math.round(clamp(input.turn,0,NPC_BRAIN_LIMITS.ageTurns,0)),
  updatedAt:input.updatedAt??null
 };
}
export function findNPCRelationship(brain,targetId){
 return brain.relationships.find(item=>item.targetId===targetId)||normalizeNPCRelationship({targetId});
}
export function scoreNPCMemory(memory,currentTurn){
 const turn=Number(currentTurn);
 const memoryTurn=Number(memory?.turn??0);
 const importance=Number(memory?.importance??0);
 const emotionalWeight=Number(memory?.emotionalWeight??0);
 const age=Number.isFinite(turn)&&Number.isFinite(memoryTurn)
  ?Math.max(0,turn-memoryTurn):0;
 const safeImportance=Number.isFinite(importance)?Math.max(0,importance):0;
 const safeEmotion=Number.isFinite(emotionalWeight)
  ?Math.min(1,Math.abs(emotionalWeight)/100):0;
 const decay=Math.pow(.5,age/40);
 return safeImportance*decay*(.5+safeEmotion);
}
export function recallNPCMemories(brain,input={}){
 const queryTags=new Set((input.tags||[]).map(x=>cleanText(x,32)));
 const targetId=input.targetId||null;
 const turn=Math.max(0,Number(input.turn??brain.turn));
 const memories=brain.memories
  .filter(memory=>memory.visibility==="public"||input.viewerRole==="gm")
  .map(memory=>({
   ...memory,
   score:scoreNPCMemory(memory,turn),
   relevance:queryTags.size?memory.tags.filter(tag=>queryTags.has(tag)).length:0
  }))
  .filter(memory=>input.viewerRole==="gm"||!targetId||memory.tags.includes(targetId)||memory.tags.includes("all"))
  .sort((a,b)=>(b.relevance-a.relevance)||(b.score-a.score));
 return memories.slice(0,Math.max(1,Math.min(30,Number(input.limit)||10)));
}
export function recordNPCMemory(brain,input={}){
 if(brain.memories.length>=NPC_BRAIN_LIMITS.memories)throw new RangeError("Limite de memórias do NPC atingido.");
 const memory=normalizeNPCMemory({...input,turn:input.turn??brain.turn},brain.memories.length);
 if(brain.memories.some(item=>item.id===memory.id))throw new Error("Esta memória já existe.");
 return {...brain,memories:[...brain.memories,memory],updatedAt:input.updatedAt??brain.updatedAt};
}
export function updateNPCRelationship(brain,input={}){
 const existing=brain.relationships.find(item=>item.targetId===input.targetId);
 const current=existing||normalizeNPCRelationship(input);
 const next={
  ...current,
  trust:Math.round(clamp(current.trust+Number(input.trustDelta||0),-100,100)),
  respect:Math.round(clamp(current.respect+Number(input.respectDelta||0),-100,100)),
  fear:Math.round(clamp(current.fear+Number(input.fearDelta||0),-100,100)),
  affection:Math.round(clamp(current.affection+Number(input.affectionDelta||0),-100,100)),
  suspicion:Math.round(clamp(current.suspicion+Number(input.suspicionDelta||0),-100,100)),
  debt:Math.round(clamp(current.debt+Number(input.debtDelta||0),-100,100)),
  notes:input.notes===undefined?current.notes:cleanText(input.notes,500)
 };
 const relationships=existing
  ?brain.relationships.map(item=>item.targetId===input.targetId?next:item)
  :[...brain.relationships,next];
 return {...brain,relationships,updatedAt:input.updatedAt??brain.updatedAt};
}
export function deriveNPCEmotion(brain,input={}){
 const relationship=input.targetId?findNPCRelationship(brain,input.targetId):null;
 const threat=clamp(input.threat,0,100,0);
 const gratitude=clamp(input.gratitude,0,100,0);
 const trust=relationship?.trust||0;
 const suspicion=relationship?.suspicion||0;
 if(threat>80&&brain.personality.traits.courage<35)return "fearful";
 if(threat>60&&brain.personality.traits.aggression>65)return "angry";
 if(gratitude>60||((relationship?.affection||0)>65))return "grateful";
 if(suspicion>55||trust< -55)return "suspicious";
 if(threat>40)return brain.personality.traits.courage>70?"confident":"fearful";
 if(brain.personality.traits.curiosity>75&&input.unknown===true)return "curious";
 if(brain.stress>80)return "desperate";
 return "calm";
}
export function chooseNPCAction(brain,input={},options={}){
 const threat=clamp(input.threat,0,100,0);
 const reward=clamp(input.reward,0,100,0);
 const urgency=clamp(input.urgency,0,100,0);
 const relationship=input.targetId?findNPCRelationship(brain,input.targetId):null;
 const p=brain.personality.traits;
 const emotion=deriveNPCEmotion(brain,input);
 const optionsList=[];
 const add=(action,score,reason)=>optionsList.push({action,score,reason});
 if(threat>=55){
  add("flee",(100-p.courage)*.7+threat*.35,"A ameaça supera a disposição de enfrentar o perigo.");
  add("defend",p.caution*.35+p.discipline*.3+threat*.2,"Prioriza proteção e sobrevivência.");
  add("attack",p.aggression*.4+p.courage*.35+threat*.1,"Responde ao perigo com confronto.");
 }else{
  add("talk",30+p.empathy*.25+p.honesty*.15,"Busca interação ou esclarecimento.");
  add("observe",20+p.caution*.3+p.discipline*.15,"Prefere reunir informações.");
  add("investigate",p.curiosity*.45+(input.unknown?20:0),"Curiosidade incentiva descobrir o desconhecido.");
  add("negotiate",p.greed*.25+reward*.35+p.empathy*.15,"Avalia a oportunidade de acordo.");
 }
 if(relationship){
  add("help",Math.max(0,relationship.trust)*.35+Math.max(0,relationship.affection)*.25+p.loyalty*.25,"Confiança e lealdade favorecem ajuda.");
  add("refuse",Math.max(0,relationship.suspicion)*.35+Math.max(0,-relationship.trust)*.25+p.caution*.15,"Desconfiança favorece recusa.");
  add("follow",Math.max(0,relationship.respect)*.25+Math.max(0,relationship.trust)*.25+p.loyalty*.25,"Respeito e confiança favorecem seguir instruções.");
 }
 if(urgency>70)add("withdraw",urgency*.45+p.caution*.2,"A urgência incentiva interromper a interação.");
 const valid=optionsList.filter(item=>ACTIONS.has(item.action)&&Number.isFinite(item.score));
 valid.sort((a,b)=>b.score-a.score);
 const random=options.random??Math.random;
 const sample=Number(random());
 if(!Number.isFinite(sample)||sample<0||sample>=1)throw new RangeError("Fonte aleatória inválida.");
 const top=valid.slice(0,Math.min(3,valid.length));
 const selected=top[Math.floor(sample*top.length)]||valid[0];
 return {
  action:selected.action,
  emotion,
  reason:selected.reason,
  confidence:Math.max(0,Math.min(100,Math.round(selected.score))),
  alternatives:top.filter(item=>item.action!==selected.action).map(item=>({action:item.action,score:Math.round(item.score)})),
  memoryIds:recallNPCMemories(brain,{
   tags:input.tags||[],targetId:input.targetId,turn:input.turn??brain.turn,
   viewerRole:"gm",limit:5
  }).map(item=>item.id)
 };
}
export function advanceNPCBrain(brain,input={}){
 const turn=Math.max(brain.turn+1,Math.round(clamp(input.turn,0,NPC_BRAIN_LIMITS.ageTurns,brain.turn+1)));
 const action=chooseNPCAction(brain,{...input,turn});
 const threat=clamp(input.threat,0,100,0);
 const stressDelta=threat>60?Math.round((threat-50)*.12):threat<20?-3:1;
 return {
  ...brain,
  turn,
  emotion:action.emotion,
  stress:Math.round(clamp(brain.stress+stressDelta,0,100)),
  alertness:Math.round(clamp(brain.alertness+(threat>40?8:-4),0,100)),
  lastAction:action.action,
  updatedAt:input.updatedAt??brain.updatedAt,
  decision:action
 };
}
export function buildNPCContext(brain,input={}){
 const relationship=input.targetId?findNPCRelationship(brain,input.targetId):null;
 const memories=recallNPCMemories(brain,{
  tags:input.tags||[],targetId:input.targetId,turn:input.turn??brain.turn,
  viewerRole:input.viewerRole||"player",limit:input.memoryLimit||8
 });
 return {
  npc:{id:brain.npcId,name:brain.name,emotion:brain.emotion,stress:brain.stress,alertness:brain.alertness},
  personality:{
   temperament:brain.personality.temperament,
   traits:{...brain.personality.traits},
   values:[...brain.personality.values],
   fears:[...brain.personality.fears]
  },
  relationship:relationship?{...relationship}:null,
  activeGoals:brain.goals.filter(goal=>goal.status==="active"&&(!goal.secret||input.viewerRole==="gm")),
  memories:memories.map(({score,relevance,...memory})=>memory),
  lastAction:brain.lastAction
 };
}
