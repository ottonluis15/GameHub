const { contextBridge, ipcRenderer } = require("electron");
const call = channel => (...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld("api", {
  reviews: Object.freeze({
    list:call("reviews:list"),add:call("reviews:add"),update:call("reviews:update"),remove:call("reviews:remove"),
    details:call("reviews:details"),link:call("reviews:link"),exportList:call("reviews:export"),importList:call("reviews:import")
  }),
  prices: Object.freeze({
    status:call("prices:status"),run:call("prices:run-now"),cancel:call("prices:cancel"),setting:call("prices:setting"),
    onProgress(callback) {
      const listener = (_,state) => callback(state);
      ipcRenderer.on("prices:on-progress",listener);
      return () => ipcRenderer.removeListener("prices:on-progress",listener);
    }
  }),
  wishlist: Object.freeze({
    list:call("wishlist:list"), add:call("wishlist:add"), update:call("wishlist:update"), remove:call("wishlist:remove"),
    search:call("wishlist:search-steam"), details:call("wishlist:details"), lookup:call("wishlist:lookup"),
    findCover:call("wishlist:find-cover"), image:call("wishlist:image"), exportList:call("wishlist:export"), importList:call("wishlist:import"),
    external:call("shell:open-external")
  }),
  state: call("state"), markGuideSeen: call("guide-seen"), columns: call("columns"), key: call("key"),
  pickExe: call("pick-exe"), save: call("save"), remove: call("remove"), launch: call("launch"),
  addFolder: call("folder-add"), removeFolder: call("folder-remove"), scan: call("scan"),
  findCover: call("find-cover"), missingCovers: call("missing-covers"),
  onUpdate: callback => { ipcRenderer.on("update", (_, update) => callback(update)); }
});
