// Task 3B.6 and 3B.7: checks on the director's script.
// bannedProblems: your banned words are a hard rule (the answer is rejected and retried once).
// traceScript: every sentence is compared with your source. A sentence with no 4-word run in common
// with your writing is flagged for you to look at. It is a warning, not a block.
const fs = require("fs");
const path = require("path");

function bannedWords() {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(__dirname, "persona.json"), "utf8"));
    return Array.isArray(p.banned_words) ? p.banned_words.filter(Boolean) : [];
  } catch {
    return [];
  }
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function bannedProblems(director) {
  const text = [director.hook, director.script_body].filter(Boolean).join(" ");
  const hits = bannedWords().filter((w) => new RegExp(`(^|[^a-z0-9])${escapeRe(w)}([^a-z0-9]|$)`, "i").test(text));
  return hits.length ? [`uses banned word(s): ${hits.join(", ")}`] : [];
}

const tokens = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9']+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

const grams = (t, n) => {
  const out = [];
  for (let i = 0; i + n <= t.length; i++) out.push(t.slice(i, i + n).join(" "));
  return out;
};

const splitSentences = (text) =>
  String(text || "").split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);

// A sentence is checked word by word. A word is "yours" if it sits inside a run of n words that also
// appears in your source. A sentence is flagged when under 80% of its words are yours, and the
// words that are not yours are listed so you can see exactly what the AI added.
function traceScript(director, sourceText, n = 4) {
  const known = new Set(grams(tokens(sourceText), n));
  const sentences = splitSentences(director.script_body);
  const details = [];
  for (const s of sentences) {
    const t = tokens(s);
    if (t.length < n) continue;
    const covered = new Array(t.length).fill(false);
    for (let i = 0; i + n <= t.length; i++) {
      if (known.has(t.slice(i, i + n).join(" "))) for (let j = i; j < i + n; j++) covered[j] = true;
    }
    const share = covered.filter(Boolean).length / t.length;
    if (share < 0.8) details.push({ sentence: s, share: Math.round(share * 100), new_words: t.filter((_, i) => !covered[i]).join(" ") });
  }
  const untraced = details.map((d) => d.sentence);
  return { sentences: sentences.length, untraced, details, ratio: sentences.length ? untraced.length / sentences.length : 0 };
}

// Removes sentences that repeat (or repeat the hook exactly). Only deletes, never adds words.
function dedupeScript(director) {
  const key = (s) => tokens(s).join(" ");
  const seen = new Set([key(director.hook)]);
  const kept = [];
  const removed = [];
  for (const s of splitSentences(director.script_body)) {
    const k = key(s);
    if (k && seen.has(k)) removed.push(s);
    else { seen.add(k); kept.push(s); }
  }
  if (removed.length) director.script_body = kept.join(" ");
  const hookKey = key(director.hook);
  const hookInside = !!hookKey && key(director.script_body).includes(hookKey);
  return { removed, hookInside };
}

module.exports = { bannedProblems, traceScript, dedupeScript };
