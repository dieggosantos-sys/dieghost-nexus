const STYLE=`
.dn-roll-stage{display:flex;align-items:center;gap:18px;flex-wrap:wrap;min-height:100px;padding:14px 0;perspective:700px}.dn-roll-cube{width:76px;height:76px;display:grid;place-items:center;border:2px solid var(--dn-die-color,#9b83ff);border-radius:17px;background:linear-gradient(145deg,#39305f,#17172a);box-shadow:0 12px 28px #0008,inset 0 1px 10px #ffffff24;color:#fff;font-size:25px;font-weight:900;transform-style:preserve-3d;text-shadow:0 2px 8px #000}.dn-roll-cube.is-rolling{animation:dnDiceTumble 1.15s cubic-bezier(.2,.7,.25,1)}.dn-roll-cube.is-critical{box-shadow:0 0 28px #f7d35b99,0 12px 28px #0008;border-color:#f7d35b}.dn-roll-cube.is-fumble{box-shadow:0 0 28px #fa526899,0 12px 28px #0008;border-color:#fa5268}@keyframes dnDiceTumble{0%{transform:translateY(-34px) rotateX(0) rotateY(0) rotateZ(0) scale(.75)}25%{transform:translateY(-4px) rotateX(220deg) rotateY(180deg) rotateZ(90deg) scale(1.1)}55%{transform:translateY(9px) rotateX(470deg) rotateY(390deg) rotateZ(180deg) scale(.95)}78%{transform:translateY(-5px) rotateX(610deg) rotateY(560deg) rotateZ(260deg) scale(1.03)}100%{transform:translateY(0) rotateX(720deg) rotateY(720deg) rotateZ(360deg) scale(1)}}@media(prefers-reduced-motion:reduce){.dn-roll-cube.is-rolling{animation:none}}
`;
let installed=false;
export function animateDiceRoll(target,roll,{mode="3d",color="#9b83ff",critical=false,failure=false}={}){
 if(!(target instanceof HTMLElement))return;
 if(!installed){const s=document.createElement("style");s.id="dn-dice-renderer-style";s.textContent=STYLE;document.head.append(s);installed=true;}
 const stage=document.createElement("div");stage.className="dn-roll-stage";stage.dataset.mode=mode;
 const cube=document.createElement("div");cube.className="dn-roll-cube is-rolling";cube.style.setProperty("--dn-die-color",color);
 cube.textContent="✦";cube.setAttribute("aria-label","Dado rolando");
 const label=document.createElement("div");label.className="dn-roll-value";label.textContent="Rolando...";
 stage.append(cube,label);target.replaceChildren(stage);
 const finish=()=>{cube.classList.remove("is-rolling");cube.textContent=String(roll?.result??"—");cube.setAttribute("aria-label",`Resultado: ${roll?.result??"indefinido"}`);if(critical)cube.classList.add("is-critical");if(failure)cube.classList.add("is-fumble");label.textContent=critical?"SUCESSO CRÍTICO":failure?"FALHA CRÍTICA":(roll?.dieName||"Resultado");};
 const reduced=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
 if(mode==="classic"||reduced){finish();return stage;}
 if(mode==="2d"){cube.animate([{transform:"translateY(-22px) rotate(-25deg) scale(.8)"},{transform:"translateY(0) rotate(0) scale(1.05)"},{transform:"translateY(0) rotate(360deg) scale(1)"}],{duration:900,easing:"cubic-bezier(.2,.7,.25,1)"}).onfinish=finish;}
 else {cube.addEventListener("animationend",finish,{once:true});}
 return stage;
}
