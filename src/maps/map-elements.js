const MAX_ELEMENTS = 5000;
const MAX_POINTS = 2000;
const MAX_TEXT = 2000;
const clamp = (n,min,max) => Math.min(max,Math.max(min,Number.isFinite(Number(n))?Number(n):min));
const text = (v,max=160) => String(v ?? "").trim().slice(0,max);
const id = () => "element_" + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,10));
const clone = value => typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
const validMap = map => map && typeof map === "object" && map.dimensions && Number(map.dimensions.width)>0 && Number(map.dimensions.height)>0;
export const MAP_ELEMENT_TYPES = Object.freeze(["terrain","note","object"]);
export function createMapElement(data={}, map) {
  if (!validMap(map)) throw new Error("Mapa inválido.");
  const type = MAP_ELEMENT_TYPES.includes(data.type) ? data.type : "object";
  if (String(data.content ?? "").length > MAX_TEXT) throw new Error("Texto do elemento muito longo.");
  const width=Number(map.dimensions.width), height=Number(map.dimensions.height);
  const points = Array.isArray(data.points) ? data.points.slice(0,MAX_POINTS).map(p=>({x:clamp(p?.x,0,width),y:clamp(p?.y,0,height)})) : [];
  if (type==="terrain" && points.length<3) throw new Error("Uma área de terreno precisa de pelo menos três pontos.");
  return {
    id: text(data.id,100) || id(), type,
    layerId: text(data.layerId,100) || (type==="terrain"?"layer_terrain":"layer_objects"),
    name: text(data.name,120) || (type==="terrain"?"Terreno":type==="note"?"Anotação":"Objeto"),
    content: text(data.content,MAX_TEXT),
    position:{x:clamp(data.position?.x,0,width),y:clamp(data.position?.y,0,height)},
    points, color:/^#[0-9a-f]{3,8}$/i.test(String(data.color||""))?data.color:"#a78bfa",
    size:clamp(data.size,12,240), opacity:clamp(data.opacity??0.8,0,1),
    visible:data.visible!==false, locked:data.locked===true,
    createdAt:Number(data.createdAt)||Date.now(), updatedAt:Date.now()
  };
}
export function addMapElement(map,data={}) {
  if(!validMap(map)) throw new Error("Mapa inválido.");
  const elements=Array.isArray(map.elements)?map.elements:[];
  if(elements.length>=MAX_ELEMENTS) throw new Error("Limite de elementos do mapa atingido.");
  const element=createMapElement(data,map);
  if(elements.some(item=>item.id===element.id)) throw new Error("ID de elemento duplicado.");
  return {...clone(map),elements:[...clone(elements),element],updatedAt:Date.now()};
}
export function updateMapElement(map,elementId,changes={}) {
  const elements=Array.isArray(map.elements)?map.elements:[];
  const index=elements.findIndex(item=>item.id===elementId);
  if(index<0) throw new Error("Elemento não encontrado.");
  const previous=elements[index];
  const updated=createMapElement({...previous,...changes,id:previous.id,createdAt:previous.createdAt,points:changes.points??previous.points,position:{...previous.position,...(changes.position||{})}},map);
  const next=clone(elements); next[index]=updated;
  return {...clone(map),elements:next,updatedAt:Date.now()};
}
export function removeMapElement(map,elementId) {
  return {...clone(map),elements:(map.elements||[]).filter(item=>item.id!==elementId),updatedAt:Date.now()};
}
export function validateMapElements(map) {
  const errors=[];
  if(!validMap(map)) return {valid:false,errors:["Mapa inválido."]};
  const elements=Array.isArray(map.elements)?map.elements:[];
  if(elements.length>MAX_ELEMENTS) errors.push("Quantidade de elementos excedida.");
  const ids=new Set();
  for(const item of elements){
    if(!item||!MAP_ELEMENT_TYPES.includes(item.type)) {errors.push("Tipo de elemento inválido.");continue;}
    if(!item.id||ids.has(item.id)) errors.push("ID ausente ou duplicado.");
    ids.add(item.id);
    if(item.type==="terrain"&&(!Array.isArray(item.points)||item.points.length<2||item.points.length>MAX_POINTS)) errors.push("Desenho de terreno inválido.");
    if(String(item.content||"").length>MAX_TEXT) errors.push("Texto de elemento muito longo.");
  }
  return {valid:errors.length===0,errors};
}
export function duplicateMapElement(map,elementId) {
  const item=(map.elements||[]).find(entry=>entry.id===elementId);
  if(!item) throw new Error("Elemento não encontrado.");
  return addMapElement(map,{...item,id:undefined,name:item.name+" (cópia)",position:{x:item.position.x+20,y:item.position.y+20},points:item.points.map(p=>({x:p.x+20,y:p.y+20}))});
}
