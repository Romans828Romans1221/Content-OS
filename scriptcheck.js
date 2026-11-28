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

function traceScript(director, sourceText, n = 4) {
  const known = new Set(grams(tokens(sourceText), n));
  const sentences = String(director.script_body || "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const untraced = sentences.filter((s) => {
    const t = tokens(s);
    return t.length >= n && !grams(t, n).some((g) => known.has(g));
  });
  return { sentences: sentences.length, untraced, ratio: sentences.length ? untraced.length / sentences.length : 0 };
}

module.exports = { bannedProblems, traceScript };
