export const REWARD_LIMITS = Object.freeze({
  rewards: 30,
  amount: 1000000000,
  rank: 80
});

function safeId(value,label){
 if(typeof value!=="string"||!value.trim()||value.length>128||/[/.#?\[\]]/.test(value)){
  throw new TypeError(`${label} inválido.`);
 }
 return value.trim();
}
function safeAmount(value,label){
 const number=Number(value);
 if(!Number.isSafeInteger(number)||number<0||number>REWARD_LIMITS.amount){
  throw new RangeError(`${label} precisa ser um inteiro não negativo.`);
 }
 return number;
}
function normalizePortfolio(portfolio={}){
 const balances={};
 for(const [currency,value] of Object.entries(portfolio.balances||{})){
  balances[safeId(currency,"Moeda")]=safeAmount(value,"Saldo");
 }
 const items=new Map();
 for(const item of Array.isArray(portfolio.items)?portfolio.items:[]){
  const itemId=safeId(item.itemId,"Item");
  const quantity=safeAmount(item.quantity,"Quantidade");
  if(!quantity)continue;
  const existing=items.get(itemId);
  items.set(itemId,{
   itemId,
   name:String(item.name||itemId).trim().slice(0,100),
   quantity:(existing?.quantity||0)+quantity
  });
 }
 return {
  balances,
  items:[...items.values()],
  auctionEscrow:{...(portfolio.auctionEscrow||{})}
 };
}
export function applyQuestRewardBundle(quest,portfolioInput,progressionInput={},options={}){
 if(!quest||quest.status!=="completed")throw new Error("A missão precisa estar concluída.");
 if(quest.rewardClaimed)throw new Error("As recompensas desta missão já foram reivindicadas.");
 const rewards=Array.isArray(quest.rewards)?quest.rewards:[];
 if(rewards.length>REWARD_LIMITS.rewards)throw new RangeError("Recompensas demais.");
 const portfolio=normalizePortfolio(portfolioInput);
 const balances={...portfolio.balances};
 const items=new Map(portfolio.items.map(item=>[item.itemId,{...item}]));
 const progression={
  campaignId:safeId(options.campaignId||quest.campaignId,"Campanha"),
  characterId:options.characterId?safeId(options.characterId,"Personagem"):null,
  ownerId:options.ownerId?safeId(options.ownerId,"Proprietário"):null,
  experience:safeAmount(progressionInput.experience||0,"Experiência"),
  rank:String(progressionInput.rank||"").trim().slice(0,REWARD_LIMITS.rank),
  updatedAt:options.now??progressionInput.updatedAt??null
 };
 const grant={experience:0,currency:{},items:[],rank:null,custom:[]};
 for(const reward of rewards){
  const amount=safeAmount(reward.amount??0,"Recompensa");
  if(reward.type==="xp"){
   grant.experience+=amount;
   if(!Number.isSafeInteger(grant.experience)||grant.experience>REWARD_LIMITS.amount){
    throw new RangeError("Experiência concedida ultrapassa o limite seguro.");
   }
  }else if(reward.type==="currency"){
   const currency=safeId(reward.currency||reward.currencyId||"gold","Moeda da recompensa");
   grant.currency[currency]=(grant.currency[currency]||0)+amount;
   if(!Number.isSafeInteger(grant.currency[currency]))throw new RangeError("Moedas demais.");
  }else if(reward.type==="item"){
   const itemId=safeId(reward.itemId||reward.name,"Item da recompensa");
   const name=String(reward.name||itemId).trim().slice(0,100);
   const existing=items.get(itemId);
   items.set(itemId,{itemId,name,quantity:(existing?.quantity||0)+amount});
   grant.items.push({itemId,name,quantity:amount});
  }else if(reward.type==="rank"){
   const rank=String(reward.rank||reward.name||"").trim().slice(0,REWARD_LIMITS.rank);
   if(!rank)throw new Error("A recompensa de rank precisa de um nome.");
   progression.rank=rank;
   grant.rank=rank;
  }else{
   grant.custom.push({
    name:String(reward.name||"Recompensa customizada").trim().slice(0,100),
    description:String(reward.description||"").trim().slice(0,300),
    amount
   });
  }
 }
 for(const [currency,amount] of Object.entries(grant.currency)){
  const reserved=Object.values(portfolio.auctionEscrow).filter(item=>item.currency===currency).reduce((sum,item)=>sum+item.amount,0);
  balances[currency]=(balances[currency]||0)+amount;
  if(!Number.isSafeInteger(balances[currency])||balances[currency]>REWARD_LIMITS.amount){
   throw new RangeError("Saldo final ultrapassa o limite seguro.");
  }
  if(reserved>balances[currency])throw new Error("As reservas de leilão excederiam o saldo.");
 }
 progression.experience+=grant.experience;
 if(!Number.isSafeInteger(progression.experience)||progression.experience>REWARD_LIMITS.amount){
  throw new RangeError("Experiência total ultrapassa o limite seguro.");
 }
 return {
  portfolio:{balances,items:[...items.values()],auctionEscrow:portfolio.auctionEscrow},
  progression,
  grant,
  quest:{...quest,rewardClaimed:true,updatedAt:options.now??quest.updatedAt}
 };
}
