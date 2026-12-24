import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, addDoc, updateDoc, setDoc, deleteDoc, doc, query, orderBy,
  onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { buildProfile, projectPeriod, probReach, forecastRange, bestWeekday, streak, addDays } from "./stats.js";

/* ---------- init ---------- */
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

/* ---------- estado ---------- */
let uid = null;
let unsub = null;
let unsubGoals = null;
let goals = { semana: 0, mes: 0, anio: 0 };
let entries = [];
let activePeriod = "semana";
let offsets = { semana: 0, mes: 0, anio: 0 };  // 0 = período actual, -1 = anterior...
let chart = null;
let editingId = null;
let showAll = false;
let filters = { desde: "", hasta: "", origen: "" };
const VISIBLE = 6;
const MES_NOMBRES = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];

/* ---------- helpers ---------- */
const $ = (id) => document.getElementById(id);
const fmt = (n) => "$" + Math.round(n).toLocaleString("es-AR");
const fmtFull = (n) => "$" + n.toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};
const parseDate = (s) => { const [y,m,d] = s.split("-").map(Number); return new Date(y, m-1, d); };
const mondayOf = (date) => {
  const d = new Date(date); const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day); d.setHours(0,0,0,0); return d;
};
const sameDay = (a,b) => a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate();
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const sumMontos = (list) => Math.round(list.reduce((s, e) => s + Math.round(e.monto * 100), 0)) / 100;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- formato de miles (es-AR) ---------- */
function formatMiles(raw){
  let s = String(raw).replace(/[^\d,]/g, "");
  const i = s.indexOf(",");
  if(i !== -1) s = s.slice(0, i+1) + s.slice(i+1).replace(/,/g, "");
  let [ent, dec] = s.split(",");
  ent = (ent || "").replace(/^0+(?=\d)/, "");
  ent = ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return dec !== undefined ? ent + "," + dec.slice(0,2) : ent;
}
function parseMonto(formatted){
  if(!formatted) return NaN;
  return parseFloat(String(formatted).replace(/\./g, "").replace(",", "."));
}
const numToInput = (n) => formatMiles(String(n).replace(".", ","));

function attachMiles(input){
  input.addEventListener("input", () => {
    const before = input.value.slice(0, input.selectionStart);
    const keep = (before.match(/[\d,]/g) || []).length;
    const out = formatMiles(input.value);
    input.value = out;
    let pos = 0, seen = 0;
    while(pos < out.length && seen < keep){ if(/[\d,]/.test(out[pos])) seen++; pos++; }
    input.setSelectionRange(pos, pos);
  });
}
attachMiles($("in-monto"));
attachMiles($("edit-monto"));

function toast(msg, type){
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast" + (type ? " " + type : "");
  clearTimeout(t._t); t._t = setTimeout(()=> t.classList.add("hidden"), 2400);
}

/* ============ AUTH ============ */
onAuthStateChanged(auth, (user) => {
  if (user){
    uid = user.uid;
    $("login-view").classList.add("hidden");
    $("app-view").classList.remove("hidden");
    subscribe();
  } else {
    uid = null;
    if (unsub) { unsub(); unsub = null; }
    if (unsubGoals) { unsubGoals(); unsubGoals = null; }
    goals = { semana: 0, mes: 0, anio: 0 };
    $("app-view").classList.add("hidden");
    $("login-view").classList.remove("hidden");
  }
});

$("login-btn").addEventListener("click", login);
$("login-pass").addEventListener("keydown", (e)=>{ if(e.key==="Enter") login(); });
async function login(){
  const email = $("login-email").value.trim();
  const pass = $("login-pass").value;
  $("login-error").textContent = "";
  if(!email || !pass){ $("login-error").textContent = "Completá email y contraseña."; return; }
  try{
    await signInWithEmailAndPassword(auth, email, pass);
  }catch(err){
    const map = {
      "auth/invalid-credential":"Email o contraseña incorrectos.",
      "auth/invalid-email":"El email no es válido.",
      "auth/too-many-requests":"Demasiados intentos. Probá más tarde."
    };
    $("login-error").textContent = map[err.code] || "No se pudo iniciar sesión.";
  }
}
$("logout-btn").addEventListener("click", ()=> signOut(auth));

/* ============ FIRESTORE ============ */
function colRef(){ return collection(db, "usuarios", uid, "ingresos"); }

function subscribe(){
  const q = query(colRef(), orderBy("fecha","desc"));
  unsub = onSnapshot(q, (snap)=>{
    entries = snap.docs.map(d => ({ id:d.id, ...d.data() }));
    refreshCategories();
    render();
  }, (err)=> toast("Error de conexión: " + err.code, "error"));

  unsubGoals = onSnapshot(doc(db, "usuarios", uid, "ajustes", "metas"), (snap)=>{
    goals = { semana: 0, mes: 0, anio: 0, ...(snap.exists() ? snap.data() : {}) };
    render();
  }, ()=>{ /* sin metas / sin conexión: la app sigue funcionando */ });
}

$("in-fecha").value = todayStr();
$("add-btn").addEventListener("click", addEntry);
async function addEntry(){
  const monto = parseMonto($("in-monto").value);
  const fecha = $("in-fecha").value || todayStr();
  const categoria = canonCat(($("in-categoria").value.trim() || "Otros").slice(0, 40));
  const nota = $("in-nota").value.trim().slice(0, 200);
  if(!monto || monto <= 0){ toast("Ingresá un monto válido", "error"); return; }
  try{
    await addDoc(colRef(), { monto, fecha, categoria, nota, createdAt: serverTimestamp() });
    $("in-monto").value = ""; $("in-nota").value = "";
    offsets[activePeriod] = 0;  // volver al período actual para ver el ingreso recién cargado
    toast("✓ " + fmt(monto) + " registrado", "success");
  }catch(err){ toast("No se pudo guardar", "error"); }
}

/* ---------- editar ---------- */
function openEdit(id){
  const e = entries.find(x=>x.id===id); if(!e) return;
  editingId = id;
  $("edit-monto").value = numToInput(e.monto);
  $("edit-fecha").value = e.fecha;
  $("edit-categoria").value = e.categoria;
  $("edit-nota").value = e.nota || "";
  $("edit-modal").classList.remove("hidden");
}
$("edit-cancel").addEventListener("click", closeEdit);
$("edit-modal").addEventListener("click",(e)=>{ if(e.target.id==="edit-modal") closeEdit(); });
function closeEdit(){ $("edit-modal").classList.add("hidden"); editingId = null; }

$("edit-save").addEventListener("click", async ()=>{
  if(!editingId) return;
  const monto = parseMonto($("edit-monto").value);
  if(!monto || monto<=0){ toast("Monto inválido", "error"); return; }
  const fecha = $("edit-fecha").value;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(fecha)){ toast("Fecha inválida", "error"); return; }
  try{
    await updateDoc(doc(db,"usuarios",uid,"ingresos",editingId), {
      monto,
      fecha,
      categoria: canonCat(($("edit-categoria").value.trim() || "Otros").slice(0, 40)),
      nota: $("edit-nota").value.trim().slice(0, 200)
    });
    closeEdit(); toast("Cambios guardados ✓", "success");
  }catch(err){ toast("No se pudo guardar", "error"); }
});
$("edit-delete").addEventListener("click", async ()=>{
  if(!editingId) return;
  if(!confirm("¿Eliminar este movimiento?")) return;
  try{
    await deleteDoc(doc(db,"usuarios",uid,"ingresos",editingId));
    closeEdit(); toast("Movimiento eliminado");
  }catch(err){ toast("No se pudo eliminar", "error"); }
});

/* ---------- categorías sugeridas ---------- */
function canonCat(name){
  // Si ya existe "changa", escribir "Changa" reutiliza la forma existente.
  const hit = entries.find(e => e.categoria && e.categoria.toLowerCase() === name.toLowerCase());
  return hit ? hit.categoria : name;
}
function refreshCategories(){
  const seen = new Map();
  entries.forEach(e => { if(e.categoria && !seen.has(e.categoria.toLowerCase())) seen.set(e.categoria.toLowerCase(), e.categoria); });
  const cats = [...seen.values()];
  $("categorias").innerHTML = cats.map(c=>`<option value="${esc(c)}">`).join("");
}

/* ============ TABS + NAVEGACIÓN ============ */
document.querySelectorAll(".tab").forEach(tab=>{
  tab.addEventListener("click", ()=>{
    document.querySelectorAll(".tab").forEach(t=>t.classList.remove("is-active"));
    tab.classList.add("is-active");
    activePeriod = tab.dataset.period;
    render();
  });
});
$("prev-period").addEventListener("click", ()=>{ offsets[activePeriod]--; render(); });
$("next-period").addEventListener("click", ()=>{ if(offsets[activePeriod] < 0){ offsets[activePeriod]++; render(); } });

/* ============ FILTROS ============ */
$("filter-toggle").addEventListener("click", ()=> $("filter-panel").classList.toggle("hidden"));
["f-desde","f-hasta","f-origen"].forEach(id=>{
  $(id).addEventListener("input", ()=>{
    filters = { desde:$("f-desde").value, hasta:$("f-hasta").value, origen:$("f-origen").value.trim() };
    showAll = false;
    drawEntries();
  });
});
$("filter-clear").addEventListener("click", ()=>{
  $("f-desde").value = ""; $("f-hasta").value = ""; $("f-origen").value = "";
  filters = { desde:"", hasta:"", origen:"" };
  showAll = false; drawEntries();
});
function filtersActive(){ return filters.desde || filters.hasta || filters.origen; }
function filteredEntries(){
  return entries.filter(e=>{
    if(filters.desde && e.fecha < filters.desde) return false;
    if(filters.hasta && e.fecha > filters.hasta) return false;
    if(filters.origen && e.categoria.toLowerCase() !== filters.origen.toLowerCase()) return false;
    return true;
  });
}

/* ============ EXPORTAR A EXCEL ============ */
$("export-btn").addEventListener("click", ()=>{
  const list = (filtersActive() ? filteredEntries() : entries)
    .slice().sort((a,b)=> a.fecha < b.fecha ? -1 : 1);
  if(!list.length){ toast("No hay movimientos para exportar", "error"); return; }
  const rows = list.map(e=>({ Fecha:e.fecha, Origen:e.categoria, Monto:e.monto, Nota:e.nota||"" }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [{wch:12},{wch:18},{wch:14},{wch:30}];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Ingresos");
  XLSX.writeFile(wb, `finanziol-${todayStr()}.xlsx`);
  toast("Excel descargado ✓", "success");
});

/* ============ RANGOS DE PERÍODO ============ */
function getRange(period, offset){
  const now = new Date(); now.setHours(0,0,0,0);
  let start, end, label;
  if(period === "semana"){
    start = mondayOf(now); start.setDate(start.getDate() + offset*7);
    end = new Date(start); end.setDate(end.getDate()+7);
    if(offset === 0) label = "Esta semana";
    else { const e2=new Date(end); e2.setDate(e2.getDate()-1);
      label = `${start.getDate()} ${MES_NOMBRES[start.getMonth()]} – ${e2.getDate()} ${MES_NOMBRES[e2.getMonth()]}`; }
  } else if(period === "mes"){
    start = new Date(now.getFullYear(), now.getMonth()+offset, 1);
    end = new Date(now.getFullYear(), now.getMonth()+offset+1, 1);
    label = offset===0 ? "Este mes" : cap(start.toLocaleDateString("es-AR",{month:"long",year:"numeric"}));
  } else {
    start = new Date(now.getFullYear()+offset, 0, 1);
    end = new Date(now.getFullYear()+offset+1, 0, 1);
    label = offset===0 ? "Este año" : String(start.getFullYear());
  }
  return { start, end, label };
}
const inRange = (e, r) => { const d = parseDate(e.fecha); return d >= r.start && d < r.end; };

/* ============ RENDER ============ */
function render(){
  const offset = offsets[activePeriod];
  const range = getRange(activePeriod, offset);
  const prevRange = getRange(activePeriod, offset - 1);
  const inPeriod = entries.filter(e=> inRange(e, range));
  const prevTotal = sumMontos(entries.filter(e=> inRange(e, prevRange)));

  /* buckets para el gráfico */
  let buckets, chartTitle;
  if(activePeriod === "semana"){
    const dias = ["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"];
    buckets = dias.map((label,i)=>{
      const day = new Date(range.start); day.setDate(range.start.getDate()+i);
      return { label, total: sumMontos(inPeriod.filter(e=> sameDay(parseDate(e.fecha), day))) };
    });
    chartTitle = "Por día (lun-dom)";
  } else if(activePeriod === "mes"){
    const y = range.start.getFullYear(), m = range.start.getMonth();
    const daysInMonth = new Date(y, m+1, 0).getDate();
    const weeks = new Map();
    for(let dd=1; dd<=daysInMonth; dd++){
      const key = mondayOf(new Date(y,m,dd)).getTime();
      if(!weeks.has(key)) weeks.set(key, { from:dd, to:dd, total:0 });
      const wk = weeks.get(key); wk.from = Math.min(wk.from,dd); wk.to = Math.max(wk.to,dd);
    }
    inPeriod.forEach(e=>{ const wk = weeks.get(mondayOf(parseDate(e.fecha)).getTime()); if(wk) wk.total += e.monto; });
    buckets = [...weeks.entries()].sort((a,b)=>a[0]-b[0]).map(([,wk])=>({
      label: wk.from===wk.to ? `${wk.from}` : `${wk.from}-${wk.to}`, total: wk.total
    }));
    chartTitle = "Por semana (lun-dom)";
  } else {
    buckets = MES_NOMBRES.map((label,i)=>({
      label, total: sumMontos(inPeriod.filter(e=> parseDate(e.fecha).getMonth()===i))
    }));
    chartTitle = "Por mes";
  }

  const total = sumMontos(inPeriod);
  const count = inPeriod.length;
  const avg = count ? total/count : 0;

  /* cabecera */
  $("period-label").textContent = range.label;
  $("nav-label").textContent = range.label;
  $("total-display").textContent = fmt(total);
  $("total-meta").textContent = count ? `${count} ingreso${count>1?"s":""} · prom. ${fmt(avg)}` : "Sin ingresos en el período";
  $("next-period").disabled = (offset >= 0);

  /* comparación vs período anterior */
  const prevLabel = activePeriod==="semana" ? "sem. anterior" : activePeriod==="mes" ? "mes anterior" : "año anterior";
  const cmp = $("total-compare");
  if(prevTotal > 0){
    const pct = (total - prevTotal) / prevTotal * 100;
    const up = pct >= 0;
    cmp.textContent = `${up?"▲":"▼"} ${Math.abs(pct).toFixed(0)}% vs ${prevLabel}`;
    cmp.className = "compare " + (up ? "up" : "down");
  } else if(total > 0){
    cmp.textContent = `▲ nuevo vs ${prevLabel}`;
    cmp.className = "compare up";
  } else {
    cmp.className = "compare hidden";
  }

  /* proyección (solo período actual e incompleto) */
  const proj = $("projection");
  const today = new Date(); today.setHours(0,0,0,0);
  const profile = buildProfile(entries, today);
  const pr = offset === 0 ? projectPeriod(entries, range, today, profile) : null;
  const palabra = activePeriod==="semana" ? "fin de semana" : activePeriod==="mes" ? "fin de mes" : "fin de año";
  if(pr && pr.remainingDays > 1 && pr.mean > 0){
    proj.textContent = `Proyección ${palabra}: ${fmt(pr.mean)} (rango probable ${fmt(pr.low)} – ${fmt(pr.high)})`;
    proj.classList.remove("hidden");
  } else if(!profile && offset === 0 && total > 0){
    // Poco historial: ritmo lineal simple.
    const msDay = 86400000;
    const totalDays = Math.round((range.end - range.start) / msDay);
    const elapsed = Math.min(totalDays, Math.floor((today - range.start)/msDay) + 1);
    if(elapsed > 0 && elapsed < totalDays){
      proj.textContent = `Proyección ${palabra}: ${fmt(total / elapsed * totalDays)} (al ritmo actual)`;
      proj.classList.remove("hidden");
    } else proj.classList.add("hidden");
  } else {
    proj.classList.add("hidden");
  }

  $("chart-title").textContent = chartTitle;
  $("stat-count").textContent = count;
  $("stat-avg").textContent = fmt(avg);

  drawChart(buckets);
  drawGoal(total, pr, offset, today, range);
  drawForecast(profile, pr, today);
  drawBreakdown(inPeriod, total);
  drawEntries();
}

/* ============ METAS ============ */
const META_NOMBRE = { semana:"semanal", mes:"mensual", anio:"anual" };

function drawGoal(total, pr, offset, today, range){
  const goal = goals[activePeriod];
  $("goal-title").textContent = "Meta " + META_NOMBRE[activePeriod];
  $("goal-edit").textContent = (goals.semana || goals.mes || goals.anio) ? "Editar metas" : "Fijar metas";
  if(!goal){
    $("goal-empty").classList.remove("hidden");
    $("goal-body").classList.add("hidden");
    return;
  }
  $("goal-empty").classList.add("hidden");
  $("goal-body").classList.remove("hidden");

  const pct = total / goal * 100;
  const reached = total >= goal;
  $("goal-progress-text").textContent = `${fmt(total)} de ${fmt(goal)}`;
  $("goal-pct").textContent = Math.floor(pct) + "%";
  $("goal-fill").style.width = Math.min(100, pct) + "%";
  $("goal-fill").parentElement.classList.toggle("reached", reached);

  const faltan = goal - total;
  let html;
  if(reached){
    html = total > goal ? `🎉 <b>¡Meta alcanzada!</b> La superaste por ${fmt(total - goal)}.` : `🎉 <b>¡Meta alcanzada!</b>`;
  } else if(offset < 0){
    html = `No se llegó: faltaron <b>${fmt(faltan)}</b>.`;
  } else {
    const diasRest = Math.max(1, Math.round((range.end - today) / 86400000));  // contando hoy
    html = `Faltan <b>${fmt(faltan)}</b> · unos <b>${fmt(faltan / diasRest)}</b> por día (${diasRest} día${diasRest>1?"s":""}).`;
    const p = probReach(pr, goal);
    if(p !== null){
      const txt = p >= 0.99 ? ">99%" : p < 0.01 ? "<1%" : Math.round(p * 100) + "%";
      html += `<br>Probabilidad estimada de llegar: <b>${txt}</b>`;
    }
  }
  $("goal-detail").innerHTML = html;   // solo números formateados y texto fijo: no entra texto del usuario
}

const goalInputs = { semana:"goal-semana", mes:"goal-mes", anio:"goal-anio" };
Object.values(goalInputs).forEach(id => attachMiles($(id)));
$("goal-edit").addEventListener("click", ()=>{
  for(const [k,id] of Object.entries(goalInputs)) $(id).value = goals[k] ? numToInput(goals[k]) : "";
  $("goal-modal").classList.remove("hidden");
});
const closeGoals = ()=> $("goal-modal").classList.add("hidden");
$("goal-cancel").addEventListener("click", closeGoals);
$("goal-modal").addEventListener("click",(e)=>{ if(e.target.id==="goal-modal") closeGoals(); });
$("goal-save").addEventListener("click", async ()=>{
  const data = {};
  for(const [k,id] of Object.entries(goalInputs)){
    const raw = $(id).value.trim();
    if(!raw) continue;
    const n = parseMonto(raw);
    if(!(n > 0) || n >= 1e9){ toast("Revisá el monto de la meta " + META_NOMBRE[k], "error"); return; }
    data[k] = n;
  }
  const ref = doc(db, "usuarios", uid, "ajustes", "metas");
  try{
    if(Object.keys(data).length) await setDoc(ref, data); else await deleteDoc(ref);
    closeGoals(); toast("Metas guardadas ✓", "success");
  }catch(err){ toast("No se pudieron guardar las metas", "error"); }
});

/* ============ PREDICCIÓN ============ */
function drawForecast(profile, pr, today){
  const list = $("forecast-list");
  const rows = [];
  const row = (k, v, sub) => `<li><span class="k">${k}</span><span class="v">${v}${sub ? `<small>${sub}</small>` : ""}</span></li>`;

  if(pr && pr.remainingDays > 0){
    const cierre = activePeriod==="semana" ? "Cierre de la semana" : activePeriod==="mes" ? "Cierre del mes" : "Cierre del año";
    rows.push(row(cierre, fmt(pr.mean), `rango probable ${fmt(pr.low)} – ${fmt(pr.high)}`));
  }
  const best = bestWeekday(profile);
  if(best) rows.push(row("Tu mejor día", best.dia, `promedio ${fmt(best.mean)}`));
  const racha = streak(entries, today);
  if(racha > 0) rows.push(row("Racha actual", `${racha} día${racha>1?"s":""} seguido${racha>1?"s":""}`));

  list.innerHTML = rows.join("");
  $("forecast-empty").classList.toggle("hidden", !!profile);

  const lunes = addDays(mondayOf(today), 7);
  const sig = forecastRange(profile, lunes, 7);
  const sig4 = forecastRange(profile, lunes, 28);
  $("forecast-weeks-wrap").classList.toggle("hidden", !sig);
  $("forecast-weeks").innerHTML = sig
    ? row("Próxima semana", fmt(sig.mean), `${fmt(sig.low)} – ${fmt(sig.high)}`) +
      row("Próximas 4 semanas", fmt(sig4.mean), `${fmt(sig4.low)} – ${fmt(sig4.high)}`)
    : "";
}

function drawChart(buckets){
  const ctx = $("chart").getContext("2d");
  if(chart) chart.destroy();
  chart = new Chart(ctx, {
    type:"bar",
    data:{ labels: buckets.map(b=>b.label),
      datasets:[{ data: buckets.map(b=>b.total), backgroundColor:"#C5A253", hoverBackgroundColor:"#A9863A", borderRadius:6, maxBarThickness:46 }] },
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{ legend:{display:false},
        tooltip:{ callbacks:{ label:(c)=> fmtFull(c.parsed.y) }, backgroundColor:"#16140F", padding:10, cornerRadius:8 } },
      scales:{
        x:{ grid:{display:false}, ticks:{ color:"#857B68", font:{family:"Plus Jakarta Sans",size:11} } },
        y:{ beginAtZero:true, grid:{color:"#E6DCC9"}, ticks:{ color:"#857B68", font:{size:11},
            callback:(v)=> v>=1000 ? "$"+(v/1000)+"k" : "$"+v } }
      }
    }
  });
}

function drawBreakdown(list, total){
  const map = {};
  const names = {};
  list.forEach(e=>{
    const k = (e.categoria||"Otros").toLowerCase();
    names[k] = names[k] || e.categoria || "Otros";
    map[k] = (map[k]||0) + Math.round(e.monto*100);
  });
  const rows = Object.entries(map).map(([k,c])=>[names[k], c/100]).sort((a,b)=>b[1]-a[1]);
  const ul = $("cat-breakdown");
  if(!rows.length){ ul.innerHTML=""; $("cat-empty").classList.remove("hidden"); return; }
  $("cat-empty").classList.add("hidden");
  ul.innerHTML = rows.map(([name,amount])=>{
    const pct = total ? (amount/total*100) : 0;
    return `<li class="bd-item">
      <div class="bd-top"><span class="bd-name">${esc(name)}</span><span class="bd-amount">${fmt(amount)}</span></div>
      <div class="bd-bar"><div class="bd-fill" style="width:${pct}%"></div></div>
    </li>`;
  }).join("");
}

function drawEntries(){
  const ul = $("entry-list");
  const full = filteredEntries();           // ya viene ordenado desc por fecha
  const toggle = $("toggle-all");

  /* resumen de filtros */
  const fs = $("filter-summary");
  if(filtersActive()){
    const suma = sumMontos(full);
    fs.textContent = `${full.length} resultado${full.length!==1?"s":""} · ${fmt(suma)}`;
  } else { fs.textContent = ""; }

  if(!full.length){
    ul.innerHTML = ""; toggle.classList.add("hidden");
    $("entry-empty").classList.remove("hidden");
    $("entry-empty").textContent = filtersActive() ? "Sin movimientos para ese filtro." : "Todavía no cargaste ingresos.";
    return;
  }
  $("entry-empty").classList.add("hidden");

  const visible = showAll ? full : full.slice(0, VISIBLE);
  ul.innerHTML = visible.map(e=>{
    const d = parseDate(e.fecha);
    const fechaTxt = d.toLocaleDateString("es-AR",{day:"numeric",month:"short"});
    const sub = [fechaTxt, e.nota].filter(Boolean).join(" · ");
    const ini = (e.categoria||"?").charAt(0);
    return `<li class="entry" data-id="${esc(e.id)}">
      <div class="entry-dot">${esc(ini)}</div>
      <div class="entry-main">
        <div class="entry-cat">${esc(e.categoria)}</div>
        <div class="entry-sub">${esc(sub)}</div>
      </div>
      <div class="entry-amount">${fmt(e.monto)}</div>
    </li>`;
  }).join("");
  ul.querySelectorAll(".entry").forEach(li=> li.addEventListener("click", ()=> openEdit(li.dataset.id)));

  if(full.length > VISIBLE){
    toggle.classList.remove("hidden");
    toggle.textContent = showAll ? "Ver menos" : `Ver todos (${full.length})`;
  } else {
    toggle.classList.add("hidden");
  }
}
$("toggle-all").addEventListener("click", ()=>{ showAll = !showAll; drawEntries(); });
