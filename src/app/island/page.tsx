"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  BatteryCharging,
  ChevronDown,
  ChevronUp,
  Cpu,
  FolderOpen,
  Maximize2,
  Mic,
  MicOff,
  Move,
  Radio,
  Send,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  ASSISTANT_CONFIG,
  AssistantState,
  DEFAULT_DIAL_SETTINGS,
  HUD_THEMES,
  HudThemeId,
} from "@/config/assistant";
import {
  startWakeListener,
  WAKE_CHANNEL,
  WAKE_STORAGE_KEY,
} from "@/lib/wake-engine";
import { fetchNeuralSpeechBlob, playSpeechBlob } from "@/lib/tts-client";
import { PcmRecorderHandle, startPcmRecorder } from "@/lib/pcm-recorder";

interface SystemStats {
  batteryPercent: number | null;
  charging: boolean;
  cpuLoadPercent: number | null;
  usedMemoryGb: string;
  totalMemoryGb: string;
}

const DIAL_STORAGE_KEY = "indhu-hud-dial-v7";

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function sanitizeForSpeech(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/```[\s\S]*?```/g, " Done, Boss. ")
    .replace(/\*[^*\n]{2,80}\*/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/&/g, " and ")
    .replace(/[#*_~`><]/g, "")
    .replace(/\n+/g, ". ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function FloatingIslandOrb({
  state,
  themeId,
}: {
  state: AssistantState;
  themeId: HudThemeId;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const themeRef = useRef(themeId);
  stateRef.current = state;
  themeRef.current = themeId;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 132;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const particles = Array.from({ length: 70 }, (_, i) => ({
      angle: (i / 70) * Math.PI * 2,
      radiusRatio: 0.18 + Math.random() * 0.72,
      speed: (0.4 + Math.random() * 0.5) * (i % 2 === 0 ? 1 : -1),
      size: 0.8 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
      slot: i % 4,
    }));

    const fogPlumes = Array.from({ length: 8 }, (_, i) => ({
      angle: (i / 8) * Math.PI * 2,
      speed: (0.14 + Math.random() * 0.12) * (i % 2 === 0 ? 1 : -1),
      dist: 28 + (i % 3) * 10,
      r: 22 + Math.random() * 14,
      slot: i % 4,
    }));

    let animId = 0;
    let t = 0;

    const render = () => {
      const theme = HUD_THEMES[themeRef.current] || HUD_THEMES.peacock;
      const curState = stateRef.current;
      const speed =
        curState === "thinking"
          ? 2.0
          : curState === "speaking"
          ? 1.7
          : curState === "listening"
          ? 1.4
          : 0.9;
      t += 0.022 * speed;

      ctx.clearRect(0, 0, size, size);
      const cx = size / 2;
      const cy = size / 2;
      const baseR = 34;
      const colors = [theme.primary, theme.secondary, theme.tertiary, theme.accent];

      // 1. Borderless radial glow & swirling Peacock fog plumes
      const outerGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, size / 2);
      outerGlow.addColorStop(0, hexToRgba(theme.primary, 0.45));
      outerGlow.addColorStop(0.55, hexToRgba(theme.secondary, 0.2));
      outerGlow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = outerGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const p of fogPlumes) {
        const a = p.angle + t * p.speed;
        const fx = cx + Math.cos(a) * p.dist;
        const fy = cy + Math.sin(a) * p.dist * 0.85;
        const col = colors[p.slot];
        const mist = ctx.createRadialGradient(fx, fy, 0, fx, fy, p.r);
        mist.addColorStop(0, hexToRgba(col, 0.22));
        mist.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = mist;
        ctx.beginPath();
        ctx.arc(fx, fy, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Broad glowing Peacock Feather orbital ribbons
      for (let i = 0; i < 6; i++) {
        const tilt = (i / 6) * Math.PI + t * 0.3 * (i % 2 === 0 ? 1 : -1);
        const orbitR = baseR * (1.16 + (i % 3) * 0.14);
        const col = colors[i % 4];
        const grad = ctx.createLinearGradient(
          cx - orbitR,
          cy - orbitR,
          cx + orbitR,
          cy + orbitR
        );
        grad.addColorStop(0, hexToRgba(col, 0.85));
        grad.addColorStop(0.5, hexToRgba(theme.primary, 0.9));
        grad.addColorStop(1, hexToRgba(colors[(i + 1) % 4], 0.8));

        ctx.strokeStyle = grad;
        ctx.lineWidth = i % 3 === 0 ? 2.1 : 2.8;
        ctx.shadowColor = col;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        for (let s = 0; s <= 64; s++) {
          const theta = (s / 64) * Math.PI * 2;
          const wobble = Math.sin(theta * 3 + t * 2.2 + i) * 3.4;
          const rx = (orbitR + wobble) * 1.15;
          const ry = (orbitR + wobble) * 0.72;
          const px = rx * Math.cos(theta);
          const py = ry * Math.sin(theta);
          const rotX = px * Math.cos(tilt) - py * Math.sin(tilt);
          const rotY = px * Math.sin(tilt) + py * Math.cos(tilt);
          if (s === 0) ctx.moveTo(cx + rotX, cy + rotY);
          else ctx.lineTo(cx + rotX, cy + rotY);
        }
        ctx.closePath();
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.strokeStyle = "rgba(235, 255, 252, 0.45)";
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      ctx.restore();

      // 3. Dark sphere core + swirling internal particles
      const coreGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, baseR);
      coreGrad.addColorStop(0, hexToRgba(theme.primary, 0.25));
      coreGrad.addColorStop(0.5, hexToRgba(theme.bgFrom, 0.92));
      coreGrad.addColorStop(1, hexToRgba(theme.bgTo, 0.98));
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
      ctx.fill();

      for (const pt of particles) {
        const a = pt.angle + t * pt.speed * 0.5;
        const rad = baseR * pt.radiusRatio;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        const tw = 0.55 + 0.45 * Math.sin(t * 3 + pt.phase);
        ctx.fillStyle = hexToRgba(colors[pt.slot], 0.75 * tw);
        ctx.beginPath();
        ctx.arc(px, py, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Radiant star & outer ring
      const star = ctx.createRadialGradient(cx, cy, 0, cx, cy, baseR * 0.45);
      star.addColorStop(0, "rgba(255,255,255,0.96)");
      star.addColorStop(0.4, hexToRgba(theme.primary, 0.65));
      star.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = star;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 0.45, 0, Math.PI * 2);
      ctx.fill();

      const ringGrad = ctx.createLinearGradient(
        cx - baseR,
        cy - baseR,
        cx + baseR,
        cy + baseR
      );
      ringGrad.addColorStop(0, theme.secondary);
      ringGrad.addColorStop(0.5, theme.primary);
      ringGrad.addColorStop(1, theme.accent);
      ctx.strokeStyle = ringGrad;
      ctx.lineWidth = 2.2;
      ctx.shadowColor = theme.primary;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;

      animId = window.requestAnimationFrame(render);
    };

    animId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(animId);
  }, []);

  return <canvas ref={canvasRef} className="h-[132px] w-[132px] shrink-0" />;
}

export default function IslandOverlayPage() {
  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState<AssistantState>("standby");
  const [themeId, setThemeId] = useState<HudThemeId>(DEFAULT_DIAL_SETTINGS.theme);
  const [input, setInput] = useState("");
  const [lastReply, setLastReply] = useState("Ready for you, Boss.");
  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [timeStr, setTimeStr] = useState("--:--");
  const [browserPos, setBrowserPos] = useState<{ x: number; y: number } | null>(null);
  const [pullDownPx, setPullDownPx] = useState(0);
  const [dismissedInBrowser, setDismissedInBrowser] = useState(false);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);

  const pcmRecorderRef = useRef<PcmRecorderHandle | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const stateRef = useRef<AssistantState>(state);
  stateRef.current = state;
  const sendCommandRef = useRef<(text: string) => Promise<void>>(async () => {});
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    lastX: number;
    lastY: number;
    totalDy: number;
  }>({ active: false, moved: false, lastX: 0, lastY: 0, totalDy: 0 });

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";

    const syncTheme = () => {
      try {
        const raw = localStorage.getItem(DIAL_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { theme?: HudThemeId };
          if (parsed.theme && HUD_THEMES[parsed.theme]) {
            setThemeId(parsed.theme);
          }
        }
      } catch {
        // Ignore storage errors
      }
    };
    syncTheme();
    window.addEventListener("storage", syncTheme);
    return () => window.removeEventListener("storage", syncTheme);
  }, []);

  useEffect(() => {
    window.indhuDesktop?.resizeIsland?.(expanded);
  }, [expanded]);

  useEffect(() => {
    const updateClock = () => {
      setTimeStr(
        new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
      );
    };
    const fetchStats = () => {
      fetch("/api/pc")
        .then((r) => r.json())
        .then((d: { stats?: SystemStats }) => {
          if (d.stats) setStats(d.stats);
        })
        .catch(() => {});
    };
    updateClock();
    fetchStats();
    const t1 = window.setInterval(updateClock, 15000);
    const t2 = window.setInterval(fetchStats, 20000);
    return () => {
      window.clearInterval(t1);
      window.clearInterval(t2);
    };
  }, []);

  // Hydrate & cross-window sync for hands-free Wake Word ('Hey INDHU')
  useEffect(() => {
    try {
      const stored = localStorage.getItem(WAKE_STORAGE_KEY);
      if (stored !== null) {
        setWakeWordEnabled(stored === "true");
      } else if (window.indhuDesktop?.isElectron) {
        setWakeWordEnabled(true);
        localStorage.setItem(WAKE_STORAGE_KEY, "true");
      }
    } catch {
      // Ignore storage errors
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === WAKE_STORAGE_KEY && e.newValue !== null) {
        setWakeWordEnabled(e.newValue === "true");
      }
    };
    window.addEventListener("storage", onStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(WAKE_CHANNEL);
      channel.onmessage = (ev: MessageEvent<{ type?: string; enabled?: boolean }>) => {
        if (ev.data?.type === "wake-toggle" && typeof ev.data.enabled === "boolean") {
          setWakeWordEnabled(ev.data.enabled);
        }
      };
    }

    return () => {
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, []);

  const toggleWakeWord = useCallback(() => {
    setWakeWordEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(WAKE_STORAGE_KEY, String(next));
        if (typeof BroadcastChannel !== "undefined") {
          const ch = new BroadcastChannel(WAKE_CHANNEL);
          ch.postMessage({ type: "wake-toggle", enabled: next });
          ch.close();
        }
      } catch {
        // Ignore broadcast/storage errors
      }
      return next;
    });
  }, []);

  const dismissIsland = useCallback(() => {
    setExpanded(false);
    setPullDownPx(0);
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
    }
    if (window.indhuDesktop?.hideIsland) {
      window.indhuDesktop.hideIsland();
    } else {
      setDismissedInBrowser(true);
    }
  }, []);

  // Global drag handler: drag freely anywhere, or drag down (>= 110px) & release to dismiss
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current.active) return;
      const dx = e.screenX - dragRef.current.lastX;
      const dy = e.screenY - dragRef.current.lastY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        dragRef.current.moved = true;
      }
      dragRef.current.lastX = e.screenX;
      dragRef.current.lastY = e.screenY;
      dragRef.current.totalDy += dy;
      setPullDownPx(dragRef.current.totalDy > 40 ? dragRef.current.totalDy : 0);

      if (window.indhuDesktop?.moveIsland) {
        window.indhuDesktop.moveIsland(dx, dy);
      } else {
        setBrowserPos((prev) => ({
          x: (prev?.x ?? window.innerWidth - 240) + dx,
          y: Math.max(8, (prev?.y ?? 16) + dy),
        }));
      }
    };
    const onUp = () => {
      if (!dragRef.current.active) return;
      const shouldDismiss = dragRef.current.totalDy >= 110;
      dragRef.current.active = false;
      dragRef.current.totalDy = 0;
      setPullDownPx(0);
      if (shouldDismiss) {
        dismissIsland();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dismissIsland]);

  const startDrag = (e: React.PointerEvent) => {
    dragRef.current = {
      active: true,
      moved: false,
      lastX: e.screenX,
      lastY: e.screenY,
      totalDy: 0,
    };
  };

  const unlockAudio = useCallback(() => {
    if (typeof Audio === "undefined") return;
    if (!activeAudioRef.current) {
      activeAudioRef.current = new Audio();
      activeAudioRef.current.preload = "auto";
    }
    const el = activeAudioRef.current;
    if (!el.dataset?.unlocked) {
      el.src =
        "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
      el.volume = 0.01;
      void el
        .play()
        .then(() => {
          el.pause();
          el.volume = 1;
          if (el.dataset) el.dataset.unlocked = "1";
        })
        .catch(() => {
          el.volume = 1;
        });
    }
  }, []);

  const speak = useCallback(async (raw: string) => {
    const text = sanitizeForSpeech(raw);
    if (!text) {
      setState("standby");
      return;
    }
    if (activeAudioRef.current) {
      activeAudioRef.current.onended = null;
      activeAudioRef.current.onerror = null;
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
    }
    try {
      setState("speaking");
      const blob = await fetchNeuralSpeechBlob(text);
      if (!blob) {
        setState("standby");
        return;
      }
      const audio = activeAudioRef.current || new Audio();
      activeAudioRef.current = audio;
      await playSpeechBlob(
        audio,
        blob,
        () => setState("standby"),
        () => setState("standby")
      );
    } catch {
      setState("standby");
    }
  }, []);

  const sendCommand = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      unlockAudio();
      setState("thinking");
      setExpanded(true);
      setLastReply("Working on it, Boss...");

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: trimmed,
            previousInteractionId: interactionId,
          }),
        });
        if (!res.body) {
          setState("standby");
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let reply = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const payload = JSON.parse(line.slice(6)) as {
              type: string;
              text?: string;
              interactionId?: string;
              name?: string;
              error?: string;
            };
            if (payload.type === "meta" && payload.interactionId) {
              setInteractionId(payload.interactionId);
            } else if (payload.type === "tool" && payload.name) {
              setLastReply(`Running ${payload.name.replace(/_/g, " ")}...`);
            } else if (payload.type === "delta" && payload.text) {
              reply += payload.text;
              setLastReply(reply);
            } else if (payload.type === "error") {
              setLastReply(payload.error || "Error");
            }
          }
        }
        if (reply) void speak(reply);
        else setState("standby");
      } catch {
        setLastReply("Connection error, Boss.");
        setState("standby");
      }
    },
    [interactionId, speak, unlockAudio]
  );

  sendCommandRef.current = sendCommand;

  // Background 'Hey INDHU' wake-word engine (stays active even if Island was dismissed to tray)
  useEffect(() => {
    if (!wakeWordEnabled) return;
    return startWakeListener({
      isPaused: () => {
        try {
          if (localStorage.getItem("indhu-hud-busy") === "1") return true;
        } catch {
          // Ignore storage errors
        }
        return stateRef.current !== "standby";
      },
      onWake: (command) => {
        if (window.indhuDesktop?.openMainHud) {
          window.indhuDesktop.openMainHud();
          if (typeof BroadcastChannel !== "undefined") {
            const ch = new BroadcastChannel(WAKE_CHANNEL);
            ch.postMessage({ type: "wake", command });
            ch.close();
          }
          return;
        }
        window.focus();
        if (command.length >= 2) {
          void sendCommandRef.current(command);
        } else {
          setExpanded(true);
          setLastReply("Yes Boss, I'm right here!");
        }
      },
      onPermissionDenied: () => setWakeWordEnabled(false),
    });
  }, [wakeWordEnabled]);

  const cleanupMic = useCallback(() => {
    if (pcmRecorderRef.current) {
      pcmRecorderRef.current.stop();
      pcmRecorderRef.current = null;
    }
  }, []);

  const toggleMic = useCallback(async () => {
    unlockAudio();
    if (state === "listening" && pcmRecorderRef.current) {
      pcmRecorderRef.current.stop();
      pcmRecorderRef.current = null;
      return;
    }

    try {
      const handle = await startPcmRecorder({
        vadSilenceMs: 1250,
        maxWaitMs: 9000,
        onStop: async (wavBlob) => {
          pcmRecorderRef.current = null;
          if (!wavBlob) {
            setState("standby");
            return;
          }
          setState("thinking");
          const form = new FormData();
          form.append("audio", wavBlob, "voice.wav");
          try {
            const res = await fetch("/api/transcribe", { method: "POST", body: form });
            const data = (await res.json()) as { transcript?: string };
            if (data.transcript?.trim()) await sendCommand(data.transcript.trim());
            else setState("standby");
          } catch {
            setState("standby");
          }
        },
      });
      pcmRecorderRef.current = handle;
      setState("listening");
    } catch {
      cleanupMic();
      setState("standby");
    }
  }, [cleanupMic, sendCommand, state, unlockAudio]);

  const runQuickPc = async (action: string, args: Record<string, unknown> = {}) => {
    await fetch("/api/pc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, args }),
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const text = input;
    setInput("");
    void sendCommand(text);
  };

  const theme = HUD_THEMES[themeId] || HUD_THEMES.peacock;
  const readyToDismiss = pullDownPx >= 110;
  const pullingDown = pullDownPx > 40;

  if (dismissedInBrowser) {
    return (
      <div className="flex min-h-screen w-full items-start justify-end bg-transparent p-3">
        <button
          type="button"
          onClick={() => setDismissedInBrowser(false)}
          className="font-hud-mono rounded-full bg-slate-950/85 px-3 py-1.5 text-[10px] tracking-[0.16em] text-teal-200 shadow-lg backdrop-blur-md hover:bg-slate-900"
        >
          SHOW INDHU ORB
        </button>
      </div>
    );
  }

  return (
    <div
      className="flex min-h-screen w-full items-start justify-end bg-transparent select-none"
      style={
        browserPos
          ? { position: "fixed", left: browserPos.x, top: browserPos.y, width: "auto" }
          : undefined
      }
    >
      <div className="flex w-full max-w-[340px] flex-col items-center bg-transparent">
        {/* Borderless Floating Peacock Feather Orb — drag to move, drag down to close, click to speak */}
        <div
          onPointerDown={startDrag}
          onClick={() => {
            if (!dragRef.current.moved) void toggleMic();
          }}
          title="Drag to move · Drag down to close · Click to talk to INDHU"
          className="group relative flex cursor-grab flex-col items-center active:cursor-grabbing"
        >
          <FloatingIslandOrb state={state} themeId={themeId} />

          {/* Status pill morphs cleanly into drag-down dismiss cue when pulled downward */}
          <div
            className="mt-0.5 flex items-center gap-1.5 rounded-full px-2.5 py-1 backdrop-blur-md transition-colors"
            style={{
              backgroundColor: readyToDismiss
                ? "rgba(225, 29, 72, 0.88)"
                : pullingDown
                ? "rgba(245, 158, 11, 0.78)"
                : "rgba(2, 6, 23, 0.65)",
              boxShadow: readyToDismiss
                ? "0 0 16px rgba(244, 63, 94, 0.65)"
                : undefined,
            }}
          >
            <Move className="h-2.5 w-2.5 text-slate-200" />
            <span
              className="font-hud-mono text-[10px] font-medium tracking-[0.16em]"
              style={{
                color: readyToDismiss || pullingDown ? "#ffffff" : theme.primary,
              }}
            >
              {readyToDismiss
                ? "× RELEASE TO CLOSE"
                : pullingDown
                ? "↓ DRAG DOWN TO CLOSE"
                : `${ASSISTANT_CONFIG.name} · ${state.toUpperCase()}`}
            </span>
          </div>
        </div>

        {/* Compact floating action dots directly below orb */}
        <div className="mt-1.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void toggleMic()}
            aria-label="Voice command"
            title="Voice command"
            className="flex h-7 w-7 items-center justify-center rounded-full backdrop-blur-md transition"
            style={{
              backgroundColor:
                state === "listening" ? theme.primary : "rgba(4, 15, 24, 0.78)",
              color: state === "listening" ? "#02060d" : theme.primary,
              boxShadow: `0 0 10px ${hexToRgba(theme.primary, 0.35)}`,
            }}
          >
            {state === "listening" ? (
              <Mic className="h-3.5 w-3.5" />
            ) : (
              <MicOff className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleWakeWord}
            aria-label="Toggle Hey INDHU wake word"
            title={
              wakeWordEnabled
                ? "Hey INDHU wake word: ON (click to pause)"
                : "Hey INDHU wake word: OFF (click to enable)"
            }
            className="flex h-7 w-7 items-center justify-center rounded-full backdrop-blur-md transition"
            style={{
              backgroundColor: wakeWordEnabled
                ? "rgba(16, 185, 129, 0.28)"
                : "rgba(4, 15, 24, 0.78)",
              color: wakeWordEnabled ? "#5eead4" : "#94a3b8",
              boxShadow: wakeWordEnabled
                ? "0 0 10px rgba(20, 184, 166, 0.45)"
                : undefined,
            }}
          >
            <Radio className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (window.indhuDesktop?.openMainHud) window.indhuDesktop.openMainHud();
              else window.open("/", "_blank");
            }}
            aria-label="Open Full HUD"
            title="Open Full HUD"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/78 text-slate-200 backdrop-blur-md hover:bg-slate-900"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label="Toggle Details"
            title="Show/Hide Details Below"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/78 text-slate-200 backdrop-blur-md hover:bg-slate-900"
          >
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={dismissIsland}
            aria-label="Close Dynamic Island"
            title="Close Dynamic Island (or drag down)"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/78 text-rose-300 backdrop-blur-md hover:bg-rose-950/80"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Floating Details Below Orb (in the empty space, never enclosing the orb!) */}
        {expanded && (
          <div
            className="mt-2.5 w-full space-y-2 rounded-2xl p-3 text-xs text-slate-100 backdrop-blur-xl"
            style={{
              background: `linear-gradient(180deg, ${hexToRgba(theme.bgFrom, 0.86)} 0%, rgba(2, 6, 13, 0.9) 100%)`,
              boxShadow: `0 8px 28px rgba(0, 0, 0, 0.65), 0 0 16px ${hexToRgba(theme.primary, 0.16)}`,
            }}
          >
            <div className="font-hud-mono flex items-center justify-between text-[10px] text-slate-300">
              <span className="flex items-center gap-1">
                <Cpu className="h-3 w-3" style={{ color: theme.primary }} />
                CPU {stats?.cpuLoadPercent ?? "--"}%
              </span>
              <span>
                RAM {stats?.usedMemoryGb ?? "--"}/{stats?.totalMemoryGb ?? "--"} GB
              </span>
              <span className="flex items-center gap-1" style={{ color: theme.tertiary }}>
                <BatteryCharging className="h-3 w-3" />
                {stats?.batteryPercent ?? "--"}% · {timeStr}
              </span>
            </div>

            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void runQuickPc("control_media_volume", { action: "volume_down" })
                }
                className="flex flex-1 items-center justify-center gap-1 rounded-full bg-white/8 py-1.5 text-[10px] hover:bg-white/15"
              >
                <VolumeX className="h-3 w-3" style={{ color: theme.primary }} /> Vol -
              </button>
              <button
                type="button"
                onClick={() =>
                  void runQuickPc("control_media_volume", { action: "volume_up" })
                }
                className="flex flex-1 items-center justify-center gap-1 rounded-full bg-white/8 py-1.5 text-[10px] hover:bg-white/15"
              >
                <Volume2 className="h-3 w-3" style={{ color: theme.primary }} /> Vol +
              </button>
              <button
                type="button"
                onClick={() => void runQuickPc("open_folder", { folder: "downloads" })}
                className="flex flex-1 items-center justify-center gap-1 rounded-full bg-white/8 py-1.5 text-[10px] hover:bg-white/15"
              >
                <FolderOpen className="h-3 w-3" style={{ color: theme.primary }} /> Files
              </button>
            </div>

            <div className="max-h-20 overflow-y-auto rounded-xl bg-white/6 px-2.5 py-2 text-[11px] leading-snug text-slate-200">
              {lastReply}
            </div>

            <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Tell INDHU what to do..."
                className="min-w-0 flex-1 rounded-full bg-white/8 px-3 py-1.5 text-xs text-white placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-950 transition"
                style={{ backgroundColor: theme.primary }}
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
