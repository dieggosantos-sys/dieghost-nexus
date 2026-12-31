import {
  addDoc, collection, doc, getDocs, query, serverTimestamp, updateDoc, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "../firebase/config.js";
import {
  advanceWorldTime, createWorldCalendar, createWorldDate,
  formatWorldDate, getDaysInWorldMonth, getWorldSeason, getWorldWeekday, validateWorldCalendar
} from "./calendar-engine.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[char]));
const CSS = ".dn-calendar{color:#f5f3ff}.dn-calendar *{box-sizing:border-box}.dn-cal-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:18px}.dn-cal-head h2{font-size:21px;margin:0 0 6px}.dn-cal-muted{font-size:12px;color:#a5a2bb;line-height:1.6}.dn-cal-btn{padding:9px 12px;border:1px solid #ffffff20;border-radius:8px;background:#28243c;color:white;font-size:11px;cursor:pointer}.dn-cal-primary{border:0;background:linear-gradient(110deg,#8059db,#507fe4);font-weight:700}.dn-cal-form{padding:17px;margin:14px 0;border:1px solid #9670ff35;border-radius:11px;background:#191927}.dn-cal-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.dn-cal-field{display:flex;flex-direction:column;gap:6px;min-width:0}.dn-cal-field.full{grid-column:1/-1}.dn-cal-field label{font-size:11px;color:#c9c4dd;font-weight:700}.dn-cal-field input,.dn-cal-field select,.dn-cal-field textarea{width:100%;padding:10px;border:1px solid #ffffff20;border-radius:8px;background:#11111d;color:white;font:inherit;font-size:12px}.dn-cal-field textarea{min-height:90px}.dn-cal-clock{padding:22px;margin:17px 0;border:1px solid #9670ff44;border-radius:13px;background:linear-gradient(130deg,#211c36,#171d30)}.dn-cal-date{font-size:clamp(20px,3vw,30px);font-weight:800;margin:8px 0}.dn-cal-meta{display:flex;gap:10px;flex-wrap:wrap;color:#bda5ff;font-size:11px}.dn-cal-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.dn-cal-message{font-size:12px;margin:12px 0;color:#8ee4b0}.dn-cal-message.error{color:#ff9caa}.dn-cal-empty{padding:22px;border:1px dashed #ffffff25;border-radius:10px;color:#a5a2bb;font-size:12px;line-height:1.7}@media(max-width:650px){.dn-cal-grid{grid-template-columns:1fr}.dn-cal-field.full{grid-column:auto}}";

export function mountCalendar({container,user}={}){
  if(!(container instanceof HTMLElement)||!user?.uid)throw new Error("Calendário: usuário inválido.");
  if(!document.getElementById("dn-calendar-style")){const style=document.createElement("style");style.id="dn-calendar-style";style.textContent=CSS;document.head.append(style);}
  let calendars=[],clocks=[],selectedId="",clockId="",currentDate=null,destroyed=false;
  const $=selector=>container.querySelector(selector);
  container.innerHTML='<section class="dn-calendar"><header class="dn-cal-head"><div><h2>Calendário e relógio do mundo</h2><p class="dn-cal-muted">Crie calendários próprios, acompanhe estações e avance o tempo da campanha.</p></div><button class="dn-cal-btn dn-cal-primary" data-act="new">＋ Novo calendário</button></header><div id="dnCalMessage" class="dn-cal-message"></div><div id="dnCalRoot"></div></section>';
  function notify(message,error=false){const target=$("#dnCalMessage");target.textContent=message;target.className="dn-cal-message"+(error?" error":"");}
  function selectedCalendar(){return calendars.find(item=>item.id===selectedId)||null;}
  function render(){
    if(destroyed)return;
    const calendar=selectedCalendar();
    if(!calendar){$("#dnCalRoot").innerHTML='<div class="dn-cal-empty">Nenhum calendário criado. Crie um para começar a acompanhar o tempo do seu universo.</div>';return;}
    const date=currentDate||createWorldDate(calendar);
    $("#dnCalRoot").innerHTML='<div class="dn-cal-field"><label for="dnCalSelect">Calendário ativo</label><select id="dnCalSelect">'+calendars.map(item=>'<option value="'+esc(item.id)+'" '+(item.id===selectedId?"selected":"")+'>'+esc(item.name)+'</option>').join("")+'</select></div><section class="dn-cal-clock"><span class="dn-cal-muted">'+esc(calendar.name)+' · '+esc(calendar.epochName)+'</span><div class="dn-cal-date">'+esc(formatWorldDate(calendar,date))+'</div><div class="dn-cal-meta"><span>'+esc(getWorldWeekday(calendar,date))+'</span><span>·</span><span>'+esc(getWorldSeason(calendar,date))+'</span></div></section><form class="dn-cal-form" id="dnCalAdvance"><h3>Avançar o relógio</h3><div class="dn-cal-grid"><div class="dn-cal-field"><label>Minutos para avançar</label><input name="minutes" type="number" step="1" value="60" required></div></div><div class="dn-cal-actions"><button class="dn-cal-btn dn-cal-primary" type="submit">Avançar tempo</button><button class="dn-cal-btn" type="button" data-act="save-clock">Salvar data atual</button></div></form><form class="dn-cal-form" id="dnCalSetDate"><h3>Definir data manualmente</h3><div class="dn-cal-grid"><div class="dn-cal-field"><label>Ano</label><input name="year" type="number" min="1" value="'+date.year+'"></div><div class="dn-cal-field"><label>Mês</label><select name="monthIndex">'+calendar.months.map((month,index)=>'<option value="'+index+'" '+(date.monthIndex===index?"selected":"")+'>'+esc(month.name)+'</option>').join("")+'</select></div><div class="dn-cal-field"><label>Dia</label><input name="day" type="number" min="1" value="'+date.day+'"></div><div class="dn-cal-field"><label>Hora</label><input name="hour" type="number" min="0" max="'+(calendar.hoursPerDay-1)+'" value="'+date.hour+'"></div><div class="dn-cal-field"><label>Minuto</label><input name="minute" type="number" min="0" max="'+(calendar.minutesPerHour-1)+'" value="'+date.minute+'"></div></div><div class="dn-cal-actions"><button class="dn-cal-btn dn-cal-primary" type="submit">Aplicar data</button></div></form><div class="dn-cal-actions"><button class="dn-cal-btn" data-act="edit">Editar calendário</button></div>';
    $("#dnCalSelect").onchange=event=>selectCalendar(event.target.value);
    $("#dnCalAdvance").onsubmit=async event=>{event.preventDefault();const minutes=Number(event.currentTarget.elements.minutes.value);if(!Number.isFinite(minutes)){notify("Informe um tempo válido.",true);return;}currentDate=advanceWorldTime(calendar,currentDate,minutes);render();await saveClock();};
    $("#dnCalSetDate").onsubmit=async event=>{event.preventDefault();try{const form=event.currentTarget;currentDate=createWorldDate(calendar,{year:Number(form.elements.year.value),monthIndex:Number(form.elements.monthIndex.value),day:Number(form.elements.day.value),hour:Number(form.elements.hour.value),minute:Number(form.elements.minute.value)});render();await saveClock();}catch(error){notify(error.message,true);}};
    $('[data-act="save-clock"]').onclick=saveClock;
    $('[data-act="edit"]').onclick=()=>openEditor(calendar);
  }
  function openEditor(calendar=null){
    const source=calendar||createWorldCalendar({months:[{name:"Mês 1",days:30},{name:"Mês 2",days:30}],name:"Novo calendário"});
    const months=source.months.map(item=>item.name+" | "+item.days).join("\n");
    const weekdays=source.weekdays.join(", ");
    const seasons=source.months.map((month,index)=>month.id+" | "+(source.seasons[month.id]||"")).filter(line=>line.split("|")[1].trim()).join("\n");
    $("#dnCalRoot").innerHTML='<form class="dn-cal-form" id="dnCalEditor"><h3>'+(calendar?"Editar calendário":"Criar calendário")+'</h3><div class="dn-cal-grid"><div class="dn-cal-field full"><label>Nome *</label><input name="name" required value="'+esc(source.name)+'"></div><div class="dn-cal-field"><label>Nome da era</label><input name="epochName" value="'+esc(source.epochName)+'"></div><div class="dn-cal-field"><label>Dias por semana (separados por vírgula)</label><input name="weekdays" value="'+esc(weekdays)+'"></div><div class="dn-cal-field full"><label>Meses (um por linha: Nome | quantidade de dias)</label><textarea name="months">'+esc(months)+'</textarea></div><div class="dn-cal-field full"><label>Estações (ID do mês | nome da estação)</label><textarea name="seasons">'+esc(seasons)+'</textarea></div><div class="dn-cal-field"><label>Ano bissexto a cada N anos (0 desativa)</label><input name="leapYearEvery" type="number" min="0" value="'+source.leapYearEvery+'"></div><div class="dn-cal-field"><label>Índice do mês bissexto (começa em 0)</label><input name="leapMonthIndex" type="number" min="0" value="'+source.leapMonthIndex+'"></div><div class="dn-cal-field"><label>Dias extras no mês bissexto</label><input name="leapDays" type="number" min="0" value="'+source.leapDays+'"></div><div class="dn-cal-field"><label>Horas por dia</label><input name="hoursPerDay" type="number" min="1" value="'+source.hoursPerDay+'"></div><div class="dn-cal-field"><label>Minutos por hora</label><input name="minutesPerHour" type="number" min="1" value="'+source.minutesPerHour+'"></div></div><div class="dn-cal-actions"><button class="dn-cal-btn dn-cal-primary" type="submit">Salvar calendário</button><button class="dn-cal-btn" type="button" data-act="cancel">Cancelar</button></div></form>';
    const form=$("#dnCalEditor");
    form.querySelector('[data-act="cancel"]').onclick=render;
    form.onsubmit=async event=>{
      event.preventDefault();
      const months=String(form.elements.months.value).split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map((line,index)=>{const parts=line.split("|").map(value=>value.trim());return{id:"month_"+(index+1),name:parts[0],days:Number(parts[1]||30)};});
      const seasonMap={};
      String(form.elements.seasons.value).split(/\r?\n/).map(line=>line.trim()).filter(Boolean).forEach(line=>{const parts=line.split("|").map(value=>value.trim());if(parts[0]&&parts[1])seasonMap[parts[0]]=parts[1];});
      const data=createWorldCalendar({id:source.id,name:form.elements.name.value,epochName:form.elements.epochName.value,months,weekdays:form.elements.weekdays.value.split(",").map(value=>value.trim()).filter(Boolean),seasons:seasonMap,leapYearEvery:Number(form.elements.leapYearEvery.value),leapMonthIndex:Number(form.elements.leapMonthIndex.value),leapDays:Number(form.elements.leapDays.value),hoursPerDay:Number(form.elements.hoursPerDay.value),minutesPerHour:Number(form.elements.minutesPerHour.value)});
      const validation=validateWorldCalendar(data);if(!validation.valid){notify(validation.errors.join(" "),true);return;}
      try{
        const stored={name:data.name,epochName:data.epochName,months:data.months,weekdays:data.weekdays,seasons:data.seasons,leapYearEvery:data.leapYearEvery,leapMonthIndex:data.leapMonthIndex,leapDays:data.leapDays,hoursPerDay:data.hoursPerDay,minutesPerHour:data.minutesPerHour,ownerId:user.uid,updatedAt:serverTimestamp()};
        if(calendar){const existing=calendars.find(item=>item.id===calendar.id);if(!existing||existing.ownerId!==user.uid)throw new Error("Você não pode editar este calendário.");await updateDoc(doc(db,"campaignCalendars",calendar.id),stored);calendars=calendars.map(item=>item.id===calendar.id?{...data,id:item.id,ownerId:user.uid}:item);selectedId=calendar.id;if(currentDate){const monthIndex=Math.min(currentDate.monthIndex,data.months.length-1);const maxDay=getDaysInWorldMonth(data,currentDate.year,monthIndex);currentDate=createWorldDate(data,{...currentDate,monthIndex,day:Math.min(currentDate.day,maxDay),hour:Math.min(currentDate.hour,data.hoursPerDay-1),minute:Math.min(currentDate.minute,data.minutesPerHour-1)});}}
        else{const reference=await addDoc(collection(db,"campaignCalendars"),{...stored,createdAt:serverTimestamp()});calendars.push({...data,id:reference.id,ownerId:user.uid});selectedId=reference.id;currentDate=createWorldDate(data);}
        render();await saveClock();notify("Calendário e relógio salvos.");
      }catch(error){notify(error.message,true);}
    };
  }
  async function saveClock(){
    const calendar=selectedCalendar();if(!calendar||!currentDate)return;
    try{
      const existing=clocks.find(item=>item.calendarId===calendar.id);
      const data={calendarId:calendar.id,date:currentDate,ownerId:user.uid,updatedAt:serverTimestamp()};
      if(existing){await updateDoc(doc(db,"worldClocks",existing.id),data);clocks=clocks.map(item=>item.id===existing.id?{...item,...data}:item);}
      else{const reference=await addDoc(collection(db,"worldClocks"),{...data,createdAt:serverTimestamp()});clocks.push({...data,id:reference.id});}
      notify("Relógio do mundo salvo.");
    }catch(error){notify(error.message||"Não foi possível salvar o relógio.",true);}
  }
  function selectCalendar(id){
    selectedId=id;
    const calendar=selectedCalendar();
    const clock=clocks.find(item=>item.calendarId===id);
    currentDate=clock?.date?createWorldDate(calendar,clock.date):createWorldDate(calendar);
    clockId=clock?.id||"";
    render();
  }
  async function refresh(){
    try{
      const [calendarSnapshot,clockSnapshot]=await Promise.all([
        getDocs(query(collection(db,"campaignCalendars"),where("ownerId","==",user.uid))),
        getDocs(query(collection(db,"worldClocks"),where("ownerId","==",user.uid)))
      ]);
      if(destroyed)return;
      calendars=calendarSnapshot.docs.map(item=>({...item.data(),id:item.id})).filter(item=>item.ownerId===user.uid).map(item=>({...createWorldCalendar(item),id:item.id,ownerId:item.ownerId}));
      clocks=clockSnapshot.docs.map(item=>({...item.data(),id:item.id})).filter(item=>item.ownerId===user.uid);
      if(!selectedId||!calendars.some(item=>item.id===selectedId))selectedId=calendars[0]?.id||"";
      if(selectedId){const calendar=selectedCalendar();const clock=clocks.find(item=>item.calendarId===selectedId);currentDate=clock?.date?createWorldDate(calendar,clock.date):createWorldDate(calendar);clockId=clock?.id||"";}
      render();
    }catch(error){notify(error.message||"Falha ao carregar calendários.",true);}
  }
  $('[data-act="new"]').onclick=()=>openEditor();
  refresh();
  return{refresh,destroy(){destroyed=true;calendars=[];clocks=[];container.replaceChildren();}};
}
