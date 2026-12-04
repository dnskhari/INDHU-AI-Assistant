import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { addMemoryFact, searchMemories } from "@/lib/memory";

const execFileAsync = promisify(execFile);

async function runPowershell(script: string): Promise<string> {
  const { stdout } = await execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script],
    { timeout: 10000 }
  );
  return stdout.trim();
}

export const PC_TOOL_DECLARATIONS = [
  {
    type: "function" as const,
    name: "get_system_stats",
    description:
      "Reads live Windows laptop telemetry including battery level, charging state, RAM usage, CPU load, and Wi-Fi SSID.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    type: "function" as const,
    name: "open_app",
    description:
      "Launches a desktop application on the user's Windows laptop (e.g., brave, chrome, edge, camera, code, notepad, calc, explorer, settings, terminal, taskmgr, spotify, whatsapp, word, excel, vlc, telegram, discord, or any installed Start Menu app).",
    parameters: {
      type: "object",
      properties: {
        app_name: {
          type: "string",
          description: "Application name to open, such as brave, chrome, camera, notepad, calc, code, explorer, settings, spotify.",
        },
      },
      required: ["app_name"],
    },
  },
  {
    type: "function" as const,
    name: "open_url",
    description:
      "Opens a website URL in the laptop's default web browser (for example YouTube, Gmail, GitHub, or a Google search URL).",
    parameters: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Full http:// or https:// URL to open.",
        },
      },
      required: ["url"],
    },
  },
  {
    type: "function" as const,
    name: "control_media_volume",
    description:
      "Controls laptop speaker volume or media playback (volume_up, volume_down, mute_toggle, play_pause, next_track, prev_track).",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "volume_up",
            "volume_down",
            "mute_toggle",
            "play_pause",
            "next_track",
            "prev_track",
          ],
          description: "Volume or media key action to trigger.",
        },
        steps: {
          type: "number",
          description: "Optional repeat count (1 to 10) for volume_up or volume_down.",
        },
      },
      required: ["action"],
    },
  },
  {
    type: "function" as const,
    name: "search_files",
    description:
      "Searches for files or folders matching a keyword inside Desktop, Documents, or Downloads.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Filename keyword to search for.",
        },
        folder: {
          type: "string",
          enum: ["desktop", "documents", "downloads", "all"],
          description: "Which user folder to search.",
        },
      },
      required: ["query"],
    },
  },
  {
    type: "function" as const,
    name: "open_folder",
    description:
      "Opens a standard user folder (desktop, documents, downloads, pictures, music, videos) in Windows File Explorer.",
    parameters: {
      type: "object",
      properties: {
        folder: {
          type: "string",
          enum: ["desktop", "documents", "downloads", "pictures", "music", "videos"],
        },
      },
      required: ["folder"],
    },
  },
  {
    type: "function" as const,
    name: "open_file",
    description:
      "Opens a document, image, PDF, or media file matching a name/path in Desktop, Documents, or Downloads using its default Windows app.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "File name or full path inside user folders (e.g. 'notes.txt', 'resume.pdf').",
        },
      },
      required: ["query"],
    },
  },
  {
    type: "function" as const,
    name: "close_app",
    description:
      "Closes a running Windows application or document viewer (e.g., notepad, chrome, edge, code, winword, excel, powerpnt, acrobat, mspaint, spotify, explorer).",
    parameters: {
      type: "object",
      properties: {
        app_name: {
          type: "string",
          description: "Application or viewer process to close.",
        },
      },
      required: ["app_name"],
    },
  },
  {
    type: "function" as const,
    name: "lock_pc",
    description: "Locks the Windows laptop screen immediately.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    type: "function" as const,
    name: "save_memory",
    description:
      "Permanently saves a personal fact, preference, date, goal, or detail about Boss to local memory so INDHU always remembers it.",
    parameters: {
      type: "object",
      properties: {
        fact: {
          type: "string",
          description: "Clear concise fact about Boss to remember.",
        },
        category: {
          type: "string",
          enum: ["personal", "preference", "project", "routine"],
        },
      },
      required: ["fact"],
    },
  },
  {
    type: "function" as const,
    name: "recall_memories",
    description:
      "Searches INDHU's saved local memory store semantically for past facts or preferences about Boss.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Topic or question to recall about Boss.",
        },
      },
      required: ["query"],
    },
  },
];

const APP_MAP: Record<string, string> = {
  brave: "brave",
  "brave browser": "brave",
  chrome: "chrome",
  "google chrome": "chrome",
  edge: "msedge",
  "microsoft edge": "msedge",
  firefox: "firefox",
  camera: "microsoft.windows.camera:",
  "windows camera": "microsoft.windows.camera:",
  notepad: "notepad",
  calc: "calc",
  calculator: "calc",
  explorer: "explorer",
  files: "explorer",
  "file explorer": "explorer",
  code: "code",
  vscode: "code",
  "vs code": "code",
  settings: "ms-settings:",
  terminal: "wt",
  powershell: "powershell",
  cmd: "cmd",
  taskmgr: "taskmgr",
  "task manager": "taskmgr",
  paint: "mspaint",
  spotify: "spotify:",
  whatsapp: "whatsapp:",
  word: "winword",
  winword: "winword",
  excel: "excel",
  powerpoint: "powerpnt",
  vlc: "vlc",
  telegram: "telegram",
  discord: "discord",
  zoom: "zoom",
};

function findKnownAppExecutable(raw: string): string | null {
  if (raw === "brave" || raw === "brave browser") {
    const candidates = [
      path.join(
        process.env.ProgramFiles || "C:\\Program Files",
        "BraveSoftware",
        "Brave-Browser",
        "Application",
        "brave.exe"
      ),
      path.join(
        process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
        "BraveSoftware",
        "Brave-Browser",
        "Application",
        "brave.exe"
      ),
      path.join(
        process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
        "BraveSoftware",
        "Brave-Browser",
        "Application",
        "brave.exe"
      ),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

async function findStartMenuApp(query: string): Promise<string | null> {
  const safeQuery = query.replace(/[^a-z0-9 _.-]/gi, "").trim();
  if (!safeQuery) return null;
  const script =
    `$q = '${safeQuery.replace(/'/g, "''")}'; ` +
    "$roots = @(\"$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\", \"$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs\"); " +
    "$lnk = $roots | Where-Object { Test-Path $_ } | ForEach-Object { Get-ChildItem -Path $_ -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue } | Where-Object { $_.BaseName -like \"*$q*\" } | Select-Object -First 1 -ExpandProperty FullName; " +
    "if ($lnk) { Write-Output \"LNK:$lnk\"; exit }; " +
    "$uwp = Get-StartApps | Where-Object { $_.Name -like \"*$q*\" } | Select-Object -First 1 -ExpandProperty AppID; " +
    "if ($uwp) { Write-Output \"UWP:$uwp\" }";
  const match = await runPowershell(script);
  return match || null;
}

export async function getSystemStatsSummary() {
  const totalMemGb = (os.totalmem() / 1024 ** 3).toFixed(1);
  const freeMemGb = (os.freemem() / 1024 ** 3).toFixed(1);
  const usedMemGb = ((os.totalmem() - os.freemem()) / 1024 ** 3).toFixed(1);
  const uptimeHours = (os.uptime() / 3600).toFixed(1);

  let batteryPercent: number | null = null;
  let charging = false;
  let cpuLoad: number | null = null;

  try {
    const raw = await runPowershell(
      "$b = Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining, BatteryStatus; " +
        "$c = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average; " +
        "[PSCustomObject]@{ battery=$b.EstimatedChargeRemaining; status=$b.BatteryStatus; cpu=[math]::Round($c,1) } | ConvertTo-Json -Compress"
    );
    if (raw) {
      const parsed = JSON.parse(raw) as {
        battery?: number;
        status?: number;
        cpu?: number;
      };
      if (typeof parsed.battery === "number") batteryPercent = parsed.battery;
      if (typeof parsed.status === "number") charging = parsed.status === 2;
      if (typeof parsed.cpu === "number") cpuLoad = parsed.cpu;
    }
  } catch {
    // Telemetry fallback if WMI query is unavailable
  }

  return {
    hostname: os.hostname(),
    totalMemoryGb: totalMemGb,
    usedMemoryGb: usedMemGb,
    freeMemoryGb: freeMemGb,
    cpuLoadPercent: cpuLoad,
    batteryPercent,
    charging,
    uptimeHours,
  };
}

export async function executePcTool(
  name: string,
  args: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  try {
    switch (name) {
      case "get_system_stats": {
        const stats = await getSystemStatsSummary();
        return { ok: true, stats };
      }

      case "open_app": {
        const raw = String(args.app_name || "").trim().toLowerCase();
        if (!raw) {
          return { ok: false, error: "Application name is required." };
        }
        const explicitExe = findKnownAppExecutable(raw);
        if (explicitExe) {
          await runPowershell(`Start-Process '${explicitExe.replace(/'/g, "''")}'`);
          return { ok: true, launched: explicitExe };
        }

        const mapped = APP_MAP[raw];
        if (mapped) {
          try {
            await runPowershell(`Start-Process '${mapped.replace(/'/g, "''")}'`);
            return { ok: true, launched: mapped };
          } catch {
            // Fall through to Start Menu / UWP search if direct alias isn't on PATH
          }
        }

        const startHit = await findStartMenuApp(raw);
        if (startHit?.startsWith("LNK:")) {
          const lnkPath = startHit.slice(4);
          await runPowershell(`Start-Process '${lnkPath.replace(/'/g, "''")}'`);
          return { ok: true, launched: lnkPath };
        }
        if (startHit?.startsWith("UWP:")) {
          const appId = startHit.slice(4).replace(/'/g, "''");
          await runPowershell(`Start-Process 'shell:AppsFolder\\${appId}'`);
          return { ok: true, launched: appId };
        }

        return {
          ok: false,
          error: `Could not find '${raw}' on this PC. Try Chrome, Brave, Edge, Camera, Notepad, Calculator, VS Code, or Explorer.`,
        };
      }

      case "open_url": {
        const urlStr = String(args.url || "").trim();
        let parsed: URL;
        try {
          parsed = new URL(urlStr);
        } catch {
          return { ok: false, error: "Invalid URL format." };
        }
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          return { ok: false, error: "Only http and https URLs are allowed." };
        }
        const safeUrl = parsed.toString().replace(/'/g, "''");
        await runPowershell(`Start-Process '${safeUrl}'`);
        return { ok: true, openedUrl: parsed.toString() };
      }

      case "control_media_volume": {
        const action = String(args.action || "");
        const steps = Math.max(1, Math.min(10, Number(args.steps) || 2));
        const keyMap: Record<string, number> = {
          mute_toggle: 173,
          volume_down: 174,
          volume_up: 175,
          next_track: 176,
          prev_track: 177,
          play_pause: 179,
        };
        const code = keyMap[action];
        if (!code) {
          return { ok: false, error: `Unknown media/volume action: ${action}` };
        }
        const repeat = action === "volume_up" || action === "volume_down" ? steps : 1;
        await runPowershell(
          `$ws = New-Object -ComObject WScript.Shell; 1..${repeat} | ForEach-Object { $ws.SendKeys([char]${code}) }`
        );
        return { ok: true, action, steps: repeat };
      }

      case "search_files": {
        const query = String(args.query || "").trim().toLowerCase();
        if (!query) return { ok: false, error: "Search query is empty." };
        const folderArg = String(args.folder || "all").toLowerCase();
        const home = os.homedir();
        const roots =
          folderArg === "all"
            ? ["Desktop", "Documents", "Downloads"].map((d) => path.join(home, d))
            : [path.join(home, folderArg.charAt(0).toUpperCase() + folderArg.slice(1))];

        const matches: string[] = [];
        for (const root of roots) {
          if (!fs.existsSync(root)) continue;
          const entries = fs.readdirSync(root, { withFileTypes: true });
          for (const entry of entries) {
            if (entry.name.toLowerCase().includes(query)) {
              matches.push(path.join(root, entry.name));
              if (matches.length >= 12) break;
            }
          }
          if (matches.length >= 12) break;
        }
        return { ok: true, query, matches };
      }

      case "open_folder": {
        const folder = String(args.folder || "desktop").toLowerCase();
        const folderMap: Record<string, string> = {
          desktop: "Desktop",
          documents: "Documents",
          downloads: "Downloads",
          pictures: "Pictures",
          music: "Music",
          videos: "Videos",
        };
        const sub = folderMap[folder];
        if (!sub) return { ok: false, error: "Unsupported folder." };
        const targetPath = path.join(os.homedir(), sub).replace(/'/g, "''");
        await runPowershell(`Start-Process explorer.exe '${targetPath}'`);
        return { ok: true, opened: targetPath };
      }

      case "open_file": {
        const rawQuery = String(args.query || "").trim();
        if (!rawQuery) return { ok: false, error: "File name or path is required." };
        const blockedExt = /\.(exe|bat|cmd|ps1|vbs|msi|scr)$/i;
        const home = os.homedir();
        let target: string | null = null;

        if (path.isAbsolute(rawQuery) && fs.existsSync(rawQuery)) {
          const resolved = path.resolve(rawQuery);
          if (resolved.toLowerCase().startsWith(home.toLowerCase())) {
            target = resolved;
          }
        } else {
          const q = rawQuery.toLowerCase();
          const roots = ["Desktop", "Documents", "Downloads"].map((d) =>
            path.join(home, d)
          );
          for (const root of roots) {
            if (!fs.existsSync(root)) continue;
            for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
              if (entry.isFile() && entry.name.toLowerCase().includes(q)) {
                target = path.join(root, entry.name);
                break;
              }
            }
            if (target) break;
          }
        }

        if (!target) {
          return {
            ok: false,
            error: `Could not find '${rawQuery}' in Desktop, Documents, or Downloads.`,
          };
        }
        if (blockedExt.test(target)) {
          return {
            ok: false,
            error: "Cannot open executable/script files via open_file; use open_app instead.",
          };
        }
        await runPowershell(`Start-Process '${target.replace(/'/g, "''")}'`);
        return { ok: true, openedFile: target };
      }

      case "close_app": {
        const raw = String(args.app_name || "").trim().toLowerCase();
        const closeMap: Record<string, string> = {
          ...APP_MAP,
          brave: "brave",
          "brave browser": "brave",
          camera: "WindowsCamera",
          "windows camera": "WindowsCamera",
          word: "WINWORD",
          winword: "WINWORD",
          excel: "EXCEL",
          powerpoint: "POWERPNT",
          powerpnt: "POWERPNT",
          pdf: "Acrobat",
          acrobat: "Acrobat",
          photos: "Photos",
          vlc: "vlc",
        };
        const proc = closeMap[raw];
        if (!proc || proc.endsWith(":")) {
          return {
            ok: false,
            error: `Process '${raw}' is not in the safe close list (chrome, edge, notepad, calc, code, word, excel, acrobat, spotify, explorer).`,
          };
        }
        await runPowershell(
          `Stop-Process -Name '${proc.replace(/'/g, "''")}' -ErrorAction SilentlyContinue; exit 0`
        );
        return { ok: true, closed: proc };
      }

      case "lock_pc": {
        await execFileAsync("rundll32.exe", ["user32.dll,LockWorkStation"]);
        return { ok: true, locked: true };
      }

      case "save_memory": {
        const fact = String(args.fact || "").trim();
        const category = String(args.category || "personal");
        if (!fact) return { ok: false, error: "Fact is empty." };
        const saved = await addMemoryFact(fact, category);
        return { ok: true, saved: saved.fact, category: saved.category };
      }

      case "recall_memories": {
        const query = String(args.query || "").trim();
        const matches = await searchMemories(query || "Boss", 10);
        return {
          ok: true,
          matches: matches.map((m) => ({
            fact: m.fact,
            category: m.category,
            createdAt: m.createdAt,
          })),
        };
      }

      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "PC tool execution failed.",
    };
  }
}
