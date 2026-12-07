const fs = require("fs");
const path = require("path");
const { FOLDERS } = require("./config");
const alert = require("./alert");

const PROTECTED = ["approved", "scheduled", "published"];
const TYPES = { ".md": "text", ".txt": "text", ".m4a": "audio", ".mp3": "audio", ".wav": "audio", ".mov": "video", ".mp4": "video" };

function creds() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || "";
  return { url, key };
}

// One vault row from one package. No secrets, no file paths outside the package.
function toRow(pkg, folderName) {
  const ext = path.extname(String(pkg.source_file || "")).toLowerCase();
  return {
    item_id: pkg.item_id || folderName,
    source_file: pkg.source_file || null,
    source_type: TYPES[ext] || null,
    status: "pending_approval",
    transcript: pkg.transcript || null,
    angles: pkg.angles || null,
    director: pkg.director || null,
    passage: pkg.passage || null,
    final_text: pkg.final.text,
    packs: pkg.packs,
    updated_at: new Date().toISOString(),
  };
}

async function api(fetchFn, url, key, pathAndQuery, init = {}) {
  const res = await fetchFn(`${url}/rest/v1/${pathAndQuery}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${String(await res.text()).slice(0, 300)}`);
  return res;
}

async function syncOne(dir, opts = {}) {
  const { write = false, fetchFn = fetch } = opts;
  const pPath = path.join(dir, "content_package.json");
  if (!fs.existsSync(pPath)) return { ok: false, reason: "no content_package.json" };
  const pkg = JSON.parse(fs.readFileSync(pPath, "utf8"));
  if (pkg.status !== "packs_ready" || !pkg.final || !pkg.packs) return { ok: false, reason: `not ready (status ${pkg.status || "none"}): needs final.md and packs first` };
  const row = toRow(pkg, path.basename(dir));
  const summary = `${row.item_id}: ${row.final_text.trim().split(/\s+/).length} words, packs x/threads/linkedin, as ${row.status}`;
  if (!write) return { ok: true, dry: true, summary };
  const { url, key } = opts.url && opts.key ? opts : creds();
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SECRET_KEY in .env (the secret key, not the publishable one).");
  const found = await (await api(fetchFn, url, key, `content_vault?item_id=eq.${encodeURIComponent(row.item_id)}&select=status`)).json();
  if (found.length && PROTECTED.includes(found[0].status)) return { ok: false, reason: `already ${found[0].status} in the vault, left untouched` };
  await api(fetchFn, url, key, "content_vault?on_conflict=item_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row),
  });
  pkg.vault = { synced_at: new Date().toISOString(), vault_status: row.status };
  fs.writeFileSync(pPath, JSON.stringify(pkg, null, 2));
  return { ok: true, dry: false, summary, updated: found.length > 0 };
}

async function main() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const name = args.find((a) => !a.startsWith("--"));
  const root = FOLDERS.ready;
  const dirs = name
    ? [path.join(root, name)]
    : fs.readdirSync(root).filter((n) => !n.startsWith("_") && fs.statSync(path.join(root, n)).isDirectory()).map((n) => path.join(root, n));
  if (!write) console.log("DRY RUN: nothing will be written. Add --write to save.");
  let failed = 0;
  for (const dir of dirs) {
    const label = path.basename(dir);
    try {
      const r = await syncOne(dir, { write });
      if (r.ok) console.log(`${r.dry ? "WOULD SAVE" : r.updated ? "UPDATED   " : "SAVED     "} ${r.summary}`);
      else console.log(`SKIPPED  ${label}  ${r.reason}`);
    } catch (err) {
      failed++;
      console.log(`FAILED   ${label}  ${String(err.message).slice(0, 300)}`);
      await alert.send(`Vault save failed for ${label}: ${String(err.message).slice(0, 300)}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

module.exports = { toRow, syncOne };
if (require.main === module) main();
