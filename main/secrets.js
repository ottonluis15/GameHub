const {parseProfile} = require("./integrations/steamLibrary");
function secrets(store,safeStorage) {
  let sessionKey = "";
  function key() {
    if (sessionKey) return sessionKey;
    try {return safeStorage.decryptString(Buffer.from(store.settings().steamCipher,"base64"));} catch {return "";}
  }
  async function save(profile,value,auto) {
    parseProfile(profile);
    if (typeof auto !== "boolean" || typeof value !== "string" || (value && !/^[a-f0-9]{32}$/i.test(value))) throw Error("Confira a chave de API (32 caracteres hexadecimais).");
    const plain = value || key();
    if (!plain) throw Error("Informe uma chave de API da Steam.");
    const persistent = safeStorage.isEncryptionAvailable();
    const cipher = persistent ? safeStorage.encryptString(plain).toString("base64") : "";
    await store.settingsChange(s => {
      if (s.steamProfile !== profile || value) s.steamSyncAt = 0;
      Object.assign(s,{steamProfile:profile,steamCipher:cipher,steamAuto:auto});
    });
    sessionKey = persistent ? "" : plain;
    return persistent;
  }
  async function clear() {
    await store.settingsChange(s => {Object.assign(s,{steamProfile:"",steamCipher:"",steamSyncAt:0,steamAuto:true});});
    sessionKey = "";
  }
  return {save,clear,key};
}
module.exports = {secrets};
