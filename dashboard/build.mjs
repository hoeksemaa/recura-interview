// Builds the dashboard: one static site in dashboard/dist from the repo's markdown files.
// Pages in private/ (git-ignored) are encrypted with the passphrase in private/.passphrase.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
import { join, dirname, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, pbkdf2Sync, createCipheriv } from "node:crypto";
import { Marked } from "marked";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const out = join(here, "dist");

const META = {
  title: "Recura final round",
  start: "2026-12-14T14:00:00-05:00",
  end: "2026-12-14T15:00:00-05:00",
  when: "Mon, Dec 14 · 2:00–3:00 pm ET",
  place: "300 Kent Ave, Suite 609, Brooklyn",
  mapUrl: "https://maps.google.com/?q=300+Kent+Ave+Suite+609+Brooklyn+NY+11249",
  format: "System design · collaborative whiteboard · 60 min",
  panel: [
    { name: "Jake Zegil", role: "CTO, Recura" },
    { name: "Daniel Gavidia", role: "Engineering Manager" },
    { name: "Peter Boling", role: "Software Engineer" },
  ],
  // The 60 minutes, from game-plan.md. Anchors point into that page.
  plan: [
    { label: "Intros", min: 5, anchor: "time-budget" },
    { label: "Requirements", min: 10, anchor: "stage-1-requirements-10-min", stage: true },
    { label: "Data model", min: 15, anchor: "stage-2-data-model-15-min", stage: true },
    { label: "Architecture and data flow", min: 20, anchor: "stage-3-architecture-and-data-flow-20-min", stage: true },
    { label: "Deep dive", min: 5, anchor: "deep-dive-5-min" },
    { label: "Your questions", min: 5, anchor: "phrases" },
  ],
};

const PAGES = [
  { id: "overview", file: "README.md", title: "Overview" },
  { id: "process", file: "process.md", title: "Process", group: "Prep" },
  { id: "game-plan", file: "game-plan.md", title: "Game plan", group: "Prep" },
  { id: "day-of", file: "day-of.md", title: "Day of", group: "Prep", tasks: true },
  { id: "drill", file: "practice/README.md", title: "How to drill", group: "Practice" },
  { id: "p01", file: "practice/01-unified-inbox.md", title: "Unified inbox", num: "01", group: "Practice", drill: true },
  { id: "p02", file: "practice/02-automations.md", title: "Automations", num: "02", group: "Practice", drill: true },
  { id: "p03", file: "practice/03-reminders.md", title: "Reminders", num: "03", group: "Practice", drill: true },
  { id: "p04", file: "practice/04-ai-receptionist.md", title: "AI receptionist", num: "04", group: "Practice", drill: true },
  { id: "p05", file: "practice/05-booking.md", title: "Booking", num: "05", group: "Practice", drill: true },
  { id: "p06", file: "practice/06-patient-portal.md", title: "Patient portal", num: "06", group: "Practice", drill: true, staged: true },
  { id: "company", file: "company.md", title: "Company", group: "Know" },
  { id: "primer", file: "primer.md", title: "Primer", group: "Know" },
];
const PRIVATE = [
  { id: "intel", file: "private/intel.md", title: "Intel" },
  { id: "panel", file: "private/panel.md", title: "Panel" },
  { id: "notes", file: "private/notes.md", title: "Notes" },
];
const fileToId = Object.fromEntries([...PAGES, ...PRIVATE].map((p) => [p.file, p.id]));

// GitHub-style heading slugs, so links written for GitHub also work here.
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

let current = null; // the page that the parser is rendering now
function resolveHref(href) {
  if (/^(https?:|mailto:)/.test(href)) return { href, external: true };
  const [path, anchor] = href.split("#");
  if (!path) return { href: `#/${current.id}/${anchor}` };
  let target = posix.normalize(posix.join(posix.dirname(current.file), path));
  if (target.endsWith("/")) target += "README.md";
  if (!target.endsWith(".md")) target += "/README.md";
  const id = fileToId[target];
  if (!id) return { href: `https://github.com/hoeksemaa/recura-interview/blob/main/${target}`, external: true };
  return { href: anchor ? `#/${id}/${anchor}` : `#/${id}` };
}

const marked = new Marked({ gfm: true });
marked.use({
  renderer: {
    heading({ tokens, depth, text }) {
      return `<h${depth} id="${slug(text)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
    },
    link({ href, tokens }) {
      const r = resolveHref(href);
      const text = this.parser.parseInline(tokens);
      return r.external
        ? `<a href="${r.href}" target="_blank" rel="noopener">${text}</a>`
        : `<a href="${r.href}">${text}</a>`;
    },
    code({ text, lang }) {
      if (lang === "mermaid") return `<div class="mermaid">${esc(text)}</div>\n`;
      return `<pre><code>${esc(text)}</code></pre>\n`;
    },
    table(token) {
      // Wrap tables so wide ones scroll inside the article, not the page.
      const header = token.header.map((c) => `<th>${this.parser.parseInline(c.tokens)}</th>`).join("");
      const rows = token.rows
        .map((r) => `<tr>${r.map((c) => `<td>${this.parser.parseInline(c.tokens)}</td>`).join("")}</tr>`)
        .join("\n");
      return `<div class="table"><table><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table></div>\n`;
    },
  },
});

function render(page, md) {
  current = page;
  return marked.parse(md);
}

// Split markdown into "## " sections: { heading: markdown }.
function sections(md) {
  const outp = {};
  let name = "_top";
  for (const line of md.split("\n")) {
    const m = line.match(/^## (.+)$/);
    if (m) name = m[1].trim();
    else outp[name] = (outp[name] || "") + line + "\n";
  }
  return outp;
}

const read = (f) => readFileSync(join(root, f), "utf8");

function buildPage(p) {
  const md = read(p.file);
  const page = { id: p.id, title: p.title, group: p.group || null, num: p.num || null };
  if (p.tasks) page.tasks = true;
  if (p.id === "overview") {
    const s = sections(md);
    page.prep = render(p, s["Prep schedule"]);
    page.idea = render(p, s["The one idea to keep"]);
  } else if (p.drill && p.staged) {
    // Staged drill: each stage has a task, then a <details class="check"> with its answer.
    page.drill = true;
    page.staged = true;
    page.html = render(p, md);
  } else if (p.drill) {
    const cut = md.search(/^\*\*The hard part:\*\*/m);
    page.drill = true;
    page.prompt = render(p, md.slice(0, cut));
    page.html = render(p, md.slice(cut));
  } else {
    page.html = render(p, md);
  }
  return page;
}

// The self-score checklist from practice/README.md, for the score card on each drill page.
function rubric() {
  current = PAGES.find((p) => p.id === "drill");
  const md = sections(read("practice/README.md"))["Self-score checklist"];
  const groups = [];
  for (const line of md.split("\n")) {
    const g = line.match(/^\*\*(.+)\*\*$/);
    const item = line.match(/^- \[ \] (.+)$/);
    if (g) groups.push({ name: g[1], items: [] });
    else if (item) groups.at(-1).items.push(marked.parseInline(item[1]));
  }
  const strong = Number((md.match(/A score of (\d+)/) || [])[1] || 14);
  return { groups, strong };
}

function encryptPrivate() {
  const passFile = join(root, "private", ".passphrase");
  if (!existsSync(passFile) || !PRIVATE.every((p) => existsSync(join(root, p.file)))) {
    console.log("No private/ pages or passphrase: the dashboard ships without locked pages.");
    return null;
  }
  const pages = PRIVATE.map((p) => ({ id: p.id, title: p.title, group: "Private", html: render(p, read(p.file)) }));
  const pass = readFileSync(passFile, "utf8").trim();
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const iter = 310000;
  const key = pbkdf2Sync(pass, salt, iter, 32, "sha256");
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(pages), "utf8"), c.final(), c.getAuthTag()]);
  return {
    stubs: PRIVATE.map((p) => ({ id: p.id, title: p.title })),
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    ct: ct.toString("base64"),
    iter,
  };
}

const data = {
  meta: META,
  pages: PAGES.map(buildPage),
  rubric: rubric(),
  locked: encryptPrivate(),
  built: new Date().toISOString(),
};

mkdirSync(out, { recursive: true });
const json = JSON.stringify(data).replace(/</g, "\\u003c");
const html = read("dashboard/index.html").replace("/*DATA*/", json);
writeFileSync(join(out, "index.html"), html);
copyFileSync(join(here, "app.js"), join(out, "app.js"));
copyFileSync(join(here, "style.css"), join(out, "style.css"));
copyFileSync(join(root, "node_modules", "mermaid", "dist", "mermaid.min.js"), join(out, "mermaid.min.js"));
console.log(`Built ${data.pages.length} pages${data.locked ? ` + ${data.locked.stubs.length} locked` : ""} → dashboard/dist`);
