import {
  addDoc, collection, deleteDoc, doc, getDocs, query,
  serverTimestamp, updateDoc, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "../firebase/config.js";
import {
  addSheetField, createSheetField, createSheetTemplate,
  validateSheetTemplate
} from "./sheet-engine.js";

const COLLECTION = "sheets";
const FIELD_TYPES = ["text","textarea","number","checkbox","select","resource","derived"];
const FORMULA_OPS = ["sum","average","min","max","subtract","multiply","divide"];
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[char]));
const CSS = `
.dn-sheets{color:#f5f3ff}.dn-sheets *{box-sizing:border-box}.dn-sheets-head{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:18px}.dn-sheets-head h2{margin:0 0 6px;font-size:21px}.dn-sheets-muted{color:#a5a2bb;font-size:12px;line-height:1.6}.dn-sheets-btn{padding:9px 12px;border:1px solid #ffffff20;border-radius:8px;background:#28243c;color:white;cursor:pointer;font-size:11px}.dn-sheets-primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4);font-weight:700}.dn-sheets-danger{color:#ff9caa}.dn-sheets-form{padding:19px;margin-bottom:18px;border:1px solid #9670ff44;border-radius:12px;background:#1b1b2b}.dn-sheets-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px}.dn-sheets-field{display:flex;flex-direction:column;gap:6px;min-width:0}.dn-sheets-field.full{grid-column:1/-1}.dn-sheets-field label{font-size:11px;color:#c9c4dd;font-weight:700}.dn-sheets-field input,.dn-sheets-field select,.dn-sheets-field textarea{width:100%;padding:10px;border:1px solid #ffffff20;border-radius:8px;background:#11111d;color:white;font:inherit;font-size:12px}.dn-sheets-field textarea{min-height:70px}.dn-sheets-fields{display:grid;gap:9px;margin-top:15px}.dn-sheets-field-card{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:11px;border:1px solid #ffffff16;border-radius:9px;background:#151522}.dn-sheets-field-card strong{font-size:12px}.dn-sheets-field-card small{display:block;margin-top:4px;color:#a5a2bb;font-size:10px}.dn-sheets-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.dn-sheets-card{padding:17px;border:1px solid #ffffff16;border-radius:12px;background:linear-gradient(145deg,#222238,#191927)}.dn-sheets-card h3{font-size:14px;margin:0 0 7px}.dn-sheets-card p{font-size:11px;line-height:1.6;color:#a5a2bb}.dn-sheets-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:13px}.dn-sheets-message{font-size:12px;margin:12px 0;color:#8ee4b0}.dn-sheets-message.error{color:#ff9caa}.dn-sheets-empty{padding:22px;border:1px dashed #ffffff25;border-radius:10px;color:#a5a2bb;font-size:12px;text-align:center}@media(max-width:650px){.dn-sheets-grid,.dn-sheets-list{grid-template-columns:1fr}.dn-sheets-field.full{grid-column:auto}}
`;

function injectStyles(){if(document.getElementById("dn-sheets-style"))return;const style=document.createElement("style");style.id="dn-sheets-style";style.textContent=CSS;document.head.append(style);}

export function mountSheets({container,user}={}){
  if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Fichas: container ou usuário inválido.");
  injectStyles();
  let templates=[],draft=null,editingId=null,destroyed=false,busy=false,search="",loadError="";
  const $=selector=>container.querySelector(selector);
  function notify(message,error=false){const target=$("#dnSheetsMessage");if(target){target.textContent=message;target.className="dn-sheets-message"+(error?" error":"");}}
  function renderList(){
    const target=$("#dnSheetsList");if(!target)return;
    const term=search.trim().toLocaleLowerCase("pt-BR");
    const visible=templates.filter(item=>!term||`${item.name} ${item.description}`.toLocaleLowerCase("pt-BR").includes(term));
    target.innerHTML=busy?'<div class="dn-sheets-empty">Carregando modelos...</div>':loadError?`<div class="dn-sheets-empty">${esc(loadError)}</div>`:visible.length?visible.map(item=>`<article class="dn-sheets-card"><h3>${esc(item.name)}</h3><p>${esc(item.description||"Sem descrição.")}</p><p>${item.fields.length} campo(s) · ${item.sections.length} seção(ões) · v${item.version}</p><div class="dn-sheets-actions"><button class="dn-sheets-btn" data-act="edit" data-id="${esc(item.id)}">Editar estrutura</button><button class="dn-sheets-btn" data-act="duplicate" data-id="${esc(item.id)}">Duplicar</button><button class="dn-sheets-btn dn-sheets-danger" data-act="delete" data-id="${esc(item.id)}">Excluir</button></div></article>`).join(""):'<div class="dn-sheets-empty">Nenhum modelo encontrado. Crie uma ficha personalizada para começar.</div>';
    target.querySelectorAll('[data-act="edit"]').forEach(button=>button.onclick=()=>openEditor(templates.find(item=>item.id===button.dataset.id)));
    target.querySelectorAll('[data-act="duplicate"]').forEach(button=>button.onclick=()=>duplicate(button.dataset.id));
    target.querySelectorAll('[data-act="delete"]').forEach(button=>button.onclick=()=>remove(button.dataset.id));
  }
  function render(){
    if(destroyed)return;
    container.innerHTML=`<section class="dn-sheets"><header class="dn-sheets-head"><div><h2>Construtor de fichas</h2><p class="dn-sheets-muted">Crie modelos de personagem com campos tipados, recursos e atributos calculados sem scripts arbitrários.</p></div><button class="dn-sheets-btn dn-sheets-primary" data-act="new">＋ Novo modelo</button></header><div id="dnSheetsEditor"></div><div id="dnSheetsMessage" class="dn-sheets-message"></div><div class="dn-sheets-field"><label for="dnSheetsSearch">Buscar modelos</label><input id="dnSheetsSearch" type="search" placeholder="Nome ou descrição..." value="${esc(search)}"></div><div id="dnSheetsList" class="dn-sheets-list"></div></section>`;
    $('[data-act="new"]').onclick=()=>openEditor();
    $("#dnSheetsSearch").oninput=event=>{search=event.target.value;renderList();};
    renderList();
  }
  function renderEditor(){
    const area=$("#dnSheetsEditor");if(!area||!draft)return;
    area.innerHTML=`<form class="dn-sheets-form" id="dnSheetsForm"><h3>${editingId?"Editar modelo":"Novo modelo de ficha"}</h3><div class="dn-sheets-grid"><div class="dn-sheets-field full"><label>Nome do modelo *</label><input name="name" required maxlength="140" value="${esc(draft.name)}"></div><div class="dn-sheets-field full"><label>Descrição</label><textarea name="description" maxlength="2000">${esc(draft.description)}</textarea></div></div><div class="dn-sheets-actions"><button class="dn-sheets-btn" type="button" data-act="add-field">＋ Adicionar campo</button></div><div class="dn-sheets-fields">${draft.fields.length?draft.fields.map(field=>`<div class="dn-sheets-field-card"><div><strong>${esc(field.label)}</strong><small>${esc(field.key)} · ${esc(field.type)}${field.required?" · obrigatório":""}</small></div><div class="dn-sheets-actions"><button class="dn-sheets-btn" type="button" data-act="edit-field" data-id="${esc(field.id)}">Editar</button><button class="dn-sheets-btn dn-sheets-danger" type="button" data-act="remove-field" data-id="${esc(field.id)}">Remover</button></div></div>`).join(""):'<div class="dn-sheets-empty">Adicione os campos que farão parte da ficha.</div>'}</div><div class="dn-sheets-actions"><button class="dn-sheets-btn dn-sheets-primary" type="submit">Salvar modelo</button><button class="dn-sheets-btn" type="button" data-act="cancel">Cancelar</button></div></form>`;
    const form=$("#dnSheetsForm");
    form.querySelector('[data-act="add-field"]').onclick=()=>openFieldEditor();
    form.querySelector('[data-act="cancel"]').onclick=()=>{draft=null;editingId=null;$("#dnSheetsEditor").innerHTML="";};
    form.querySelectorAll('[data-act="remove-field"]').forEach(button=>button.onclick=()=>{draft.fields=draft.fields.filter(field=>field.id!==button.dataset.id);renderEditor();});
    form.querySelectorAll('[data-act="edit-field"]').forEach(button=>button.onclick=()=>openFieldEditor(draft.fields.find(field=>field.id===button.dataset.id)));
    form.onsubmit=async event=>{
      event.preventDefault();
      draft.name=String(form.elements.name.value).trim();
      draft.description=String(form.elements.description.value).trim();
      const validation=validateSheetTemplate(draft);
      if(!validation.valid){notify(validation.errors.join(" "),true);return;}
      const submit=form.querySelector('[type="submit"]');submit.disabled=true;
      try{
        const data={name:draft.name,description:draft.description,version:draft.version,sections:draft.sections,fields:draft.fields,ownerId:user.uid,updatedAt:serverTimestamp()};
        if(editingId){const existing=templates.find(item=>item.id===editingId);if(!existing||existing.ownerId!==user.uid)throw new Error("Você não pode editar este modelo.");await updateDoc(doc(db,COLLECTION,editingId),data);}
        else await addDoc(collection(db,COLLECTION),{...data,createdAt:serverTimestamp()});
        draft=null;editingId=null;await refresh();notify("Modelo de ficha salvo.");
      }catch(error){submit.disabled=false;notify(error.message||"Não foi possível salvar.",true);}
    };
  }
  function openEditor(template=null){
    editingId=template?.id||null;
    draft=template?createSheetTemplate({...template}):createSheetTemplate({sections:[{id:"main",title:"Principal"}]});
    renderEditor();
  }
  function openFieldEditor(existing=null){
    if(!draft)return;
    const current=existing||{key:"",label:"",type:"text",required:false,min:"",max:"",options:[],formula:{op:"sum",fields:[]},description:""};
    const area=document.createElement("div");area.className="dn-sheets-form";
    area.innerHTML=`<form id="dnSheetFieldForm"><h3>${existing?"Editar campo":"Adicionar campo"}</h3><div class="dn-sheets-grid"><div class="dn-sheets-field"><label>Identificador (sem espaços) *</label><input name="key" required maxlength="50" pattern="[A-Za-z][A-Za-z0-9_]*" value="${esc(current.key)}"></div><div class="dn-sheets-field"><label>Nome exibido *</label><input name="label" required maxlength="100" value="${esc(current.label)}"></div><div class="dn-sheets-field"><label>Tipo de campo</label><select name="type">${FIELD_TYPES.map(type=>`<option value="${type}" ${current.type===type?"selected":""}>${type}</option>`).join("")}</select></div><div class="dn-sheets-field"><label>Valor inicial</label><input name="defaultValue" value="${esc(typeof current.defaultValue==="object"?JSON.stringify(current.defaultValue):current.defaultValue??"")}"></div><div class="dn-sheets-field"><label>Obrigatório</label><select name="required"><option value="false" ${!current.required?"selected":""}>Não</option><option value="true" ${current.required?"selected":""}>Sim</option></select></div><div class="dn-sheets-field"><label>Valor mínimo</label><input name="min" type="number" step="any" value="${esc(current.min??"")}"></div><div class="dn-sheets-field"><label>Valor máximo</label><input name="max" type="number" step="any" value="${esc(current.max??"")}"></div><div class="dn-sheets-field full"><label>Opções de seleção (separadas por vírgula)</label><input name="options" value="${esc((current.options||[]).join(", "))}"></div><div class="dn-sheets-field"><label>Operação calculada</label><select name="formulaOp">${FORMULA_OPS.map(op=>`<option value="${op}" ${current.formula?.op===op?"selected":""}>${op}</option>`).join("")}</select></div><div class="dn-sheets-field"><label>Campos usados no cálculo (separados por vírgula)</label><input name="formulaFields" value="${esc((current.formula?.fields||[]).join(", "))}"></div><div class="dn-sheets-field full"><label>Descrição</label><textarea name="description">${esc(current.description)}</textarea></div></div><div class="dn-sheets-actions"><button class="dn-sheets-btn dn-sheets-primary" type="submit">Aplicar campo</button><button class="dn-sheets-btn" type="button" data-act="cancel-field">Cancelar</button></div></form>`;
    const form=area.querySelector("form");
    form.querySelector('[data-act="cancel-field"]').onclick=()=>area.remove();
    form.onsubmit=event=>{
      event.preventDefault();
      const type=form.elements.type.value;let defaultValue=form.elements.defaultValue.value;if(type==="number"||type==="derived")defaultValue=defaultValue===""?0:Number(defaultValue);if(type==="checkbox")defaultValue=defaultValue==="true";if(type==="resource"){try{defaultValue=defaultValue?JSON.parse(defaultValue):{current:0,max:0};}catch{throw new Error("Valor inicial de recurso precisa ser JSON válido.");}}const data={id:existing?.id,key:form.elements.key.value.trim(),label:form.elements.label.value.trim(),type,required:form.elements.required.value==="true",sectionId:"main",min:form.elements.min.value===""?null:Number(form.elements.min.value),max:form.elements.max.value===""?null:Number(form.elements.max.value),options:form.elements.options.value.split(",").map(value=>value.trim()).filter(Boolean),formula:{op:form.elements.formulaOp.value,fields:form.elements.formulaFields.value.split(",").map(value=>value.trim()).filter(Boolean)},defaultValue,description:form.elements.description.value};
      try{
        const field=createSheetField(data);
        const next=existing?draft.fields.map(item=>item.id===existing.id?field:item):addSheetField(draft,field).fields;
        if(existing&&next.some(item=>item.key===field.key&&item.id!==field.id))throw new Error("Identificador de campo duplicado.");
        draft.fields=next;area.remove();renderEditor();
      }catch(error){notify(error.message,true);}
    };
    $("#dnSheetsEditor").append(area);
  }
  async function refresh(){
    if(destroyed)return;busy=true;loadError="";renderList();
    try{
      const snapshot=await getDocs(query(collection(db,COLLECTION),where("ownerId","==",user.uid)));
      if(destroyed)return;
      templates=snapshot.docs.map(item=>({id:item.id,...item.data()})).filter(item=>item.ownerId===user.uid).map(item=>({...createSheetTemplate(item),id:item.id,ownerId:item.ownerId}));
    }catch(error){loadError=error.message||"Falha ao carregar modelos.";}
    finally{busy=false;if(!destroyed)renderList();}
  }
  async function duplicate(id){
    const template=templates.find(item=>item.id===id);if(!template||template.ownerId!==user.uid)return;
    try{const copy=createSheetTemplate({...template,id:undefined,name:`${template.name} (cópia)`,version:1});await addDoc(collection(db,COLLECTION),{name:copy.name,description:copy.description,version:copy.version,sections:copy.sections,fields:copy.fields,ownerId:user.uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});await refresh();notify("Modelo duplicado.");}
    catch(error){notify(error.message,true);}
  }
  async function remove(id){
    const template=templates.find(item=>item.id===id);if(!template||template.ownerId!==user.uid)return;
    if(!confirm("Excluir este modelo de ficha?"))return;
    try{await deleteDoc(doc(db,COLLECTION,id));await refresh();notify("Modelo excluído.");}
    catch(error){notify(error.message,true);}
  }
  render();refresh();
  return{refresh,destroy(){destroyed=true;templates=[];draft=null;container.replaceChildren();}};
}
