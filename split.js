const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const file = process.argv[2];
const flags = process.argv.slice(3);
const dry = flags.includes("--dry");
const only = (flags.find((f) => f.startsWith("--only=")) || "").replace("--only=", "").toLowerCase();
if (!file || file.startsWith("--") || !fs.existsSync(file)) {
  console.log("Usage: node split.js <file.md|.txt> [--dry] [--only=james-1]");
  process.exit(1);
}

const HEAD = /^\s*(?:#{1,6}\s*|\*{1,2}\s*)?((?:[1-3]\s)?[A-Z][A-Za-z]+(?:\s(?:of\s)?[A-Z][A-Za-z]+)?)\s+(\d{1,3})(?::\d{1,3}(?:[-–]\d{1,3})?)?\s*\**\s*(?:[-–—:]\s|[-–—]$|:$)/;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const text = fs.readFileSync(file, "utf8");
const lines = text.split(/\r?\n/);
const sections = [];
let intro = [];
for (const line of lines) {
  const m = line.match(HEAD);
  if (m) sections.push({ passage: `${m[1].trim()} ${m[2]}`, lines: [line] });
  else if (sections.length) sections[sections.length - 1].lines.push(line);
  else intro.push(line);
}

if (!sections.length) {
  console.log("No passage headings found (expected lines like 'Matthew 25 - ...'). Nothing split.");
  process.exit(1);
}

const base = slug(path.basename(file, path.extname(file)));
const out = path.join(path.dirname(file), "_split");
const parts = sections.map((s) => {
  const body = s.lines.join("\n").trim();
  return { passage: s.passage, key: slug(s.passage), body, words: body.split(/\s+/).filter(Boolean).length };
});
const names = parts.map((p) => slug(`${base}-${p.key}`).slice(0, 40));
if (new Set(names).size !== names.length) {
  console.log("Two sections would get the same name after shortening. Rename the file or headings."); process.exit(1);
}
parts.forEach((p, i) => (p.name = names[i]));

const introWords = intro.join(" ").split(/\s+/).filter(Boolean).length;
console.log(`Found ${parts.length} passage section(s) in ${path.basename(file)}` + (introWords ? ` (${introWords} word(s) before the first heading are ignored)` : "") + ":");
for (const p of parts) console.log(`  ${p.passage.padEnd(16)} ${String(p.words).padStart(4)} words  -> ${p.name}.md${p.words < 30 ? "   TOO SHORT, will be skipped" : ""}`);
if (dry) { console.log("\nDry run only. No files written, no AI calls."); process.exit(0); }

fs.mkdirSync(out, { recursive: true });
const results = [];
for (const p of parts) {
  if (only && p.key !== only) continue;
  if (p.words < 30) { results.push([p.passage, "skipped (too short)"]); continue; }
  const f = path.join(out, `${p.name}.md`);
  fs.writeFileSync(f, p.body + "\n");
  console.log(`\n===== ${p.passage} =====`);
  const r = spawnSync(process.execPath, ["transcribe.js", `--file=${f}`, `--passage=${p.passage}`], { stdio: "inherit" });
  results.push([p.passage, r.status === 0 ? "done" : "FAILED (see above)"]);
}
console.log("\nSummary:");
for (const [k, v] of results) console.log(`  ${k.padEnd(16)} ${v}`);
