const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { check, finalSection } = require("../gate");

function makeDir({ pkg, final } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  if (pkg !== undefined) fs.writeFileSync(path.join(dir, "content_package.json"), JSON.stringify(pkg));
  if (final !== undefined) fs.writeFileSync(path.join(dir, "final.md"), final);
  return dir;
}

const DRAFT = "This is the AI draft script body that should never be copied word for word by the writer here.";
const PKG = { director: { hook: "Draft hook", script_body: DRAFT } };
const GOOD = "I wrote this myself after thinking about the passage and what it means for how I treat people on an ordinary day. It is about small choices that add up over a week.";

test("no package file", () => {
  const r = check(makeDir({}));
  assert.equal(r.ok, false);
  assert.match(r.problems[0], /no content_package.json/);
});
test("no final.md", () => {
  const r = check(makeDir({ pkg: PKG }));
  assert.match(r.problems[0], /no final.md yet/);
});
test("no Final heading", () => {
  const r = check(makeDir({ pkg: PKG, final: "just some text" }));
  assert.match(r.problems[0], /no '## Final' heading/);
});
test("empty Final section", () => {
  const r = check(makeDir({ pkg: PKG, final: "## Final\n(Write your version here.)\n" }));
  assert.match(r.problems[0], /section is empty/);
});
test("too short", () => {
  const r = check(makeDir({ pkg: PKG, final: "## Final\nToo short.\n" }));
  assert.ok(r.problems.some((p) => /only 2 words/.test(p)));
});
test("copy of AI draft is rejected", () => {
  const r = check(makeDir({ pkg: PKG, final: "## Final\n" + DRAFT + "\n" }));
  assert.ok(r.problems.some((p) => /copy of the AI draft/.test(p)));
});
test("good text passes and updates the package", () => {
  const dir = makeDir({ pkg: PKG, final: "## Final\n" + GOOD + "\n" });
  const r = check(dir);
  assert.equal(r.ok, true, JSON.stringify(r));
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "content_package.json"), "utf8"));
  assert.equal(saved.status, "final_written");
});
