import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, getDocs, writeBatch, doc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let uid = null;
let existingKeys = new Set();   // movimientos que ya están en la nube
let parsed = [];      // filas válidas listas para subir

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dupKey = (r) => [r.fecha, Math.round(r.monto*100), String(r.categoria).toLowerCase(), String(r.nota||"").toLowerCase()].join("|");
const fmt = (n) => "$" + Math.round(n).toLocaleString("es-AR");

function toast(msg, type){
  const t = $("toast"); t.textContent = msg;
  t.className = "toast" + (type ? " " + type : "");
  clearTimeout(t._t); t._t = setTimeout(()=> t.classList.add("hidden"), 2600);
}

/* ---------- normalizadores ---------- */
function normFecha(v){
  if(v === null || v === undefined || v === "") return null;
  if(v instanceof Date)
    return `${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,"0")}-${String(v.getDate()).padStart(2,"0")}`;
  if(typeof v === "number" && XLSX.SSF){
    const d = XLSX.SSF.parse_date_code(v);
    if(d) return `${d.y}-${String(d.m).padStart(2,"0")}-${String(d.d).padStart(2,"0")}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if(m) return `${m[1]}-${m[2].padStart(2,"0")}-${m[3].padStart(2,"0")}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if(m) return `${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`;
  return null;
}
function normMonto(v){
  if(typeof v === "number") return v;
  if(v === null || v === undefined) return NaN;
  let s = String(v).replace(/[^\d.,-]/g, "");
  if(s.includes(".") && s.includes(",")) s = s.replace(/\./g,"").replace(",",".");
  else if(s.includes(",")) s = s.replace(",",".");
  return parseFloat(s);
}
function pick(row, names){
  for(const k of Object.keys(row)){
    if(names.includes(k.toLowerCase().trim())) return row[k];
  }
  return undefined;
}

/* ============ AUTH ============ */
onAuthStateChanged(auth, async (user) => {
  if(user){
    uid = user.uid;
    $("login-view").classList.add("hidden");
    $("app-view").classList.remove("hidden");
    checkCloud();
  } else {
    uid = null;
    $("app-view").classList.add("hidden");
    $("login-view").classList.remove("hidden");
  }
});
$("login-btn").addEventListener("click", login);
$("login-pass").addEventListener("keydown", (e)=>{ if(e.key==="Enter") login(); });
async function login(){
  const email = $("login-email").value.trim(), pass = $("login-pass").value;
  $("login-error").textContent = "";
  if(!email || !pass){ $("login-error").textContent = "Completá email y contraseña."; return; }
  try{ await signInWithEmailAndPassword(auth, email, pass); }
  catch(err){ $("login-error").textContent = "No se pudo iniciar sesión."; }
}
$("logout-btn").addEventListener("click", ()=> signOut(auth));

/* ---------- cuántos hay ya en la nube ---------- */
async function checkCloud(){
  try{
    const snap = await getDocs(collection(db, "usuarios", uid, "ingresos"));
    existingKeys = new Set(snap.docs.map(d => dupKey(d.data())));
    const st = $("cloud-status");
    st.classList.remove("hidden");
    if(snap.size === 0){
      st.textContent = "La nube está vacía: ideal para una primera importación.";
      st.style.color = "var(--verde)";
    } else {
      st.textContent = `⚠ Ya hay ${snap.size} movimiento(s) en la nube. Los que ya existan (misma fecha, monto, origen y nota) se omiten al importar.`;
      st.style.color = "var(--danger)";
    }
  }catch(e){ /* sin conexión: seguimos */ }
}

/* ============ LEER ARCHIVO ============ */
$("file-input").addEventListener("change", (ev)=>{
  const file = ev.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = (e)=>{
    try{
      const wb = XLSX.read(new Uint8Array(e.target.result), { type:"array", cellDates:true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { defval:"" });
      processRows(rows);
    }catch(err){ toast("No se pudo leer el archivo", "error"); }
  };
  reader.readAsArrayBuffer(file);
});

function processRows(rows){
  parsed = [];
  let descartadas = 0, duplicadas = 0;
  for(const row of rows){
    const fecha = normFecha(pick(row, ["fecha"]));
    const monto = normMonto(pick(row, ["monto","importe"]));
    const categoria = String(pick(row, ["origen","categoria","categoría"]) || "Otros").trim() || "Otros";
    const nota = String(pick(row, ["nota","detalle","notas"]) || "").trim();
    if(!fecha || !monto || monto <= 0){ descartadas++; continue; }
    const item = { monto, fecha, categoria: categoria.slice(0, 40), nota: nota.slice(0, 200) };
    if(existingKeys.has(dupKey(item))){ duplicadas++; continue; }
    parsed.push(item);
  }

  const card = $("preview-card");
  if(!parsed.length){
    card.classList.add("hidden");
    toast(duplicadas ? "Todas las filas ya estaban en la nube" : "No se encontraron filas válidas (revisá columnas Fecha y Monto)", "error");
    return;
  }
  const suma = parsed.reduce((s,r)=>s+r.monto,0);
  $("preview-summary").textContent = `${parsed.length} movimientos válidos · total ${fmt(suma)}` + (descartadas ? ` · ${descartadas} descartada(s)` : "") + (duplicadas ? ` · ${duplicadas} ya existían (omitidas)` : "");
  $("preview-list").innerHTML = parsed.slice(0,5).map(r=>`
    <li class="entry">
      <div class="entry-dot">${esc((r.categoria||"?").charAt(0))}</div>
      <div class="entry-main"><div class="entry-cat">${esc(r.categoria)}</div>
        <div class="entry-sub">${esc(r.fecha)}${r.nota? " · "+esc(r.nota) : ""}</div></div>
      <div class="entry-amount">${fmt(r.monto)}</div>
    </li>`).join("") + (parsed.length>5 ? `<li class="empty">…y ${parsed.length-5} más</li>` : "");
  $("preview-warn").textContent = "Revisá que los montos y fechas estén bien antes de subir.";
  card.classList.remove("hidden");
}

/* ============ SUBIR A FIRESTORE ============ */
$("import-btn").addEventListener("click", async ()=>{
  if(!parsed.length) return;
  if(!confirm(`¿Subir ${parsed.length} movimientos a la nube?`)) return;
  $("import-btn").disabled = true;
  $("progress-card").classList.remove("hidden");

  const col = collection(db, "usuarios", uid, "ingresos");
  let done = 0;
  const CHUNK = 400;  // límite seguro por lote (máx 500)
  try{
    for(let i=0; i<parsed.length; i+=CHUNK){
      const batch = writeBatch(db);
      const slice = parsed.slice(i, i+CHUNK);
      slice.forEach(r=>{
        batch.set(doc(col), { ...r, createdAt: serverTimestamp() });
      });
      await batch.commit();
      done += slice.length;
      const pct = Math.round(done/parsed.length*100);
      $("progress-fill").style.width = pct + "%";
      $("progress-text").textContent = `${done} de ${parsed.length} subidos (${pct}%)`;
    }
    $("progress-text").textContent = `✓ Listo: ${done} movimientos subidos a la nube.`;
    toast("Importación completa ✓", "success");
    $("import-btn").textContent = "Importado ✓";
  }catch(err){
    toast("Error al subir: " + (err.code || ""), "error");
    $("import-btn").disabled = false;
  }
});
