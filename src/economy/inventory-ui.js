import {
  addDoc, collection, deleteDoc, doc, getDocs, query,
  serverTimestamp, updateDoc, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "../firebase/config.js";
import { emitAutomationEvent } from "../automation/automation.js";
import {
  addInventoryItem, changeInventoryCurrency, createInventory,
  createCraftingRecipe, craftRecipe, getInventoryCapacity,
  removeInventoryItem, validateCraftingRecipe, validateInventory
} from "./inventory-engine.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[char]));
const CSS = ".dn-economy{color:#f5f3ff}.dn-economy *{box-sizing:border-box}.dn-e-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:17px}.dn-e-head h2{font-size:21px;margin:0 0 6px}.dn-e-muted{color:#a5a2bb;font-size:12px;line-height:1.6}.dn-e-form{padding:17px;margin:14px 0;border:1px solid #9670ff35;border-radius:11px;background:#191927}.dn-e-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.dn-e-field{display:flex;flex-direction:column;gap:6px;min-width:0}.dn-e-field.full{grid-column:1/-1}.dn-e-field label{font-size:11px;color:#c9c4dd;font-weight:700}.dn-e-field input,.dn-e-field select,.dn-e-field textarea{width:100%;padding:10px;border:1px solid #ffffff20;border-radius:8px;background:#11111d;color:white;font:inherit;font-size:12px}.dn-e-field textarea{min-height:100px}.dn-e-btn{padding:9px 12px;border:1px solid #ffffff20;border-radius:8px;background:#28243c;color:white;font-size:11px;cursor:pointer}.dn-e-primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4);font-weight:700}.dn-e-danger{color:#ff9caa}.dn-e-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}.dn-e-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.dn-e-card{padding:14px;border:1px solid #ffffff16;border-radius:10px;background:#202033}.dn-e-card h3{font-size:13px;margin:0 0 6px}.dn-e-card p{font-size:11px;color:#a5a2bb;line-height:1.5}.dn-e-capacity{padding:13px;margin:12px 0;border:1px solid #ffffff16;border-radius:9px;background:#151522}.dn-e-bar{height:8px;margin-top:8px;border-radius:8px;background:#ffffff16;overflow:hidden}.dn-e-bar span{display:block;height:100%;background:linear-gradient(90deg,#6f9fff,#a37bff)}.dn-e-message{font-size:12px;margin:12px 0;color:#8ee4b0}.dn-e-message.error{color:#ff9caa}.dn-e-empty{padding:22px;border:1px dashed #ffffff25;border-radius:10px;color:#a5a2bb;font-size:12px;line-height:1.7}@media(max-width:650px){.dn-e-grid,.dn-e-list{grid-template-columns:1fr}.dn-e-field.full{grid-column:auto}}";

function styles(){if(document.getElementById("dn-economy-style"))return;const style=document.createElement("style");style.id="dn-economy-style";style.textContent=CSS;document.head.append(style);}

const AUTOMATION_PROFILE_FIELDS = [
  "level", "xp", "totalXP", "rank", "attributes", "rewards",
  "milestones", "health", "maxHealth", "energy", "maxEnergy",
  "statuses", "history", "config"
];

function cloneAutomationProfile(profile) {
  return {
    ...profile,
    attributes: { ...(profile.attributes || {}) },
    rewards: [...(profile.rewards || [])],
    milestones: [...(profile.milestones || [])],
    statuses: [...(profile.statuses || [])],
    history: [...(profile.history || [])],
    config: {
      ...(profile.config || {}),
      ranks: [...(profile.config?.ranks || [])]
    }
  };
}

async function persistAutomationProfile(profile, changedProfile) {
  if (!profile?.id || !changedProfile) return null;
  const payload = Object.fromEntries(
    AUTOMATION_PROFILE_FIELDS
      .filter(field => changedProfile[field] !== undefined)
      .map(field => [field, changedProfile[field]])
  );
  if (!Object.keys(payload).length) return null;
  await updateDoc(doc(db, "progressionProfiles", profile.id), {
    ...payload,
    updatedAt: serverTimestamp()
  });
  return payload;
}

function emitInventoryAutomation(trigger, inventory, event, characters, profiles) {
  const character = characters.find(item => item.id === inventory.characterId) || null;
  const profile = profiles.find(item => item.characterId === inventory.characterId) || null;
  const state = { inventory };
  if (profile) state.character = cloneAutomationProfile(profile);

  const detail = emitAutomationEvent(trigger, {
    campaignId: character?.campaignId || profile?.campaignId || null,
    characterId: inventory.characterId || null,
    state,
    event: { ...event, inventoryId: inventory.id }
  });

  return { detail, profile };
}

export function mountInventory({container,user}={}){
  if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Inventário: usuário inválido.");
  styles();
  let inventories=[],characters=[],progressionProfiles=[],selectedId="",current=null,busy=false,destroyed=false;
  const $=selector=>container.querySelector(selector);
  container.innerHTML='<section class="dn-economy"><header class="dn-e-head"><div><h2>Inventário</h2><p class="dn-e-muted">Gerencie pilhas, peso, capacidade e moedas dos personagens.</p></div><button class="dn-e-btn dn-e-primary" data-act="create">＋ Novo inventário</button></header><div id="dnInventoryMessage" class="dn-e-message"></div><div id="dnInventoryRoot"></div></section>';
  function notify(message,error=false){const target=$("#dnInventoryMessage");if(target){target.textContent=message;target.className="dn-e-message"+(error?" error":"");}}
  function render(){
    if(destroyed)return;
    const root=$("#dnInventoryRoot");
    if(!current){root.innerHTML='<div class="dn-e-empty">Nenhum inventário selecionado. Crie um inventário para começar.</div>';return;}
    const capacity=getInventoryCapacity(current);
    const pct=capacity.maxWeight>0?Math.min(100,capacity.percentage):0;
    const character=characters.find(item=>item.id===current.characterId);
    root.innerHTML='<div class="dn-e-field"><label for="dnInventorySelect">Inventário</label><select id="dnInventorySelect">'+inventories.map(item=>'<option value="'+esc(item.id)+'" '+(item.id===selectedId?"selected":"")+'>'+esc(item.name)+(item.characterId?" · "+esc(characters.find(c=>c.id===item.characterId)?.name||"Personagem"):"")+'</option>').join("")+'</select></div>'+
      '<div class="dn-e-capacity"><strong>'+esc(current.name)+'</strong>'+(character?'<span class="dn-e-muted"> · '+esc(character.name)+'</span>':"")+'<p class="dn-e-muted">'+capacity.currentWeight.toFixed(2)+' / '+(capacity.maxWeight==null?"Sem limite":capacity.maxWeight+" unidades de peso")+'</p>'+(capacity.maxWeight!=null?'<div class="dn-e-bar"><span style="width:'+pct+'%"></span></div>':"")+'</div>'+
      '<form class="dn-e-form" id="dnInventoryItemForm"><h3>Adicionar item</h3><div class="dn-e-grid"><div class="dn-e-field"><label>Identificador do item *</label><input name="itemId" required maxlength="160" placeholder="potion_healing"></div><div class="dn-e-field"><label>Nome *</label><input name="name" required maxlength="140" placeholder="Poção de cura"></div><div class="dn-e-field"><label>Quantidade</label><input name="quantity" type="number" min="1" step="1" value="1"></div><div class="dn-e-field"><label>Peso por unidade</label><input name="weight" type="number" min="0" step="any" value="0"></div><div class="dn-e-field"><label>Máximo por pilha</label><input name="maxStack" type="number" min="1" step="1" value="99"></div><div class="dn-e-field"><label>Empilhável</label><select name="stackable"><option value="true">Sim</option><option value="false">Não</option></select></div><div class="dn-e-field"><label>Consumível</label><select name="consumable"><option value="false">Não</option><option value="true">Sim</option></select></div></div><div class="dn-e-actions"><button class="dn-e-btn dn-e-primary" type="submit">Adicionar ao inventário</button></div></form>'+
      '<div class="dn-e-head"><h3>Itens ('+current.items.length+' pilhas)</h3></div>'+
      (current.items.length?'<div class="dn-e-list">'+current.items.map(item=>'<article class="dn-e-card"><h3>'+esc(item.name)+'</h3><p>'+item.quantity+' unidade(s) · '+(item.weight*item.quantity).toFixed(2)+' peso total</p><p>ID: '+esc(item.itemId)+'</p><div class="dn-e-actions">'+(item.metadata?.consumable===true?'<button class="dn-e-btn dn-e-primary" data-use="'+esc(item.itemId)+'">Usar 1</button>':'')+'<button class="dn-e-btn" data-remove="'+esc(item.itemId)+'">Remover 1</button></div></article>').join("")+'</div>':'<div class="dn-e-empty">Inventário vazio.</div>')+
      '<form class="dn-e-form" id="dnInventoryCurrencyForm"><h3>Moedas e recursos</h3><div class="dn-e-grid"><div class="dn-e-field"><label>Moeda</label><input name="currency" required placeholder="gold"></div><div class="dn-e-field"><label>Variação (use negativo para gastar)</label><input name="amount" type="number" step="any" required></div></div><div class="dn-e-actions"><button class="dn-e-btn dn-e-primary" type="submit">Atualizar saldo</button></div><p class="dn-e-muted">Saldos: '+esc(Object.entries(current.currency).map(([key,value])=>key+": "+value).join(" · ")||"Nenhuma moeda registrada")+'</p></form>';
    $("#dnInventorySelect").onchange=event=>selectInventory(event.target.value);
    $("#dnInventoryItemForm").onsubmit=addItem;
    $("#dnInventoryCurrencyForm").onsubmit=changeCurrency;
    root.querySelectorAll("[data-use]").forEach(button=>button.onclick=()=>useItem(button.dataset.use));
    root.querySelectorAll("[data-remove]").forEach(button=>button.onclick=()=>removeItem(button.dataset.remove));
  }
  async function persist(next){
    const validation=validateInventory(next);
    if(!validation.valid)throw new Error(validation.errors.join(" "));
    await updateDoc(doc(db,"inventories",selectedId),{name:next.name,characterId:next.characterId,items:next.items,currency:next.currency,maxWeight:next.maxWeight,updatedAt:serverTimestamp()});
    current=next;
    const index=inventories.findIndex(item=>item.id===selectedId);
    if(index>=0)inventories[index]={...next,ownerId:user.uid};
    render();
  }
  async function selectInventory(id){selectedId=id;current=inventories.find(item=>item.id===id)||null;render();}
  async function addItem(event){
    event.preventDefault();
    const form=event.currentTarget;
    try{
      const itemInput={
        itemId:form.elements.itemId.value.trim(),
        name:form.elements.name.value.trim(),
        quantity:Number(form.elements.quantity.value),
        weight:Number(form.elements.weight.value),
        maxStack:Number(form.elements.maxStack.value),
        stackable:form.elements.stackable.value==="true",
        metadata:{consumable:form.elements.consumable.value==="true"}
      };
      const next=addInventoryItem(current,itemInput);
      const automation=emitInventoryAutomation("item_acquired",next,{
        itemId:itemInput.itemId,
        name:itemInput.name,
        quantity:itemInput.quantity,
        crafted:false
      },characters,progressionProfiles);
      await persist(next);
      let warning="";
      try{
        if(automation.profile){
          const changes=await persistAutomationProfile(
            automation.profile,
            automation.detail.context.state.character
          );
          if(changes)progressionProfiles=progressionProfiles.map(item=>
            item.id===automation.profile.id?{...item,...changes}:item
          );
        }
      }catch(error){warning=error.message||"Falha ao salvar a progressão automática.";}
      notify(warning?"Item adicionado, mas a progressão automática não pôde ser salva: "+warning:"Item adicionado.",Boolean(warning));
    }catch(error){notify(error.message,true);}
  }
  async function useItem(itemId){
    const item=current?.items?.find(entry=>entry.itemId===itemId);
    if(!item){notify("Item não encontrado.",true);return;}
    if(item.metadata?.consumable!==true){
      notify("Este item não está marcado como consumível.",true);
      return;
    }
    try{
      const next=removeInventoryItem(current,itemId,1);
      const automation=emitInventoryAutomation("item_used",next,{
        itemId:item.itemId,
        itemName:item.name,
        quantity:1,
        remainingQuantity:Math.max(0,Number(item.quantity||0)-1),
        used:true
      },characters,progressionProfiles);
      await persist(next);
      let warning="";
      try{
        if(automation.profile){
          const changes=await persistAutomationProfile(
            automation.profile,
            automation.detail.context.state.character
          );
          if(changes)progressionProfiles=progressionProfiles.map(entry=>
            entry.id===automation.profile.id?{...entry,...changes}:entry
          );
        }
      }catch(error){warning=error.message||"Falha ao salvar a progressão automática.";}
      notify(
        warning?"Item consumido, mas a progressão automática não pôde ser salva: "+warning:"Item utilizado e uma unidade consumida.",
        Boolean(warning)
      );
    }catch(error){notify(error.message,true);}
  }
  async function removeItem(itemId){try{await persist(removeInventoryItem(current,itemId,1));notify("Uma unidade removida.");}catch(error){notify(error.message,true);}}
  async function changeCurrency(event){
    event.preventDefault();
    const form=event.currentTarget;
    try{await persist(changeInventoryCurrency(current,form.elements.currency.value,Number(form.elements.amount.value)));notify("Saldo atualizado.");}
    catch(error){notify(error.message,true);}
  }
  async function createNewInventory(){
    try{
      const characterId=characters[0]?.id||"";
      const data=createInventory({ownerId:user.uid,characterId,name:characterId?(characters[0].name+" — Inventário"):"Inventário",maxWeight:100});
      const { id: localId, ...stored } = data;
      const reference=await addDoc(collection(db,"inventories"),{...stored,ownerId:user.uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
      const record={...data,id:reference.id,ownerId:user.uid};
      inventories.push(record);selectedId=record.id;current=record;render();notify("Inventário criado.");
    }catch(error){notify(error.message,true);}
  }
  async function refresh(){
    if(destroyed)return;busy=true;
    try{
      const [inventorySnapshot,characterSnapshot,progressionSnapshot]=await Promise.all([
        getDocs(query(collection(db,"inventories"),where("ownerId","==",user.uid))),
        getDocs(query(collection(db,"characters"),where("ownerId","==",user.uid))),
        getDocs(query(collection(db,"progressionProfiles"),where("ownerId","==",user.uid)))
      ]);
      if(destroyed)return;
      characters=characterSnapshot.docs.map(item=>({id:item.id,...item.data()}));
      progressionProfiles=progressionSnapshot.docs.map(item=>({id:item.id,...item.data()}));
      inventories=inventorySnapshot.docs.map(item=>({...item.data(),id:item.id})).filter(item=>item.ownerId===user.uid);
      if(!selectedId||!inventories.some(item=>item.id===selectedId))selectedId=inventories[0]?.id||"";
      current=inventories.find(item=>item.id===selectedId)||null;
      render();
    }catch(error){notify(error.message||"Não foi possível carregar inventários.",true);}
    finally{busy=false;}
  }
  $('[data-act="create"]').onclick=createNewInventory;
  refresh();
  return{refresh,destroy(){destroyed=true;inventories=[];characters=[];container.replaceChildren();}};
}

export function mountCrafting({container,user}={}){
  if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Fabricação: usuário inválido.");
  styles();
  let recipes=[],inventories=[],progressionProfiles=[],selectedInventoryId="",editingId=null,destroyed=false;
  const $=selector=>container.querySelector(selector);
  container.innerHTML='<section class="dn-economy"><header class="dn-e-head"><div><h2>Oficina de fabricação</h2><p class="dn-e-muted">Crie receitas, confira materiais e fabrique itens usando o inventário selecionado.</p></div><button class="dn-e-btn dn-e-primary" data-act="new">＋ Nova receita</button></header><div id="dnCraftMessage" class="dn-e-message"></div><div id="dnCraftEditor"></div><div class="dn-e-field"><label for="dnCraftInventory">Inventário de destino</label><select id="dnCraftInventory"></select></div><div id="dnCraftList" class="dn-e-list"></div></section>';
  function notify(message,error=false){const target=$("#dnCraftMessage");target.textContent=message;target.className="dn-e-message"+(error?" error":"");}
  function render(){
    const select=$("#dnCraftInventory");
    select.innerHTML=inventories.map(item=>'<option value="'+esc(item.id)+'" '+(item.id===selectedInventoryId?"selected":"")+'>'+esc(item.name)+'</option>').join("")||'<option value="">Nenhum inventário</option>';
    $("#dnCraftList").innerHTML=recipes.length?recipes.map(recipe=>'<article class="dn-e-card"><h3>'+esc(recipe.name)+'</h3><p>Materiais: '+recipe.ingredients.map(item=>esc(item.itemId)+" × "+item.quantity).join(", ")+'</p><p>Resultado: '+esc(recipe.output?.name||recipe.output?.itemId||"")+' × '+recipe.output?.quantity+'</p><p>'+esc(recipe.station||"Sem estação obrigatória")+' · Perícia mínima '+recipe.minimumSkill+'</p><div class="dn-e-actions"><button class="dn-e-btn dn-e-primary" data-craft="'+esc(recipe.id)+'">Fabricar</button><button class="dn-e-btn" data-edit="'+esc(recipe.id)+'">Editar</button><button class="dn-e-btn dn-e-danger" data-delete="'+esc(recipe.id)+'">Excluir</button></div></article>').join(""):'<div class="dn-e-empty">Nenhuma receita cadastrada.</div>';
    select.onchange=event=>{selectedInventoryId=event.target.value;};
    $("#dnCraftList").querySelectorAll("[data-craft]").forEach(button=>button.onclick=()=>craft(button.dataset.craft));
    $("#dnCraftList").querySelectorAll("[data-edit]").forEach(button=>button.onclick=()=>openEditor(recipes.find(item=>item.id===button.dataset.edit)));
    $("#dnCraftList").querySelectorAll("[data-delete]").forEach(button=>button.onclick=()=>remove(button.dataset.delete));
  }
  function openEditor(recipe=null){
    editingId=recipe?.id||null;
    const source=recipe||createCraftingRecipe({name:"",ingredients:[],output:{itemId:"",name:"",quantity:1}});
    const ingredients=(source.ingredients||[]).map(item=>item.itemId+" | "+item.quantity).join("\n");
    $("#dnCraftEditor").innerHTML='<form class="dn-e-form" id="dnCraftForm"><h3>'+(editingId?"Editar receita":"Nova receita")+'</h3><div class="dn-e-grid"><div class="dn-e-field full"><label>Nome *</label><input name="name" required value="'+esc(source.name)+'"></div><div class="dn-e-field"><label>Estação</label><input name="station" value="'+esc(source.station)+'"></div><div class="dn-e-field"><label>Nível mínimo de perícia</label><input name="minimumSkill" type="number" min="0" value="'+source.minimumSkill+'"></div><div class="dn-e-field full"><label>Ingredientes (ID do item | quantidade, um por linha)</label><textarea name="ingredients">'+esc(ingredients)+'</textarea></div><div class="dn-e-field"><label>ID do item produzido</label><input name="outputId" required value="'+esc(source.output?.itemId)+'"></div><div class="dn-e-field"><label>Nome do item produzido</label><input name="outputName" required value="'+esc(source.output?.name)+'"></div><div class="dn-e-field"><label>Quantidade produzida</label><input name="outputQuantity" type="number" min="1" value="'+(source.output?.quantity||1)+'"></div><div class="dn-e-field"><label>Resultado é consumível?</label><select name="outputConsumable"><option value="false" '+(source.output?.metadata?.consumable===true?"":"selected")+'>Não</option><option value="true" '+(source.output?.metadata?.consumable===true?"selected":"")+'>Sim</option></select></div><div class="dn-e-field full"><label>Descrição</label><textarea name="description">'+esc(source.description)+'</textarea></div></div><div class="dn-e-actions"><button class="dn-e-btn dn-e-primary" type="submit">Salvar receita</button><button class="dn-e-btn" type="button" data-cancel>Cancelar</button></div></form>';
    const form=$("#dnCraftForm");
    form.querySelector("[data-cancel]").onclick=()=>{editingId=null;$("#dnCraftEditor").innerHTML="";};
    form.onsubmit=async event=>{
      event.preventDefault();
      const ingredients=String(form.elements.ingredients.value).split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{const parts=line.split("|").map(value=>value.trim());return{itemId:parts[0],quantity:Number(parts[1]||1)};});
      const recipe=createCraftingRecipe({id:source.id,name:form.elements.name.value,station:form.elements.station.value,minimumSkill:Number(form.elements.minimumSkill.value),ingredients,output:{itemId:form.elements.outputId.value,name:form.elements.outputName.value,quantity:Number(form.elements.outputQuantity.value),metadata:{consumable:form.elements.outputConsumable.value==="true"}},description:form.elements.description.value});
      const validation=validateCraftingRecipe(recipe);if(!validation.valid){notify(validation.errors.join(" "),true);return;}
      try{
        const data={name:recipe.name,station:recipe.station,minimumSkill:recipe.minimumSkill,ingredients:recipe.ingredients,output:recipe.output,description:recipe.description,ownerId:user.uid,updatedAt:serverTimestamp()};
        if(editingId){const existing=recipes.find(item=>item.id===editingId);if(!existing||existing.ownerId!==user.uid)throw new Error("Você não pode editar esta receita.");await updateDoc(doc(db,"craftingRecipes",editingId),data);}
        else await addDoc(collection(db,"craftingRecipes"),{...data,createdAt:serverTimestamp()});
        editingId=null;$("#dnCraftEditor").innerHTML="";await refresh();notify("Receita salva.");
      }catch(error){notify(error.message,true);}
    };
  }
  async function craft(id){
    const recipe=recipes.find(item=>item.id===id);
    const inventory=inventories.find(item=>item.id===selectedInventoryId);
    if(!recipe||!inventory){notify("Selecione um inventário antes de fabricar.",true);return;}
    const skillLevel=Number(globalThis.prompt("Nível de perícia disponível:",String(recipe.minimumSkill))||0);
    const station=recipe.station?globalThis.prompt("Digite a estação de fabricação necessária:",recipe.station):"";
    try{
      const normalizedInventory=createInventory({...inventory,id:inventory.id});
      const next=craftRecipe(normalizedInventory,recipe,{station,skillLevel});
      const automation=emitInventoryAutomation("item_acquired",next,{
        itemId:recipe.output?.itemId||recipe.output?.id||"",
        name:recipe.output?.name||"Item fabricado",
        quantity:recipe.output?.quantity||1,
        recipeId:recipe.id,
        crafted:true
      },characters,progressionProfiles);
      await updateDoc(doc(db,"inventories",inventory.id),{items:next.items,currency:next.currency,updatedAt:serverTimestamp()});
      inventories=inventories.map(item=>item.id===inventory.id?{...next,id:item.id,ownerId:user.uid}:item);
      let warning="";
      try{
        if(automation.profile){
          const changes=await persistAutomationProfile(
            automation.profile,
            automation.detail.context.state.character
          );
          if(changes)progressionProfiles=progressionProfiles.map(item=>
            item.id===automation.profile.id?{...item,...changes}:item
          );
        }
      }catch(error){warning=error.message||"Falha ao salvar a progressão automática.";}
      render();
      notify(warning?"Item fabricado, mas a progressão automática não pôde ser salva: "+warning:"Item fabricado e materiais consumidos.",Boolean(warning));
    }catch(error){notify(error.message,true);}
  }
  async function remove(id){
    const recipe=recipes.find(item=>item.id===id);if(!recipe||recipe.ownerId!==user.uid)return;
    if(!globalThis.confirm("Excluir esta receita?"))return;
    try{await deleteDoc(doc(db,"craftingRecipes",id));await refresh();notify("Receita excluída.");}
    catch(error){notify(error.message,true);}
  }
  async function refresh(){
    if(destroyed)return;
    try{
      const [recipeSnapshot,inventorySnapshot,progressionSnapshot]=await Promise.all([
        getDocs(query(collection(db,"craftingRecipes"),where("ownerId","==",user.uid))),
        getDocs(query(collection(db,"inventories"),where("ownerId","==",user.uid))),
        getDocs(query(collection(db,"progressionProfiles"),where("ownerId","==",user.uid)))
      ]);
      if(destroyed)return;
      recipes=recipeSnapshot.docs.map(item=>({id:item.id,...item.data()})).filter(item=>item.ownerId===user.uid).map(item=>createCraftingRecipe({...item,id:item.id}));
      inventories=inventorySnapshot.docs.map(item=>({...item.data(),id:item.id})).filter(item=>item.ownerId===user.uid);
      progressionProfiles=progressionSnapshot.docs.map(item=>({id:item.id,...item.data()}));
      if(!selectedInventoryId||!inventories.some(item=>item.id===selectedInventoryId))selectedInventoryId=inventories[0]?.id||"";
      render();
    }catch(error){notify(error.message||"Falha ao carregar receitas.",true);}
  }
  $('[data-act="new"]').onclick=()=>openEditor();
  refresh();
  return{refresh,destroy(){destroyed=true;recipes=[];inventories=[];container.replaceChildren();}};
}
