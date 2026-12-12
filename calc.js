// @ts-check

/**
 * @typedef {{n:string, c:number, h?:string}} Dose
 * @typedef {{d:string, t?:string|null, sev:"leve"|"moderada"|"migrana",
 *   sym:string[], ctx:string[], meds:Dose[],
 *   resp?:"remite"|"cede"|"persiste"|null, nt:string}} Entry
 * @typedef {{d:string, meds:string[]}} PreventiveChange
 * @typedef {{from:string, to:string, label?:string}} DateRange
 */

/* Declared in app.js; calc.js falls back to these when no dataset is passed. */
/** @type {Entry[]} */ var entries;
/** @type {PreventiveChange[]} */ var preventive;

/* Pure calculations for the migraine diary.
   Every function takes an optional dataset; when omitted it falls back to the
   `entries` / `preventive` globals declared in index.html. Keeping them
   parameterizable is what makes tests.html able to run them on fixtures. */

var SEVERITY_RANK = {leve:1, moderada:2, migrana:3};
var MONTH_SHORT = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
var MONTH_LONG = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];

/* ---------- dates ----------
   All dates are "YYYY-MM-DD" strings. Arithmetic goes through local-time Date
   construction, never toISOString(), which would shift to UTC and break for
   users east of Greenwich. */

function pad(n){ return (n<10?"0":"") + n; }
function ymStr(y, m){ return y + "-" + pad(m); }
function daysInMonth(y, m){ return new Date(y, m, 0).getDate(); }
function diffDays(a, b){ return Math.round((Date.parse(b+"T00:00:00") - Date.parse(a+"T00:00:00")) / 86400000); }
function fmtDate(s){ var p = s.split("-"); return (+p[2]) + " " + MONTH_SHORT[+p[1]-1] + " " + p[0]; }
function fmtDateLong(s){ var p = s.split("-"); return (+p[2]) + " de " + MONTH_LONG[+p[1]-1] + " de " + p[0]; }
function monthLabel(y, m){ return MONTH_LONG[m-1] + " " + y; }
function todayStr(){ var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth()+1) + "-" + pad(d.getDate()); }
function nowTime(){ var d = new Date(); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }

function addDays(s, n){
  var p = s.split("-");
  var d = new Date(+p[0], +p[1]-1, +p[2]);
  d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + pad(d.getMonth()+1) + "-" + pad(d.getDate());
}

/* Weekday with Monday as 0, matching the grid's column order. */
function weekday(s){
  var p = s.split("-");
  return (new Date(+p[0], +p[1]-1, +p[2]).getDay() + 6) % 7;
}

/* ---------- medication ---------- */

function isTriptan(n){ return n === "almotriptán"; }
function medLabel(n){ return n === "espidifen" ? "Espidifén" : n.charAt(0).toUpperCase() + n.slice(1); }

/* Strips a trailing dose from a preventive line: "Topiramato 50mg" -> "Topiramato". */
function medBaseName(line){ return line.replace(/\s+\d.*$/, "").trim(); }
function medKey(line){ return medBaseName(line).toLowerCase(); }

/* ---------- ranges ---------- */

function monthRange(y, mo){
  return {from: ymStr(y, mo) + "-01", to: ymStr(y, mo) + "-" + pad(daysInMonth(y, mo)), label: monthLabel(y, mo)};
}

function inRange(entry, r){ return entry.d >= r.from && entry.d <= r.to; }

/* ---------- metrics ---------- */

function metrics(r, src){
  var rows = src || entries;
  var within = rows.filter(function(e){ return inRange(e, r); });
  var painDays = {}, medDays = {}, triptans = 0, nsaids = 0, migraines = 0;
  within.forEach(function(e){
    painDays[e.d] = 1;
    if(e.sev === "migrana") migraines++;
    if((e.meds||[]).length) medDays[e.d] = 1;
    (e.meds||[]).forEach(function(m){ if(isTriptan(m.n)) triptans += m.c; else nsaids += m.c; });
  });
  return {
    pain: Object.keys(painDays).length,
    med: Object.keys(medDays).length,
    tri: triptans,
    ns: nsaids,
    mig: migraines,
    rows: within
  };
}

/* Longest consecutive runs with and without pain, measured from the sorted list
   of pain days rather than by walking a cursor day by day — a cursor loop here
   once failed to terminate under timezone drift. */
function streaks(r, src){
  var rows = src || entries;
  var seen = {};
  rows.forEach(function(e){ if(inRange(e, r)) seen[e.d] = 1; });
  var days = Object.keys(seen).sort();
  var longestPain = 0, longestFree = 0;
  if(days.length){
    var run = 1;
    longestPain = 1;
    for(var i=1; i<days.length; i++){
      if(diffDays(days[i-1], days[i]) === 1) run++; else run = 1;
      if(run > longestPain) longestPain = run;
    }
    for(var j=1; j<days.length; j++){
      var gap = diffDays(days[j-1], days[j]) - 1;
      if(gap > longestFree) longestFree = gap;
    }
  }
  /* Current pain-free run is measured against the whole history, not the range. */
  var all = {};
  rows.forEach(function(e){ all[e.d] = 1; });
  var allDays = Object.keys(all).sort();
  var last = allDays.length ? allDays[allDays.length-1] : null;
  return {
    longestPain: longestPain,
    longestFree: longestFree,
    currentFree: last ? diffDays(last, todayStr()) : 0,
    last: last
  };
}

/* Worst severity recorded for a day, in case a date somehow holds two entries. */
function severityOf(d, src){
  var rows = src || entries, worst = null;
  rows.forEach(function(e){
    if(e.d !== d) return;
    if(worst === null || SEVERITY_RANK[e.sev] > SEVERITY_RANK[worst]) worst = e.sev;
  });
  return worst;
}

/* Every individual dose taken on a day, chronologically. A dose with no recorded
   time sorts last via the "99:99" sentinel. */
function doses(d, src){
  var rows = src || entries, out = [];
  rows.forEach(function(e){
    if(e.d !== d) return;
    (e.meds||[]).forEach(function(m){
      for(var i=0; i<(m.c||1); i++) out.push({n: m.n, h: m.h || "99:99", tri: isTriptan(m.n)});
    });
  });
  out.sort(function(a, b){ return a.h.localeCompare(b.h); });
  return out;
}

/* Days where an NSAID was taken strictly before the first triptan — the
   "I held off, then caved" pattern. Strict `<` so two untimed doses, which both
   carry the 99:99 sentinel, are not counted as an escalation. */
function escalation(r, src){
  var rows = src || entries;
  var days = {}, escalated = 0, triptanDays = 0;
  rows.forEach(function(e){ if(inRange(e, r)) days[e.d] = 1; });
  Object.keys(days).forEach(function(d){
    var taken = doses(d, rows);
    var firstNsaid = null, firstTriptan = null;
    taken.forEach(function(x){
      if(x.tri && firstTriptan === null) firstTriptan = x.h;
      if(!x.tri && firstNsaid === null) firstNsaid = x.h;
    });
    if(firstTriptan !== null){
      triptanDays++;
      if(firstNsaid !== null && firstNsaid < firstTriptan) escalated++;
    }
  });
  return {escalated: escalated, triptanDays: triptanDays};
}

/* Per calendar month: triptan count, NSAID count, and the set of pain days. */
function medByMonth(src){
  var rows = src || entries, out = {};
  rows.forEach(function(e){
    var key = e.d.slice(0,7);
    if(!out[key]) out[key] = {tri:0, ns:0, days:{}};
    out[key].days[e.d] = 1;
    (e.meds||[]).forEach(function(m){
      if(isTriptan(m.n)) out[key].tri += m.c; else out[key].ns += m.c;
    });
  });
  return out;
}

/* Days on which more than two triptans fall inside any rolling 24h window. */
function triptanOverLimit(src){
  var rows = src || entries, taken = [];
  rows.forEach(function(e){
    (e.meds||[]).forEach(function(m){
      if(isTriptan(m.n)){
        for(var i=0; i<m.c; i++) taken.push({ts: Date.parse(e.d+"T"+(m.h||"12:00")+":00"), d:e.d});
      }
    });
  });
  taken.sort(function(a, b){ return a.ts - b.ts; });
  var flagged = {};
  for(var i=0; i<taken.length; i++){
    var count = 0;
    for(var j=i; j<taken.length && taken[j].ts - taken[i].ts < 86400000; j++) count++;
    if(count > 2) flagged[taken[i].d] = 1;
  }
  return Object.keys(flagged);
}

/* Triptans within 24h either side of a candidate timestamp. `skipIndex` excludes
   the entry currently being edited so it does not count against itself;
   `staged` are doses sitting in the open form but not yet saved. */
function triptansNear(when, src, skipIndex, staged, stagedDate){
  var rows = src || entries;
  var ts = Date.parse(when), total = 0;
  rows.forEach(function(e, i){
    if(skipIndex != null && i === skipIndex) return;
    (e.meds||[]).forEach(function(m){
      if(!isTriptan(m.n)) return;
      var t = Date.parse(e.d + "T" + (m.h||"12:00") + ":00");
      if(Math.abs(ts - t) < 86400000) total += m.c;
    });
  });
  (staged||[]).forEach(function(m){
    if(!isTriptan(m.n)) return;
    var t = Date.parse(stagedDate + "T" + (m.h||"12:00") + ":00");
    if(Math.abs(ts - t) < 86400000) total += m.c;
  });
  return total;
}

/* ---------- preventive medication ---------- */

/* The preventive regimen in force on a given day: the latest change at or
   before it. Returns null when nothing has been recorded yet. */
function preventiveAt(d, src){
  var rows = src || preventive, found = null;
  rows.forEach(function(c){ if(c.d <= d) found = c; });
  return found;
}

function preventiveText(change){
  if(!change) return "sin registrar";
  return change.meds.length ? change.meds.join(", ") : "ninguna";
}

/* Regimen in force at the start of the range, plus any changes inside it. */
function preventiveIn(r, src){
  var rows = src || preventive;
  var start = preventiveAt(r.from, rows);
  var list = start ? [start] : [];
  rows.forEach(function(c){ if(c.d > r.from && c.d <= r.to) list.push(c); });
  return list;
}

/* ---------- calendar grid ---------- */

/* Month that owns the most days in the visible window. Drives which month the
   grid highlights and, with it, the rest of the page. */
function focusMonth(gridStart, weeks){
  var counts = {};
  for(var i = 0; i < weeks * 7; i++){
    var key = addDays(gridStart, i).slice(0, 7);
    counts[key] = (counts[key] || 0) + 1;
  }
  var best = null;
  Object.keys(counts).forEach(function(k){ if(best === null || counts[k] > counts[best]) best = k; });
  return best;
}

/* Number of Monday-start weeks needed to cover a whole month. */
function weeksInMonth(y, mo){
  var first = ymStr(y, mo) + "-01";
  var last = ymStr(y, mo) + "-" + pad(daysInMonth(y, mo));
  var base = addDays(first, -weekday(first));
  return Math.round((diffDays(base, addDays(last, 6 - weekday(last))) + 1) / 7);
}

/* First cell of the grid, scrolled back by `offsetWeeks`. */
function gridStart(y, mo, offsetWeeks){
  var first = ymStr(y, mo) + "-01";
  return addDays(addDays(first, -weekday(first)), -7 * (offsetWeeks || 0));
}

/* ---------- tag vocabularies ---------- */

/* Rename or merge a tag across a list, collapsing duplicates. Used for both the
   vocabulary and the values stored on entries. */
function replaceTag(list, from, to){
  var out = [];
  list.forEach(function(value){
    var next = value === from ? to : value;
    if(out.indexOf(next) < 0) out.push(next);
  });
  return out;
}

/* ---------- derived figures ---------- */

/* Highest NSAID count among the given months, used as the bar's full-width
   reference. Never returns 0, so the scaling can always divide. */
function nsaidPeak(byMonth, keys){
  var peak = 1;
  keys.forEach(function(key){ if(byMonth[key] && byMonth[key].ns > peak) peak = byMonth[key].ns; });
  return peak;
}

/* First and last recorded day, for an all-history range. Returns null when
   there is nothing recorded. */
function entriesSpan(src){
  var rows = src || entries;
  if(!rows.length) return null;
  var dates = rows.map(function(e){ return e.d; }).sort();
  return {from: dates[0], to: dates[dates.length-1], label: "todo el historial"};
}

/* ---------- import ---------- */

/**
 * Merge or replace imported data.
 *
 * `replace` true wipes what is there; false appends entries and lets incoming
 * preventive changes win on any date that collides, since two regimens cannot
 * both start on the same day.
 *
 * @param {{entries:Entry[], preventive:PreventiveChange[], tags:Record<string,string[]>}} current
 * @param {{entries:Entry[], preventive:PreventiveChange[], tags:Record<string,string[]>}} incoming
 * @param {boolean} replace
 */
function mergeImport(current, incoming, replace){
  var mergedTags = {};
  Object.keys(current.tags).forEach(function(group){
    var incomingList = incoming.tags[group];
    if(!incomingList){ mergedTags[group] = current.tags[group].slice(); return; }
    if(replace){ mergedTags[group] = incomingList.slice(); return; }
    mergedTags[group] = current.tags[group].concat(
      incomingList.filter(function(tag){ return current.tags[group].indexOf(tag) < 0; })
    );
  });

  var mergedPreventive;
  if(replace){
    mergedPreventive = incoming.preventive.slice();
  } else if(incoming.preventive.length){
    var incomingDates = incoming.preventive.map(function(c){ return c.d; });
    mergedPreventive = current.preventive
      .filter(function(c){ return incomingDates.indexOf(c.d) < 0; })
      .concat(incoming.preventive);
  } else {
    mergedPreventive = current.preventive.slice();
  }
  mergedPreventive.sort(function(a, b){ return a.d.localeCompare(b.d); });

  return {
    entries: replace ? incoming.entries.slice() : current.entries.concat(incoming.entries),
    preventive: mergedPreventive,
    tags: mergedTags
  };
}

/* Normalises a parsed import file. Accepts both the current object shape and the
   original bare array of entries. Returns null when the shape is unusable. */
function parseImport(parsed){
  var isArray = parsed instanceof Array;
  var incomingEntries = isArray ? parsed : parsed.entradas;
  var incomingPreventive = isArray ? [] : (parsed.preventiva || []);
  if(!(incomingEntries instanceof Array) || !(incomingPreventive instanceof Array)) return null;
  return {
    entries: incomingEntries,
    preventive: incomingPreventive,
    tags: {
      sym: (!isArray && parsed.sintomas instanceof Array) ? parsed.sintomas : null,
      ctx: (!isArray && parsed.contexto instanceof Array) ? parsed.contexto : null
    }
  };
}