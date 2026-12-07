const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { bannedProblems, traceScript, dedupeScript } = require("../scriptcheck");

const SRC =
  "The servant that buries His talents does not have profit to show with the time He was given because he is afraid. " +
  "Did we take this time, talents, gifts, opportunities, and relationships to advance the gospel and be a good servant.";

test("banned word in the script is caught, and a longer word is not a false hit", () => {
  const word = (JSON.parse(fs.readFileSync(path.join(__dirname, "..", "persona.json"), "utf8")).banned_words || [])[0];
  if (!word) return;
  assert.equal(bannedProblems({ hook: "A hook", script_body: `Plain words and ${word}.` }).length, 1);
  assert.equal(bannedProblems({ hook: "A hook", script_body: `Plain words and ${word}ness here.` }).length, 0);
  assert.equal(bannedProblems({ hook: "A hook", script_body: "Plain words only." }).length, 0);
});
test("trace: your own sentence passes", () => {
  const r = traceScript({ script_body: "The servant that buries His talents does not have profit to show with the time He was given because he is afraid." }, SRC);
  assert.equal(r.untraced.length, 0);
});
test("trace: an invented sentence is flagged and the new words are listed", () => {
  const r = traceScript({ script_body: "God wants us to use our time, gifts, and opportunities to advance the gospel rather than play it safe." }, SRC);
  assert.equal(r.untraced.length, 1);
  assert.match(r.details[0].new_words, /play it safe/);
});
test("trace: a sentence that is 80% yours or more passes", () => {
  const r = traceScript({ script_body: "The servant that buries His talents does not have profit to show with the time He was given because he is afraid indeed." }, SRC);
  assert.equal(r.untraced.length, 0);
});
test("dedupe: removes repeated sentences and a sentence equal to the hook", () => {
  const d = { hook: "Christ is the example.", script_body: "One two three four. Spirit gives life. Spirit gives life. Christ is the example." };
  const r = dedupeScript(d);
  assert.equal(r.removed.length, 2);
  assert.equal(d.script_body, "One two three four. Spirit gives life.");
});
