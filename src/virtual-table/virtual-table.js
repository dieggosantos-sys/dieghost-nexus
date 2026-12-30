import { mountMaps } from "../maps/maps.js";
import { mountTokens } from "../tokens/tokens.js";

const CSS=`.dn-vtable{color:#f5f3ff}.dn-vtable-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}.dn-vtable-head p{color:#a5a2bb;font-size:12px;line-height:1.6}.dn-vtable-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}.dn-vtable-tabs button{padding:10px 14px;border:1px solid #ffffff20;border-radius:8px;background:#211f32;color:#ddd;cursor:pointer}.dn-vtable-tabs button.active{background:#6047a8;border-color:#a58aff;color:#fff}.dn-vtable-stage{min-width:0}.dn-vtable-note{padding:13px 15px;margin:12px 0;border:1px solid #9670ff35;border-radius:9px;background:#9670ff0c;color:#c9baff;font-size:12px;line-height:1.6}`;
export function mountVirtualTable({container,user}={}){
 if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Mesa virtual: usuário inválido.");
 if(!document.getElementById("dn-vtable-style")){const style=document.createElement("style");style.id="dn-vtable-style";style.textContent=CSS;document.head.append(style);}
 let active="maps",instance=null,destroyed=false,version=0;
 container.innerHTML=`<section class="dn-vtable"><header class="dn-vtable-head"><div><h2>Mesa virtual</h2><p>Central de preparação da mesa: alterne entre mapas e tokens para montar seu cenário.</p></div></header><div class="dn-vtable-note">Os mapas e tokens são ferramentas integradas. A sincronização em tempo real entre jogadores e a transmissão de movimentos ainda dependem da camada colaborativa do Firestore.</div><nav class="dn-vtable-tabs"><button type="button" data-tab="maps" class="active">▦ Mapas</button><button type="button" data-tab="tokens">♟ Tokens</button></nav><div class="dn-vtable-stage" id="dnVTableStage"></div></section>`;
 const stage=container.querySelector("#dnVTableStage");
 function open(key){if(destroyed)return;active=key;const v=++version;instance?.destroy?.();instance=null;container.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("active",b.dataset.tab===key));stage.innerHTML='<div class="dn-vtable-note">Carregando ferramenta...</div>';try{const fn=key==="maps"?mountMaps:mountTokens;const next=fn({container:stage,user});if(destroyed||v!==version){next?.destroy?.();return;}instance=next||null;}catch(error){stage.innerHTML=`<div class="dn-vtable-note">${String(error?.message||"Não foi possível abrir a ferramenta.").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}</div>`;}}
 container.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>open(b.dataset.tab)));
 open(active);
 return{open,destroy(){destroyed=true;version++;instance?.destroy?.();container.replaceChildren();}};
}
