const { contextBridge, ipcRenderer } = require("electron");
const call = channel => (...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld("api", {
  library: Object.freeze({
    list:call("library:list"),
    update:call("library:update-game"),
    bulk:call("library:bulk-update"),
    launch:call("library:launch"),
    install:call("library:install"),
    details:call("library:details"),
    preferences:call("library:preferences")
  }),
  tags: Object.freeze({
    list:call("tags:list"),
    rename:call("tags:rename"),
    merge:call("tags:merge"),
    remove:call("tags:delete")
  }),
  genres: Object.freeze({
    start:call("genres:enrich-start"),
    pause:call("genres:enrich-pause"),
    status:call("genres:progress")
  }),
  roulette: Object.freeze({
    history:call("roulette:history"),
    record:call("roulette:add-history"),
    clear:call("roulette:clear-history"),
    presets:call("roulette:presets-list"),
    save:call("roulette:presets-save"),
    remove:call("roulette:presets-delete")
  }),
  integrations: Object.freeze({
    cancel:call("integrations:cancel"),
    steamStatus:call("integrations:steam:status"),
    steamSave:call("integrations:steam:save-credentials"),
    steamClear:call("integrations:steam:clear"),
    steamSync:call("integrations:steam:sync"),
    steamTest:call("integrations:steam:test"),
    steamHelp:call("integrations:steam:help"),
    epicDetect:call("integrations:epic:detect"),
    epicStatus:call("integrations:epic:status"),
    epicSync:call("integrations:epic:sync"),
    epicHelp:call("integrations:epic:help"),
    gogSync:call("integrations:gog:sync")
  }),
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
  pickExe: call("pick-exe"), save: call("save"), remove: call("remove"), launch: call("library:launch"),
  addFolder: call("folder-add"), removeFolder: call("folder-remove"), scan: call("scan"),
  findCover: call("find-cover"), missingCovers: call("missing-covers"),
  onUpdate: callback => { const listener=(_,update)=>callback(update); ipcRenderer.on("update",listener);return ()=>ipcRenderer.removeListener("update",listener); }
});
