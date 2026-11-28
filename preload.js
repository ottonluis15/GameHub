const { contextBridge, ipcRenderer } = require("electron");
const call = channel => (...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld("api", {
  wishlist: Object.freeze({
    list:call("wishlist:list"), add:call("wishlist:add"), update:call("wishlist:update"), remove:call("wishlist:remove"),
    search:call("wishlist:search-steam"), details:call("wishlist:details"), lookup:call("wishlist:lookup"),
    findCover:call("wishlist:find-cover"), image:call("wishlist:image"), exportList:call("wishlist:export"), importList:call("wishlist:import"),
    refreshPrices:call("wishlist:refresh-prices"), cancelPrices:call("wishlist:cancel-prices"), external:call("shell:open-external")
  }),
  state: call("state"), markGuideSeen: call("guide-seen"), columns: call("columns"), key: call("key"),
  pickExe: call("pick-exe"), save: call("save"), remove: call("remove"), launch: call("launch"),
  addFolder: call("folder-add"), removeFolder: call("folder-remove"), scan: call("scan"),
  findCover: call("find-cover"), missingCovers: call("missing-covers"),
  onUpdate: callback => { ipcRenderer.on("update", (_, update) => callback(update)); }
});
