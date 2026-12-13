"use strict";

const DATA = JSON.parse(document.getElementById("data").textContent);
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem("rp:" + k);
      return v === null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    localStorage.setItem("rp:" + k, JSON.stringify(v));
  },
  del(k) {
    localStorage.removeItem("rp:" + k);
  },
};

const side = $("#side");
const main = $("#main");
const drills = DATA.pages.filter((p) => p.drill);
const RUBRIC_TOTAL = DATA.rubric.groups.reduce((n, g) => n + g.items.length, 0);
let unlocked = null; // decrypted private pages
const allPages = () => [...DATA.pages, ...(unlocked || [])];

const LOCK = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/></svg>';
const OPEN = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 4.9-.7"/></svg>';

if (window.mermaid) {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    themeVariables: {
      fontFamily: "DM Sans, system-ui, sans-serif",
      fontSize: "14px",
      primaryColor: "#FFFFFF",
      primaryBorderColor: "#C9B9AB",
      primaryTextColor: "#2A2420",
      secondaryColor: "#E4F1FD",
      tertiaryColor: "#EEE9FB",
      lineColor: "#6E6259",
      edgeLabelBackground: "#FFF9F3",
      attributeBackgroundColorOdd: "#FFFFFF",
      attributeBackgroundColorEven: "#FFF9F3",
    },
  });
}
function drawDiagrams(el) {
  const nodes = $$(".mermaid:not([data-processed]):not([data-queued])", el).filter((n) => n.offsetParent !== null);
  for (const n of nodes) n.setAttribute("data-queued", "");
  if (window.mermaid && nodes.length) mermaid.run({ nodes }).catch((e) => console.error(e));
}

// ---------- scores ----------
const attempts = (id) => store.get("attempts:" + id, []);
const best = (id) => attempts(id).reduce((m, a) => Math.max(m, a.score), -1);

// ---------- sidebar ----------
function renderSide(activeId) {
  const link = (p, extra = "") =>
    `<a href="#/${p.id}" class="${p.id === activeId ? "on" : ""}">${p.num ? `<span class="num">${p.num}</span>` : ""}<span class="t">${h(p.title)}</span>${extra}</a>`;
  let html = `<a class="brand" href="#/overview"><span class="mark"></span><span><b>Recura</b><small>final round</small></span></a>`;
  html += link(DATA.pages[0]);
  for (const g of ["Prep", "Practice", "Know"]) {
    html += `<div class="grp">${g}</div>`;
    for (const p of DATA.pages.filter((x) => x.group === g)) {
      const b = p.drill ? best(p.id) : -1;
      html += link(p, p.drill ? `<span class="best">${b < 0 ? "–" : b}</span>` : "");
    }
  }
  if (DATA.locked) {
    html += `<div class="grp">Private ${unlocked ? OPEN : LOCK}</div>`;
    for (const s of DATA.locked.stubs) html += link(s, unlocked ? "" : LOCK);
  }
  const built = new Date(DATA.built);
  html += `<div class="foot">Updated ${built.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>`;
  side.innerHTML = html;
}

// ---------- tasks (checkbox lists) ----------
function wireTasks(el, pageId) {
  for (const box of $$('li input[type="checkbox"]', el)) {
    const li = box.closest("li");
    const key = `task:${pageId}:${li.textContent.trim().slice(0, 100)}`;
    box.disabled = false;
    box.checked = store.get(key, false);
    li.classList.add("task");
    li.classList.toggle("done", box.checked);
    box.addEventListener("change", () => {
      store.set(key, box.checked);
      li.classList.toggle("done", box.checked);
      const count = $("[data-count]", main);
      if (count) count.textContent = taskCount(el);
    });
    li.addEventListener("click", (e) => {
      if (e.target === box || e.target.closest("a")) return;
      box.click();
    });
  }
}
function taskCount(el) {
  const boxes = $$('li input[type="checkbox"]', el);
  return `${boxes.filter((b) => b.checked).length} of ${boxes.length}`;
}

// ---------- overview ----------
function countdown() {
  const start = new Date(DATA.meta.start).getTime();
  const end = new Date(DATA.meta.end).getTime();
  const now = Date.now();
  if (now >= end) return { big: "Done", sub: "The interview is over" };
  if (now >= start) return { big: "Now", sub: "The interview is on" };
  const m = Math.floor((start - now) / 60000);
  const d = Math.floor(m / 1440);
  const hh = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  const big = d > 0 ? `${d} d ${hh} h` : `${hh} h ${mm} min`;
  return { big, sub: "until the interview" };
}

function renderOverview(p) {
  const M = DATA.meta;
  const total = M.plan.reduce((n, s) => n + s.min, 0);
  const cd = countdown();
  const plan = M.plan
    .map(
      (s) =>
        `<a class="seg ${s.stage ? "scored" : ""}" style="flex:${s.min}" href="#/game-plan/${s.anchor}" title="${h(s.label)}: ${s.min} min"><b>${h(s.label)}</b><span>${s.min} min</span></a>`,
    )
    .join("");
  const rows = drills
    .map((d) => {
      const a = attempts(d.id);
      const b = best(d.id);
      const pct = b < 0 ? 0 : (b / RUBRIC_TOTAL) * 100;
      const last = a.length ? new Date(a.at(-1).at).toLocaleDateString([], { weekday: "short" }) : "";
      return `<a class="prow" href="#/${d.id}">
        <span class="num">${d.num}</span><span class="t">${h(d.title)}</span>
        <span class="bar"><span class="fill" style="width:${pct}%"></span><span class="tick" style="left:${(DATA.rubric.strong / RUBRIC_TOTAL) * 100}%"></span></span>
        <span class="sc">${b < 0 ? "–" : `${b}/${RUBRIC_TOTAL}`}</span>
        <span class="tries">${a.length ? `${a.length} ${a.length === 1 ? "try" : "tries"} · ${last}` : "not yet"}</span>
      </a>`;
    })
    .join("");
  const priv = DATA.locked
    ? `<section class="card priv">
        <div class="ph">${unlocked ? OPEN : LOCK}<b>Private</b></div>
        ${
          unlocked
            ? `<div class="plinks">${unlocked.map((u) => `<a href="#/${u.id}">${h(u.title)}</a>`).join("")}</div>`
            : unlockForm()
        }
      </section>`
    : "";

  main.innerHTML = `<div class="ov">
    <section class="card hero">
      <div class="count"><span class="big" id="cd">${cd.big}</span><span class="sub" id="cdsub">${cd.sub}</span></div>
      <dl class="facts">
        <div><dt>When</dt><dd>${h(M.when)}</dd></div>
        <div><dt>Where</dt><dd><a href="${M.mapUrl}" target="_blank" rel="noopener">${h(M.place)}</a></dd></div>
        <div><dt>Format</dt><dd>${h(M.format)}</dd></div>
        <div><dt>Panel</dt><dd>${M.panel.map((x) => `${h(x.name)} <span class="role">${h(x.role)}</span>`).join("<br>")}</dd></div>
      </dl>
    </section>
    <section class="card sixty">
      <div class="ch"><b>The 60 minutes</b><span class="hint">Scored stages are tinted. Click one for the plan.</span></div>
      <div class="segs">${plan}</div>
    </section>
    <div class="cols">
      <section class="card prep">
        <div class="ch"><b>Prep plan</b><span class="hint" data-count></span></div>
        <div class="prepbody">${p.prep}</div>
      </section>
      <div class="stack">
        <section class="card practice">
          <div class="ch"><b>Practice</b><span class="hint">Best score · strong is ${DATA.rubric.strong}+</span></div>
          ${rows}
        </section>
        ${priv}
      </div>
    </div>
    <section class="card idea">${p.idea}</section>
  </div>`;
  const prep = $(".prepbody", main);
  wireTasks(prep, "overview");
  $("[data-count]", main).textContent = taskCount(prep);
  wireUnlock();
}
setInterval(() => {
  const el = $("#cd");
  if (!el) return;
  const cd = countdown();
  el.textContent = cd.big;
  $("#cdsub").textContent = cd.sub;
}, 30000);

// ---------- drill pages ----------
const timers = {}; // id -> { acc: ms, since: ms | null }
const drafts = {}; // id -> { checks: bool[], note: string }
const elapsed = (t) => t.acc + (t.since ? Date.now() - t.since : 0);
const STAGES = [
  { name: "Requirements", until: 10 },
  { name: "Data model", until: 25 },
  { name: "Architecture and data flow", until: 45 },
];

function renderDrill(p, reveal) {
  const t = (timers[p.id] ||= { acc: 0, since: null });
  const d = (drafts[p.id] ||= { checks: Array(RUBRIC_TOTAL).fill(false), note: "", must: {}, open: {} });
  let i = 0;
  const groups = DATA.rubric.groups
    .map(
      (g) =>
        `<div class="rg"><div class="rgn">${h(g.name)}</div>${g.items
          .map((it) => {
            const k = i++;
            return `<label class="ri"><input type="checkbox" data-k="${k}" ${d.checks[k] ? "checked" : ""}><span>${it}</span></label>`;
          })
          .join("")}</div>`,
    )
    .join("");
  main.innerHTML = `<div class="drillpage">
    <article class="doc">
      ${
        p.staged
          ? p.html
          : `${p.prompt}
      <div class="reveal ${reveal ? "gone" : ""}"><button class="btn primary" id="show">Show worked answer</button><span>Do the problem aloud first. Then open the answer and score yourself.</span></div>
      <div class="answer" ${reveal ? "" : "hidden"}>${p.html}</div>`
      }
    </article>
    <aside class="rail">
      <section class="card timer">
        <div class="clock" id="clock">00:00</div>
        <div class="stage" id="stage"></div>
        <div class="sbar">${STAGES.map((s, j) => `<span style="flex:${s.until - (j ? STAGES[j - 1].until : 0)}"><i></i></span>`).join("")}</div>
        <div class="btns"><button class="btn primary" id="tgo"></button><button class="btn" id="treset">Reset</button></div>
      </section>
      <section class="card score">
        <div class="ch"><b>Score</b><span class="total"><b id="sc">0</b>/${RUBRIC_TOTAL}</span></div>
        ${groups}
        <textarea id="note" rows="2" placeholder="What to fix next time">${h(d.note)}</textarea>
        <button class="btn primary wide" id="save">Save attempt</button>
      </section>
      <section class="card tries" id="tries"></section>
    </aside>
  </div>`;

  const answer = $(".answer", main);
  if (p.staged) wireChecks(d);
  else
    $("#show").addEventListener("click", () => {
      answer.hidden = false;
      $(".reveal", main).classList.add("gone");
      drawDiagrams(answer);
    });
  const sc = () => ($("#sc").textContent = d.checks.filter(Boolean).length);
  for (const box of $$(".ri input", main)) {
    box.addEventListener("change", () => {
      d.checks[+box.dataset.k] = box.checked;
      sc();
    });
  }
  sc();
  $("#note").addEventListener("input", (e) => (d.note = e.target.value));
  $("#tgo").addEventListener("click", () => {
    if (t.since) {
      t.acc = elapsed(t);
      t.since = null;
    } else t.since = Date.now();
    tick();
  });
  $("#treset").addEventListener("click", () => {
    t.acc = 0;
    t.since = null;
    tick();
  });
  $("#save").addEventListener("click", () => {
    const list = attempts(p.id);
    const mins = Math.round(elapsed(t) / 60000);
    list.push({ at: new Date().toISOString(), score: d.checks.filter(Boolean).length, mins, note: d.note.trim(), checks: d.checks });
    store.set("attempts:" + p.id, list);
    drafts[p.id] = { checks: Array(RUBRIC_TOTAL).fill(false), note: "", must: {}, open: d.open };
    t.acc = 0;
    t.since = null;
    renderDrill(p, Boolean(answer && !answer.hidden));
    renderSide(p.id);
    flash($("#tries"));
  });
  renderTries(p);
  tick();
  if (reveal && answer) drawDiagrams(answer);
}

// Staged drills: each <details class="check"> holds one stage's must-haves and answer.
// Open panels and ticked must-haves last until the attempt is saved.
function wireChecks(d) {
  $$("details.check", main).forEach((det, j) => {
    det.open = Boolean(d.open[j]);
    det.addEventListener("toggle", () => {
      d.open[j] = det.open;
      if (det.open) drawDiagrams(det);
    });
  });
  $$('details.check li input[type="checkbox"]', main).forEach((box, k) => {
    const li = box.closest("li");
    box.disabled = false;
    box.checked = Boolean(d.must[k]);
    li.classList.add("task");
    li.classList.toggle("done", box.checked);
    box.addEventListener("change", () => {
      d.must[k] = box.checked;
      li.classList.toggle("done", box.checked);
    });
    li.addEventListener("click", (e) => {
      if (e.target === box || e.target.closest("a")) return;
      box.click();
    });
  });
}

let undo = null;
function renderTries(p) {
  const el = $("#tries");
  const list = attempts(p.id);
  const head = `<div class="ch"><b>Tries</b>${undo && undo.id === p.id ? `<button class="link" id="undo">Undo remove</button>` : ""}</div>`;
  el.innerHTML =
    head +
    (list.length
      ? list
          .map(
            (a, j) => `<div class="try"><span class="sc">${a.score}/${RUBRIC_TOTAL}</span><span class="when">${new Date(a.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}${a.mins ? ` · ${a.mins} min` : ""}</span><button class="x" data-j="${j}" title="Remove this try">×</button>${a.note ? `<div class="tn">${h(a.note)}</div>` : ""}</div>`,
          )
          .reverse()
          .join("")
      : `<div class="empty">No tries yet.</div>`);
  for (const x of $$(".x", el)) {
    x.addEventListener("click", () => {
      const all = attempts(p.id);
      const [gone] = all.splice(+x.dataset.j, 1);
      store.set("attempts:" + p.id, all);
      undo = { id: p.id, j: +x.dataset.j, item: gone };
      renderTries(p);
      renderSide(p.id);
    });
  }
  const u = $("#undo", el);
  if (u)
    u.addEventListener("click", () => {
      const all = attempts(p.id);
      all.splice(undo.j, 0, undo.item);
      store.set("attempts:" + p.id, all);
      undo = null;
      renderTries(p);
      renderSide(p.id);
    });
}

function tick() {
  const clock = $("#clock");
  if (!clock) return;
  const { id } = parseHash();
  const t = timers[id];
  if (!t) return;
  const ms = elapsed(t);
  const min = ms / 60000;
  clock.textContent = `${String(Math.floor(min)).padStart(2, "0")}:${String(Math.floor((ms / 1000) % 60)).padStart(2, "0")}`;
  const stage = STAGES.find((s) => min < s.until);
  const st = $("#stage");
  st.textContent = stage ? stage.name : "Over time";
  $(".timer", main).classList.toggle("over", !stage);
  $$(".sbar i", main).forEach((bar, j) => {
    const from = j ? STAGES[j - 1].until : 0;
    const span = STAGES[j].until - from;
    bar.style.width = `${Math.max(0, Math.min(1, (min - from) / span)) * 100}%`;
  });
  $("#tgo").textContent = t.since ? "Pause" : ms ? "Resume" : "Start";
}
setInterval(tick, 250);

function flash(el) {
  el.classList.remove("flash");
  void el.offsetWidth;
  el.classList.add("flash");
}

// ---------- private pages ----------
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function decrypt(pass) {
  const L = DATA.locked;
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: b64(L.salt), iterations: L.iter, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(L.iv) }, key, b64(L.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
function unlockForm() {
  return `<form class="unlock"><input type="password" placeholder="Passphrase" autocomplete="current-password" required><button class="btn primary">Unlock</button><span class="err" hidden>Wrong passphrase.</span></form>`;
}
function wireUnlock() {
  const f = $(".unlock", main);
  if (!f) return;
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pass = $("input", f).value;
    try {
      unlocked = await decrypt(pass);
      store.set("pass", pass);
      go();
    } catch {
      $(".err", f).hidden = false;
    }
  });
}

// ---------- router ----------
function parseHash() {
  const m = location.hash.match(/^#\/([^/]+)(?:\/(.+))?$/);
  return m ? { id: m[1], anchor: m[2] ? decodeURIComponent(m[2]) : null } : { id: "overview", anchor: null };
}
function go() {
  const { id, anchor } = parseHash();
  const page = allPages().find((p) => p.id === id);
  const stub = !page && DATA.locked && DATA.locked.stubs.find((s) => s.id === id);
  renderSide(id);
  main.scrollTop = 0;
  if (page && page.id === "overview") renderOverview(page);
  else if (page && page.drill) renderDrill(page, Boolean(anchor));
  else if (page) {
    main.innerHTML = `<article class="doc">${page.html}</article>`;
    if (page.tasks) wireTasks(main, page.id);
  } else if (stub) {
    main.innerHTML = `<div class="locked card">${LOCK}<h2>${h(stub.title)}</h2><p>This page is private. Enter the passphrase to open it.</p>${unlockForm()}</div>`;
    wireUnlock();
    $(".unlock input", main).focus();
  } else {
    location.hash = "#/overview";
    return;
  }
  drawDiagrams(main);
  document.title = `${page ? page.title : stub ? stub.title : ""} · Recura final round`;
  if (anchor) {
    const el = document.getElementById(anchor);
    const det = el && el.closest("details");
    if (det) det.open = true;
    if (el) main.scrollTop = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop - 16;
  }
}
window.addEventListener("hashchange", go);
window.addEventListener("beforeprint", () => {
  for (const det of $$("details", main)) det.open = true;
});
window.addEventListener("storage", () => go());

(async () => {
  const saved = store.get("pass", null);
  if (DATA.locked && saved) {
    try {
      unlocked = await decrypt(saved);
    } catch {
      store.del("pass");
    }
  }
  go();
})();
