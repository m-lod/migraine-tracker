// @ts-check
/* ---------- constants ---------- */
var ENTRIES_KEY = "migrana_v1";
var PREVENTIVE_KEY = "migrana_prev_v1";
var THEME_KEY = "migrana_theme";
var DEFAULT_SYMPTOMS = ["mareo","aura","cuello","náusea","pinchazos ojo","bruma mental","cansancio","entumecimiento"];
var DEFAULT_CONTEXT = ["nublado","lluvia","tormenta","soleado","viento","dormir poco","dormir mucho","estrés","viaje","carga física","regla","PMS","spotting","anillo fuera","mosquitos"];
var SEVERITY_LABEL = {leve:"cefalea leve", moderada:"moderada", migrana:"migraña"};
var SEVERITY_COLOR = {leve:"var(--leve)", moderada:"var(--mod)", migrana:"var(--mig)"};
var RESPONSE_LABEL = {remite:"Remite", cede:"Cede, no remite", persiste:"Persiste"};
var WEEKDAYS = ["L","M","X","J","V","S","D"];
var TRIPTAN_MONTH_LIMIT = 6;
var TRIPTAN_DAY_LIMIT = 2;
var MONTHS_SHOWN = 6;

/* ---------- state ---------- */
function loadList(key, fallback){
  try { var raw = localStorage.getItem(key); if(raw) return JSON.parse(raw); } catch(e){}
  return fallback.slice();
}

entries = [];
try { var rawEntries = localStorage.getItem(ENTRIES_KEY); if(rawEntries) entries = JSON.parse(rawEntries); } catch(e){}

preventive = [];
try { var rawPrev = localStorage.getItem(PREVENTIVE_KEY); if(rawPrev) preventive = JSON.parse(rawPrev); } catch(e){}

/* Editable tag vocabularies, each persisted separately and exported by name. */
var TAGS = {
  sym:{key:"migrana_sym_v1", fallback:DEFAULT_SYMPTOMS, exportKey:"sintomas", placeholder:"Nuevo síntoma"},
  ctx:{key:"migrana_ctx_v1", fallback:DEFAULT_CONTEXT, exportKey:"contexto", placeholder:"Nuevo contexto"}
};
for(var tagKey in TAGS) TAGS[tagKey].list = loadList(TAGS[tagKey].key, TAGS[tagKey].fallback);

var preventiveEditIndex = null;
var chipAction = null;
var offsetWeeks = 0;
var viewedDay = null;
var now = new Date();
/* Grid geometry is pinned to `anchorMonth`; `view` is derived from whichever
   month dominates the visible window, so sliding can change it. */
var anchorMonth = ymStr(now.getFullYear(), now.getMonth() + 1);
var view = {y:now.getFullYear(), mo:now.getMonth()+1};
var draft = { index: null, sev: null, sym: [], ctx: [], meds: [], resp: null };
var tab = "diario";
var ALL_TIME = {from:"0000-01-01", to:"9999-12-31"};

/* ---------- helpers ---------- */
function $(id){ return document.getElementById(id); }

function saveEntries(){ localStorage.setItem(ENTRIES_KEY, JSON.stringify(entries)); }
function savePreventive(){
  preventive.sort(function(a, b){ return a.d.localeCompare(b.d); });
  localStorage.setItem(PREVENTIVE_KEY, JSON.stringify(preventive));
}
function saveTags(group){ localStorage.setItem(TAGS[group].key, JSON.stringify(TAGS[group].list)); }

function escapeHtml(s){
  return (s||"").replace(/[&<>"']/g, function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
  });
}

/* Two-tap confirmation: the first tap relabels the button, the second commits.
   Reverts itself after four seconds. */
function disarm(button){
  if(button.dataset.label){ clearTimeout(button.armTimer); button.textContent = button.dataset.label; delete button.dataset.label; }
}

function confirmTwice(button, prompt, action){
  if(button.dataset.label){ disarm(button); action(); return; }
  button.dataset.label = button.textContent;
  button.textContent = prompt;
  button.armTimer = setTimeout(function(){ disarm(button); }, 4000);
}

function currentRange(){ return monthRange(view.y, view.mo); }

/* ---------- preventive card ---------- */
function preventiveLines(){
  return $("pm2").value.split("\n").map(function(x){ return x.trim(); }).filter(Boolean);
}

/* Every preventive med ever recorded, keyed by base name, for the quick chips. */
function pastPreventiveMeds(){
  var out = {};
  preventive.forEach(function(c){ c.meds.forEach(function(line){ out[medKey(line)] = line; }); });
  return out;
}

function renderPreventiveChips(){
  var known = pastPreventiveMeds(), active = preventiveLines().map(medKey);
  $("pchips").innerHTML = Object.keys(known).sort().map(function(k){
    var selected = active.indexOf(k) >= 0;
    return "<button type='button' class='chip" + (selected?" on":"") + "' aria-pressed='" + selected + "' data-k='" + escapeHtml(k) + "'>" + escapeHtml(medBaseName(known[k])) + "</button>";
  }).join("");
}

function renderPreventiveCard(){
  var current = preventiveAt(todayStr());
  var html = "<h2>Medicación preventiva</h2>";
  if(current){
    html += "<div style='font-size:14px'>" + escapeHtml(preventiveText(current)) + "</div><div class='sub'>desde " + fmtDate(current.d) + "</div>";
  } else {
    html += "<div class='sub'>" + (preventive.length ? "Sin preventiva registrada a día de hoy." : "Aún no has registrado ninguna.") + "</div>";
  }
  html += "<button class='btn' id='pnew' style='margin-top:10px'>" + (preventive.length ? "Registrar cambio" : "Añadir") + "</button>";
  if(preventive.length){
    html += "<details style='margin-top:10px'><summary class='sub' style='cursor:pointer'>Historial (" + preventive.length + ")</summary>";
    for(var i=preventive.length-1; i>=0; i--){
      html += "<div class='cmp prow' data-i='" + i + "' style='cursor:pointer;gap:10px'><span style='white-space:nowrap'>" + fmtDate(preventive[i].d) + "</span><span style='text-align:right'>" + escapeHtml(preventiveText(preventive[i])) + " ✎</span></div>";
    }
    html += "</details>";
  }
  $("prevcard").innerHTML = html;
  $("pnew").onclick = function(){ openPreventive(null); };
  var rows = $("prevcard").querySelectorAll(".prow");
  for(var k=0; k<rows.length; k++){
    (function(el){ el.onclick = function(){ openPreventive(+el.getAttribute("data-i")); }; })(rows[k]);
  }
}

function openPreventive(index){
  preventiveEditIndex = index;
  disarm($("pdel"));
  disarm($("psave"));
  var change = index != null ? preventive[index] : preventiveAt(todayStr());
  $("pd").value = index != null ? change.d : todayStr();
  $("pm2").value = change ? change.meds.join("\n") : "";
  $("pdel").style.display = index != null ? "block" : "none";
  renderPreventiveChips();
  $("pov").classList.add("on");
  $("pov").querySelector(".mbody").scrollTop = 0;
}

function closePreventive(){ $("pov").classList.remove("on"); }

/* ---------- calendar ---------- */
function cellHtml(day, today, focusKey){
  var classes = "mc" + (day.slice(0,7) !== focusKey ? " dim" : "") + (day === today ? " today" : "");
  var severity = severityOf(day);
  var dayNum = +day.slice(8);
  /* The 1st of a month carries its abbreviation so boundaries stay readable. */
  var label = "<b" + (dayNum === 1 ? " class='m1'" : "") + ">" + dayNum + (dayNum === 1 ? " " + MONTH_SHORT[+day.slice(5,7)-1] : "") + "</b>";
  if(!severity) return "<button class='" + classes + "' data-d='" + day + "'>" + label + "</button>";
  var pips = doses(day).map(function(x){ return "<i class='pip" + (x.tri ? " t" : "") + "'></i>"; }).join("");
  return "<button class='" + classes + " has' data-d='" + day + "' style='background:" + SEVERITY_COLOR[severity] + "'>" +
         label + (pips ? "<span class='pips'>" + pips + "</span>" : "") + "</button>";
}

function renderCalendar(){
  var today = todayStr();
  var anchorY = +anchorMonth.slice(0, 4), anchorM = +anchorMonth.slice(5, 7);
  var weeks = weeksInMonth(anchorY, anchorM);
  var start = gridStart(anchorY, anchorM, offsetWeeks);
  var focusKey = focusMonth(start, weeks);
  view.y = +focusKey.slice(0, 4);
  view.mo = +focusKey.slice(5, 7);

  var html = "<div class='mcnav'>" +
             "<button id='wprev'>▲ semana anterior</button>" +
             "<button id='wnext'" + (offsetWeeks === 0 ? " disabled" : "") + ">▼ semana siguiente</button>" +
             "</div>";
  html += "<div class='mgrid'>";
  WEEKDAYS.forEach(function(w){ html += "<span class='mhead'>" + w + "</span>"; });
  for(var i = 0; i < weeks * 7; i++) html += cellHtml(addDays(start, i), today, focusKey);
  html += "</div>";

  html += "<div class='leg'>" +
          "<span><i style='background:var(--leve)'></i>leve</span>" +
          "<span><i style='background:var(--mod)'></i>moderada</span>" +
          "<span><i style='background:var(--mig)'></i>migraña</span>" +
          "<span><i class='r' style='background:var(--pip-ns);border:1px solid rgba(128,128,128,.5)'></i>AINE</span>" +
          "<span><i class='r' style='background:var(--pip-tri)'></i>triptán</span>" +
          "</div>";

  $("mapcard").innerHTML = html;
  $("wprev").onclick = function(){ offsetWeeks++; render(); };
  $("wnext").onclick = function(){ if(offsetWeeks > 0){ offsetWeeks--; render(); } };
}

/* ---------- day view (read only) ---------- */
function renderDayView(day){
  var forDay = entries.filter(function(e){ return e.d === day; });
  if(!forDay.length){
    $("vbody").innerHTML = "<div class='empty'>Sin registro para este día.</div>";
    $("vedit").textContent = "Añadir entrada";
    return;
  }
  var entry = forDay[0];
  var html = "<div class='vsev'><span class='dot' style='background:" + SEVERITY_COLOR[entry.sev] + "'></span>" +
             SEVERITY_LABEL[entry.sev] + (entry.t ? " · desde las " + escapeHtml(entry.t) : "") + "</div>";

  var taken = doses(day);
  if(taken.length){
    html += "<div class='vsec'><h3>Medicación</h3>";
    taken.forEach(function(x){
      html += "<div class='vdose'><span class='vh'>" + (x.h === "99:99" ? "—" : escapeHtml(x.h)) + "</span>" +
              "<span class='vp" + (x.tri ? " t" : "") + "'></span>" +
              "<span>" + escapeHtml(medLabel(x.n)) + "</span></div>";
    });
    html += "</div>";
  }

  if(entry.resp) html += "<div class='vsec'><h3>Respuesta</h3><div style='font-size:14px'>" + RESPONSE_LABEL[entry.resp] + "</div></div>";

  if((entry.sym||[]).length){
    html += "<div class='vsec'><h3>Síntomas</h3><div>" +
            entry.sym.map(function(s){ return "<span class='tag sym'>" + escapeHtml(s) + "</span>"; }).join("") + "</div></div>";
  }
  if((entry.ctx||[]).length){
    html += "<div class='vsec'><h3>Contexto</h3><div>" +
            entry.ctx.map(function(c){ return "<span class='tag ctx'>" + escapeHtml(c) + "</span>"; }).join("") + "</div></div>";
  }
  if(entry.nt) html += "<div class='vsec'><h3>Notas</h3><div class='vnt'>" + escapeHtml(entry.nt) + "</div></div>";

  var regimen = preventiveAt(day);
  if(regimen) html += "<div class='vsec'><h3>Preventiva ese día</h3><div style='font-size:13px;color:var(--text2)'>" + escapeHtml(preventiveText(regimen)) + "</div></div>";

  $("vbody").innerHTML = html;
  $("vedit").textContent = "Editar";
}

function openDayView(day){
  viewedDay = day;
  $("vtitle").textContent = fmtDateLong(day);
  renderDayView(day);
  $("vov").classList.add("on");
  $("vbody").scrollTop = 0;
}

function closeDayView(){ $("vov").classList.remove("on"); }

/* ---------- card builders ---------- */
function statCard(value, label, color){
  return "<div class='stat'><div class='n'" + (color ? " style='color:"+color+"'" : "") + ">" + value + "</div><div class='l'>" + label + "</div></div>";
}

/* Down is good here: fewer pain days, fewer doses. */
function compareRow(label, current, previous){
  var delta = current - previous;
  var cls = delta>0 ? "up" : (delta<0 ? "dn" : "fl");
  var arrow = delta>0 ? "▲" : (delta<0 ? "▼" : "–");
  return "<div class='cmp'><span>" + label + "</span><span><b>" + current + "</b> <span class='" + cls + "'>" + arrow + " " + Math.abs(delta) + "</span></span></div>";
}

function responseBar(counts){
  var total = counts.remite + counts.cede + counts.persiste;
  if(!total) return "<div style='font-size:12px;color:var(--muted)'>Sin datos de respuesta.</div>";
  function segment(value, color){ return value ? "<span style='width:" + Math.round(value/total*100) + "%;background:" + color + "'></span>" : ""; }
  return "<div class='bar' style='height:16px;display:flex'>" +
         segment(counts.remite,"var(--accent)") + segment(counts.cede,"var(--mod)") + segment(counts.persiste,"var(--danger)") +
         "</div><div style='font-size:10px;color:var(--muted);margin-top:3px'>remite " + counts.remite + " · cede " + counts.cede + " · persiste " + counts.persiste + "</div>";
}

function entryCard(entry){
  var meds = (entry.meds||[]).map(function(m){
    return "<span class='tag " + (isTriptan(m.n)?"tri":"ns") + "'>" + escapeHtml(medLabel(m.n)) + (m.c>1 ? " ×"+m.c : "") + (m.h ? " · "+escapeHtml(m.h) : "") + "</span>";
  }).join("");
  var context = (entry.ctx||[]).map(function(c){ return "<span class='tag ctx'>" + escapeHtml(c) + "</span>"; }).join("");
  var symptoms = (entry.sym||[]).map(function(s){ return "<span class='tag sym'>" + escapeHtml(s) + "</span>"; }).join("");
  return "<div class='entry' data-d='" + entry.d + "'>" +
           "<div class='eh'><span class='dot' style='background:" + SEVERITY_COLOR[entry.sev] + "'></span>" +
           "<span class='ed'>" + fmtDate(entry.d) + (entry.t ? " · "+entry.t : "") + "</span>" +
           "<span class='em'>" + SEVERITY_LABEL[entry.sev] + "</span></div>" +
           ((meds||context||symptoms) ? "<div class='tags'>" + meds + context + symptoms + "</div>" : "") +
           (entry.nt ? "<div class='nt'>" + escapeHtml(entry.nt) + "</div>" : "") +
         "</div>";
}

/* Stacked per-month bars. Triptans scale against the monthly limit, pain days
   against the length of the month, and NSAIDs against the busiest month shown —
   NSAIDs have no threshold, so that bar is a relative comparison, not progress
   toward a limit. */
function renderSafetyCard(){
  var byMonth = medByMonth();
  var months = Object.keys(byMonth).sort().slice(-MONTHS_SHOWN).reverse();
  var peakNsaid = nsaidPeak(byMonth, months);

  var html = "<h2>Medicación · triptán máx. " + TRIPTAN_MONTH_LIMIT + "/mes</h2>";

  months.forEach(function(key){
    var month = byMonth[key];
    var year = +key.slice(0, 4), monthNo = +key.slice(5);
    var painDays = Object.keys(month.days).length;
    var monthDays = daysInMonth(year, monthNo);
    var triPct = Math.min(100, Math.round(month.tri / TRIPTAN_MONTH_LIMIT * 100));
    var triColor = month.tri > TRIPTAN_MONTH_LIMIT ? "var(--danger)" : (month.tri >= 5 ? "var(--warn)" : "var(--accent)");

    html += "<div class='mrow'><h3 data-m='" + key + "'>" + monthLabel(year, monthNo) + "</h3>" +
      medLine("Triptanes", triPct, triColor, month.tri + "/" + TRIPTAN_MONTH_LIMIT, triColor) +
      medLine("AINE", Math.round(month.ns / peakNsaid * 100), "var(--ns-fg)", String(month.ns), "var(--ns-fg)") +
      medLine("Días dolor", Math.round(painDays / monthDays * 100), "var(--mig)", painDays + "/" + monthDays, "var(--mig)") +
      "</div>";
  });

  var flagged = triptanOverLimit();
  if(flagged.length){
    html += "<div class='note d'>⚠ Más de " + TRIPTAN_DAY_LIMIT + " triptanes en 24 h: " + flagged.map(fmtDate).join(", ") + ".</div>";
  }
  var allTime = escalation(ALL_TIME);
  if(allTime.triptanDays){
    html += "<div class='note o'>En " + allTime.escalated + " de " + allTime.triptanDays + " días con triptán tomaste antes un AINE.</div>";
  }

  $("safety").innerHTML = html;

  /* Tapping a month jumps the diary to it. */
  var headings = $("safety").querySelectorAll("h3[data-m]");
  for(var i=0; i<headings.length; i++){
    (function(el){
      el.onclick = function(){
        var key = el.getAttribute("data-m");
        view.y = +key.slice(0, 4);
        view.mo = +key.slice(5);
        anchorMonth = key;
        offsetWeeks = 0;
        setTab("diario");
      };
    })(headings[i]);
  }
}

/** @param {string} label @param {number} pct @param {string} barColor @param {string} value @param {string} valueColor */
function medLine(label, pct, barColor, value, valueColor){
  return "<div class='mline'><span class='k'>" + label + "</span>" +
         "<span class='t'><span style='width:" + pct + "%;background:" + barColor + "'></span></span>" +
         "<span class='v' style='color:" + valueColor + "'>" + value + "</span></div>";
}

/* ---------- main render ---------- */
function setTab(name){
  tab = name;
  var buttons = $("seg").querySelectorAll("button");
  for(var i=0; i<buttons.length; i++){
    buttons[i].className = buttons[i].getAttribute("data-t") === name ? "on" : "";
  }
  render();
  window.scrollTo(0, 0);
}

function render(){
  $("diarioview").style.display = tab === "diario" ? "block" : "none";
  $("medview").style.display = tab === "medicacion" ? "block" : "none";
  $("mnav").style.display = tab === "diario" ? "flex" : "none";

  if(tab === "medicacion"){
    $("sub").textContent = "todo el historial";
    renderSafetyCard();
    renderStreaks();
    renderPreventiveCard();
    return;
  }

  /* The calendar runs first: it resolves `view` from the visible window, and
     every card below reads `view` through currentRange(). */
  renderCalendar();

  var range = currentRange();
  var current = metrics(range);
  $("sub").textContent = range.label;
  $("mlbl").textContent = monthLabel(view.y, view.mo);
  $("today").disabled = (ymStr(view.y, view.mo) === todayStr().slice(0, 7) && offsetWeeks === 0);

  $("stats").innerHTML =
    statCard(current.pain, "días con dolor") +
    statCard(current.med, "días con medic.", current.med >= 10 ? "var(--danger)" : "") +
    statCard(current.tri, "triptanes") +
    statCard(current.ns, "AINE");

  var frequency = {};
  current.rows.forEach(function(e){ (e.ctx||[]).forEach(function(c){ frequency[c] = (frequency[c]||0) + 1; }); });
  var ranked = Object.keys(frequency).map(function(k){ return [k, frequency[k]]; })
    .sort(function(a, b){ return b[1] - a[1]; }).slice(0, 6);
  var max = ranked.length ? ranked[0][1] : 1;
  var triggerRows = "";
  ranked.forEach(function(pair){
    triggerRows += "<div class='trg'><span class='l'>" + escapeHtml(String(pair[0])) + "</span>" +
                   "<div class='b'><span style='width:" + Math.round(Number(pair[1])/max*100) + "%'></span></div>" +
                   "<b style='width:18px;text-align:right'>" + pair[1] + "</b></div>";
  });
  $("triggers").innerHTML = "<h2>Desencadenantes</h2>" + (ranked.length ? triggerRows : "<div class='empty'>Sin datos.</div>");

  var prevY = view.mo === 1 ? view.y - 1 : view.y;
  var prevM = view.mo === 1 ? 12 : view.mo - 1;
  var previous = metrics(monthRange(prevY, prevM));
  $("compare").innerHTML = "<h2>Comparado con " + monthLabel(prevY, prevM) + "</h2>" +
    compareRow("Días con dolor", current.pain, previous.pain) +
    compareRow("Días con medic.", current.med, previous.med) +
    compareRow("Migrañas", current.mig, previous.mig) +
    compareRow("Triptanes", current.tri, previous.tri) +
    compareRow("AINE", current.ns, previous.ns);

  var responses = {remite:0, cede:0, persiste:0};
  current.rows.forEach(function(e){ if(e.resp) responses[e.resp]++; });
  $("response").innerHTML = "<h2>Respuesta a la medicación</h2>" + responseBar(responses);

  var sorted = current.rows.slice().sort(function(a, b){ return b.d.localeCompare(a.d); });
  var listHtml;
  if(entries.length === 0){
    listHtml = "<div class='empty'>Aún no hay datos.<br><br><button class='btn p' id='oimp'>Importar mis datos (JSON)</button></div>";
  } else {
    listHtml = sorted.length ? sorted.map(entryCard).join("") : "<div class='empty'>No hay entradas en este periodo.</div>";
  }
  $("list").innerHTML = listHtml;

  var cards = $("list").querySelectorAll(".entry");
  for(var i=0; i<cards.length; i++){
    (function(el){ el.onclick = function(){ openDayView(el.getAttribute("data-d")); }; })(cards[i]);
  }
  var importButton = $("oimp");
  if(importButton) importButton.onclick = function(){ $("file").click(); };
}

/* Streaks are all-time: the longest run can span months, so scoping them to the
   selected month would understate them. */
function renderStreaks(){
  var runs = streaks(ALL_TIME);
  $("streaks").innerHTML = "<h2>Rachas</h2>" +
    "<div class='cmp'><span>Sin dolor (ahora)</span><b>" + runs.currentFree + "</b></div>" +
    "<div class='cmp'><span>Mayor racha sin dolor</span><b>" + runs.longestFree + "</b></div>" +
    "<div class='cmp'><span>Mayor racha con dolor</span><b>" + runs.longestPain + "</b></div>" +
    "<div class='cmp'><span>Último día con dolor</span><b>" + (runs.last ? fmtDate(runs.last) : "—") + "</b></div>";
}

/* ---------- editable tag chips ----------
   Each chip cycles: first tap selects, second reveals rename/remove, third
   deselects. `chipAction` holds which chip is currently expanded. */


function setTagSelected(group, value, selected){
  var i = draft[group].indexOf(value);
  if(selected && i < 0) draft[group].push(value);
  if(!selected && i >= 0) draft[group].splice(i, 1);
}

function tagInputHtml(group, value){
  return "<span class='chip edit'><input type='text' maxlength='30' autocomplete='off' enterkeyhint='done' aria-label='Nombre' placeholder='" + TAGS[group].placeholder + "' value='" + escapeHtml(value) + "'>" +
         "<button type='button' data-a='ok' aria-label='Guardar nombre'>✓</button>" +
         "<button type='button' data-a='no' aria-label='Cancelar'>✕</button></span>";
}

function renderTagGroup(group){
  var list = TAGS[group].list, selected = draft[group];
  var active = chipAction && chipAction.group === group ? chipAction : null;
  /* Values stored on an entry but since removed from the vocabulary still show,
     so editing an old entry never silently drops a tag. */
  var html = list.concat(selected.filter(function(c){ return list.indexOf(c) < 0; })).map(function(value){
    var on = selected.indexOf(value) >= 0 ? " on" : "";
    var isActive = active && active.value === value && list.indexOf(value) >= 0;
    if(isActive && active.mode === "edit") return tagInputHtml(group, value);
    if(isActive && active.mode === "del"){
      return "<span class='chip act' data-v='" + escapeHtml(value) + "'>¿Quitar " + escapeHtml(value) + "?" +
             "<button type='button' data-a='yes' aria-label='Sí, quitar' style='color:var(--danger)'>✓</button>" +
             "<button type='button' data-a='no' aria-label='No'>✕</button></span>";
    }
    return "<span class='chip" + on + (isActive ? " act" : "") + "' data-v='" + escapeHtml(value) + "'>" + escapeHtml(value) +
           (isActive ? "<button type='button' data-a='edit' aria-label='Renombrar'>✎</button><button type='button' data-a='del' aria-label='Quitar'>✕</button>" : "") +
           "</span>";
  }).join("");
  html += active && active.mode === "add" ? tagInputHtml(group, "") : "<span class='chip add' data-a='add' aria-label='Añadir'>＋</span>";
  $(group).innerHTML = html;
  var input = $(group).querySelector("input");
  if(input){
    input.focus();
    input.onkeydown = function(e){ if(e.key === "Enter"){ e.preventDefault(); commitTagEdit(group); } };
  }
}

function renderTagGroups(){ renderTagGroup("sym"); renderTagGroup("ctx"); }

function commitTagEdit(group){
  var input = $(group).querySelector("input");
  var value = input.value.trim().replace(/\s+/g, " ");
  var from = chipAction.mode === "edit" ? chipAction.value : null;
  if(!value || value === from){ chipAction = null; renderTagGroup(group); return; }
  /* Case-insensitive match against the rest of the vocabulary decides whether
     this is a rename or a merge into an existing tag. */
  var existing = TAGS[group].list.filter(function(c){ return c !== from && c.toLowerCase() === value.toLowerCase(); })[0];
  if(from === null){
    if(!existing){ TAGS[group].list.push(value); saveTags(group); existing = value; }
    setTagSelected(group, existing, true);
    chipAction = null;
    renderTagGroup(group);
    return;
  }
  var apply = function(){
    var to = existing || value;
    TAGS[group].list = replaceTag(TAGS[group].list, from, to);
    draft[group] = replaceTag(draft[group], from, to);
    entries.forEach(function(e){ if(e[group]) e[group] = replaceTag(e[group], from, to); });
    saveTags(group);
    saveEntries();
    chipAction = null;
    renderTagGroup(group);
    render();
  };
  var okButton = $(group).querySelector("[data-a=ok]");
  if(existing) confirmTwice(okButton, "¿Unir?", apply); else apply();
}

function handleTagClick(group, event){
  var actionEl = event.target.closest("[data-a]");
  var chipEl = event.target.closest(".chip[data-v]");
  var action = actionEl && actionEl.getAttribute("data-a");
  if(action === "ok"){ commitTagEdit(group); return; }
  if(action === "no"){
    chipAction = null;
  } else if(action === "add"){
    chipAction = {group:group, mode:"add"};
  } else if(action === "edit" || action === "del"){
    chipAction.mode = action;
  } else if(action === "yes"){
    /* Removing a tag from the vocabulary keeps it on the entry being edited. */
    if(!(draft.index != null && (entries[draft.index][group]||[]).indexOf(chipAction.value) >= 0)) setTagSelected(group, chipAction.value, false);
    TAGS[group].list = TAGS[group].list.filter(function(x){ return x !== chipAction.value; });
    saveTags(group);
    chipAction = null;
  } else if(chipEl){
    var value = chipEl.getAttribute("data-v");
    var isActive = chipAction && chipAction.group === group && chipAction.value === value;
    if(isActive && chipAction.mode !== "menu") chipAction = null;
    else if(draft[group].indexOf(value) < 0){ setTagSelected(group, value, true); chipAction = null; }
    else if(!isActive && TAGS[group].list.indexOf(value) >= 0) chipAction = {group:group, value:value, mode:"menu"};
    else { setTagSelected(group, value, false); chipAction = null; }
  } else {
    return;
  }
  renderTagGroups();
}

/* Tapping away collapses an expanded chip, unless there is unsaved text in it. */
document.addEventListener("click", function(e){
  if(!chipAction || e.target.closest("#sym .chip,#ctx .chip")) return;
  var input = $(chipAction.group).querySelector("input");
  if(input){ var value = input.value.trim(); if(value && value !== (chipAction.value||"")) return; }
  chipAction = null;
  renderTagGroups();
}, true);

/* ---------- entry form ---------- */
function setChipSelection(containerId, value){
  var chips = $(containerId).querySelectorAll(".chip");
  for(var i=0; i<chips.length; i++){
    chips[i].className = "chip" + (containerId === "sev" ? " sc" : "") + (chips[i].getAttribute("data-v") === value ? " on" : "");
  }
}

function renderDraftDoses(){
  $("ml").innerHTML = draft.meds.map(function(m, i){
    var label = escapeHtml(medLabel(m.n));
    return "<div class='dose'><span>" + label + (m.c>1 ? " ×"+m.c : "") + "</span>" +
           "<input type='time' value='" + escapeHtml(m.h||"") + "' data-k='" + i + "' aria-label='Hora de la toma de " + label + "'>" +
           "<button type='button' data-x='" + i + "' aria-label='Quitar toma de " + label + "'>✕</button></div>";
  }).join("");
}

function openForm(index, presetDate){
  chipAction = null;
  disarm($("del"));
  var entry = index != null ? entries[index] : null;
  draft = {
    index: index,
    sev: entry ? entry.sev : null,
    sym: entry ? (entry.sym||[]).slice() : [],
    ctx: entry ? (entry.ctx||[]).slice() : [],
    meds: entry ? JSON.parse(JSON.stringify(entry.meds||[])) : [],
    resp: entry ? entry.resp : null
  };
  var date = entry ? entry.d : (presetDate || todayStr());
  $("ftitle").textContent = entry ? "Editar entrada" : "Nueva entrada";
  $("fd").value = date;
  /* Only stamp the current time when logging today; backfilling leaves it blank. */
  $("ft").value = entry ? (entry.t||"") : (date === todayStr() ? nowTime() : "");
  $("fn").value = entry ? (entry.nt||"") : "";
  $("mwarn").style.display = "none";
  setChipSelection("sev", draft.sev);
  setChipSelection("resp", draft.resp);
  renderTagGroups();
  renderDraftDoses();
  $("del").style.display = entry ? "block" : "none";
  $("ov").classList.add("on");
  $("ov").querySelector(".mbody").scrollTop = 0;
}

function editDay(day){
  var index = -1;
  for(var i=0; i<entries.length; i++){ if(entries[i].d === day){ index = i; break; } }
  openForm(index >= 0 ? index : null, day);
}

function closeForm(){ $("ov").classList.remove("on"); }

/* ---------- events ---------- */
$("seg").onclick = function(e){
  var name = e.target.getAttribute("data-t");
  if(name) setTab(name);
};

$("mapcard").onclick = function(e){
  var cell = e.target.closest(".mc[data-d]");
  if(cell) openDayView(cell.getAttribute("data-d"));
};

/* Changing month re-pins the grid and clears any week offset. */
$("pm").onclick = function(){
  offsetWeeks = 0;
  if(view.mo === 1){ view.mo = 12; view.y--; } else view.mo--;
  anchorMonth = ymStr(view.y, view.mo);
  render();
};
$("nm").onclick = function(){
  offsetWeeks = 0;
  if(view.mo === 12){ view.mo = 1; view.y++; } else view.mo++;
  anchorMonth = ymStr(view.y, view.mo);
  render();
};

$("today").onclick = function(){
  var today = todayStr();
  offsetWeeks = 0;
  view.y = +today.slice(0, 4);
  view.mo = +today.slice(5, 7);
  anchorMonth = today.slice(0, 7);
  render();
};

$("vclose").onclick = closeDayView;
$("vedit").onclick = function(){ closeDayView(); editDay(viewedDay); };

$("pcancel").onclick = closePreventive;
$("pclose").onclick = closePreventive;
$("pm2").oninput = renderPreventiveChips;

$("pchips").onclick = function(e){
  var key = e.target.getAttribute("data-k");
  if(key == null) return;
  var lines = preventiveLines();
  var next = lines.filter(function(x){ return medKey(x) !== key; });
  if(next.length === lines.length) next.push(pastPreventiveMeds()[key]);
  $("pm2").value = next.join("\n");
  renderPreventiveChips();
};

$("psave").onclick = function(){
  var date = $("pd").value;
  if(!date){ alert("Elige la fecha."); return; }
  var meds = $("pm2").value.split("\n").map(function(x){ return x.trim(); }).filter(Boolean);
  var original = preventiveEditIndex != null ? preventive[preventiveEditIndex] : null;
  var sameDay = preventive.filter(function(c){ return c.d === date && c !== original; })[0];
  var apply = function(){
    preventive = preventive.filter(function(c){ return c !== original && c !== sameDay; });
    preventive.push({d:date, meds:meds});
    savePreventive();
    closePreventive();
    render();
  };
  if(sameDay) confirmTwice(this, "¿Sustituir?", apply); else apply();
};

$("pdel").onclick = function(){
  confirmTwice(this, "Toca otra vez para eliminar", function(){
    preventive.splice(preventiveEditIndex, 1);
    savePreventive();
    closePreventive();
    render();
  });
};

$("add").onclick = function(){ openForm(null); };
$("cancel").onclick = closeForm;
$("fclose").onclick = closeForm;

$("savebtn").onclick = function(){
  if(!draft.sev){ alert("Elige la severidad."); return; }
  var entry = {
    d: $("fd").value,
    t: $("ft").value || null,
    sev: draft.sev,
    sym: draft.sym,
    ctx: draft.ctx,
    meds: draft.meds,
    resp: draft.resp,
    nt: $("fn").value
  };
  if(draft.index != null) entries[draft.index] = entry; else entries.push(entry);
  saveEntries();
  closeForm();
  render();
};

$("del").onclick = function(){
  confirmTwice(this, "Toca otra vez para eliminar", function(){
    entries.splice(draft.index, 1);
    saveEntries();
    closeForm();
    render();
  });
};

$("sev").onclick = function(e){
  var value = e.target.getAttribute("data-v");
  if(value){ draft.sev = value; setChipSelection("sev", value); }
};

$("resp").onclick = function(e){
  var value = e.target.getAttribute("data-v");
  if(value){ draft.resp = draft.resp === value ? null : value; setChipSelection("resp", draft.resp); }
};

$("sym").onclick = function(e){ handleTagClick("sym", e); };
$("ctx").onclick = function(e){ handleTagClick("ctx", e); };

/* Adding a triptan is blocked when two already fall inside the same 24h window. */
$("mchips").onclick = function(e){
  var name = e.target.getAttribute("data-n");
  if(!name) return;
  var date = $("fd").value;
  var time = date === todayStr() ? nowTime() : "12:00";
  if(isTriptan(name) && triptansNear(date + "T" + time + ":00", entries, draft.index, draft.meds, date) >= TRIPTAN_DAY_LIMIT){
    var warning = $("mwarn");
    warning.textContent = "Ya hay " + TRIPTAN_DAY_LIMIT + " triptanes en las últimas 24 h. No se puede añadir otro.";
    warning.style.display = "block";
    clearTimeout(warning.hideTimer);
    warning.hideTimer = setTimeout(function(){ warning.style.display = "none"; }, 6000);
    return;
  }
  $("mwarn").style.display = "none";
  draft.meds.push({n:name, c:1, h: date === todayStr() ? nowTime() : undefined});
  renderDraftDoses();
};

$("ml").onchange = function(e){
  var index = e.target.getAttribute("data-k");
  if(index != null) draft.meds[+index].h = e.target.value || undefined;
};

$("ml").onclick = function(e){
  var index = e.target.getAttribute("data-x");
  if(index != null){ draft.meds.splice(+index, 1); renderDraftDoses(); }
};

$("theme").onclick = function(){
  var root = document.documentElement;
  var isDark = root.getAttribute("data-theme") === "dark";
  root.setAttribute("data-theme", isDark ? "light" : "dark");
  localStorage.setItem(THEME_KEY, isDark ? "light" : "dark");
};
if(localStorage.getItem(THEME_KEY) === "dark") document.documentElement.setAttribute("data-theme", "dark");

$("mbtn").onclick = function(e){ e.stopPropagation(); $("menu").classList.toggle("on"); };
document.addEventListener("click", function(){ $("menu").classList.remove("on"); });

/* ---------- export / import ---------- */
function download(filename, text, type){
  var blob = new Blob([text], {type:type});
  var url = URL.createObjectURL(blob);
  var link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

$("mJson").onclick = function(){
  download("migranas.json", JSON.stringify({
    entradas: entries,
    preventiva: preventive,
    sintomas: TAGS.sym.list,
    contexto: TAGS.ctx.list
  }, null, 2), "application/json");
};

/* BOM prefix so Excel reads the accents correctly. */
$("mCsv").onclick = function(){
  var header = ["fecha","hora","severidad","sintomas","contexto","medicacion","respuesta","notas","preventiva"];
  var rows = entries.slice().sort(function(a, b){ return a.d.localeCompare(b.d); }).map(function(e){
    return [
      e.d,
      e.t || "",
      SEVERITY_LABEL[e.sev],
      (e.sym||[]).join("; "),
      (e.ctx||[]).join("; "),
      (e.meds||[]).map(function(m){ return m.n + (m.c>1 ? " x"+m.c : "") + (m.h ? " ("+m.h+")" : ""); }).join("; "),
      e.resp || "",
      (e.nt||"").replace(/\n/g, " "),
      preventiveAt(e.d) ? preventiveText(preventiveAt(e.d)) : ""
    ].map(function(cell){ return '"' + String(cell).replace(/"/g, '""') + '"'; }).join(",");
  });
  download("migranas.csv", "\ufeff" + header.join(",") + "\n" + rows.join("\n"), "text/csv");
};

$("mResumen").onclick = function(){
  var range = entriesSpan(entries) || monthRange(view.y, view.mo);
  var current = metrics(range);
  var runs = streaks(range);
  var esc = escalation(range);
  var flagged = triptanOverLimit().filter(function(d){ return d >= range.from && d <= range.to; });
  var responses = {remite:0, cede:0, persiste:0};
  current.rows.forEach(function(e){ if(e.resp) responses[e.resp]++; });
  var frequency = {};
  current.rows.forEach(function(e){ (e.ctx||[]).forEach(function(c){ frequency[c] = (frequency[c]||0) + 1; }); });
  var topTriggers = Object.keys(frequency).map(function(k){ return [k, frequency[k]]; })
    .sort(function(a, b){ return b[1] - a[1]; })
    .slice(0, 4)
    .map(function(pair){ return pair[0] + " (" + pair[1] + ")"; })
    .join(", ") || "—";
  var report = "RESUMEN DE MIGRAÑAS\n" +
    "Periodo: " + range.label + " (" + range.from + " a " + range.to + ")\n\n" +
    "Preventiva: " + (preventiveIn(range).map(function(c){ return "desde " + fmtDate(c.d) + ": " + preventiveText(c); }).join("; ") || "sin registrar") + "\n\n" +
    "Días con dolor: " + current.pain + "\n" +
    "Días con medicación: " + current.med + "\n" +
    "Migrañas: " + current.mig + "\n" +
    "Triptanes: " + current.tri + " (límite " + TRIPTAN_MONTH_LIMIT + "/mes)\n" +
    "AINE: " + current.ns + "\n" +
    ">" + TRIPTAN_DAY_LIMIT + " triptanes/24h: " + (flagged.length ? flagged.join(", ") : "ninguno") + "\n" +
    "Días con triptán precedido de AINE: " + esc.escalated + " de " + esc.triptanDays + "\n\n" +
    "Mayor racha sin dolor: " + runs.longestFree + " días\n" +
    "Desencadenantes: " + topTriggers + "\n" +
    "Respuesta — remite " + responses.remite + ", cede " + responses.cede + ", persiste " + responses.persiste;
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(report).then(function(){ alert("Copiado.\n\n" + report); }, function(){ alert(report); });
  } else {
    alert(report);
  }
};

$("mImp").onclick = function(){ $("file").click(); };

/* Accepts both the current object format and the original bare array of entries. */
$("file").onchange = function(e){
  var file = e.target.files[0];
  if(!file) return;
  var reader = new FileReader();
  reader.onload = function(){
    var parsed;
    try { parsed = JSON.parse(String(reader.result)); }
    catch(err){ alert("Archivo no válido."); return; }

    var incoming = parseImport(parsed);
    if(!incoming){ alert("Formato no válido."); return; }

    var hasData = entries.length || preventive.length;
    var replace = !hasData || confirm("Ya hay " + entries.length + " entradas.\nAceptar = reemplazar.\nCancelar = añadir.");

    var merged = mergeImport(
      {entries: entries, preventive: preventive, tags: {sym: TAGS.sym.list, ctx: TAGS.ctx.list}},
      {entries: incoming.entries, preventive: incoming.preventive, tags: {
        sym: incoming.tags.sym || TAGS.sym.list,
        ctx: incoming.tags.ctx || TAGS.ctx.list
      }},
      replace
    );

    entries = merged.entries;
    preventive = merged.preventive;
    TAGS.sym.list = merged.tags.sym;
    TAGS.ctx.list = merged.tags.ctx;

    saveEntries();
    savePreventive();
    saveTags("sym");
    saveTags("ctx");
    render();
    alert("Hecho. Total: " + entries.length + ".");
  };
  reader.readAsText(file);
  e.target.value = "";
};

$("mWipe").onclick = function(e){
  e.stopPropagation();
  confirmTwice(this, "Toca otra vez para borrar todo", function(){
    entries = [];
    preventive = [];
    Object.keys(TAGS).forEach(function(group){ TAGS[group].list = TAGS[group].fallback.slice(); saveTags(group); });
    saveEntries();
    savePreventive();
    $("menu").classList.remove("on");
    render();
  });
};

/* ---------- start ---------- */
render();
if("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js");
