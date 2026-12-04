const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("indhuDesktop", {
  isElectron: true,
  resizeIsland: (expanded) => ipcRenderer.send("island:resize", Boolean(expanded)),
  moveIsland: (dx, dy) => ipcRenderer.send("island:move", { dx, dy }),
  hideIsland: () => ipcRenderer.send("island:hide"),
  showIsland: () => ipcRenderer.send("island:show"),
  openMainHud: () => ipcRenderer.send("hud:open"),
  minimizeHud: () => ipcRenderer.send("hud:hide"),
});
