const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  globalShortcut,
  nativeImage,
  session,
} = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

// Prevent Electron autoplay policy from blocking INDHU's neural audio voice
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

let mainWindow = null;
let islandWindow = null;
let tray = null;
let rebuildTrayMenu = null;
let serverProcess = null;

const DEV_URL = process.env.INDHU_DEV_URL;
const PROD_PORT = 38421;
const BASE_URL = DEV_URL || `http://127.0.0.1:${PROD_PORT}`;

function createFallbackTrayIcon() {
  const pngBase64 =
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWElEQVQ4T2NkoBAwUqifYdQAhtEwGjBgNGA0YDRg1IDBgNGAUQNGDUAaQNQDqQ1Q2oHUByjtQOoDlHYg9QFKO5D6AKUdSH2A0g6kPkBpB1IfoLQDqQ8AAK7rEBG6S0zCAAAAAElFTkSuQmCC";
  return nativeImage.createFromDataURL(`data:image/png;base64,${pngBase64}`);
}

function getAppRoot() {
  return path.resolve(__dirname, "..");
}

function loadEnvFromDisk() {
  const candidates = [
    path.join(app.getPath("userData"), ".env.local"),
    path.join(path.dirname(app.getPath("exe")), ".env.local"),
    path.join(getAppRoot(), ".env.local"),
    path.resolve(__dirname, "..", ".env.local"),
  ];
  const env = { ...process.env };
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
      if (!env[k]) env[k] = v;
    }
  }
  return env;
}

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const ping = () => {
      http
        .get(`${url}/api/health`, (res) => {
          res.resume();
          resolve();
        })
        .on("error", () => {
          if (Date.now() - start > timeoutMs) {
            reject(new Error("Local INDHU server timed out."));
            return;
          }
          setTimeout(ping, 350);
        });
    };
    ping();
  });
}

async function startEmbeddedServer() {
  if (DEV_URL) {
    await waitForServer(DEV_URL, 15000);
    return;
  }

  const root = getAppRoot();
  const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
  const env = { ...loadEnvFromDisk(), PORT: String(PROD_PORT), HOSTNAME: "127.0.0.1" };
  const logDir = app.getPath("userData");
  fs.mkdirSync(logDir, { recursive: true });
  const logStream = fs.createWriteStream(path.join(logDir, "server.log"), { flags: "w" });

  serverProcess = spawn(
    process.execPath,
    [nextBin, "start", "-p", String(PROD_PORT), "-H", "127.0.0.1"],
    {
      cwd: root,
      env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }
  );

  serverProcess.stdout?.pipe(logStream);
  serverProcess.stderr?.pipe(logStream);

  serverProcess.on("exit", (code) => {
    logStream.write(`\n[INDHU server exited with code ${code}]\n`);
  });

  await waitForServer(BASE_URL, 30000);
}

function positionIsland(expanded) {
  if (!islandWindow || islandWindow.isDestroyed()) return;
  const { workArea } = screen.getPrimaryDisplay();
  const bounds = islandWindow.getBounds();
  const width = expanded ? 350 : 190;
  const height = expanded ? 430 : 205;
  const centerX = bounds.x + bounds.width / 2;
  const x = Math.max(
    workArea.x + 8,
    Math.min(workArea.x + workArea.width - width - 8, Math.round(centerX - width / 2))
  );
  const y = Math.max(
    workArea.y + 8,
    Math.min(workArea.y + workArea.height - height - 8, bounds.y)
  );
  islandWindow.setBounds({ x, y, width, height }, true);
}

function createIslandWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const width = 190;
  const height = 205;

  islandWindow = new BrowserWindow({
    width,
    height,
    x: workArea.x + workArea.width - width - 20,
    y: workArea.y + 14,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  islandWindow.setAlwaysOnTop(true, "screen-saver");
  islandWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  islandWindow.loadURL(`${BASE_URL}/island`);
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 520,
    minHeight: 680,
    title: "INDHU — AI Control HUD",
    backgroundColor: "#02060d",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const splashHtml = `<!doctype html><html><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(circle,#041a24 0%,#02060d 75%);color:#99f6e4;font-family:system-ui,sans-serif"><div style="width:72px;height:72px;border-radius:50%;border:2px solid #14b8a6;box-shadow:0 0 28px #14b8a6;margin-bottom:20px"></div><div style="letter-spacing:0.3em;font-size:14px">STARTING INDHU...</div></body></html>`;
  mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml)}`);

  mainWindow.on("close", (e) => {
    if (!app.isQuiting && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function setupTray() {
  const iconPath = path.join(getAppRoot(), "public", "icon.png");
  const icon = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : createFallbackTrayIcon();

  tray = new Tray(icon);
  tray.setToolTip("INDHU — AI Control Unit");

  const rebuildMenu = () => {
    const loginSettings = app.getLoginItemSettings();
    const menu = Menu.buildFromTemplate([
      {
        label: "Open INDHU Full HUD (Ctrl+Shift+Space)",
        click: () => {
          if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        },
      },
      {
        label:
          islandWindow && islandWindow.isVisible()
            ? "Hide Dynamic Island Orb"
            : "Show Dynamic Island Orb",
        click: () => {
          if (!islandWindow || islandWindow.isDestroyed()) createIslandWindow();
          else if (islandWindow.isVisible()) islandWindow.hide();
          else {
            positionIsland(false);
            islandWindow.show();
          }
          rebuildMenu();
        },
      },
      { type: "separator" },
      {
        label: "Start INDHU at Windows Login",
        type: "checkbox",
        checked: Boolean(loginSettings.openAtLogin),
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked });
          rebuildMenu();
        },
      },
      { type: "separator" },
      {
        label: "Quit INDHU",
        click: () => {
          app.isQuiting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
  };

  rebuildTrayMenu = rebuildMenu;
  rebuildMenu();
  tray.on("double-click", () => {
    if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
    mainWindow.show();
    mainWindow.focus();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow();
    }
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    // Grant microphone, camera & audio capture automatically for hands-free voice + video chat
    session.defaultSession.setPermissionRequestHandler(
      (_webContents, permission, callback) => {
        callback(
          [
            "media",
            "camera",
            "videoCapture",
            "audioCapture",
            "microphone",
            "notifications",
          ].includes(permission)
        );
      }
    );

    // Show main window immediately so double-clicking INDHU.exe always opens visible UI
    createMainWindow();
    setupTray();

    try {
      await startEmbeddedServer();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(BASE_URL);
      }
      createIslandWindow();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const errHtml = `<!doctype html><html><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#070b12;color:#fca5a5;font-family:system-ui,sans-serif;padding:24px;text-align:center"><h2>INDHU could not start its local server</h2><p style="color:#cbd5e1;max-width:520px">${msg}</p><p style="color:#94a3b8;font-size:12px">Check log: ${path.join(app.getPath("userData"), "server.log")}</p></body></html>`;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(errHtml)}`);
      }
    }

    globalShortcut.register("CommandOrControl+Shift+Space", () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        createMainWindow();
        return;
      }
      if (mainWindow.isVisible()) {
        mainWindow.hide();
      } else {
        mainWindow.show();
        mainWindow.focus();
      }
    });

    ipcMain.on("island:resize", (_e, expanded) => {
      positionIsland(Boolean(expanded));
    });

    ipcMain.on("island:move", (_e, delta) => {
      if (!islandWindow || islandWindow.isDestroyed()) return;
      const bounds = islandWindow.getBounds();
      const dx = Math.round(Number(delta?.dx) || 0);
      const dy = Math.round(Number(delta?.dy) || 0);
      if (dx !== 0 || dy !== 0) {
        islandWindow.setPosition(bounds.x + dx, bounds.y + dy);
      }
    });

    ipcMain.on("island:hide", () => {
      if (islandWindow && !islandWindow.isDestroyed()) {
        islandWindow.hide();
        rebuildTrayMenu?.();
      }
    });

    ipcMain.on("island:show", () => {
      if (!islandWindow || islandWindow.isDestroyed()) {
        createIslandWindow();
      } else {
        positionIsland(false);
        islandWindow.show();
      }
      rebuildTrayMenu?.();
    });

    ipcMain.on("hud:open", () => {
      if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      mainWindow.setAlwaysOnTop(true);
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setAlwaysOnTop(false);
        }
      }, 250);
    });

    ipcMain.on("hud:hide", () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
    });
  });

  app.on("before-quit", () => {
    app.isQuiting = true;
    globalShortcut.unregisterAll();
    if (serverProcess) {
      serverProcess.kill();
      serverProcess = null;
    }
  });

  app.on("window-all-closed", (e) => {
    if (tray) e.preventDefault();
  });
}
