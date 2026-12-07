const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { check } = require("../gate");

const TEXT = "Fear is what buries a talent. I would rather risk it and return something to the Master than hold it safe and show nothing.";
function makeDir(pkg, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-status-"));
  fs.writeFileSync(path.join(dir, "content_package.json"), JSON.stringify(pkg));
  fs.writeFileSync(path.join(dir, "final.md"), "## Final\n" + text + "\n");
  return dir;
}
const status = (dir) => JSON.parse(fs.readFileSync(path.join(dir, "content_package.json"), "utf8")).status;

test("a draft package moves to final_written", () => {
  const dir = makeDir({ status: "draft", director: {} }, TEXT);
  assert.equal(check(dir).ok, true);
  assert.equal(status(dir), "final_written");
});
test("re-running the gate keeps packs_ready when the final text is unchanged", () => {
  const dir = makeDir({ status: "packs_ready", director: {}, final: { text: TEXT }, packs: { x: { text: "a" } } }, TEXT);
  assert.equal(check(dir).ok, true);
  assert.equal(status(dir), "packs_ready");
});
test("a changed final text sends the package back to final_written so packs get redone", () => {
  const dir = makeDir({ status: "packs_ready", director: {}, final: { text: "An older version of the final text that is long enough to count." } }, TEXT);
  assert.equal(check(dir).ok, true);
  assert.equal(status(dir), "final_written");
});
