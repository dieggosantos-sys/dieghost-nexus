export const CAMPAIGN_DICE_LIMITS=Object.freeze({
  count:100,
  sides:500,
  faces:500,
  faceLabel:48,
  effect:200,
  totalWeight:1000000,
  modifier:100000,
  result:1000000
});
const FORBIDDEN=new Set(["__proto__","prototype","constructor"]);
function text(value,max){return String(value??"").normalize("NFKC").trim().slice(0,max);}
function safeId(value,label){
 if(typeof value!=="string"||!value.trim()||value.length>128||/[/.#?\[\]]/.test(value)){
  throw new TypeError(`${label} inválido.`);
 }
 return value.trim();
}
export function normalizeCampaignDiePreset(input={},context={}){
 const name=text(input.name,80);
 if(!name)throw new Error("O dado precisa de um nome.");
 if(!Array.isArray(input.faces)||input.faces.length<2||input.faces.length>CAMPAIGN_DICE_LIMITS.faces){
  throw new RangeError("Um dado personalizado precisa ter de 2 a 500 faces.");
 }
 let totalWeight=0;
 const faces=input.faces.map((face,index)=>{
  if(!face||typeof face!=="object"||Array.isArray(face))throw new TypeError("Face inválida.");
  for(const key of Object.keys(face))if(FORBIDDEN.has(key))throw new TypeError("Chave insegura.");
  const result=Number(face.result);
  const weight=Number(face.weight??1);
  if(!Number.isSafeInteger(result)||Math.abs(result)>CAMPAIGN_DICE_LIMITS.result){
   throw new RangeError(`Resultado inválido na face ${index+1}.`);
  }
  if(!Number.isSafeInteger(weight)||weight<1||weight>100000){
   throw new RangeError(`Peso inválido na face ${index+1}.`);
  }
  totalWeight+=weight;
  if(totalWeight>CAMPAIGN_DICE_LIMITS.totalWeight)throw new RangeError("Peso total excede o limite permitido.");
  return {
   id:text(face.id,64)||`face-${index+1}`,
   label:text(face.label,48)||String(result),
   result,
   weight,
   type:text(face.type,30)||"normal",
   effect:text(face.effect,200)
  };
 });
 return {
  id:safeId(context.id||input.id,"Dado"),
  campaignId:safeId(context.campaignId||input.campaignId,"Campanha"),
  ownerId:safeId(context.ownerId||input.ownerId,"Proprietário"),
  createdBy:safeId(context.createdBy||input.createdBy,"Criador"),
  name,
  description:text(input.description,500),
  faces,
  totalWeight,
  visibility:input.visibility==="gm"?"gm":"campaign",
  createdAt:context.createdAt??input.createdAt??null,
  updatedAt:context.updatedAt??input.updatedAt??null
 };
}
export function rollCampaignDiceResult(input={},options={}){
 const count=Number(input.count??1);
 const modifier=Number(input.modifier??0);
 if(!Number.isSafeInteger(count)||count<1||count>CAMPAIGN_DICE_LIMITS.count)throw new RangeError("Quantidade deve ser de 1 a 100 dados.");
 if(!Number.isSafeInteger(modifier)||Math.abs(modifier)>CAMPAIGN_DICE_LIMITS.modifier)throw new RangeError("Modificador inválido.");
 const random=options.randomInt;
 if(typeof random!=="function")throw new TypeError("Fonte de aleatoriedade segura não fornecida.");
 const pick=max=>{
  const value=random(max);
  if(!Number.isSafeInteger(value)||value<0||value>=max)throw new RangeError("Fonte aleatória retornou um valor fora do intervalo.");
  return value;
 };
 let faces=[],details=[],sides=null,dieName="",totalWeight=null;
 if(input.preset){
  const preset=normalizeCampaignDiePreset(input.preset,{
   id:input.preset.id,campaignId:input.preset.campaignId,
   ownerId:input.preset.ownerId,createdBy:input.preset.createdBy
  });
  dieName=preset.name;totalWeight=preset.totalWeight;
  for(let i=0;i<count;i++){
   let cursor=pick(totalWeight),selected=preset.faces[preset.faces.length-1];
   for(const face of preset.faces){
    cursor-=face.weight;
    if(cursor<0){selected=face;break;}
   }
   faces.push(selected.result);
   details.push({label:selected.label,result:selected.result,type:selected.type,effect:selected.effect});
  }
 }else{
  sides=Number(input.sides??20);
  if(!Number.isSafeInteger(sides)||sides<2||sides>CAMPAIGN_DICE_LIMITS.sides)throw new RangeError("Um dado precisa ter de 2 a 500 faces.");
  dieName=`D${sides}`;
  for(let i=0;i<count;i++){
   const result=pick(sides)+1;
   faces.push(result);
   details.push({label:String(result),result,type:"normal",effect:""});
  }
 }
 const rawTotal=faces.reduce((sum,value)=>sum+value,0);
 const total=rawTotal+modifier;
 if(!Number.isSafeInteger(rawTotal)||!Number.isSafeInteger(total))throw new RangeError("Total da rolagem inválido.");
 const criticalCount=!input.preset&&sides===20?faces.filter(value=>value===20).length:0;
 const failureCount=!input.preset&&sides===20?faces.filter(value=>value===1).length:0;
 const formula=input.preset?`${count}×${dieName}${modifier>=0?"+":""}${modifier}`:`${count}d${sides}${modifier>=0?"+":""}${modifier}`;
 return {count,sides,modifier,dieName,faces,details,rawTotal,total,
  criticalCount,failureCount,formula,totalWeight};
}
