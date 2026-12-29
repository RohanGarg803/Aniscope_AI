/* AniScope AI screens rendered inside the final design.
   All data comes from the Python API (/api/*), which calls the original analytics in src/.
   Nothing here computes trends, sentiment, aspects or candidates; it only renders results. */
"use strict";

/* ------------------------------------------------------------------ utils */
const $ = (s, el = document) => el.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (v, d = 0) => (v === null || v === undefined || Number.isNaN(v)) ? "—" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d });
const pct = v => (v === null || v === undefined) ? "—" : `${v > 0 ? "+" : ""}${Number(v).toFixed(0)}%`;
const kind = (k, t) => `<span class="kind ${k}">${t}</span>`;
const sfx = fn => { try { if (typeof fn === "function") fn(); } catch (e) { /* audio is optional */ } };

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: opts.body && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {}, ...opts });
  let data = null;
  try { data = await res.json(); } catch (e) { /* non-JSON */ }
  if (!res.ok) {
    const d = data && data.detail;
    const msg = typeof d === "string" ? d : (d && d.message) || `Request failed (${res.status})`;
    const err = new Error(msg); err.status = res.status; err.detail = d; throw err;
  }
  return data;
}
const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body) });
const loading = (t = "Loading…") => `<div class="loading"><span class="spinner"></span>${esc(t)}</div>`;

const toast = m => showToast(esc(m));
const S = { status: null, ws: null, aspects: [] };

/* ------------------------------------------------------------------ Nori */
/* The companion's look. Each state has its own expression image; replace a file in
   web/assets/companion/ to change it. A missing file falls back to the guide image. */
const COMPANION = {
  name: "Nori",
  art: {
    guide: "/static/assets/companion/guide.png",          // thoughtful / neutral
    discovery: "/static/assets/companion/discovery.png",  // pleased, slight smile
    caution: "/static/assets/companion/caution.png",      // serious, concerned
  },
  states: {
    guide: { c: "#00f0ff", label: "Guide" },
    discovery: { c: "#ff7700", label: "Discovery" },
    caution: { c: "#ffcc00", label: "Caution" },
  },
};
let NORI_KEY = "";
/* Collapsed state is remembered per browser. With no saved choice, phones start collapsed
   (avatar + unread dot) so the bubble never sits over the page on a small screen. */
const noriMinPref = () => {
  let v = null; try { v = localStorage.getItem("aniscope-nori-min"); } catch (e) { /* storage unavailable */ }
  return v === null ? window.matchMedia("(max-width: 640px)").matches : v === "1";
};
function noriInit() {
  const el = $("#nori");
  if (el.dataset.ready) return el;
  el.className = `nori guide${noriMinPref() ? " min" : ""}`;
  el.innerHTML = `
    <div class="nori-bubble">
      <div class="nori-head"><span class="nori-tag"></span>
        <button type="button" class="nori-btn" id="nori-min" aria-label="Minimise ${COMPANION.name}" title="Minimise">–</button></div>
      <div class="nori-text" role="status" aria-live="polite"><p class="nori-msg"></p><div class="nori-extra"></div></div>
    </div>
    <button type="button" class="nori-char" id="nori-char" aria-expanded="true" title="${COMPANION.name}: show or hide the message">
      ${Object.entries(COMPANION.art).map(([k, src]) => `<img src="${src}" data-state="${k}" alt="" draggable="false">`).join("")}
      <span class="nori-ping" aria-hidden="true"></span><span class="sr-only">${COMPANION.name}, show or hide message</span>
    </button>`;
  el.querySelectorAll(".nori-char img").forEach(img => img.addEventListener("error", () => { img.dataset.missing = "1"; noriFace(el.dataset.state || "guide"); }));
  $("#nori-min", el).onclick = () => noriToggle(true);
  $("#nori-char", el).onclick = () => noriToggle(!el.classList.contains("min"));
  el.dataset.ready = "1";
  return el;
}
function noriToggle(min) {
  const el = noriInit();
  el.classList.toggle("min", min);
  if (!min) el.classList.remove("unread");
  $("#nori-char", el).setAttribute("aria-expanded", String(!min));
  try { localStorage.setItem("aniscope-nori-min", min ? "1" : "0"); } catch (e) { /* per-viewer convenience only */ }
}
/* Show the expression for a state; if its file is missing, use the guide image. */
function noriFace(state) {
  const el = $("#nori");
  const imgs = [...el.querySelectorAll(".nori-char img")];
  const ok = imgs.find(i => i.dataset.state === state && !i.dataset.missing) || imgs.find(i => i.dataset.state === "guide" && !i.dataset.missing);
  imgs.forEach(i => i.classList.toggle("on", i === ok));
  const alt = { guide: "thoughtful", discovery: "pleased", caution: "serious" }[state];
  $("#nori-char", el).setAttribute("aria-label", `${COMPANION.name}, ${COMPANION.states[state].label}: looks ${alt}. Show or hide the message.`);
}
/* Nori states come only from conditions computed on real API results:
   a real finding → Discovery; a real limitation → Caution; otherwise → Guide.
   The same message is never re-rendered, so nothing flickers when a screen redraws. */
function nori({ cautions = [], discoveries = [], guide = "" }) {
  let state, msg, notes = [];
  if (discoveries.length) { state = "discovery"; msg = discoveries[0]; notes = cautions; }
  else if (cautions.length) { state = "caution"; msg = cautions[0]; notes = cautions.slice(1); }
  else { state = "guide"; msg = guide; }
  notes = notes.slice(0, 2);
  const key = [state, msg, ...notes].join("\u0001");
  const el = noriInit();
  if (key === NORI_KEY) return;
  NORI_KEY = key;
  el.classList.remove("guide", "discovery", "caution", "pop");
  el.classList.add(state);
  el.dataset.state = state;
  void el.offsetWidth;                      // restart the entry transition
  el.classList.add("pop");
  $(".nori-tag", el).textContent = `${COMPANION.name} · ${COMPANION.states[state].label}`;
  $(".nori-msg", el).textContent = msg;
  $(".nori-extra", el).innerHTML = notes.length ? `<button type="button" class="nori-more" aria-expanded="false">⚠ ${notes.length} caveat${notes.length > 1 ? "s" : ""} · show</button>
    <div class="nori-notes-list" hidden>${notes.map(n => `<div class="nori-notes">⚠ ${esc(n)}</div>`).join("")}</div>` : "";
  const more = $(".nori-more", el);
  if (more) more.onclick = () => { const list = $(".nori-notes-list", el); list.hidden = !list.hidden;
    more.setAttribute("aria-expanded", String(!list.hidden)); more.textContent = `⚠ ${notes.length} caveat${notes.length > 1 ? "s" : ""} · ${list.hidden ? "show" : "hide"}`; };
  noriFace(state);
  if (el.classList.contains("min")) el.classList.add("unread");
}

/* ------------------------------------------------------------- workspace */
async function refreshWs() {
  S.ws = await api("/api/workspace");
  const bar = $("#ws-bar");
  const w = S.ws;
  bar.innerHTML = w.selected_label
    ? `<span>Investigating</span> <b>${esc(w.selected_label)}</b>${(w.selected_themes || []).length ? ` <span class="pill-badge">${esc(w.selected_themes.join(" · "))}</span>` : ""}
       <button class="linklike" onclick="openTitle('${esc(w.selected_anime_id)}')">details</button>
       <button class="linklike" onclick="resetWorkspace()">reset workspace</button>`
    : `<span>No title selected — search one in the Command Center.</span>`;
  return w;
}
async function selectTitle(id, goto) {
  await post("/api/workspace/select", { anime_id: id });
  sfx(window.sfxCrossSealSnap);
  await refreshWs();
  if (goto) location.hash = goto; else route();
}
async function resetWorkspace() {
  if (!confirm("Clear the selected title, themes, concept, plan, assumptions and saved items?")) return;
  await api("/api/workspace/reset", { method: "POST" });
  toast("Workspace cleared.");
  await refreshWs(); route();
}

async function openTitle(id) {
  const body = $("#title-modal-body");
  body.innerHTML = loading();
  $("#title-modal").classList.add("open");
  try {
    const d = await api(`/api/title/${encodeURIComponent(id)}`);
    const r = d.record;
    body.innerHTML = `<span class="pill-badge">${kind("observed", "Catalog metadata")}</span>
      <h3 style="font:800 20px 'Unbounded';margin:12px 0 4px">${esc(r.label)}</h3>
      <p class="hint" style="color:var(--mute)">${[r.season, r.episodes && r.episodes + " eps", r.status].filter(Boolean).map(esc).join(" · ")}
        ${r.score ? ` · cross-site catalog score ${fmt(r.score, 2)}/10 (global)` : ""}</p>
      <div class="chips mt-s">${(r.tags || []).map(t => `<button>${esc(t)}</button>`).join("")}</div>
      ${r.synonyms?.length ? `<p class="note">Also known as: ${esc(r.synonyms.join(", "))}</p>` : ""}
      <div class="statgrid mt">
        <div class="stat-box"><b>${fmt(d.trend_obs)}</b><span>India trend observations</span></div>
        <div class="stat-box"><b>${fmt(d.reviews)}</b><span>Linked review records</span></div>
        <div class="stat-box"><b>${r.mal_id ? esc(r.mal_id) : "—"}</b><span>MyAnimeList id</span></div>
        <div class="stat-box"><b>${r.anilist_id ? esc(r.anilist_id) : "—"}</b><span>AniList id</span></div>
      </div>
      ${d.visibility ? `<p class="note">${kind("observed", "Visibility")} ${esc(d.visibility)}</p>` : ""}
      ${d.reviews === 0 ? `<p class="warn">No review evidence is linked to this title — audience findings are unavailable.</p>` : ""}
      <p class="note">Sources: ${(r.sources || []).map(u => `<a href="${esc(u)}" target="_blank" rel="noopener" style="color:var(--chakra-cyan)">${esc(u.split("/")[2])}</a>`).join(" · ")}</p>
      <div class="row mt">
        <button class="btn btn-sm" onclick="closeModal('title-modal');selectTitle('${esc(r.anime_id)}','#/radar')">Investigate trends</button>
        <button class="btn ghost btn-sm" onclick="closeModal('title-modal');selectTitle('${esc(r.anime_id)}','#/audience')">Audience evidence</button>
      </div>`;
  } catch (e) { body.innerHTML = `<div class="empty"><h3>Could not load this title</h3>${esc(e.message)}</div>`; }
}

async function openStatus() {
  const body = $("#status-modal-body");
  body.innerHTML = loading();
  $("#status-modal").classList.add("open");
  const s = await api("/api/status"); S.status = s;
  body.innerHTML = statusHtml(s);
}
function statusHtml(s) {
  if (!s.catalog_ok) return catalogMissing(s);
  const c = s.coverage, m = s.summary;
  return `<h3 style="font:800 20px 'Unbounded';margin:0 0 6px">Data status</h3>
    <p class="hint" style="color:var(--mute)">Folder: <code>${esc(s.data_dir)}</code></p>
    <div class="statgrid mt">
      <div class="stat-box"><b>${fmt(m.records)}</b><span>Catalog records · snapshot ${esc(s.snapshot || "—")}</span></div>
      <div class="stat-box"><b>${fmt(c.trend_titles)}</b><span>Titles with trend data (${esc(c.trend_geos.join(", ") || "no market")})</span></div>
      <div class="stat-box"><b>${fmt(c.reviews)}</b><span>Reviews · ${fmt(c.review_titles)} titles</span></div>
      <div class="stat-box"><b>${fmt(c.visibility_titles)}</b><span>Titles with MAL 2020 visibility</span></div>
    </div>
    <ul class="mini-list mt">
      ${Object.entries(s.files).map(([k, v]) => `<li><b>${esc(k)}</b>: ${v ? esc(v) : '<span style="color:var(--kurama-red)">not found</span>'}</li>`).join("")}
      <li><b>Review analysis cache</b>: ${s.analysis_cache ? "up to date" : "not built (built automatically on first review load)"}</li>
      <li><b>Sentiment method</b>: ${esc(s.sentiment_method)}</li>
    </ul>
    <p class="note">Licence: ${esc(s.license || "—")}</p>`;
}
function catalogMissing(s) {
  return `<div class="empty"><h3>Catalog not loaded</h3>${esc(s.catalog_error || "")}<br><br>
    Put <code>anime_catalog_all_titles.csv</code> and <code>dataset_manifest.json</code> in <code>${esc(s.data_dir)}</code>,
    or set <code>ANISCOPE_DATA_DIR</code> in a <code>.env</code> file, then restart <code>python run_web.py</code>.</div>`;
}

/* ---------------------------------------------------------------- charts */
const CHARTS = {};   // chart id -> scales + series values (for click-to-inspect)
let CHART_SEQ = 0;
function inspectChart(svg, clientX) {
  const c = CHARTS[svg.dataset.cid]; if (!c || !c.dates.length) return;
  const pt = svg.createSVGPoint(); pt.x = clientX; pt.y = 0;
  const x = pt.matrixTransform(svg.getScreenCTM().inverse()).x;
  // Nearest observed date to the click (no interpolation: values shown are the stored observations).
  const date = c.dates.reduce((best, d) => Math.abs(c.X(d) - x) < Math.abs(c.X(best) - x) ? d : best, c.dates[0]);
  const cx = c.X(date);
  svg.querySelector(".xh").innerHTML = `<line x1="${cx}" x2="${cx}" y1="${c.T}" y2="${c.H - c.B}" stroke="#f8f8f5" stroke-opacity=".55" stroke-dasharray="3 3"/>` +
    c.series.map(s => s.byDate.has(date) ? `<circle cx="${cx}" cy="${c.Y(s.byDate.get(date))}" r="5.5" fill="${s.color}" stroke="#050508" stroke-width="2" style="filter:drop-shadow(0 0 6px ${s.color})"/>` : "").join("");
  const label = new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", day: c.dates.length > 70 ? "numeric" : undefined, timeZone: "UTC" });
  const rows = c.series.map(s => ({ s, v: s.byDate.has(date) ? s.byDate.get(date) : null })).sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
  document.getElementById(`${svg.dataset.cid}-ro`).innerHTML = `<div class="ro-head">${kind("observed", "Observed")} <b>${esc(label)}</b> <span>(${esc(date)})</span></div>
    <div class="ro-rows">${rows.map(({ s, v }) => `<div class="ro-row"><i style="background:${s.color}"></i><span>${esc(s.name)}</span><b>${v === null ? "no observation" : fmt(v)}</b></div>`).join("")}</div>
    <span class="note" style="margin:0">Google Trends index (0–100, relative within its own export).</span>`;
  sfx(window.sfxElectricSpark);
}
document.addEventListener("click", e => { const svg = e.target.closest && e.target.closest("svg.chart.inspect"); if (svg) inspectChart(svg, e.clientX); });
function lineChart(series, opt = {}) {
  // series: [{name, color, points:[{date,value}]}]; opt.bands: [{from,to,cls,label}]
  const W = opt.w || 720, H = opt.h || 280, L = 40, R = 14, T = 16, B = 30;
  const all = series.flatMap(s => s.points);
  if (!all.length) return `<div class="empty">No observations to plot.</div>`;
  const t = d => new Date(d + "T00:00:00Z").getTime();
  const x0 = Math.min(...all.map(p => t(p.date))), x1 = Math.max(...all.map(p => t(p.date)));
  const yMax = Math.max(10, ...all.map(p => p.value));
  const X = d => L + (x1 === x0 ? 0 : (t(d) - x0) / (x1 - x0)) * (W - L - R);
  const Y = v => T + (1 - v / yMax) * (H - T - B);
  let g = "";
  [0, .25, .5, .75, 1].forEach(f => { const v = Math.round(yMax * f); g += `<line class="gridl" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="axis" x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`; });
  const y0 = new Date(x0).getUTCFullYear(), y1 = new Date(x1).getUTCFullYear();
  for (let y = y0; y <= y1 + 1; y++) { const tt = Date.UTC(y, 0, 1); if (tt >= x0 && tt <= x1) g += `<text class="axis" x="${X(new Date(tt).toISOString().slice(0, 10))}" y="${H - 8}" text-anchor="middle">${y}</text>`; }
  (opt.bands || []).forEach(b => {
    const a = X(b.from), z = X(b.to);
    g += `<rect class="${b.cls}" x="${Math.min(a, z)}" y="${T}" width="${Math.max(2, Math.abs(z - a))}" height="${H - T - B}"/><text class="band-t" x="${Math.min(a, z) + 4}" y="${T + 12}">${esc(b.label)}</text>`;
  });
  series.forEach((s, i) => {
    const id = `lg${i}${Math.random().toString(36).slice(2, 7)}`;
    const d = s.points.map((p, j) => `${j ? "L" : "M"}${X(p.date).toFixed(1)} ${Y(p.value).toFixed(1)}`).join("");
    const color = s.color || ["#ff7700", "#00f0ff", "#10b981", "#ffcc00", "#c4b5fd"][i % 5];
    g += `<defs><linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="${i ? color : "#ffcc00"}"/></linearGradient></defs>
      <path d="${d}" fill="none" stroke="url(#${id})" stroke-width="2.4" stroke-linejoin="round" style="filter:drop-shadow(0 0 6px ${color}88)"/>`;
    s.points.forEach(p => { g += `<circle cx="${X(p.date)}" cy="${Y(p.value)}" r="2.2" fill="${color}"><title>${esc(s.name)} · ${p.date}: ${p.value}</title></circle>`; });
  });
  const legend = series.length > 1 ? `<div class="legend">${series.map((s, i) => `<span><i style="background:${s.color || ["#ff7700", "#00f0ff", "#10b981", "#ffcc00", "#c4b5fd"][i % 5]}"></i>${esc(s.name)}</span>`).join("")}</div>` : "";
  // Click-to-inspect: remember this chart's scales so a click can read exact values back.
  const cid = `ch${++CHART_SEQ}`;
  const dates = [...new Set(all.map(p => p.date))].sort();
  CHARTS[cid] = { X, Y, T, B, H, dates, series: series.map((s, i) => ({ name: s.name, color: s.color || ["#ff7700", "#00f0ff", "#10b981", "#ffcc00", "#c4b5fd"][i % 5],
    byDate: new Map(s.points.map(p => [p.date, p.value])) })) };
  g += `<g class="xh" id="${cid}-xh"></g>`;
  return `<svg class="chart inspect" data-cid="${cid}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.label || "Trend chart")}">${g}</svg>${legend}
    <div class="chart-readout" id="${cid}-ro"><span class="note" style="margin:0">Click anywhere on the chart to read the exact values${series.length > 1 ? " of every series" : ""} for that month.</span></div>`;
}
function scatter(points) {
  const W = 720, H = 300, L = 46, R = 20, T = 20, B = 36;
  const xs = points.map(p => p.recent_mean), ys = points.map(p => p.abs_change);
  const x1 = Math.max(10, ...xs) * 1.1, ya = Math.max(5, ...ys.map(Math.abs)) * 1.25;
  const X = v => L + v / x1 * (W - L - R), Y = v => T + (1 - (v + ya) / (2 * ya)) * (H - T - B);
  const med = [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const col = { "Emerging: lower level, rising": "#10b981", "Established and rising": "#ffcc00", "High level, flat or falling": "#ff7700", "Lower level, flat or falling": "#9090a2" };
  let g = `<line class="gridl" x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}"/><line class="gridl" stroke-dasharray="4 4" x1="${X(med)}" x2="${X(med)}" y1="${T}" y2="${H - B}"/>
    <text class="axis" x="${(W) / 2}" y="${H - 6}" text-anchor="middle">Level: recent mean index (within this export)</text>
    <text class="axis" x="12" y="${H / 2}" transform="rotate(-90 12 ${H / 2})" text-anchor="middle">Momentum: change (points)</text>`;
  points.forEach(p => { g += `<circle cx="${X(p.recent_mean)}" cy="${Y(p.abs_change)}" r="7" fill="${col[p.quadrant]}" style="filter:drop-shadow(0 0 8px ${col[p.quadrant]})"><title>${esc(p.title)}: level ${p.recent_mean}, change ${p.abs_change}</title></circle>
    <text class="axis" x="${X(p.recent_mean)}" y="${Y(p.abs_change) - 11}" text-anchor="middle" style="fill:var(--ink)">${esc(p.title.slice(0, 22))}</text>`; });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${g}</svg>
    <div class="legend">${Object.entries(col).map(([k, c]) => `<span><i style="background:${c}"></i>${esc(k)}</span>`).join("")}</div>`;
}
function histogram(rows) {
  if (!rows?.length) return `<p class="note">No reviewer scores in these records.</p>`;
  const max = Math.max(...rows.map(r => r.count));
  const all = Array.from({ length: 11 }, (_, i) => rows.find(r => r.score === i)?.count || 0);
  return `<div style="display:grid;grid-template-columns:repeat(11,1fr);gap:6px;align-items:end;height:140px">${all.map((c, i) =>
    `<div title="Score ${i}: ${c}" style="height:${Math.max(2, c / max * 120)}px;border-radius:6px 6px 2px 2px;background:linear-gradient(180deg,var(--naruto-gold),var(--naruto-orange));box-shadow:0 0 10px rgba(255,119,0,.35)"></div>`).join("")}</div>
    <div style="display:grid;grid-template-columns:repeat(11,1fr);gap:6px;font-size:11px;color:var(--mute);text-align:center;margin-top:4px">${all.map((_, i) => `<span>${i}</span>`).join("")}</div>`;
}
const quote = (q, neg) => `<div class="quote${neg ? " neg" : ""}">“${esc(q.text)}”<small>Excerpt · ${q.url ? `<a href="${esc(q.url)}" target="_blank" rel="noopener">${esc(q.source || "source")}</a>` : esc(q.source || "source")}${q.date ? " · " + esc(q.date) : ""}</small></div>`;
const relBadge = r => `<span class="rel ${esc(r)}">${esc(r)}</span>`;
const chg = v => v === null || v === undefined ? "—" : `<span class="${v > 0 ? "up" : v < 0 ? "down" : ""}">${v > 0 ? "▲" : v < 0 ? "▼" : ""} ${Math.abs(v).toFixed(1)}</span>`;
const viewHead = (tag, title, sub) => `<div class="view-head view-fade"><div class="hero-tag"><span></span>${esc(tag)}</div><h1>${esc(title)}</h1><p class="sub">${esc(sub)}</p></div>`;

/* ------------------------------------------------------------- title search */
function searchBox(id, onPick, placeholder = "Search a title or alternate title, e.g. Frieren") {
  setTimeout(() => {
    const inp = $(`#${id}-q`), out = $(`#${id}-r`);
    let tm;
    inp.addEventListener("input", () => {
      clearTimeout(tm);
      const q = inp.value.trim();
      if (!q) { out.innerHTML = ""; return; }
      tm = setTimeout(async () => {
        out.innerHTML = loading("Searching 41k records…");
        try {
          const hits = await api(`/api/search?q=${encodeURIComponent(q)}`);
          out.innerHTML = hits.length ? hits.map(h => `<button data-id="${esc(h.anime_id)}"><span>${esc(h.label)}</span>
              <span><em class="${h.has_trends ? "y" : ""}">${h.has_trends ? "TRENDS" : "no trends"}</em> · <em class="${h.has_reviews ? "y" : ""}">${h.has_reviews ? "REVIEWS" : "no reviews"}</em></span></button>`).join("")
            : `<p class="note">No catalog records match “${esc(q)}”.</p>`;
          out.querySelectorAll("button").forEach(b => b.onclick = () => onPick(b.dataset.id));
        } catch (e) { out.innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
      }, 250);
    });
  });
  return `<div class="scanner-input-box"><input type="text" id="${id}-q" placeholder="${esc(placeholder)}" autocomplete="off"></div><div class="results" id="${id}-r"></div>`;
}

/* =============================================================== COMMAND */
async function viewCommand(el) {
  const s = await api("/api/status"); S.status = s;
  if (!s.catalog_ok) { el.innerHTML = `<header class="hero">${catalogMissing(s)}</header>`; nori({ cautions: ["I can't find the anime catalog, so nothing can be analysed yet."] }); return; }
  const c = s.coverage, m = s.summary;
  const tr = await api("/api/trends");
  const rows = (tr.rows || []).filter(r => r.reliability !== "insufficient");
  el.innerHTML = `
  <header class="hero view-fade">
    <div class="hero-tag"><span></span> Thapar Japan Hackathon 2026 · AniScope AI</div>
    <h1>TURN ANIME FANDOM INTO EVIDENCE.</h1>
    <p class="sub">Measured India search interest, international review evidence and catalog visibility — turned into opportunity hypotheses a Japanese entertainment company can test. Every number below comes from the loaded data.</p>
    <div class="cta-group">
      <a href="#/radar" class="btn">Open Trending Radar →</a>
      <a href="#/audience" class="btn ghost">Audience Intelligence</a>
      <a href="#/gems" class="btn ghost">Hidden Gems</a>
    </div>
    <div class="hero-stats">
      <div class="stat-box"><b>${fmt(m.records)}</b><span>Catalog records · snapshot ${esc(s.snapshot || "—")}</span></div>
      <div class="stat-box"><b>${fmt(c.trend_titles)}</b><span>Titles with India trend data · ${fmt(c.trend_exports)} exports</span></div>
      <div class="stat-box"><b>${fmt(c.reviews)}</b><span>Review records · ${fmt(c.review_titles)} titles</span></div>
      <div class="stat-box"><b>${fmt(c.visibility_titles)}</b><span>Titles with MAL 2020 visibility</span></div>
    </div>
  </header>
  ${rows.length ? `<div class="mq" aria-hidden="true"><div>${("<span>" + rows.map(r => `${esc(r.query.toUpperCase())} ${r.pct_change === null ? "" : (r.pct_change >= 0 ? "▲" : "▼") + Math.abs(r.pct_change).toFixed(0) + "%"}`).join(" ✦ ") + " ✦ </span>").repeat(4)}</div></div>` : ""}
  <main class="grid">
    <section class="card map" id="pulse">
      <div class="card-header"><div><h2>India Search Pulse</h2>
        <p class="hint">Last ${esc(tr.window || 6)} ${esc(tr.unit || "month")}s vs the ${esc(tr.window || 6)} before, per tracked title. Select a title.</p></div>
        <span class="pill-badge orange">● ${esc(tr.market || "No market")}</span></div>
      <div class="mapbody" style="align-items:start">
        <div class="list" id="pulse-list"></div>
        <div id="pulse-chart">${tr.empty ? `<div class="empty"><h3>No trend observations</h3>Import a Google Trends export in Trending Radar.</div>` : ""}</div>
      </div>
      <div class="map-metrics"><div><b id="pm-v">—</b><span id="pm-n">Latest index</span></div><div><b id="pm-c">—</b><span>Change, recent vs baseline mean</span></div><div><b id="pm-r">—</b><span id="pm-x">Reliability</span></div></div>
    </section>
    <section class="card merch" id="featured">
      <div class="card-header"><div><h2>Rising in India</h2><p class="hint">Largest measured relative rises (sufficient data only). Interest is not demand or revenue.</p></div>
        <span class="pill-badge">${kind("calc", "Calculated")}</span></div>
      <div class="items" id="featured-grid"></div>
    </section>
    <section class="card flow" id="pipeline">
      <div class="card-header"><div><h2>Evidence Coverage</h2><p class="hint">Which tracked titles have review evidence for Audience Intelligence and Hidden Gems — and what is in your workspace.</p></div>
        <a class="btn ghost btn-sm" href="#/data">Data &amp; Methods</a></div>
      <div class="cols" id="cov-cols">${loading()}</div>
    </section>
    <section class="card scanner-card" id="lookup">
      <div><span class="pill-badge orange" style="margin-bottom:12px">Catalog Search · ${fmt(m.records)} records</span>
        <h2>Evidence Lookup</h2>
        <p class="hint">Search any title or alternate title. AniScope shows exactly which evidence exists for it — and what does not.</p>
        ${searchBox("cc", id => showLookup(id))}</div>
      <div class="cert-preview" id="lookup-box"><div class="cert-status"><div class="cert-seal">観</div><div><h3 style="margin:0;font-size:17px;color:#fff">Pick a title</h3>
        <div style="font-size:12.5px;color:var(--mute)">Evidence coverage appears here.</div></div></div></div>
    </section>
    <section class="partners"><span>Data sources:</span>
      <b title="ODbL v1.0 + DbCL v1.0">Anime Offline Database</b><b title="Relative 0–100 index per export">Google Trends · India</b>
      <b title="Kaggle snapshot, 2020, global users">MyAnimeList 2020</b><b title="Rule-based lexicon">VADER sentiment</b></section>
  </main>`;

  // pulse list + chart
  const list = $("#pulse-list");
  const pick = async i => {
    const r = rows[i];
    list.querySelectorAll("button").forEach((b, j) => b.classList.toggle("on", i === j));
    $("#pm-v").textContent = fmt(r.latest_value); $("#pm-n").textContent = `Latest index · ${r.query}`;
    $("#pm-c").innerHTML = pct(r.pct_change); $("#pm-r").textContent = r.reliability; $("#pm-x").textContent = `Reliability · ${r.export}`;
    sfx(window.sfxCrossSealSnap);
    try {
      const sr = await api(`/api/trends/series?anime_id=${encodeURIComponent(r.anime_id)}&query=${encodeURIComponent(r.query)}`);
      $("#pulse-chart").innerHTML = lineChart([{ name: r.query, points: sr.points }], { w: 460, h: 300, bands: [
        { from: sr.baseline_window[0], to: sr.baseline_window[1], cls: "band-b", label: "baseline" },
        { from: sr.recent_window[0], to: sr.recent_window[1], cls: "band-r", label: "recent" }] })
        + `<div class="row mt-s"><button class="btn btn-sm" id="pulse-go">Investigate ${esc(r.query)} →</button><button class="btn ghost btn-sm" id="pulse-d">Details</button></div>`;
      $("#pulse-go").onclick = () => selectTitle(r.anime_id, "#/radar");
      $("#pulse-d").onclick = () => openTitle(r.anime_id);
    } catch (e) { $("#pulse-chart").innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
  };
  rows.forEach((r, i) => { const b = document.createElement("button"); b.innerHTML = `<span>${esc(r.query)}</span> <em>${pct(r.pct_change)}</em>`; b.onclick = () => pick(i); list.appendChild(b); });
  if (rows.length) pick(0);

  // featured
  const rising = rows.filter(r => r.reliability === "sufficient" && r.pct_change > 0).sort((a, b) => b.pct_change - a.pct_change).slice(0, 4);
  const grads = ["#FF7700, #FFCC00", "#10B981, #064E3B", "#00F0FF, #3B82F6", "#F59E0B, #DC2626"];
  $("#featured-grid").innerHTML = rising.length ? rising.map((r, i) => `<div class="it">
      <div class="art-thumb" style="background:linear-gradient(135deg, ${grads[i]})"><span>${esc(r.query.slice(0, 1))}</span><span class="series-label">${esc(r.query.toUpperCase().slice(0, 22))}</span></div>
      <span class="verified-tag">✓ Measured · India</span><h4>${esc(r.title)}</h4>
      <div class="price-line"><b>${pct(r.pct_change)}</b> · ${fmt(r.baseline_mean, 1)} → ${fmt(r.recent_mean, 1)} index</div>
      <div class="it-actions"><button class="btn btn-sm" data-go="${esc(r.anime_id)}">Investigate</button><button class="btn ghost btn-sm" data-d="${esc(r.anime_id)}">Details</button></div></div>`).join("")
    : `<div class="empty" style="grid-column:span 2"><h3>No measured rises</h3>No series with sufficient data rose over the comparison window.</div>`;
  $("#featured-grid").querySelectorAll("[data-go]").forEach(b => b.onclick = () => selectTitle(b.dataset.go, "#/radar"));
  $("#featured-grid").querySelectorAll("[data-d]").forEach(b => b.onclick = () => openTitle(b.dataset.d));

  // coverage columns (real: reviews per tracked title from /api/search-free title endpoint)
  const tracked = tr.rows || [];
  const covs = await Promise.all(tracked.map(r => api(`/api/title/${encodeURIComponent(r.anime_id)}`).then(d => ({ r, n: d.reviews })).catch(() => ({ r, n: 0 }))));
  const withRev = covs.filter(x => x.n > 0), without = covs.filter(x => x.n === 0);
  const ws = S.ws || {};
  const task = (x, cls) => `<div class="task-card ${cls}" data-id="${esc(x.r.anime_id)}"><div class="task-title">${esc(x.r.query)}</div>
      <div class="task-meta"><span>${esc(x.r.export)}</span><b>${x.n ? fmt(x.n) + " reviews" : "0 reviews"}</b></div></div>`;
  $("#cov-cols").innerHTML = `
    <div class="col"><div class="col-header"><h3>✓ Trends + reviews</h3><span class="col-count">${withRev.length}</span></div>
      ${withRev.map(x => task(x, "paid")).join("") || `<p class="note">No tracked title has linked reviews yet. Import <code>reviews.csv</code> with <code>python scripts/ingest.py reviews-kaggle data/raw/reviews.csv</code>.</p>`}</div>
    <div class="col"><div class="col-header"><h3>⚠ Trends only — no reviews</h3><span class="col-count">${without.length}</span></div>
      ${without.map(x => task(x, "")).join("") || `<p class="note">Every tracked title has review evidence.</p>`}</div>
    <div class="col"><div class="col-header"><h3>🎨 Workspace</h3><span class="col-count">${[ws.selected_anime_id, ws.concept, ws.plan].filter(Boolean).length}</span></div>
      ${ws.selected_label ? `<div class="task-card active"><div class="task-title">${esc(ws.selected_label)}</div><div class="task-meta"><span>Selected title</span><b>${esc((ws.selected_themes || []).length)} themes</b></div></div>` : `<p class="note">No title selected.</p>`}
      ${ws.concept ? `<div class="task-card active" onclick="location.hash='#/lab'"><div class="task-title">${esc(ws.concept.working_title)}</div><div class="task-meta"><span>Concept</span><b>Unvalidated</b></div></div>` : ""}
      ${(ws.saved_briefs || []).slice(-2).map(b => `<div class="task-card paid" onclick="location.hash='#/brief'"><div class="task-title">${esc(b.title)}</div><div class="task-meta"><span>Saved brief</span><b>${esc(b.generated_at)}</b></div></div>`).join("")}</div>`;
  $("#cov-cols").querySelectorAll(".task-card[data-id]").forEach(t => t.onclick = () => openTitle(t.dataset.id));

  const cautions = [], discoveries = [];
  if (!c.reviews) cautions.push("No review evidence is loaded, so audience strengths and criticisms are unknown for every title.");
  else if (without.length) cautions.push(`${without.length} of ${tracked.length} tracked titles have no linked review evidence; their audience findings stay unavailable.`);
  if (rising.length) discoveries.push(`${rising[0].query} shows the largest measured relative rise in ${tr.market}: ${pct(rising[0].pct_change)} (${fmt(rising[0].baseline_mean, 1)} → ${fmt(rising[0].recent_mean, 1)} index). Search interest is not demand.`);
  if (tr.multi_export) cautions.push(`The ${tr.exports.length} Trends exports have separate 0–100 scales, so only % changes are compared across them.`);
  nori({ cautions, discoveries, guide: "Let's see what's happening across the anime landscape. Search a title, or open Trending Radar to compare measured momentum." });
}
async function showLookup(id) {
  const box = $("#lookup-box");
  box.innerHTML = loading();
  try {
    const d = await api(`/api/title/${encodeURIComponent(id)}`);
    const r = d.record;
    box.style.borderColor = d.reviews || d.trend_obs ? "var(--leaf-green)" : "var(--naruto-gold)";
    box.innerHTML = `<div class="cert-status"><div class="cert-seal">観</div><div><h3 style="margin:0;font-size:17px;color:#fff">${esc(r.label)}</h3>
      <div style="font-size:12.5px;color:${d.reviews ? "var(--leaf-green)" : "var(--naruto-gold)"}">${d.trend_obs ? "✓ India trend data" : "✗ No trend data"} · ${d.reviews ? "✓ " + fmt(d.reviews) + " reviews" : "✗ No review evidence"}</div></div></div>
      <div style="font-size:13px;line-height:1.7;color:var(--mute)"><b>Catalog score:</b> ${r.score ? fmt(r.score, 2) + "/10 (global, cross-site)" : "—"}<br>
      <b>Visibility:</b> ${esc(d.visibility || "not measured")}<br><b>Ids:</b> MAL ${esc(r.mal_id || "—")} · AniList ${esc(r.anilist_id || "—")}</div>
      <div class="row mt"><button class="btn btn-sm" id="lk-go">Select for investigation</button><button class="btn ghost btn-sm" id="lk-d">Details</button></div>`;
    $("#lk-go").onclick = async () => { await selectTitle(r.anime_id); toast(`Selected ${r.label}.`); };
    $("#lk-d").onclick = () => openTitle(r.anime_id);
  } catch (e) { box.innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
}

/* ================================================================= RADAR */
async function viewRadar(el, params = {}) {
  const q = new URLSearchParams(params);
  const tr = await api(`/api/trends?${q}`);
  el.innerHTML = viewHead("Audience discovery · Trending Radar", "Which titles are gaining attention in India?",
    "Visibility (level) and momentum (growth) are measured separately, from dated Google Trends observations only. Nothing is estimated or filled in.") +
    `<main class="grid" id="radar-grid"></main>`;
  const grid = $("#radar-grid");
  if (tr.empty) {
    grid.innerHTML = `<section class="card span-12"><div class="empty"><h3>No trend observations yet</h3>Import a Google Trends “Interest over time” CSV below (region India, past 5 years).</div></section>` + importTrendsCard();
    bindImportTrends(); nori({ cautions: ["No dated trend observations are loaded, so I cannot measure growth for any title."] }); return;
  }
  const rows = tr.rows;
  grid.innerHTML = `
    <section class="card span-12"><div class="fields c4">
      <label class="field">Market (from the data)<select id="f-market">${tr.markets.map(m => `<option ${m === tr.market ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></label>
      <label class="field">Comparison window (${esc(tr.unit)}s)<input type="number" id="f-win" min="2" max="${tr.unit === "month" ? 24 : 52}" value="${esc(tr.window)}"></label>
      <label class="field">From<input type="date" id="f-start" value="${esc(params.start || tr.date_min)}" min="${esc(tr.date_min)}" max="${esc(tr.date_max)}"></label>
      <label class="field">To<input type="date" id="f-end" value="${esc(params.end || tr.date_max)}" min="${esc(tr.date_min)}" max="${esc(tr.date_max)}"></label></div>
      <p class="note">${esc(tr.frequency)} data · recent window = last ${esc(tr.window)} ${esc(tr.unit)}s up to the latest observation; baseline = the ${esc(tr.window)} before.
        Change = mean(recent) − mean(baseline), in index points, comparable only within one export. ${tr.multi_export ? "Ranked by % change (baseline ≥ 1 point) because the exports have separate scales." : ""}</p></section>
    <section class="card span-12"><div class="card-header"><div><h2>Candidates ${kind("calc", "Calculated")}</h2><p class="hint">Click a row to chart it. ‘Insufficient’ series are not ranked.</p></div>
      <span class="pill-badge orange">${rows.length} series · ${esc(tr.market)}</span></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Title</th><th>Query</th><th>Export (own scale)</th><th>Latest</th><th>Baseline</th><th>Recent</th><th>Change (pts)</th><th>Change %</th><th>Obs.</th><th>Zeros in windows</th><th>Reliability</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="click" data-i="${i}"><td>${esc(r.title)}</td><td>${esc(r.query)}</td><td>${esc(r.export)}</td><td class="num">${fmt(r.latest_value)}</td>
        <td class="num">${fmt(r.baseline_mean, 1)}</td><td class="num">${fmt(r.recent_mean, 1)}</td><td class="num">${chg(r.abs_change)}</td><td class="num">${pct(r.pct_change)}</td>
        <td class="num">${fmt(r.observations)}</td><td class="num">${fmt(r.zero_share * 100)}%</td><td>${relBadge(r.reliability)}</td></tr>`).join("")}</tbody></table></div></section>
    <div class="radar-split span-12">
    <section class="card"><div class="card-header"><div><h2>Observed index ${kind("observed", "Observed")}</h2><p class="hint" id="ch-sub">Select a series.</p></div></div>
      <div id="chart"></div><div id="ch-exp"></div></section>
    <section class="card cmp-card"><div class="card-header"><div><h2>Compare</h2><p class="hint">Overlay up to 4 series. Levels are only comparable inside one export.</p></div>
      <span class="pill-badge orange" id="cmp-count">0 / 4</span></div>
      <div class="cmp-picker"><input type="text" class="inp" id="cmp-q" placeholder="Search tracked titles to add…" autocomplete="off" aria-label="Search tracked titles to compare">
        <div class="cmp-menu" id="cmp-menu" role="listbox"></div></div>
      <div class="cmp-selected" id="cmp-sel"><span class="note" style="margin:0">No series selected.</span></div>
      <div id="cmp-chart" class="mt"></div></section>
    </div>
    <section class="card span-12"><div class="card-header"><div><h2>Visibility vs momentum ${kind("interp", "Interpretation")}</h2>
      <p class="hint">Titles inside one export only. ‘Emerging’ = lower level, rising — a reason to investigate, not a prediction.</p></div>
      <label class="field" style="min-width:220px">Export<select id="q-exp">${tr.exports.map(x => `<option>${esc(x)}</option>`).join("")}</select></label></div>
      <div id="quad">${loading()}</div></section>
    ${importTrendsCard()}`;
  const apply = () => viewRadar(el, { market: $("#f-market").value, [tr.unit === "month" ? "months" : "weeks"]: $("#f-win").value, start: $("#f-start").value, end: $("#f-end").value });
  ["f-market", "f-win", "f-start", "f-end"].forEach(id => $("#" + id).onchange = apply);
  const months = tr.unit === "month" ? tr.window : 6;
  const radarCtx = { base: null, row: null, cmp: null };
  /* Event cautions (selected series, compare mix) take priority over the screen-level finding. */
  const radarNori = () => {
    if (!radarCtx.base) return;
    const ev = [radarCtx.cmp, radarCtx.row].filter(Boolean);
    nori(ev.length ? { cautions: [...ev, ...radarCtx.base.cautions] } : radarCtx.base);
  };
  const show = async i => {
    const r = rows[i];
    grid.querySelectorAll("tr.click").forEach(t => t.classList.toggle("on", +t.dataset.i === i));
    $("#ch-sub").textContent = `${r.title} — “${r.query}” · ${r.export}`;
    $("#chart").innerHTML = loading();
    const sr = await api(`/api/trends/series?anime_id=${encodeURIComponent(r.anime_id)}&query=${encodeURIComponent(r.query)}&months=${months}&start=${$("#f-start").value}&end=${$("#f-end").value}`);
    $("#chart").innerHTML = lineChart([{ name: r.query, points: sr.points }], { bands: [
      { from: sr.baseline_window[0], to: sr.baseline_window[1], cls: "band-b", label: "baseline" },
      { from: sr.recent_window[0], to: sr.recent_window[1], cls: "band-r", label: "recent" }] });
    $("#ch-exp").innerHTML = `<p class="note">${kind("calc", "Calculated")} ${esc(sr.explanation)}</p>${sr.reasons.map(x => `<p class="warn">⚠ ${esc(x)}</p>`).join("")}
      <p class="note">Source: ${esc(sr.source)} · market: ${esc(sr.geo || "unspecified")}</p>
      <div class="row mt-s"><button class="btn btn-sm" id="ch-go">Investigate this title →</button><button class="btn ghost btn-sm" id="ch-d">Details</button></div>`;
    radarCtx.row = r.reliability === "sufficient" ? null
      : `${r.query} doesn't have enough observations in both windows for a reliable growth figure, so I won't call this a trend.`;
    radarNori();
    $("#ch-go").onclick = () => selectTitle(r.anime_id, "#/audience");
    $("#ch-d").onclick = () => openTitle(r.anime_id);
    sfx(window.sfxCrossSealSnap);
  };
  grid.querySelectorAll("tr.click").forEach(t => t.onclick = () => show(+t.dataset.i));
  const selIdx = rows.findIndex(r => S.ws && r.anime_id === S.ws.selected_anime_id);
  show(selIdx >= 0 ? selIdx : 0);
  const cmpSel = [];   // row indices, in the order they were added (max 4)
  const cmpQ = $("#cmp-q"), cmpMenu = $("#cmp-menu");
  const drawCompare = async () => {
    $("#cmp-count").textContent = `${cmpSel.length} / 4`;
    $("#cmp-sel").innerHTML = cmpSel.length ? cmpSel.map(i => `<span class="cmp-tag">${esc(rows[i].query)}<small>${esc(rows[i].export.replace("trends_india_", ""))}</small>
        <button type="button" data-rm="${i}" aria-label="Remove ${esc(rows[i].query)}">✕</button></span>`).join("") +
        `<button type="button" class="linklike" id="cmp-clear">Clear all</button>` : `<span class="note" style="margin:0">No series selected.</span>`;
    $("#cmp-sel").querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { cmpSel.splice(cmpSel.indexOf(+b.dataset.rm), 1); drawCompare(); });
    const clr = $("#cmp-clear"); if (clr) clr.onclick = () => { cmpSel.length = 0; drawCompare(); };
    if (!cmpSel.length) { $("#cmp-chart").innerHTML = ""; radarCtx.cmp = null; radarNori(); return; }
    $("#cmp-chart").innerHTML = loading();
    const series = await Promise.all(cmpSel.map(async j => { const r = rows[j]; const sr = await api(`/api/trends/series?anime_id=${encodeURIComponent(r.anime_id)}&query=${encodeURIComponent(r.query)}`); return { name: `${r.query} (${r.export.replace("trends_india_", "")})`, points: sr.points, exp: r.export }; }));
    const exps = new Set(series.map(x => x.exp));
    radarCtx.cmp = exps.size > 1 ? "These trend exports use independent scales. Compare the shape of each series, not its raw index level." : null;
    radarNori();
    $("#cmp-chart").innerHTML = lineChart(series, { w: 540, h: 360, label: "Comparison chart" }) + (exps.size > 1 ? `<p class="warn">⚠ Different exports: compare shapes, not levels.</p>` : "");
  };
  const renderMenu = () => {
    const q = cmpQ.value.trim().toLowerCase();
    const hits = rows.map((r, i) => ({ r, i })).filter(({ r }) => !q || r.query.toLowerCase().includes(q) || r.title.toLowerCase().includes(q));
    cmpMenu.innerHTML = hits.length ? hits.map(({ r, i }) => `<button type="button" role="option" data-i="${i}" class="${cmpSel.includes(i) ? "on" : ""}" aria-selected="${cmpSel.includes(i)}">
        <span>${esc(r.query)}<small>${esc(r.title)}</small></span><em>${cmpSel.includes(i) ? "✓ added" : pct(r.pct_change)}</em></button>`).join("")
      : `<p class="note" style="padding:6px 10px;margin:0">No tracked title matches.</p>`;
    cmpMenu.querySelectorAll("button").forEach(b => b.onmousedown = e => {
      e.preventDefault();   // keep focus in the search box
      const i = +b.dataset.i;
      if (cmpSel.includes(i)) cmpSel.splice(cmpSel.indexOf(i), 1);
      else if (cmpSel.length < 4) cmpSel.push(i);
      else return toast("Compare up to 4 series.");
      renderMenu(); drawCompare();
    });
  };
  cmpQ.onfocus = () => { renderMenu(); cmpMenu.classList.add("open"); };
  cmpQ.oninput = renderMenu;
  cmpQ.onblur = () => cmpMenu.classList.remove("open");
  cmpQ.onkeydown = e => { if (e.key === "Escape") cmpQ.blur(); };
  const quad = async () => {
    const pts = await api(`/api/trends/quadrant?export=${encodeURIComponent($("#q-exp").value)}&market=${encodeURIComponent(tr.market)}&months=${months}`);
    $("#quad").innerHTML = pts.length >= 3 ? scatter(pts) : `<p class="note">Needs at least three series with enough observations in this export.</p>`;
  };
  $("#q-exp").onchange = quad; quad();
  bindImportTrends();
  const suff = rows.filter(r => r.reliability === "sufficient" && r.pct_change !== null);
  const top = [...suff].sort((a, b) => b.pct_change - a.pct_change)[0];
  const cautions = [];
  if (tr.market !== "India") cautions.push(`These observations are for '${tr.market}', not India.`);
  if (tr.multi_export) cautions.push(`The ${tr.exports.length} exports were scaled separately and share no anchor title, so index levels are not comparable between them.`);
  if (!suff.length) cautions.push("No series has enough observations in both windows for a reliable growth figure.");
  radarCtx.base = { cautions, discoveries: top && top.pct_change > 0 ? [`${top.query} has the largest measured relative rise here: ${pct(top.pct_change)} (${fmt(top.baseline_mean, 1)} → ${fmt(top.recent_mean, 1)} index points). That signals increased search interest, not proven demand.`] : [],
    guide: "Compare the recent movement with the earlier baseline before drawing a conclusion. Select a row to chart it." };
  radarNori();
}
const importTrendsCard = () => `<section class="card span-12 no-print"><div class="card-header"><div><h2>Import trend data</h2>
  <p class="hint">Google Trends CSV (native export or any CSV with date, value and title/anime_id columns). Titles link through the verified map in <code>data/mappings/trend_query_map.csv</code> or by exact title.</p></div></div>
  <div class="fields c3"><label class="field">CSV file<input type="file" id="tr-file" accept=".csv"></label>
  <label class="field">Market (only if the file has no geography)<input type="text" id="tr-geo" placeholder="e.g. India — leave blank if unsure"></label>
  <div class="field">&nbsp;<button class="btn" id="tr-imp">Validate &amp; import</button></div></div><div id="tr-rep"></div></section>`;
function bindImportTrends() {
  const b = $("#tr-imp"); if (!b) return;
  b.onclick = async () => {
    const f = $("#tr-file").files[0]; if (!f) return toast("Choose a CSV file first.");
    const fd = new FormData(); fd.append("file", f); fd.append("geo", $("#tr-geo").value);
    $("#tr-rep").innerHTML = loading("Validating…");
    try {
      const r = await api("/api/import/trends", { method: "POST", body: fd }); const p = r.report;
      $("#tr-rep").innerHTML = `<p class="note">${esc(p.file)}: <b>${p.valid}</b> of ${p.rows_read} rows valid · titles: ${esc(p.titles.join(", ") || "none")} · ${esc(p.date_min || "")} → ${esc(p.date_max || "")}</p>
        ${Object.entries(p.rejected).map(([k, v]) => `<p class="warn">✗ ${v}: ${esc(k)}</p>`).join("")}${(p.unmatched || []).length ? `<p class="warn">Unlinked titles: ${esc(p.unmatched.join(", "))} — add them to the query map.</p>` : ""}
        ${r.notes.map(n => `<p class="note">ℹ ${esc(n)}</p>`).join("")}`;
      if (p.valid) { toast(`Imported ${p.valid} observations (store: ${r.store_total}).`); sfx(window.sfxJapaneseChime); }
    } catch (e) { $("#tr-rep").innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
  };
}


/* ============================================== TRAINED SENTIMENT MODEL (ML) */
/* Prototype TF-IDF + logistic-regression model; predictions come only from the saved model via the API. */
const ML_COLOR = { positive: "var(--leaf-green)", mixed: "var(--naruto-gold)", negative: "var(--kurama-red)" };
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const mlProbs = p => `<div class="ml-probs">${["positive", "mixed", "negative"].map(k => `<div><span>${cap(k)}</span>
  <span class="bar"><span style="width:${p[k] * 100}%;background:${ML_COLOR[k]}"></span></span><em>${fmt(p[k] * 100, 1)}%</em></div>`).join("")}</div>`;
function mlCard(ml, nReviews) {
  const head = `<h2>Review sentiment · trained model ${kind("model", "Trained ML")}</h2>
    <p class="hint">Predicts the rating band a reviewer would likely give (negative 1–4, mixed 5–6, positive 7–10) from review text. Learned from reviewers' own scores, not human sentiment labels; international reviews, not Indian audience sentiment.</p>`;
  let body;
  if (!ml || !ml.available) body = `<div class="empty mt"><h3>Model not trained yet</h3>${esc(ml ? ml.reason : "Unavailable.")} Nothing is predicted without it.</div>`;
  else if (!ml.prediction) body = `<p class="note mt">No stored reviews for this title, so there is nothing to predict.</p>`;
  else {
    const m = ml.prediction;
    body = `<div class="ml-pred mt"><span class="note" style="margin:0">Predicted sentiment of this title's ${fmt(m.n)} stored review(s)</span><br>
      <b style="color:${ML_COLOR[m.label]}">${cap(m.label)}</b>${mlProbs(m.probabilities)}
      <p class="note">Mean class probability across the reviews · per review: ${["positive", "mixed", "negative"].map(k => `${fmt(m.counts[k])} ${k}`).join(", ")} · ${esc(m.model_id)}</p>
      ${m.n < 5 ? `<p class="warn">⚠ Fewer than 5 reviews — this describes these reviews only.</p>` : ""}</div>`;
  }
  return head + body + `<div class="mt"><label class="field">Try it on your own review text<textarea id="ml-txt" rows="3" maxlength="20000"
      placeholder="e.g. The animation was beautiful, but the second half felt rushed."></textarea></label>
    <div class="row mt-s"><button class="btn btn-sm" id="ml-go">Predict</button></div><div id="ml-out"></div></div>`;
}
function bindMlTry() {
  const go = $("#ml-go"); if (!go) return;
  go.onclick = async () => {
    const out = $("#ml-out");
    out.innerHTML = loading("Predicting…");
    try {
      const r = await post("/api/ml/sentiment", { text: $("#ml-txt").value });
      out.innerHTML = `<div class="ml-pred mt-s"><b style="color:${ML_COLOR[r.label]}">${cap(r.label)}</b>${mlProbs(r.probabilities)}
        ${r.warning ? `<p class="warn">⚠ ${esc(r.warning)}</p>` : ""}<p class="note">${esc(r.model_id)}</p></div>`;
    } catch (e) { out.innerHTML = `<p class="warn">⚠ ${esc(e.message)}</p>`; }
  };
}

/* ============================================================== AUDIENCE */
async function viewAudience(el) {
  const ws = S.ws;
  el.innerHTML = viewHead("Audience understanding · Audience Intelligence", "What do reviewers praise or criticise?",
    "Sentiment and storytelling aspects extracted from the loaded review text, with verbatim excerpts. International reviews are not Indian audience evidence.") +
    `<main class="grid"><section class="card span-12"><div class="card-header"><div><h2>Choose a title</h2><p class="hint">Badges show which records carry trends or reviews.</p></div></div>${searchBox("au", id => selectTitle(id))}</section>
     <div class="span-12" id="au-body"></div></main>`;
  const body = $("#au-body");
  if (!ws.selected_anime_id) { body.innerHTML = ""; nori({ guide: "Select a title to see the audience evidence that actually belongs to it." }); return; }
  body.innerHTML = loading("Loading review analysis…");
  const d = await api(`/api/audience/${encodeURIComponent(ws.selected_anime_id)}`);
  const ov = d.overview, r = d.record;
  if (!ov.records) {
    body.innerHTML = `<section class="card"><h2>${esc(r.label)}</h2><div class="empty mt"><h3>No linked review evidence for this title</h3>
      Catalog metadata is not audience evidence. The current review store has no rows linked to this title, so praise, criticism and sentiment are unavailable — nothing is estimated.
      ${S.status && S.status.coverage.reviews ? "" : "<br><br>No reviews are loaded at all. Run <code>python scripts/ingest.py reviews-kaggle data/raw/reviews.csv</code>."}</div>
      ${d.visibility ? `<p class="note">${kind("observed", "Visibility")} ${esc(d.visibility)}</p>` : ""}</section><section class="card mt">${mlCard(d.ml)}</section>${importReviewsCard()}`;
    bindImportReviews(); bindMlTry();
    nori({ cautions: [`${r.title} has catalog metadata but no linked review evidence, so I can't describe audience response.`] }); return;
  }
  const aspects = d.aspects || [];
  const maxv = Math.max(1, ...aspects.map(a => Math.max(a.positive, a.negative)));
  const rc = d.reception || {};
  body.innerHTML = `<main class="grid">
    <section class="card span-12"><div class="card-header"><div><h2>${esc(r.label)}</h2><p class="hint">${kind("observed", "Observed")} Evidence that belongs to this title only.</p></div>
      <button class="btn ghost btn-sm" onclick="openTitle('${esc(r.anime_id)}')">Catalog details</button></div>
      <div class="statgrid"><div class="stat-box"><b>${fmt(ov.records)}</b><span>Review records</span></div>
        <div class="stat-box"><b>${esc((ov.sources || []).length)}</b><span>${esc((ov.sources || []).join(", "))}</span></div>
        <div class="stat-box"><b>${ov.score_mean === null ? "—" : fmt(ov.score_mean, 1)}</b><span>Mean reviewer score /10${ov.score_std === null ? "" : " · sd " + fmt(ov.score_std, 1)}</span></div>
        <div class="stat-box"><b>${fmt(ov.india_tagged)}</b><span>India-tagged reviews</span></div></div>
      <p class="note">Dates: ${esc(ov.date_min || "undated")}${ov.date_max ? " → " + esc(ov.date_max) : ""}${ov.undated ? ` (${fmt(ov.undated)} undated)` : ""} · Languages: ${esc((ov.languages || []).join(", ") || "not recorded")} · Reviewer geography known for ${fmt(ov.with_geography)} of ${fmt(ov.records)}.</p>
      ${ov.records < d.min_reviews ? `<p class="warn">⚠ Fewer than ${d.min_reviews} reviews — below the threshold for a title-level finding.</p>` : ""}</section>
    <section class="card span-5"><h2>Overall reception ${kind("calc", "Calculated")}</h2>
      <div class="statgrid mt" style="grid-template-columns:repeat(3,1fr)"><div class="stat-box"><b style="color:var(--leaf-green)">${fmt(rc.positive || 0)}</b><span>Positive</span></div>
      <div class="stat-box"><b>${fmt(rc.mixed || 0)}</b><span>Mixed</span></div><div class="stat-box"><b style="color:var(--kurama-red)">${fmt(rc.negative || 0)}</b><span>Negative</span></div></div>
      <p class="note">Reviewer's own score when present (≥7 positive, ≤4 negative, else mixed); otherwise text sentiment. ${esc(d.method)}.</p>
      <h3 class="mt" style="font:700 14px 'Manrope',sans-serif;color:var(--mute)">Reviewer score distribution</h3>${histogram(d.score_hist)}</section>
    <section class="card span-7"><h2>Storytelling aspects ${kind("interp", "Interpretation")}</h2>
      <p class="hint">Reviews criticising ← → reviews praising, per aspect.</p>
      <div class="dbars mt">${aspects.map(a => `<div class="dbar"><span class="lab" title="${esc(a.aspect)}">${esc(a.aspect)}</span>
        <span class="neg"><span style="width:${a.negative / maxv * 100}%" title="${a.negative} criticising"></span></span>
        <span class="pos"><span style="width:${a.positive / maxv * 100}%" title="${a.positive} praising"></span></span><span class="st">${esc(a.stance)}</span></div>`).join("") || "<p class='note'>No aspect keywords found.</p>"}</div>
      <p class="note">Aspect = keyword match in a sentence; polarity = that sentence's sentiment (≥0.25 positive, ≤−0.25 negative). Counted once per review. A stance needs ≥${d.min_mentions} polar reviews.</p></section>
    <section class="card span-12"><div class="card-header"><div><h2>Evidence by aspect</h2><p class="hint">Pick themes to carry into the Creative Lab, Planner and Brief, then save.</p></div>
      <button class="btn btn-sm" id="th-save">Save selected themes</button></div>
      <div class="chips" id="th">${aspects.map(a => `<button data-a="${esc(a.aspect)}" class="${(ws.selected_themes || []).includes(a.aspect) ? "active" : ""}">${esc(a.aspect)} · ${esc(a.stance)}</button>`).join("")}</div>
      <label class="field mt" style="max-width:360px">Show excerpts for<select id="ex-a">${aspects.map(a => `<option>${esc(a.aspect)}</option>`).join("")}</select></label>
      <div class="fields c2 mt" id="ex"></div><p class="note">Excerpts are verbatim sentences from the loaded reviews (shortened with … where long).</p></section>
    <section class="card span-12">${mlCard(d.ml)}</section>
  </main>`;
  bindMlTry();
  const showEx = a => { const x = d.excerpts[a]; if (!x) return;
    $("#ex").innerHTML = `<div><h3 style="font:700 14px 'Manrope',sans-serif;color:var(--leaf-green)">Praise · ${x.n_pos} review(s)</h3>${x.positive.map(q => quote(q)).join("") || "<p class='note'>No praising sentences.</p>"}</div>
      <div><h3 style="font:700 14px 'Manrope',sans-serif;color:var(--kurama-red)">Criticism · ${x.n_neg} review(s)</h3>${x.negative.map(q => quote(q, true)).join("") || "<p class='note'>No criticising sentences.</p>"}</div>`; };
  $("#ex-a").onchange = e => showEx(e.target.value);
  if (aspects.length) showEx(aspects[0].aspect);
  $("#th").querySelectorAll("button").forEach(b => b.onclick = () => { b.classList.toggle("active"); $("#ex-a").value = b.dataset.a; showEx(b.dataset.a); });
  $("#th-save").onclick = async () => {
    const themes = [...$("#th").querySelectorAll("button.active")].map(b => b.dataset.a);
    try { await post(`/api/audience/${encodeURIComponent(r.anime_id)}/themes`, { themes }); await refreshWs(); sfx(window.sfxJapaneseChime);
      toast(themes.length ? `Saved ${themes.length} theme(s) as the workspace finding.` : "Themes cleared."); } catch (e) { toast("⚠ " + e.message); }
  };
  const praised = aspects.filter(a => a.stance === "mostly praised").map(a => a.aspect), crit = aspects.filter(a => a.stance === "mostly criticised").map(a => a.aspect);
  const cautions = [];
  if (ov.records < d.min_reviews) cautions.push(`Only ${ov.records} review(s) — below the ${d.min_reviews} needed for a title-level finding.`);
  if (!ov.india_tagged) cautions.push("These reviews are not verified as coming from Indian viewers.");
  nori({ cautions, discoveries: praised.length && ov.records >= d.min_reviews ? [`In ${ov.records} reviews, ${praised.slice(0, 2).join(", ")} ${praised.length > 1 ? "are" : "is"} mostly praised${crit.length ? ` while ${crit.slice(0, 2).join(", ")} ${crit.length > 1 ? "are" : "is"} mostly criticised` : ""}.`] : [], guide: "Pick the themes you want to carry forward." });
}
const importReviewsCard = () => `<section class="card no-print mt"><h2>Import review evidence</h2>
  <p class="hint">Small CSVs (e.g. AniList export) with review text and a title or id column. For the 650 MB Kaggle <code>reviews.csv</code> use the chunked command: <code>python scripts/ingest.py reviews-kaggle data/raw/reviews.csv</code>.</p>
  <div class="fields c3 mt"><label class="field">CSV file<input type="file" id="rv-file" accept=".csv"></label><label class="field">Source name (if no source column)<input type="text" id="rv-src" placeholder="e.g. AniList"></label>
  <div class="field">&nbsp;<button class="btn" id="rv-imp">Validate &amp; import</button></div></div><div id="rv-rep"></div></section>`;
function bindImportReviews() {
  const b = $("#rv-imp"); if (!b) return;
  b.onclick = async () => {
    const f = $("#rv-file").files[0]; if (!f) return toast("Choose a CSV file first.");
    const fd = new FormData(); fd.append("file", f); fd.append("source", $("#rv-src").value); fd.append("cap", "30");
    $("#rv-rep").innerHTML = loading("Validating and analysing…");
    try { const r = await api("/api/import/reviews", { method: "POST", body: fd }); const p = r.report;
      $("#rv-rep").innerHTML = `<p class="note"><b>${p.rows_valid}</b> of ${p.rows_read} rows valid · store: ${r.store_total}</p>${Object.entries(p.rejected).map(([k, v]) => `<p class="warn">✗ ${v}: ${esc(k)}</p>`).join("")}${p.notes.map(n => `<p class="note">ℹ ${esc(n)}</p>`).join("")}`;
      if (p.rows_valid) { toast(`Imported ${p.rows_valid} reviews.`); route(); }
    } catch (e) { $("#rv-rep").innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
  };
}

/* ================================================================== GEMS */
async function viewGems(el, params = {}) {
  if (!S.aspects.length) S.aspects = await api("/api/aspects");
  const minr = params.min_reviews || 5, asp = params.aspect || "", low = params.low_visibility === "true";
  el.innerHTML = viewHead("Hidden Gems & Mixed-Response Analyzer", "Strengths hiding behind mixed reception",
    "Titles where some storytelling aspects are mostly praised and others criticised or divided. Candidates for investigation — never ‘underrated’ verdicts.") +
    `<main class="grid"><section class="card span-12"><div class="fields c3">
      <label class="field">Minimum reviews per title<input type="number" id="g-min" min="3" max="100" value="${esc(minr)}"></label>
      <label class="field">Storytelling element (must be mostly praised)<select id="g-asp"><option value="">(any)</option>${S.aspects.map(a => `<option ${a.aspect === asp ? "selected" : ""}>${esc(a.aspect)}</option>`).join("")}</select></label>
      <label class="field">Visibility filter<select id="g-low"><option value="false">All titles</option><option value="true" ${low ? "selected" : ""}>Only lower-visibility (≤ 50th percentile, MAL 2020)</option></select></label></div></section>
      <div class="span-12" id="g-out">${loading("Screening titles…")}</div></main>`;
  const go = () => viewGems(el, { min_reviews: $("#g-min").value, aspect: $("#g-asp").value, low_visibility: $("#g-low").value });
  ["g-min", "g-asp", "g-low"].forEach(id => $("#" + id).onchange = go);
  const r = await api(`/api/gems?min_reviews=${minr}&aspect=${encodeURIComponent(asp)}&low_visibility=${low}`);
  const out = $("#g-out");
  if (r.empty) {
    out.innerHTML = `<section class="card"><div class="empty"><h3>Analyzer waiting for review evidence</h3>No reviews are loaded. Run <code>python scripts/ingest.py reviews-kaggle data/raw/reviews.csv</code> (chunked, analysed once), then reload.
      The analyzer needs ≥${esc(minr)} reviews per title and ≥3 polar reviews per aspect before it reports anything.</div></section>`;
    nori({ cautions: ["No review evidence is loaded, so the analyzer has nothing to examine."] }); return;
  }
  if (!r.candidates.length) {
    out.innerHTML = `<section class="card"><div class="empty"><h3>No candidates</h3>None of the ${fmt(r.eligible)} title(s) with ≥${esc(minr)} reviews meets the mixed-response pattern${asp ? ` with ‘${esc(asp)}’ praised` : ""}${low ? " among lower-visibility titles" : ""}.</div></section>`;
    nori({ cautions: [`No title meets the pattern under these filters (${fmt(r.eligible)} eligible).`] }); return;
  }
  out.innerHTML = `<p class="note">${fmt(r.total)} candidate(s) of ${fmt(r.eligible)} eligible titles${r.total > 20 ? "; showing the 20 with the highest contrast index" : ""}.</p>` +
    r.candidates.map((c, i) => `<section class="card mt"><div class="card-header"><div><h2>${esc(c.title)}</h2>
      <p class="hint">${kind("calc", "Why selected")} ${esc(c.why)}</p></div><span class="pill-badge orange" title="Best praised aspect's positive share minus the weakest aspect's. Experimental, not validated, not commercial potential.">Contrast ${c.contrast_index ?? "—"} · experimental</span></div>
      <div class="statgrid"><div class="stat-box"><b>${fmt(c.n_reviews)}</b><span>Supporting reviews (evidence volume, not popularity)</span></div>
        <div class="stat-box"><b>${fmt(c.mixed_share * 100)}%</b><span>Mixed or negative overall</span></div>
        <div class="stat-box"><b>${c.score_mean === null ? "—" : fmt(c.score_mean, 1)}</b><span>Mean reviewer score${c.score_std === null ? "" : " · sd " + fmt(c.score_std, 1)}</span></div>
        <div class="stat-box"><b>${c.catalog_score ? fmt(c.catalog_score, 2) : "—"}</b><span>Catalog score (global)</span></div></div>
      <p class="note">${kind("observed", "Visibility")} ${c.india_trend ? `India search index ${fmt(c.india_trend.latest)} (latest, ${esc(c.india_trend.date)}). ` : "No India trend observations. "}${esc(c.visibility || "")}</p>
      <div class="row mt-s"><span class="note" style="margin:0">Praised:</span><div class="chips">${c.praised.map(a => `<button class="active">${esc(a)}</button>`).join("")}</div>
        <span class="note" style="margin:0">Criticised / divided:</span><div class="chips">${c.criticised.concat(c.divided).map(a => `<button>${esc(a)}</button>`).join("") || "—"}</div></div>
      <div class="fields c2 mt"><div>${c.praise.map(q => quote(q)).join("")}</div><div>${c.criticism.map(q => quote(q, true)).join("")}</div></div>
      <p class="note">${kind("hyp", "Hypothesis")} ${esc(c.next_steps.join(" "))}</p>
      <p class="note">Limitations: ${esc(c.limitations.join(" "))}</p>
      <div class="row mt-s"><button class="btn btn-sm" data-use="${i}">Use this finding in the workspace</button><button class="btn ghost btn-sm" onclick="openTitle('${esc(c.anime_id)}')">Details</button></div></section>`).join("");
  out.querySelectorAll("[data-use]").forEach(b => b.onclick = async () => {
    const c = r.candidates[+b.dataset.use];
    try { await post(`/api/gems/${encodeURIComponent(c.anime_id)}/use`, { praised: c.praised, criticised: c.criticised, why: c.why, n_reviews: c.n_reviews });
      await refreshWs(); sfx(window.sfxJapaneseChime); toast("Finding saved — available in the Creative Lab, Planner and Brief."); } catch (e) { toast("⚠ " + e.message); }
  });
  nori({ discoveries: [`${r.total} of ${r.eligible} titles with enough reviews show praised aspects alongside criticism or mixed reception. Read each one's limitations.`], cautions: ["Reviewer location is unknown: these are not Indian audience findings."] });
}

/* =================================================================== LAB */
async function viewLab(el) {
  if (!S.aspects.length) S.aspects = await api("/api/aspects");
  const ws = await refreshWs();
  const f = ws.selected_finding, c = ws.concept;
  const sel = new Set(ws.selected_themes || []);
  el.innerHTML = viewHead("Localized offerings · Creative Opportunity Lab", "From audience themes to a concept worth testing",
    "A transparent, rules-based concept builder. Every draft is traceable to its themes and is never presented as validated or legally cleared.") +
  `<main class="grid">
    <section class="card span-12"><h2>1 · Inputs</h2>
      <p class="hint mt-s">Storytelling themes ${f ? "(prefilled from your finding)" : ""}</p><div class="chips mt-s" id="lab-th">${S.aspects.map(a => `<button data-a="${esc(a.aspect)}" class="${sel.has(a.aspect) ? "active" : ""}" title="${esc(a.description)}">${esc(a.aspect)}</button>`).join("")}</div>
      <div class="fields c2 mt"><label class="field">Creative objective<select id="lab-obj">${["Original series pitch", "Short-form web series", "Spin-off / side story", "Campaign or promotional story", "Community event narrative"].map(o => `<option>${o}</option>`).join("")}</select></label>
        <label class="field">Target audience hypothesis<input id="lab-aud" placeholder="e.g. Indian college students who follow strategy anime"></label></div>
      <div class="fields c2 mt"><label class="field">Audience insight this concept responds to<textarea id="lab-ins" placeholder="e.g. Reviewers praise strategic duels but criticise slow pacing">${esc(f ? f.summary : "")}</textarea></label>
        <label class="field">Optional setting / direction<textarea id="lab-dir" placeholder="Leave blank for a generated setting"></textarea></label></div>
      <div class="row mt"><button class="btn" id="lab-build">Build concept</button><button class="btn ghost" id="lab-var" ${c ? "" : "disabled"}>Try another variation</button></div></section>
    <section class="card span-4"><h2 style="font-size:17px">${kind("observed", "Observed")}</h2><p class="hint mt-s">${esc(f ? f.summary : "No audience observation selected.")}</p></section>
    <section class="card span-4"><h2 style="font-size:17px">${kind("interp", "Interpretation")}</h2><p class="hint mt-s">${f && (f.praised?.length || f.criticised?.length) ? esc(`Emphasise ${(f.praised || []).join(", ") || "—"}. ${f.criticised?.length ? "Design around " + f.criticised.join(", ") + "." : ""}`) : "No interpretation without an audience observation."}</p></section>
    <section class="card span-4"><h2 style="font-size:17px">${kind("hyp", "Hypothesis")}</h2><p class="hint mt-s" id="lab-hyp">${esc(c ? c.core_premise : "No concept built yet.")}</p></section>
    <section class="card span-12" id="lab-draft"></section>
  </main>`;
  $("#lab-th").querySelectorAll("button").forEach(b => b.onclick = () => b.classList.toggle("active"));
  const inputs = () => ({ themes: [...$("#lab-th").querySelectorAll("button.active")].map(b => b.dataset.a), insight: $("#lab-ins").value, audience: $("#lab-aud").value, objective: $("#lab-obj").value, direction: $("#lab-dir").value });
  const build = async variation => {
    const p = inputs(); if (!p.themes.length) return toast("Select at least one theme.");
    try { const cc = await post("/api/concept", { ...p, variation }); sfx(window.sfxCrossSealSnap); renderDraft(cc); $("#lab-hyp").textContent = cc.core_premise; $("#lab-var").disabled = false; } catch (e) { toast("⚠ " + e.message); }
  };
  $("#lab-build").onclick = () => build(0);
  $("#lab-var").onclick = async () => { const w = await api("/api/workspace"); build((w.concept_variation || 0) + 1); };
  renderDraft(c);
  nori({ cautions: f ? [] : ["No audience finding is selected, so any concept here is exploratory, not evidence-led."], discoveries: f ? [`Grounded in: ${f.summary}`] : [], guide: "Let's turn a supported audience insight into a concept worth testing. Choose themes and an objective, then build a draft." });
}
function renderDraft(c) {
  const box = $("#lab-draft");
  if (!c) { box.innerHTML = `<div class="empty"><h3>No concept yet</h3>Choose themes and press <b>Build concept</b>.</div>`; return; }
  box.innerHTML = `<div class="card-header"><div><h2>3 · Concept draft</h2><p class="hint">${esc(c.method)} · Variation ${esc(c.variation)} · ${esc(c.validation_status)}</p></div></div>
    <div class="fields c2"><label class="field">Working title<input id="cd-wt" value="${esc(c.working_title)}"></label><label class="field">Core premise<textarea id="cd-cp">${esc(c.core_premise)}</textarea></label></div>
    <div class="fields c2 mt"><label class="field">Central character<textarea id="cd-cc">${esc(c.central_character)}</textarea></label><label class="field">Main conflict<textarea id="cd-mc">${esc(c.main_conflict)}</textarea></label></div>
    <label class="field mt">Emotional / thematic hook<input id="cd-hk" value="${esc(c.hook)}"></label>
    <div class="fields c2 mt"><label class="field">Strengths to emphasise (one per line)<textarea id="cd-st">${esc((c.strengths_to_emphasise || []).join("\n"))}</textarea></label>
      <label class="field">Risks / weaknesses to avoid (one per line)<textarea id="cd-rk">${esc((c.risks_to_avoid || []).join("\n"))}</textarea></label></div>
    <label class="field mt">Audience hypothesis<input id="cd-ah" value="${esc(c.audience_hypothesis)}"></label>
    <p class="note"><b>Inspired by themes:</b> ${esc((c.inspired_by_themes || []).join(", "))} · <b>Why explored:</b> ${esc(c.why_explored)}</p>
    <p class="note">Built from generic genre ingredients; it does not reuse characters, plots or dialogue from existing works, but it is not legally reviewed, audience-tested or commercially validated.</p>
    <div class="row mt"><button class="btn" id="cd-save">Save concept</button><button class="btn ghost" id="cd-plan">Send to Business Planner →</button></div>`;
  const edited = () => ({ ...c, working_title: $("#cd-wt").value, core_premise: $("#cd-cp").value, central_character: $("#cd-cc").value, main_conflict: $("#cd-mc").value,
    hook: $("#cd-hk").value, strengths_to_emphasise: $("#cd-st").value.split("\n").filter(Boolean), risks_to_avoid: $("#cd-rk").value.split("\n").filter(Boolean), audience_hypothesis: $("#cd-ah").value });
  $("#cd-save").onclick = async () => { try { await post("/api/concept/save", edited()); sfx(window.sfxJapaneseChime); toast("Concept saved to the workspace."); } catch (e) { toast("⚠ " + e.message); } };
  $("#cd-plan").onclick = async () => { try { await post("/api/workspace", { concept: edited() }); location.hash = "#/planner"; } catch (e) { toast("⚠ " + e.message); } };
}

/* =============================================================== PLANNER */
const AREAS = {
  localization: ["Localization", ["Hindi subtitle test", "Regional-language subtitle test (e.g. Tamil, Telugu, Bengali)", "Hindi dub pilot episode", "Localized trailer and key art", "Cultural-context explainer content", "Indian creator co-hosted watch-through", "Regional campaign in one metro first"], "Hypotheses to test. AniScope has no verified data on Indian language preferences."],
  monetization: ["Monetization & Merchandise", ["Licensed apparel", "Limited-edition collectible", "Art book / print", "Digital wallpaper or sticker pack (micropayment)", "Ad-supported free episodes", "Paid fan event / screening", "Premium community membership", "Co-branded product with a local brand"], "Illustrative offers. No licence, supplier or partnership is implied to exist."],
  distribution: ["Distribution", ["Short-form clips on social video platforms", "Partnership with Indian anime creators / communities", "College club and campus events", "Comic-con / pop-culture event presence", "E-commerce marketplace storefront", "Streaming platform availability check (licensing question)", "Small-scale landing-page demand test"], "Promotional distribution is separate from content licensing; neither is verified."],
  retention: ["Community Retention", ["Weekly episode discussion threads", "Fan art / cosplay challenges", "Recurring limited drops", "Loyalty points for repeat purchases", "Members-only events", "Seasonal anniversary campaign"], "Proposed metrics only (repeat participation, returning users). No outcomes are observed."],
};
const DEMO = { target_audience: 200000, reach_rate_pct: 10, conversion_rate_pct: 2, price: 799, variable_cost: 350, fixed_costs: 150000, currency: "INR", duration_weeks: 8, is_demo: true };
async function viewPlanner(el) {
  const ws = await refreshWs();
  const plan = ws.plan || {}, a = ws.assumptions || {}, vp = ws.validation_plan || {}, f = ws.selected_finding, c = ws.concept;
  const start = plan.start || "Selected title";
  el.innerHTML = viewHead("Localization · Monetization · Distribution · Retention", "Shape an offer, expose every assumption",
    "Explore a possible commercial experiment and decide what to validate before committing resources. All figures are illustrative estimates from your inputs.") +
  `<main class="grid">
    <section class="card span-12"><h2>1 · Starting point &amp; hypothesis</h2>
      <div class="chips mt" id="pl-start">${["Selected title", "Audience finding", "Creative concept", "Manual business idea"].map(s => `<button class="${s === start ? "active" : ""}">${s}</button>`).join("")}</div>
      <p class="note" id="pl-ev"></p>
      <label class="field mt">Business idea (manual start)<input id="pl-man" value="${esc(plan.manual_idea || "")}"></label>
      <label class="field mt">Opportunity hypothesis (unvalidated)<textarea id="pl-hyp" placeholder="${esc(ws.selected_label ? `e.g. Indian fans of ${ws.selected_label} will engage with an offer built around ${(f?.praised || ["its strongest themes"]).join(", ")}.` : "e.g. Indian college fans will pre-order a limited art print")}">${esc(plan.hypothesis || "")}</textarea></label></section>
    <section class="card span-12"><h2>2 · Offer design</h2><div class="cols mt" style="grid-template-columns:repeat(2,1fr)">${Object.entries(AREAS).map(([k, [t, opts, note]]) => `<div class="col"><div class="col-header"><h3>${esc(t)}</h3><span class="col-count" id="cnt-${k}">${(plan[k] || []).length}</span></div>
      <p class="note" style="margin-top:0">${esc(note)}</p><div class="chips" data-area="${k}">${opts.map(o => `<button class="${(plan[k] || []).includes(o) ? "active" : ""}">${esc(o)}</button>`).join("")}</div>
      <label class="field mt">Notes / rationale<textarea data-note="${k}">${esc(plan[k + "_note"] || "")}</textarea></label></div>`).join("")}</div>
      <div class="row mt"><button class="btn" id="pl-save">Save plan</button></div></section>
    <section class="card span-12"><div class="card-header"><div><h2>3 · Illustrative economics ${kind("assume", "Assumptions")}</h2><p class="hint">Target audience → reached → customers. Demo values are arbitrary placeholders, not Indian market data.</p></div>
      <button class="btn ghost btn-sm" id="pl-demo">Load demo assumptions</button></div>
      <div class="fields c4">${[["currency", "Currency", "select"], ["target_audience", "Target audience (people)"], ["reach_rate_pct", "Reach rate (%)"], ["conversion_rate_pct", "Conversion rate (%)"],
        ["price", "Price per unit"], ["variable_cost", "Variable cost per unit"], ["fixed_costs", "Fixed campaign / development cost"], ["duration_weeks", "Campaign duration (weeks)"]].map(([k, l, t]) =>
        t === "select" ? `<label class="field">${l}<select id="a-${k}">${["INR", "JPY", "USD"].map(x => `<option ${a[k] === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>`
          : `<label class="field">${l}<input type="number" min="0" step="any" id="a-${k}" value="${esc(a[k] ?? 0)}"></label>`).join("")}</div>
      <div id="calc-out" class="mt"></div>
      <details class="mt"><summary style="cursor:pointer;color:var(--naruto-gold);font-weight:700">Formulas used</summary><div id="formulas"></div></details>
      <label class="field mt">Where do these assumptions come from?<input id="pl-src" value="${esc(plan.assumption_source || "")}" placeholder="e.g. team estimate; survey of 60 students; partner quote"></label></section>
    <section class="card span-12"><div class="card-header"><div><h2>4 · Validation experiment ${kind("hyp", "Hypothesis")}</h2><p class="hint">No experiment has been run. Results must come from a real test, never from this tool.</p></div>
      <button class="btn ghost btn-sm" id="vp-sug">Suggest from my selections</button></div>
      <div class="fields c2">${[["hypothesis", "Hypothesis"], ["audience", "Target audience"], ["method", "Test method"], ["offer", "Proposed offer or message"], ["metric", "Success metric"], ["threshold", "Result that justifies further investigation"], ["risks", "Major risks"], ["unknowns", "Remaining unknowns"]].map(([k, l]) =>
        `<label class="field">${l}<textarea id="vp-${k}">${esc(vp[k] || "")}</textarea></label>`).join("")}</div>
      <div class="row mt"><button class="btn" id="vp-save">Save validation plan</button><a class="btn ghost" href="#/brief">Generate the Opportunity Brief →</a></div></section>
  </main>`;
  const evText = s => s === "Selected title" ? (ws.selected_label ? `${kind("observed", "Observed")} ${esc(ws.selected_label)}` : "No title selected — choose one in the Command Center.")
    : s === "Audience finding" ? (f ? `${kind("observed", "Observed")} ${esc(f.summary)}` : "No finding selected in Audience Intelligence.")
    : s === "Creative concept" ? (c ? `${kind("hyp", "Hypothesis")} <b>${esc(c.working_title)}</b> — ${esc(c.core_premise)}` : "No concept built in the Creative Lab.") : "Describe the idea below.";
  let st = start; $("#pl-ev").innerHTML = evText(st);
  $("#pl-start").querySelectorAll("button").forEach(b => b.onclick = () => { $("#pl-start").querySelectorAll("button").forEach(x => x.classList.remove("active")); b.classList.add("active"); st = b.textContent; $("#pl-ev").innerHTML = evText(st); });
  document.querySelectorAll("[data-area]").forEach(g => g.querySelectorAll("button").forEach(b => b.onclick = () => { b.classList.toggle("active"); $("#cnt-" + g.dataset.area).textContent = g.querySelectorAll("button.active").length; }));
  const collectPlan = () => { const p = { start: st, manual_idea: $("#pl-man").value, hypothesis: $("#pl-hyp").value, assumption_source: $("#pl-src").value };
    document.querySelectorAll("[data-area]").forEach(g => { p[g.dataset.area] = [...g.querySelectorAll("button.active")].map(b => b.textContent); });
    document.querySelectorAll("[data-note]").forEach(t => { p[t.dataset.note + "_note"] = t.value; }); return p; };
  $("#pl-save").onclick = async () => { try { await post("/api/workspace", { plan: collectPlan() }); sfx(window.sfxJapaneseChime); toast("Plan saved to the workspace."); } catch (e) { toast("⚠ " + e.message); } };
  $("#pl-src").onchange = () => post("/api/workspace", { plan: collectPlan() });
  const keys = ["currency", "target_audience", "reach_rate_pct", "conversion_rate_pct", "price", "variable_cost", "fixed_costs", "duration_weeks"];
  let isDemo = !!a.is_demo;
  const runCalc = async () => {
    const body = {}; keys.forEach(k => body[k] = k === "currency" ? $("#a-" + k).value : Number($("#a-" + k).value || 0));
    body.is_demo = isDemo && keys.every(k => k === "currency" || Number(DEMO[k]) === body[k]);
    try {
      const r = await post("/api/calc", body); const x = r.result, cur = body.currency;
      $("#formulas").innerHTML = r.formulas.map(([n, fm]) => `<div class="formula">${esc(n)} = ${esc(fm)}</div>`).join("");
      if (x.errors.length) { $("#calc-out").innerHTML = x.errors.map(e => `<p class="warn">✗ ${esc(e)}</p>`).join(""); return; }
      if (!body.target_audience) { $("#calc-out").innerHTML = `<p class="note">Enter a target audience and rates to see illustrative results.</p>`; return; }
      $("#calc-out").innerHTML = `${body.is_demo ? `<p class="warn">⚠ Showing DEMO assumptions. Replace them with researched figures before using the results.</p>` : ""}${x.warnings.map(w => `<p class="warn">⚠ ${esc(w)}</p>`).join("")}
        <div class="statgrid" style="grid-template-columns:repeat(5,1fr)"><div class="stat-box"><b>${fmt(x.reached)}</b><span>Reached people</span></div><div class="stat-box"><b>${fmt(x.customers)}</b><span>Customers</span></div>
        <div class="stat-box"><b>${cur} ${fmt(x.gross_revenue)}</b><span>Gross revenue</span></div><div class="stat-box"><b>${cur} ${fmt(x.contribution)}</b><span>Contribution</span></div>
        <div class="stat-box"><b style="color:${x.result_after_fixed < 0 ? "var(--kurama-red)" : "var(--naruto-gold)"}">${cur} ${fmt(x.result_after_fixed)}</b><span>Result after fixed costs</span></div></div>
        <div class="funnel mt">${[["Target audience", body.target_audience], ["Reached", x.reached], ["Customers", x.customers]].map(([l, v]) => `<div style="width:${Math.max(1, v / body.target_audience * 100)}%">${l}: ${fmt(v)}</div>`).join("")}</div>
        <p class="note">${esc(x.label)}${x.break_even_customers ? ` Break-even: about ${fmt(x.break_even_customers)} customers.` : ""}</p>`;
    } catch (e) { $("#calc-out").innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
  };
  keys.forEach(k => $("#a-" + k).onchange = runCalc);
  $("#pl-demo").onclick = () => { keys.forEach(k => $("#a-" + k).value = DEMO[k]); isDemo = true; runCalc(); };
  runCalc();
  $("#vp-sug").onclick = () => {
    const p = collectPlan(); const offer = (p.monetization[0] || p.distribution[0] || p.localization[0] || "the proposed offer");
    const s = { hypothesis: p.hypothesis, audience: "Indian fans reachable through one channel (e.g. a college club or creator community)",
      method: `Two-week landing-page / pre-order test for '${offer}', with one localized and one standard message (A/B).`, offer,
      metric: "Sign-up or pre-order rate per visitor; compare localized vs standard message.",
      threshold: "Decide the threshold before the test (e.g. pre-order rate above the conversion rate assumed in the calculator).",
      risks: "Small, self-selected sample; campus audience may not represent wider India; licensing not yet confirmed.", unknowns: "Willingness to pay at scale; regional differences; partner availability." };
    Object.entries(s).forEach(([k, v]) => $("#vp-" + k).value = v); toast("Suggested plan filled in — edit, then save.");
  };
  $("#vp-save").onclick = async () => { const v = {}; ["hypothesis", "audience", "method", "offer", "metric", "threshold", "risks", "unknowns"].forEach(k => v[k] = $("#vp-" + k).value);
    try { await post("/api/workspace", { validation_plan: v }); sfx(window.sfxJapaneseChime); toast("Validation plan saved."); } catch (e) { toast("⚠ " + e.message); } };
  const cautions = [];
  if (!f) cautions.push("No audience finding is attached — this plan is not evidence-led yet.");
  cautions.push("This is a hypothesis, not a validated business opportunity. Revenue figures depend entirely on the assumptions you enter.");
  nori({ cautions, guide: "Pick a starting point, choose offers, then test the economics with your own assumptions." });
}

/* ================================================================= BRIEF */
async function viewBrief(el) {
  const b = await api("/api/brief");
  const st = S.status || await api("/api/status");
  el.innerHTML = viewHead("Deliverable · Opportunity Brief", b.title, `Generated ${b.generated_at} from this workspace only. Decision support, not independent verification.`) +
  `<main class="grid"><section class="card span-12 no-print"><div class="row">
      <button class="btn" id="br-re">Regenerate</button><button class="btn ghost" id="br-save">Save brief to workspace</button>
      <a class="btn ghost" href="/api/brief.md">Download Markdown</a>${st.pdf_available ? `<a class="btn ghost" href="/api/brief.pdf">Download PDF</a>` : `<span class="note">PDF needs reportlab.</span>`}
      <button class="btn ghost" onclick="window.print()">Print</button></div>
      <div class="row mt-s"><span class="note" style="margin:0">Tabular exports:</span><a class="linklike" href="/api/export/aspects.csv">Aspect findings CSV</a>
        <a class="linklike" href="/api/export/trends.csv">Trend metrics CSV</a><a class="linklike" href="/api/export/assumptions.csv">Assumptions &amp; estimates CSV</a></div>
      <p class="note">To revise inputs: <a class="linklike" href="#/command">title</a> · <a class="linklike" href="#/audience">evidence &amp; themes</a> · <a class="linklike" href="#/lab">concept</a> · <a class="linklike" href="#/planner">offer, assumptions, test</a></p></section>
    ${Object.entries(b.sections).map(([h, items], i) => `<section class="card span-12 brief-sec ${h === "Risks and limitations" ? "risk" : ""}"><h2 style="font-size:18px">${i + 1}. ${esc(h)}</h2><ul class="mt-s">${items.map(x => `<li>${esc(x)}</li>`).join("")}</ul></section>`).join("")}
  </main>`;
  $("#br-re").onclick = () => { route(); toast("Brief regenerated from the current workspace."); };
  $("#br-save").onclick = async () => { try { await api("/api/brief/save", { method: "POST" }); sfx(window.sfxJapaneseChime); toast("Brief saved to the workspace."); } catch (e) { toast("⚠ " + e.message); } };
  document.querySelectorAll('a[href^="/api/export/"]').forEach(a => a.onclick = async ev => {
    ev.preventDefault(); const r = await fetch(a.href); if (!r.ok) return toast("Nothing to export yet for this section.");
    const blob = await r.blob(); const u = URL.createObjectURL(blob); const t = document.createElement("a"); t.href = u; t.download = a.href.split("/").pop(); t.click(); URL.revokeObjectURL(u); });
  nori(b.gaps.length ? { cautions: [`This brief has ${b.gaps.length} evidence gap(s), listed under Risks and limitations.`] } : { discoveries: ["Every section has supporting inputs. It is still a set of hypotheses for validation."] });
}

/* ================================================================== DATA */
async function viewData(el) {
  const s = await api("/api/status"); S.status = s;
  el.innerHTML = viewHead("Transparency · Data & Methods", "Where every number comes from", "Files, coverage, imports, methods and licences.") +
  `<main class="grid"><section class="card span-12">${statusHtml(s)}</section>
    <section class="card span-6"><h2>Recent imports</h2>${s.import_log.length ? `<div class="tbl-wrap mt"><table class="tbl"><thead><tr><th>When</th><th>Kind</th><th>File</th><th>Valid</th><th>Read</th></tr></thead><tbody>
      ${s.import_log.slice().reverse().map(e => `<tr><td>${esc((e.imported_at || "").slice(0, 16))}</td><td>${esc(e.kind)}</td><td>${esc(e.file)}</td><td class="num">${fmt(e.rows_valid)}</td><td class="num">${fmt(e.rows_read)}</td></tr>`).join("")}</tbody></table></div>` : "<p class='note'>No imports yet.</p>"}</section>
    <section class="card span-6"><h2>Methods</h2><ul class="mini-list mt">
      <li><b>Trend momentum</b> — recent window vs the preceding window of equal length (months for monthly data); % change only when the baseline mean ≥ 1 point; insufficient windows are not ranked; missing periods are never filled.</li>
      <li><b>Sentiment</b> — ${esc(s.sentiment_method)}.</li>
      <li><b>Aspects</b> — sentence keyword taxonomy + sentence sentiment, counted once per review.</li>
      <li><b>Hidden Gems</b> — ≥5 reviews, a mostly-praised aspect, and a criticised/divided aspect or ≥30% mixed/negative reviews. Contrast index is experimental.</li>
      <li><b>Concepts</b> — rules-based; no external AI. <b>Calculator</b> — transparent funnel from your assumptions.</li></ul>
      <p class="note">Commands: <code>python scripts/ingest.py status</code> · <code>trends …</code> · <code>reviews-kaggle data/raw/reviews.csv</code> · <code>audit-mal</code> · <code>analyse</code></p></section></main>`;
  nori({ guide: "I'll show you where this evidence comes from and what it can actually tell us. Every figure traces back to a file listed here." });
}

/* ================================================================ ROUTER */
const VIEWS = { command: viewCommand, radar: viewRadar, audience: viewAudience, gems: viewGems, lab: viewLab, planner: viewPlanner, brief: viewBrief, data: viewData };
async function route() {
  const name = (location.hash.replace(/^#\/?/, "").split("?")[0]) || "command";
  const fn = VIEWS[name] || viewCommand;
  document.querySelectorAll("#nav-links a").forEach(a => a.classList.toggle("on", a.dataset.view === name));
  $("#nav-mobile").value = VIEWS[name] ? name : "command";
  const el = $("#view");
  el.innerHTML = loading();
  try { await fn(el); }
  catch (e) {
    el.innerHTML = e.detail && e.detail.code === "catalog_missing"
      ? `<header class="hero">${catalogMissing({ catalog_error: e.detail.message, data_dir: e.detail.data_dir })}</header>`
      : `<div class="empty mt"><h3>Something went wrong</h3>${esc(e.message)}</div>`;
    nori({ cautions: [e.message] });
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}
window.addEventListener("hashchange", route);
$("#nav-mobile").onchange = e => location.hash = "#/" + e.target.value;
$("#btn-status").onclick = () => { sfx(window.sfxCrossSealSnap); openStatus(); };
document.querySelectorAll(".modal-overlay").forEach(m => m.addEventListener("click", e => { if (e.target === m) m.classList.remove("open"); }));
(async () => { try { await refreshWs(); } catch (e) { /* catalog may be missing */ } route(); })();
