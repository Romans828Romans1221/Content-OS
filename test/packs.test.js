const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { validatePacks, packOne } = require("../packs");

// Plain sample text: no banned words, no emoji. If a test below fails with "banned word", change the word here.
const FINAL =
  "Fear is what buries a talent. I would rather risk it and return something to the Master than hold it safe and show nothing. " +
  "The servant that buries His talents does not have profit to show with the time He was given because he is afraid. Matthew 25:14 says the Master expects a return.";
const LIM = { x: 280, threads: 500, linkedin: 1500 };
const LONG = FINAL + " " + FINAL; // well over 280 characters
const GOOD = {
  x: "Fear is what buries a talent.",
  threads: "Fear is what buries a talent. I would rather risk it and return something to the Master than hold it safe and show nothing.",
  linkedin: "Fear is what buries a talent.\n\nThe servant that buries His talents does not have profit to show with the time He was given because he is afraid.",
};
const fake = (...answers) => {
  let i = 0;
  return { models: { generateContent: async () => ({ text: JSON.stringify(answers[Math.min(i++, answers.length - 1)]) }) } };
};
function makeDir(pkg) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "packs-"));
  fs.writeFileSync(path.join(dir, "content_package.json"), JSON.stringify(pkg));
  return dir;
}
const READY = { status: "final_written", final: { text: FINAL } };

test("good packs pass", () => assert.deepEqual(validatePacks(GOOD, FINAL, LIM), []));
test("x over its limit is rejected", () => {
  const p = validatePacks({ ...GOOD, x: LONG }, FINAL, LIM);
  assert.ok(p.some((m) => /^x is \d+ characters, the limit is 280/.test(m)), p.join("|"));
});
test("emoji is rejected", () => {
  assert.ok(validatePacks({ ...GOOD, x: GOOD.x + " \u{1F525}" }, FINAL, LIM).some((m) => /contains an emoji/.test(m)));
});
test("banned word is rejected", () => {
  const word = (JSON.parse(fs.readFileSync(path.join(__dirname, "..", "persona.json"), "utf8")).banned_words || [])[0];
  if (!word) return;
  assert.ok(validatePacks({ ...GOOD, x: `Fear is what buries a talent, ${word}.` }, FINAL, LIM).some((m) => /banned word/.test(m)));
});
test("invented scripture reference is rejected, a real one is allowed", () => {
  assert.ok(validatePacks({ ...GOOD, x: "Fear is what buries a talent. Luke 12:48" }, FINAL, LIM).some((m) => /scripture reference/.test(m)));
  assert.deepEqual(validatePacks({ ...GOOD, x: "Matthew 25:14 says the Master expects a return." }, FINAL, LIM), []);
});
test("a sentence that is not yours is rejected", () => {
  const p = validatePacks({ ...GOOD, x: "God wants us to use our time and gifts rather than play it safe in this season." }, FINAL, LIM);
  assert.ok(p.some((m) => /not yours/.test(m)), p.join("|"));
});
test("missing pack is rejected", () => assert.ok(validatePacks({ x: "a" }, FINAL, LIM).some((m) => /threads is missing/.test(m))));

test("packOne saves packs, status and packs.md", async () => {
  const dir = makeDir(READY);
  const r = await packOne(fake(GOOD), dir);
  assert.equal(r.ok, true);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "content_package.json"), "utf8"));
  assert.equal(saved.status, "packs_ready");
  assert.equal(saved.packs.x.text, GOOD.x);
  assert.ok(fs.readFileSync(path.join(dir, "packs.md"), "utf8").includes("## LINKEDIN"));
});
test("packOne retries once with the problems, then accepts a fixed answer", async () => {
  const dir = makeDir(READY);
  const r = await packOne(fake({ ...GOOD, x: LONG }, GOOD), dir);
  assert.equal(r.ok, true);
});
test("packOne saves nothing when the answer stays invalid", async () => {
  const dir = makeDir(READY);
  const bad = { ...GOOD, x: LONG };
  await assert.rejects(() => packOne(fake(bad, bad), dir), /still invalid/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "content_package.json"), "utf8")).status, "final_written");
  assert.equal(fs.existsSync(path.join(dir, "packs.md")), false);
});
test("packOne skips a package that has not passed the gate", async () => {
  const r = await packOne(fake(GOOD), makeDir({ status: "draft" }));
  assert.equal(r.ok, false);
  assert.match(r.reason, /gate/);
});
test("packOne does not redo existing packs unless asked", async () => {
  const r = await packOne(fake(GOOD), makeDir({ ...READY, status: "packs_ready" }));
  assert.equal(r.ok, false);
  assert.match(r.reason, /already has packs/);
});
