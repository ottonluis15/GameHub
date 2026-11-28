const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function jsonFiles(dir) {
  async function read(name, fallback, valid, initialize = false) {
    const file = path.join(dir, name);
    let raw;
    try { raw = await fs.readFile(file, "utf8"); }
    catch (err) { if (err.code !== "ENOENT") throw err;
      if (initialize) await write(name, fallback);
      return fallback; }
    try {
      const value = JSON.parse(raw.replace(/^\uFEFF/, ""));
      if (valid(value)) return value;
    } catch {}
    await fs.rename(file, file + "." + randomUUID() + ".bak");
    await write(name, fallback);
    return fallback;
  }
  async function write(name, value) {
    const file = path.join(dir, name);
    const tmp = file + "." + randomUUID() + ".tmp";
    try {
      await fs.writeFile(tmp, JSON.stringify(value, null, 2), "utf8");
      await fs.rename(tmp, file);
    } finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
  }
  return { read, write };
}
module.exports = { jsonFiles };
