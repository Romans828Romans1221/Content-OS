const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { toRow, syncOne } = require("../vault");

const PKG = {
  item_id: "2026-11-30_weekly-matthew-25",
  source_file: "2026-11-22-weekly-breakdown-matthew-25.md",
  transcript: "t", angles: { a: 1 }, director: { hook: "h" }, passage: "Matthew 25",
  status: "packs_ready",
  final: { text: "Fear is what buries a talent. I would rather risk it." },
  packs: { x: { text: "a", chars: 1 }, threads: { text: "b", chars: 1 }, linkedin: { text: "c", chars: 1 } },
};
function makeDir(pkg) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-"));
  fs.writeFileSync(path.join(dir, "content_package.json"), JSON.stringify(pkg));
  return dir;
}
// A fake Supabase: records every call, answers the status lookup with `existing`.
function fakeFetch(existing = [], failPost = false) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, init });
    if (init.method === "POST") return failPost ? { ok: false, status: 400, text: async () => "bad row", json: async () => ({}) } : { ok: true, status: 201, text: async () => "", json: async () => ({}) };
    return { ok: true, status: 200, text: async () => "", json: async () => existing };
  };
  fn.calls = calls;
  return fn;
}
const CRED = { url: "https://example.supabase.co", key: "secret-test-key" };

test("toRow maps a package to the vault columns", () => {
  const r = toRow(PKG, "folder");
  assert.equal(r.item_id, PKG.item_id);
  assert.equal(r.status, "pending_approval");
  assert.equal(r.source_type, "text");
  assert.equal(r.final_text, PKG.final.text);
  assert.deepEqual(r.packs, PKG.packs);
  assert.equal(r.passage, "Matthew 25");
  assert.equal(toRow({ ...PKG, source_file: "a.m4a" }, "f").source_type, "audio");
  assert.equal(toRow({ ...PKG, item_id: undefined }, "folder").item_id, "folder");
});
test("a dry run writes nothing and makes no network call", async () => {
  const f = fakeFetch();
  const r = await syncOne(makeDir(PKG), { write: false, fetchFn: f });
  assert.equal(r.ok, true);
  assert.equal(r.dry, true);
  assert.equal(f.calls.length, 0);
});
test("write saves with an upsert on item_id and records it in the package", async () => {
  const f = fakeFetch([]);
  const dir = makeDir(PKG);
  const r = await syncOne(dir, { write: true, fetchFn: f, ...CRED });
  assert.equal(r.ok, true);
  const post = f.calls.find((c) => c.init.method === "POST");
  assert.match(post.url, /content_vault\?on_conflict=item_id$/);
  assert.equal(post.init.headers.Prefer, "resolution=merge-duplicates,return=minimal");
  assert.equal(post.init.headers.apikey, CRED.key);
  const body = JSON.parse(post.init.body);
  assert.equal(body.status, "pending_approval");
  assert.ok(!("id" in body) && !("created_at" in body) && !("approved_at" in body), "must not touch id, created_at or approved_at");
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, "content_package.json"), "utf8")).vault.synced_at);
});
test("an already approved row is never overwritten", async () => {
  for (const s of ["approved", "scheduled", "published"]) {
    const f = fakeFetch([{ status: s }]);
    const r = await syncOne(makeDir(PKG), { write: true, fetchFn: f, ...CRED });
    assert.equal(r.ok, false);
    assert.match(r.reason, new RegExp(s));
    assert.equal(f.calls.filter((c) => c.init.method === "POST").length, 0);
  }
});
test("a pending row is updated, not duplicated", async () => {
  const r = await syncOne(makeDir(PKG), { write: true, fetchFn: fakeFetch([{ status: "pending_approval" }]), ...CRED });
  assert.equal(r.ok, true);
  assert.equal(r.updated, true);
});
test("packages without packs or final text are refused", async () => {
  for (const bad of [{ ...PKG, status: "final_written" }, { ...PKG, packs: undefined }, { ...PKG, final: undefined }]) {
    const r = await syncOne(makeDir(bad), { write: true, fetchFn: fakeFetch(), ...CRED });
    assert.equal(r.ok, false);
  }
});
test("a Supabase error is raised and the package is not marked saved", async () => {
  const dir = makeDir(PKG);
  await assert.rejects(() => syncOne(dir, { write: true, fetchFn: fakeFetch([], true), ...CRED }), /Supabase 400/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "content_package.json"), "utf8")).vault, undefined);
});
test("missing credentials give a clear message", async () => {
  const keep = { u: process.env.SUPABASE_URL, k: process.env.SUPABASE_SECRET_KEY, s: process.env.SUPABASE_SERVICE_ROLE_KEY, b: process.env.SUPABASE_KEY };
  delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SECRET_KEY; delete process.env.SUPABASE_SERVICE_ROLE_KEY; delete process.env.SUPABASE_KEY;
  try { await assert.rejects(() => syncOne(makeDir(PKG), { write: true, fetchFn: fakeFetch() }), /SUPABASE_URL and SUPABASE_SECRET_KEY/); }
  finally { for (const [n, v] of [["SUPABASE_URL", keep.u], ["SUPABASE_SECRET_KEY", keep.k], ["SUPABASE_SERVICE_ROLE_KEY", keep.s], ["SUPABASE_KEY", keep.b]]) if (v !== undefined) process.env[n] = v; }
});
