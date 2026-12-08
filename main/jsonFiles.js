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
    const backup = file+"."+randomUUID()+".bak";
    if (name === "settings.json") {
      // Um arquivo ilegível pode conter segredos que não conseguimos identificar com segurança.
      const recovered={};
      for(const field of ["columns","guideSeen","autoPrices","notifyPrices","playLimit","steamAuto","steamSpy","genresPaused"]) {
        const match=raw.match(new RegExp('"'+field+'"\\s*:\\s*(true|false|[0-9]{1,6})(?=[,}\\s])'));
        if(match)recovered[field]=JSON.parse(match[1]);
      }
      await fs.writeFile(backup,JSON.stringify(recovered,null,2),{flag:"wx"});
    } else await fs.rename(file,backup);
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
