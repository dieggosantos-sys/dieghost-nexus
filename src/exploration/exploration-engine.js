export const JOURNEY_LIMITS = Object.freeze({
  title: 120,
  waypoints: 100,
  events: 500,
  supplies: 100,
  travelDays: 3650,
  distance: 100000000
});

const PACE = Object.freeze({
  slow: 0.75,
  normal: 1,
  fast: 1.25
});
const TERRAIN = Object.freeze({
  road: 0.8,
  plains: 1,
  forest: 1.25,
  hills: 1.35,
  mountain: 1.8,
  swamp: 1.6,
  desert: 1.5,
  snow: 1.7,
  water: 1.4,
  underground: 1.3
});
const WEATHER = Object.freeze({
  clear: 1,
  cloudy: 1.05,
  rain: 1.2,
  storm: 1.8,
  snow: 1.5,
  blizzard: 2.2,
  heatwave: 1.35,
  fog: 1.25
});

function cleanText(value,max){
 return String(value??"").normalize("NFKC").trim().slice(0,max);
}
function safeId(value,label){
 if(typeof value!=="string"||!value.trim()||value.length>128||/[/.#?\[\]]/.test(value)){
  throw new TypeError(`${label} inválido.`);
 }
 return value.trim();
}
function number(value,label,{min=0,max=JOURNEY_LIMITS.distance,fallback=0}={}){
 const result=Number(value??fallback);
 if(!Number.isFinite(result)||result<min||result>max)throw new RangeError(`${label} inválido.`);
 return result;
}
function normalizeWaypoints(waypoints=[]){
 if(!Array.isArray(waypoints)||waypoints.length<2||waypoints.length>JOURNEY_LIMITS.waypoints){
  throw new RangeError("Uma viagem precisa ter de 2 a 100 pontos de rota.");
 }
 return waypoints.map((point,index)=>({
  id:safeId(point.id||`stop-${index+1}`,"Ponto da rota"),
  name:cleanText(point.name,100)||`Parada ${index+1}`,
  regionId:point.regionId?safeId(point.regionId,"Região"):null,
  distanceFromPrevious:number(point.distanceFromPrevious,"Distância",{min:0,max:JOURNEY_LIMITS.distance,fallback:0}),
  terrain:Object.hasOwn(TERRAIN,point.terrain)?point.terrain:"plains",
  notes:cleanText(point.notes,500)
 }));
}
export function calculateTravelLeg({
 distance,
 baseSpeed=30,
 pace="normal",
 terrain="plains",
 weather="clear",
 travelHoursPerDay=8,
 restDays=0,
 fatigue=0,
 suppliesPerDay=0
}={}){
 distance=number(distance,"Distância",{min:0,max:JOURNEY_LIMITS.distance});
 baseSpeed=number(baseSpeed,"Velocidade base",{min:0.01,max:100000});
 travelHoursPerDay=number(travelHoursPerDay,"Horas de viagem",{min:0.1,max:24});
 restDays=number(restDays,"Dias de descanso",{min:0,max:JOURNEY_LIMITS.travelDays});
 fatigue=number(fatigue,"Fadiga",{min:0,max:0.9});
 suppliesPerDay=number(suppliesPerDay,"Suprimentos",{min:0,max:1000000});
 const paceFactor=PACE[pace]||PACE.normal;
 const terrainFactor=TERRAIN[terrain]||TERRAIN.plains;
 const weatherFactor=WEATHER[weather]||WEATHER.clear;
 const fatigueFactor=1-fatigue;
 const dailyDistance=baseSpeed*travelHoursPerDay*paceFactor*fatigueFactor/(terrainFactor*weatherFactor);
 if(!Number.isFinite(dailyDistance)||dailyDistance<=0)throw new RangeError("Não foi possível calcular o deslocamento.");
 const travelDays=distance===0?0:distance/dailyDistance;
 const totalDays=travelDays+restDays;
 if(totalDays>JOURNEY_LIMITS.travelDays)throw new RangeError("A viagem ultrapassa o limite de duração.");
 return {
  distance,
  baseSpeed,
  dailyDistance,
  travelDays,
  restDays,
  totalDays,
  totalHours:travelDays*travelHoursPerDay,
  suppliesRequired:Math.ceil(totalDays*suppliesPerDay),
  factors:{pace:paceFactor,terrain:terrainFactor,weather:weatherFactor,fatigue:fatigueFactor}
 };
}
export function createJourney(input={}){
 const title=cleanText(input.title,JOURNEY_LIMITS.title);
 if(!title)throw new Error("A jornada precisa de um título.");
 const waypoints=normalizeWaypoints(input.waypoints);
 if(new Set(waypoints.map(point=>point.id)).size!==waypoints.length){
  throw new Error("A rota contém IDs de pontos duplicados.");
 }
 const legs=waypoints.slice(1).map(point=>calculateTravelLeg({
  distance:point.distanceFromPrevious,
  baseSpeed:input.baseSpeed,
  pace:input.pace,
  terrain:point.terrain,
  weather:input.weather,
  travelHoursPerDay:input.travelHoursPerDay,
  fatigue:input.fatigue,
  suppliesPerDay:input.suppliesPerDay
 }));
 const totalDistance=legs.reduce((sum,leg)=>sum+leg.distance,0);
 const totalDays=legs.reduce((sum,leg)=>sum+leg.totalDays,0);
 if(totalDistance>JOURNEY_LIMITS.distance||totalDays>JOURNEY_LIMITS.travelDays){
  throw new RangeError("A jornada ultrapassa os limites de distância ou duração.");
 }
 const suppliesRequired=legs.reduce((sum,leg)=>sum+leg.suppliesRequired,0);
 return {
  id:safeId(input.id,"Jornada"),
  campaignId:safeId(input.campaignId,"Campanha"),
  ownerId:safeId(input.ownerId,"Proprietário"),
  createdBy:safeId(input.createdBy,"Criador"),
  title,
  description:cleanText(input.description,2000),
  status:"planned",
  visibility:input.visibility==="gm"?"gm":"campaign",
  waypoints,
  legs,
  currentWaypointIndex:0,
  distanceTravelled:0,
  totalDistance,
  estimatedDays:totalDays,
  elapsedDays:0,
  baseSpeed:number(input.baseSpeed,"Velocidade base",{min:0.01,max:100000}),
  pace:PACE[input.pace]?input.pace:"normal",
  weather:Object.hasOwn(WEATHER,input.weather)?input.weather:"clear",
  suppliesPerDay:number(input.suppliesPerDay,"Suprimentos por dia",{min:0,max:1000000}),
  suppliesRequired,
  suppliesConsumed:0,
  events:[],
  startedAt:null,
  completedAt:null,
  createdAt:input.createdAt??null,
  updatedAt:input.updatedAt??null
 };
}
export function startJourney(journey,now=null){
 if(!journey||journey.status!=="planned")throw new Error("Somente jornadas planejadas podem ser iniciadas.");
 return {...journey,status:"travelling",startedAt:now,updatedAt:now};
}
export function advanceJourney(journey,input={}){
 if(!journey||journey.status!=="travelling")throw new Error("A jornada não está em andamento.");
 const days=number(input.days??1,"Dias avançados",{min:0.01,max:365});
 const distance=number(input.distance??0,"Distância percorrida",{min:0,max:journey.totalDistance});
 const targetSupplies=Math.ceil((journey.elapsedDays+days)*journey.suppliesPerDay);
 const defaultSupplies=Math.max(0,targetSupplies-journey.suppliesConsumed);
 const supplies=number(input.suppliesConsumed??defaultSupplies,"Suprimentos consumidos",{min:defaultSupplies,max:1000000});
 const remaining=journey.suppliesRequired-journey.suppliesConsumed;
 if(supplies>remaining)throw new Error("Suprimentos insuficientes para avançar a jornada.");
 const nextDistance=Math.min(journey.totalDistance,journey.distanceTravelled+distance);
 const nextElapsed=journey.elapsedDays+days;
 const index=journey.waypoints.reduce((last,point,i)=>{
  const cumulative=journey.legs.slice(0,i).reduce((sum,leg)=>sum+leg.distance,0);
  return cumulative<=nextDistance?i:last;
 },0);
 const completed=nextDistance>=journey.totalDistance;
 return {
  ...journey,
  distanceTravelled:nextDistance,
  elapsedDays:nextElapsed,
  currentWaypointIndex:index,
  suppliesConsumed:journey.suppliesConsumed+supplies,
  status:completed?"completed":"travelling",
  completedAt:completed?(input.now??journey.completedAt):journey.completedAt,
  updatedAt:input.now??journey.updatedAt
 };
}
export function addJourneyEvent(journey,input={}){
 if(!journey||!["planned","travelling","completed","failed"].includes(journey.status)){
  throw new Error("Jornada inválida.");
 }
 const event={
  id:safeId(input.id,"Evento"),
  type:["encounter","discovery","weather","resource","combat","note","milestone"].includes(input.type)?input.type:"note",
  title:cleanText(input.title,100),
  description:cleanText(input.description,1000),
  visibility:input.visibility==="gm"?"gm":"campaign",
  day:number(input.day??journey.elapsedDays,"Dia do evento",{min:0,max:JOURNEY_LIMITS.travelDays}),
  createdAt:input.createdAt??null
 };
 if(!event.title||!event.description)throw new Error("O evento precisa de título e descrição.");
 if(journey.events.length>=JOURNEY_LIMITS.events)throw new RangeError("Limite de eventos da jornada atingido.");
 return {...journey,events:[...journey.events,event],updatedAt:input.updatedAt??journey.updatedAt};
}
export function failJourney(journey,reason,now=null){
 if(!journey||!["planned","travelling"].includes(journey.status))throw new Error("A jornada não pode falhar neste estado.");
 return {...journey,status:"failed",failureReason:cleanText(reason,500),completedAt:now,updatedAt:now};
}
export function rollWeightedEncounter(entries=[],random=Math.random){
 if(!Array.isArray(entries)||!entries.length)throw new Error("A tabela de encontros está vazia.");
 const valid=entries.map(entry=>({
  ...entry,
  weight:number(entry.weight,"Peso",{min:0.0001,max:1000000})
 }));
 const total=valid.reduce((sum,entry)=>sum+entry.weight,0);
 if(!Number.isFinite(total)||total<=0)throw new Error("Peso total inválido.");
 const sample=Number(random());
 if(!Number.isFinite(sample)||sample<0||sample>=1)throw new RangeError("Fonte aleatória inválida.");
 let cursor=sample*total;
 for(const entry of valid){
  cursor-=entry.weight;
  if(cursor<0)return {...entry};
 }
 return {...valid[valid.length-1]};
}
export function calculateResourceYield(input={}){
 const base=number(input.baseYield,"Rendimento base",{min:0,max:1000000});
 const skill=number(input.skillBonus??0,"Bônus de habilidade",{min:-100,max:1000});
 const difficulty=number(input.difficulty??0,"Dificuldade",{min:0,max:1000});
 const roll=number(input.roll??0,"Resultado do teste",{min:0,max:1000});
 const multiplier=number(input.multiplier??1,"Multiplicador",{min:0,max:100});
 const success=roll+skill>=difficulty;
 if(!success)return {success:false,yield:0,quality:"none",margin:roll+skill-difficulty};
 const margin=roll+skill-difficulty;
 const quality=margin>=20?"excellent":margin>=10?"good":"basic";
 const qualityFactor=quality==="excellent"?1.5:quality==="good"?1.2:1;
 return {success:true,yield:Math.floor(base*multiplier*qualityFactor),quality,margin};
}
