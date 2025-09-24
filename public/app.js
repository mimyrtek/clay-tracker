const el = id => document.getElementById(id);

async function api(path, opts={}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    ...opts
  });
  if (!res.ok) {
    let msg = "Request failed";
    try { const j = await res.json(); msg = j.error || msg; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

let currentUser = null;
let editingId = null;

// Venue suggestions (persist per-browser)
const DEFAULT_VENUES = ["Cambridge","Eriswel Lodge","Flitwick Gun Glub","Grimthorpe","Sporting Targets"];
function loadVenueChoices(){
  const saved = JSON.parse(localStorage.getItem("ct-venues")||"[]");
  const set = new Set([...DEFAULT_VENUES, ...saved]);
  const list = Array.from(set).sort((a,b)=>a.localeCompare(b, undefined, {sensitivity:"base"}));
  const dl = document.getElementById("venue-list");
  if (!dl) return;
  dl.innerHTML = list.map(v=>`<option value="${escapeHtml(v)}"></option>`).join("");
}
function rememberVenue(v){
  if(!v) return;
  const saved = new Set(JSON.parse(localStorage.getItem("ct-venues")||"[]"));
  if(!saved.has(v)){
    saved.add(v);
    localStorage.setItem("ct-venues", JSON.stringify(Array.from(saved)));
    loadVenueChoices();
  }
}

async function refreshAuth() {
  const { user } = await api("/api/me");
  currentUser = user;
  if (user) {
    el("who").textContent = `Signed in as ${user.name || user.username}`;
    el("login").style.display = "none";
    el("logout").style.display = "";
    el("add").disabled = false;
  } else {
    el("who").textContent = "Not signed in";
    el("login").style.display = "";
    el("logout").style.display = "none";
    el("add").disabled = true;
  }
  return user;
}

async function loadScores() {
  try {
    const { items } = await api("/api/scores");
    const box = el("recent"); box.innerHTML = "";
    if (!items.length) { box.innerHTML = `<div class="muted">No scores yet. Add your first one!</div>`; renderStats([]); return; }
    renderStats(items);

    items.forEach(s => {
      const pct = Math.round((s.score / s.total) * 100);
      const wrap = document.createElement("div");
      wrap.className = "recent-item";
      wrap.innerHTML = `
        <div class="recent-head">
          <div>
            <div class="recent-title">${escapeHtml(s.venue)} ${s.score===s.total ? "⭐" : ""}</div>
            <div class="recent-meta">${fmtDate(s.date)} • ${escapeHtml(s.discipline)} • ${escapeHtml(s.name || s.username)}</div>
            ${s.notes ? `<div class="recent-meta" style="margin-top:4px">${escapeHtml(s.notes)}</div>` : ""}
          </div>
          <div class="recent-right">
            <div style="font-weight:800">${s.score}/${s.total}</div>
            <div class="recent-meta">${pct}%</div>
          </div>
        </div>
      `;
      if (currentUser && currentUser.username === s.username) {
        const actions = document.createElement("div");
        actions.className = "actions";
        const eBtn = document.createElement("button");
        eBtn.className = "btn ghost small"; eBtn.textContent = "Edit";
        eBtn.onclick = () => populateFormForEdit(s);
        const dBtn = document.createElement("button");
        dBtn.className = "btn danger small"; dBtn.textContent = "Delete";
        dBtn.onclick = async () => { if (!confirm("Delete this score?")) return; await api(`/api/scores/${s.id}`, { method:"DELETE" }); loadScores(); resetForm(); };
        actions.appendChild(eBtn); actions.appendChild(dBtn);
        wrap.appendChild(actions);
      }
      box.appendChild(wrap);
    });
  } catch { el("recent").innerHTML = `<div class="muted">Login to see scores.</div>`; renderStats([]); }
}

function renderStats(items) {
  const stats = el("stats");
  const now = new Date();
  const m = now.getMonth(), y = now.getFullYear();
  const lm = new Date(y, m - 1, 1);
  const thisMonth = items.filter(s => { const d=new Date(s.date); return d.getMonth()===m && d.getFullYear()===y; });
  const lastMonth = items.filter(s => { const d=new Date(s.date); return d.getMonth()===lm.getMonth() && d.getFullYear()===lm.getFullYear(); });
  const avg = arr => arr.length ? (arr.reduce((n, s) => n + s.score, 0) / arr.length) : 0;
  const mAvg = avg(thisMonth), lmAvg = avg(lastMonth), diff = +(mAvg - lmAvg).toFixed(1);
  const best = items.reduce((b, s) => s.score > (b?.score ?? -1) ? s : b, null);
  stats.innerHTML = `
    <div class="stat"><div class="k">This Month</div><div class="v">${mAvg.toFixed(1)} avg</div></div>
    <div class="stat"><div class="k">Total Rounds</div><div class="v">${items.length}</div></div>
    <div class="stat"><div class="k">Best Score</div><div class="v" style="color:var(--green)">${best ? `${best.score}/${best.total}` : '0/100'}</div></div>
    <div class="stat"><div class="k">Improvement</div><div class="v" style="color:${diff>0?'var(--green)':'inherit'}">${diff>0?`+${diff}`:diff}</div></div>
  `;
}

function populateFormForEdit(s) {
  editingId = s.id;
  el("date").value = s.date;
  el("venue").value = s.venue;
  el("discipline").value = s.discipline;
  el("score").value = s.score;
  el("total").value = s.total;
  el("notes").value = s.notes || "";
  el("add").textContent = "Save Changes";
  el("cancel-edit").style.display = "";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function resetForm() {
  editingId = null;
  el("date").value = new Date().toISOString().slice(0,10);
  el("venue").value = "";
  el("discipline").value = "English Sporting";
  el("score").value = "";
  el("total").value = 100;
  el("notes").value = "";
  el("add").textContent = "Add Score";
  el("cancel-edit").style.display = "none";
}

// Leaderboard
async function loadLeaderboard() {
  const { items } = await api("/api/leaderboard");
  const box = el("leaderboard"); box.innerHTML = "";
  if (!items.length) return box.innerHTML = `<div class="muted">No scores yet</div>`;
  items.forEach((u,i)=>{
    const medal = ["🥇","🥈","🥉"][i] || (i+1)+".";
    const row = document.createElement("div");
    row.className = "recent-item";
    row.innerHTML = `<div class="row" style="justify-content:space-between;width:100%"><div>${medal} <strong>${escapeHtml(u.name||u.username)}</strong> <span class="muted">(${u.round_count} rounds)</span></div><div><strong>${u.avg_pct ?? 0}%</strong></div></div>`;
    box.appendChild(row);
  });
}

// Analytics (multi-user)
let progressChart = null;
async function loadAnalytics() {
  const { items } = await api("/api/analytics");
  const ctx = document.getElementById("progress-chart").getContext("2d");
  const groups = {};
  items.forEach(r => {
    const key = r.name || r.username;
    if (!groups[key]) groups[key] = [];
    groups[key].push({ x: r.date, y: +(r.score / r.total * 100).toFixed(1) });
  });
  const palette = ["#1f6feb","#d97706","#059669","#dc2626","#9333ea","#0284c7","#16a34a","#ef4444","#0ea5e9","#f59e0b"];
  const datasets = Object.entries(groups).map(([label, data], i) => ({
    label, data,
    borderColor: palette[i % palette.length],
    backgroundColor: "transparent",
    fill:false, tension:.25, pointRadius:2
  }));
  if (progressChart) progressChart.destroy();
  progressChart = new Chart(ctx, {
    type: "line",
    data: { datasets },
    options: {
      responsive: true,
      scales: {
        x: { type: "time", time: { unit: "day" } },
        y: { beginAtZero: true, max: 100, ticks: { callback:v=>v+"%" } }
      },
      plugins: { legend: { position: "bottom" } }
    }
  });
}

// Tabs & Main
function showTab(tab){
  const map = { dashboard:"view-dashboard", analytics:"view-analytics", leaderboard:"view-leaderboard" };
  Object.values(map).forEach(id => el(id).style.display = "none");
  el(map[tab]).style.display = "";
  ["dashboard","analytics","leaderboard"].forEach(t => document.getElementById("tab-"+t).classList.toggle("active", t===tab));
  if (tab === "analytics") loadAnalytics();
  if (tab === "leaderboard") loadLeaderboard();
}

async function main(){
  el("date").value = new Date().toISOString().slice(0,10);
  loadVenueChoices();

  el("login").onclick = async () => {
    const username = prompt("Username:"); if (!username) return;
    const password = prompt("Password:"); if (!password) return;
    try { await api("/api/auth/login", { method:"POST", body: JSON.stringify({ username, password }) }); }
    catch(e){ return alert(e.message || "Login failed"); }
    await refreshAuth(); loadScores();
  };
  el("logout").onclick = async () => { await api("/api/auth/logout", { method:"POST" }); await refreshAuth(); el("recent").innerHTML=""; el("stats").innerHTML=""; resetForm(); };

  el("add").onclick = async () => {
    if (!currentUser) return alert("Please login first.");
    const payload = {
      date: el("date").value?.trim(),
      venue: el("venue").value?.trim(),
      discipline: el("discipline").value,
      score: Number(el("score").value),
      total: Number(el("total").value),
      notes: el("notes").value?.trim()
    };
    if (!payload.date || !payload.venue || !payload.discipline || Number.isNaN(payload.score) || Number.isNaN(payload.total)) return alert("Fill all fields");
    if (payload.score < 0 || payload.score > payload.total) return alert("Score must be between 0 and total");
    if (editingId) {
      await api(`/api/scores/${editingId}`, { method:"PUT", body: JSON.stringify(payload) });
    } else {
      await api("/api/scores", { method:"POST", body: JSON.stringify(payload) });
    }
    rememberVenue(payload.venue);
    resetForm();
    loadScores();
  };
  el("cancel-edit").onclick = resetForm;

  document.getElementById("tab-dashboard").onclick  = () => showTab("dashboard");
  document.getElementById("tab-analytics").onclick  = () => showTab("analytics");
  document.getElementById("tab-leaderboard").onclick= () => showTab("leaderboard");

  await refreshAuth();
  await loadScores();
}

function fmtDate(iso){ return new Date(iso).toLocaleDateString(undefined,{month:"short",day:"numeric"}); }
function escapeHtml(s){ return String(s||"").replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }

document.addEventListener("DOMContentLoaded", main);
