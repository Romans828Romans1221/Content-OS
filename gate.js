const fs = require("fs");
const path = require("path");
const { bannedProblems } = require("./scriptcheck");
const { FOLDERS } = require("./config");

const MIN_WORDS = 15;
const norm = (s) => String(s || "").toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9']+/g, " ").trim();
const wc = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

// Everything under the "## Final" heading, up to the next "## " heading, minus the placeholder line.
function finalSection(md) {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s*final\s*$/i.test(l.trim()));
  if (start < 0) return null;
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.filter((l) => !/^\(Write your version here.*\)\s*$/.test(l.trim())).join("\n").trim();
}

function check(dir) {
  const fPath = path.join(dir, "final.md");
  const pPath = path.join(dir, "content_package.json");
  if (!fs.existsSync(pPath)) return { ok: false, problems: ["no content_package.json"] };
  if (!fs.existsSync(fPath)) return { ok: false, problems: ["no final.md yet"] };
  const pkg = JSON.parse(fs.readFileSync(pPath, "utf8"));
  const text = finalSection(fs.readFileSync(fPath, "utf8"));
  if (text === null) return { ok: false, problems: ["final.md has no '## Final' heading"] };
  if (!text) return { ok: false, problems: ["the ## Final section is empty"] };
  const problems = [];
  const words = wc(text);
  if (words < MIN_WORDS) problems.push(`only ${words} words, the minimum is ${MIN_WORDS}`);
  const d = pkg.director || {};
  const copies = [d.script_body, [d.hook, d.script_body], [d.opener, d.hook, d.script_body], [d.opener, d.script_body]]
    .map((x) => norm(Array.isArray(x) ? x.join(" ") : x));
  if (copies.some((c) => c && c === norm(text))) problems.push("this is a copy of the AI draft, write your own version");
  problems.push(...bannedProblems({ hook: "", script_body: text }));
  if (problems.length) return { ok: false, problems };
  const textChanged = !pkg.final || pkg.final.text !== text;
  pkg.final = { text, words, checked_at: new Date().toISOString() };
  // Only move forward: a package that already has packs keeps its status unless your final text changed.
  if (!pkg.status || pkg.status === "draft" || textChanged) pkg.status = "final_written";
  fs.writeFileSync(pPath, JSON.stringify(pkg, null, 2));
  return { ok: true, words };
}

function main() {
  const arg = process.argv[2];
  const root = FOLDERS.ready;
  const dirs = arg
    ? [path.join(root, arg)]
    : fs.readdirSync(root).filter((n) => !n.startsWith("_") && fs.statSync(path.join(root, n)).isDirectory()).map((n) => path.join(root, n));
  let waiting = 0;
  for (const dir of dirs) {
    const name = path.basename(dir);
    if (!fs.existsSync(dir)) { console.log(`MISSING  ${name}`); waiting++; continue; }
    const r = check(dir);
    if (r.ok) console.log(`PASS     ${name}  (${r.words} words, saved to package)`);
    else { waiting++; console.log(`WAITING  ${name}  ${r.problems.join("; ")}`); }
  }
  process.exit(arg && waiting ? 1 : 0);
}

module.exports = { check, finalSection };
if (require.main === module) main();
