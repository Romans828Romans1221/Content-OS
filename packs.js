const fs = require("fs");
const path = require("path");
const { generateChecked } = require("./generate");
const { bannedProblems, traceScript } = require("./scriptcheck");
const { FOLDERS } = require("./config");
const alert = require("./alert");

// The AI step is quick and mechanical, so it starts on the fast model (override: GEMINI_MODEL_CHAIN_PACKS).
process.env.GEMINI_MODEL_CHAIN_PACKS = process.env.GEMINI_MODEL_CHAIN_PACKS || "gemini-3.1-flash-lite,gemini-3.5-flash,gemini-3.6-flash";

const KEYS = ["x", "threads", "linkedin"];
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

// Limits come from persona.json platform_rules. LinkedIn defaults to 1500 until you set linkedin.max_chars.
function limits() {
  let pr = {};
  try { pr = JSON.parse(fs.readFileSync(path.join(__dirname, "persona.json"), "utf8")).platform_rules || {}; } catch {}
  return {
    x: num(pr.x && pr.x.max_chars, 280),
    threads: num(pr.threads && pr.threads.max_chars, 500),
    linkedin: num(pr.linkedin && pr.linkedin.max_chars, 1500),
  };
}

const norm = (s) => String(s || "").toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9:'\-]+/g, " ").trim();
const SCRIPTURE = /\b(?:[1-3]\s)?[A-Z][a-z]+\s\d{1,3}:\d{1,3}(?:[-–]\d{1,3})?/g;

// Returns a list of problems (empty = valid).
function validatePacks(d, finalText, lim = limits()) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return ["top level must be a JSON object"];
  const problems = [];
  for (const k of KEYS) {
    const t = d[k];
    if (typeof t !== "string" || !t.trim()) { problems.push(`${k} is missing or empty`); continue; }
    const chars = [...t].length;
    if (chars > lim[k]) problems.push(`${k} is ${chars} characters, the limit is ${lim[k]}`);
    if (/\p{Extended_Pictographic}/u.test(t)) problems.push(`${k} contains an emoji`);
    for (const p of bannedProblems({ hook: "", script_body: t })) problems.push(`${k} ${p}`);
    const refs = (t.match(SCRIPTURE) || []).filter((r) => !norm(finalText).includes(norm(r)));
    if (refs.length) problems.push(`${k} has a scripture reference that is not in your final text: ${refs.join(", ")}`);
    const trace = traceScript({ script_body: t }, finalText);
    for (const x of trace.details) problems.push(`${k} has words that are not yours (${x.share}% yours): "${x.new_words}"`);
  }
  return problems;
}

function buildPrompt(finalText, lim = limits()) {
  return (
    "Turn the author's FINAL TEXT into three posts and return JSON {x, threads, linkedin}. " +
    "Use ONLY the author's own sentences from FINAL TEXT, word for word. You may trim a sentence, reorder, split or join two, " +
    "but do not paraphrase and do not add any sentence, fact, hashtag, emoji, link or scripture reference that is not in FINAL TEXT. " +
    `x: at most ${lim.x} characters, one tight post. ` +
    `threads: at most ${lim.threads} characters, short paragraphs allowed. ` +
    `linkedin: at most ${lim.linkedin} characters, short paragraphs, and the first line must be the strongest line because it shows before "see more". ` +
    "If the text is too short to fill a platform, make that post shorter. Never pad or repeat a sentence.\n\n" +
    "FINAL TEXT:\n" + finalText
  );
}

async function packOne(ai, dir, opts = {}) {
  const pPath = path.join(dir, "content_package.json");
  if (!fs.existsSync(pPath)) return { ok: false, reason: "no content_package.json" };
  const pkg = JSON.parse(fs.readFileSync(pPath, "utf8"));
  if (!pkg.final || !pkg.final.text) return { ok: false, reason: "not ready: run the final.md gate first" };
  if (pkg.status === "packs_ready" && !opts.fresh) return { ok: false, reason: "already has packs (use --fresh to redo)" };
  const lim = limits();
  const res = await generateChecked(ai, "packs", (d) => validatePacks(d, pkg.final.text, lim), {
    contents: buildPrompt(pkg.final.text, lim),
    config: { responseMimeType: "application/json" },
  });
  const d = JSON.parse(res.text);
  pkg.packs = Object.fromEntries(KEYS.map((k) => [k, { text: d[k].trim(), chars: [...d[k].trim()].length }]));
  pkg.packs.model_used = res.modelUsed;
  pkg.packs.made_at = new Date().toISOString();
  pkg.status = "packs_ready";
  fs.writeFileSync(pPath, JSON.stringify(pkg, null, 2));
  const md = KEYS.map((k) => `## ${k.toUpperCase()} (${pkg.packs[k].chars}/${lim[k]})\n\n${pkg.packs[k].text}\n`).join("\n");
  fs.writeFileSync(path.join(dir, "packs.md"), "# Text packs (drafts, not approved)\n\n" + md);
  return { ok: true, model: res.modelUsed };
}

async function main() {
  const { GoogleGenAI } = require("@google/genai");
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const args = process.argv.slice(2);
  const fresh = args.includes("--fresh");
  const name = args.find((a) => !a.startsWith("--"));
  const root = FOLDERS.ready;
  const dirs = name
    ? [path.join(root, name)]
    : fs.readdirSync(root).filter((n) => !n.startsWith("_") && fs.statSync(path.join(root, n)).isDirectory()).map((n) => path.join(root, n));
  let failed = 0;
  for (const dir of dirs) {
    const label = path.basename(dir);
    try {
      const r = await packOne(ai, dir, { fresh });
      if (r.ok) console.log(`PACKS    ${label}  (model ${r.model}, see packs.md)`);
      else console.log(`SKIPPED  ${label}  ${r.reason}`);
    } catch (err) {
      failed++;
      console.log(`FAILED   ${label}  ${String(err.message).slice(0, 300)}`);
      await alert.send(`Text packs failed for ${label}: ${String(err.message).slice(0, 300)}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

module.exports = { validatePacks, buildPrompt, limits, packOne };
if (require.main === module) main();
