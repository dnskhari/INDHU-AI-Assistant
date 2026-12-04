"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PictureInPicture2, SlidersHorizontal, Sparkles } from "lucide-react";
import {
  ASSISTANT_CONFIG,
  AssistantState,
  DEFAULT_DIAL_SETTINGS,
  HUD_THEMES,
  HudDialSettings,
} from "@/config/assistant";
import { ChatAttachment, ChatMessage, CommandHud } from "@/components/CommandHud";
import { DesignDial } from "@/components/DesignDial";
import { IndhuOrb } from "@/components/IndhuOrb";
import { fetchNeuralSpeechBlob, playSpeechBlob } from "@/lib/tts-client";
import { PcmRecorderHandle, startPcmRecorder } from "@/lib/pcm-recorder";
import {
  startWakeListener,
  WAKE_CHANNEL,
  WAKE_STORAGE_KEY,
} from "@/lib/wake-engine";

const DIAL_STORAGE_KEY = "indhu-hud-dial-v7";

function sanitizeForSpeech(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/```[\s\S]*?```/g, " I've put the code on your screen, Boss. ")
    .replace(/\*[^*\n]{2,80}\*/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/&/g, " and ")
    .replace(/[#*_~`><]/g, "")
    .replace(/^\s*[-•+]\s+/gm, "")
    .replace(/\n+/g, ". ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export default function HomePage() {
  const [state, setState] = useState<AssistantState>("standby");
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [dialOpen, setDialOpen] = useState(false);
  const [dialSide, setDialSide] = useState<"left" | "right">("right");
  const [settings, setSettings] = useState<HudDialSettings>(DEFAULT_DIAL_SETTINGS);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [apiConfigured, setApiConfigured] = useState<boolean | null>(null);
  const [modelName, setModelName] = useState<string>(ASSISTANT_CONFIG.defaultModel);
  const [clock, setClock] = useState({ time: "--:--", date: "---", greeting: "HELLO" });
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);
  const [memoryFactCount, setMemoryFactCount] = useState<number>(0);
  const [archives, setArchives] = useState<
    Array<{ id: string; filename: string; title: string; messageCount: number }>
  >([]);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [autoVadEnabled, setAutoVadEnabled] = useState(true);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const audioLevelRef = useRef(0);
  const pcmRecorderRef = useRef<PcmRecorderHandle | null>(null);
  const autoVadRef = useRef<PcmRecorderHandle | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const ttsSeqRef = useRef(0);
  const micBusyRef = useRef(false);
  const stateRef = useRef<AssistantState>(state);
  stateRef.current = state;
  const handleSendRef = useRef<(text: string) => Promise<void>>(async () => {});
  const toggleVoiceRef = useRef<() => Promise<void>>(async () => {});

  // Hydrate persisted visual dial settings
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DIAL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<HudDialSettings>;
        setSettings({ ...DEFAULT_DIAL_SETTINGS, ...parsed });
      }
    } catch {
      // Ignore malformed local storage
    }
  }, []);

  const updateSettings = useCallback((next: HudDialSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(DIAL_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  // Live clock & greeting
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const time = now.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
      const date = now
        .toLocaleDateString([], {
          weekday: "short",
          month: "short",
          day: "numeric",
        })
        .toUpperCase();
      const hr = now.getHours();
      const greeting =
        hr < 12 ? "GOOD MORNING" : hr < 17 ? "GOOD AFTERNOON" : "GOOD EVENING";
      setClock({ time, date, greeting });
    };
    tick();
    const timer = window.setInterval(tick, 15000);
    return () => window.clearInterval(timer);
  }, []);

  // Health check for Gemini API key status
  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((data: { configured?: boolean; model?: string }) => {
        setApiConfigured(Boolean(data.configured));
        if (data.model) setModelName(data.model);
      })
      .catch(() => setApiConfigured(false));
  }, []);

  // Keep front page clean on load: archive any past session into conversations/ instead of cluttering UI
  useEffect(() => {
    fetch("/api/memory")
      .then((res) => res.json())
      .then(
        async (data: {
          messages?: ChatMessage[];
          archives?: Array<{
            id: string;
            filename: string;
            title: string;
            messageCount: number;
          }>;
          factCount?: number;
        }) => {
          if (typeof data.factCount === "number") {
            setMemoryFactCount(data.factCount);
          }
          if (Array.isArray(data.archives)) {
            setArchives(data.archives);
          }
          if (Array.isArray(data.messages) && data.messages.length > 0) {
            const archRes = await fetch("/api/memory", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "archive" }),
            });
            const archData = (await archRes.json()) as {
              archives?: Array<{
                id: string;
                filename: string;
                title: string;
                messageCount: number;
              }>;
            };
            if (Array.isArray(archData.archives)) {
              setArchives(archData.archives);
            }
          }
        }
      )
      .catch(() => {});
  }, []);

  // Capture a crisp webcam frame when Live Camera is active
  const captureCameraFrame = useCallback(async (): Promise<ChatAttachment | null> => {
    const stream = cameraStreamRef.current;
    if (!stream) return null;
    try {
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
      const b64 = dataUrl.split(",")[1] || "";
      if (!b64) return null;
      return {
        id: `cam-${Date.now()}`,
        name: "live-camera.jpg",
        kind: "image",
        mimeType: "image/jpeg",
        data: b64,
        sizeBytes: b64.length,
      };
    } catch {
      return null;
    }
  }, []);

  const toggleCamera = useCallback(async () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
      setCameraStream(null);
      setCameraEnabled(false);
      if (autoVadRef.current) {
        autoVadRef.current.stop();
        autoVadRef.current = null;
      }
      if (stateRef.current === "listening") {
        setState("standby");
      }
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          role: "system",
          content: "Camera access is unavailable on this device.",
        },
      ]);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      });
      cameraStreamRef.current = stream;
      setCameraStream(stream);
      setCameraEnabled(true);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          role: "system",
          content: "Camera permission was denied. Allow camera access to video-talk with INDHU.",
        },
      ]);
    }
  }, []);

  // Smooth harmonic pulse while speaking (zero React re-renders, zero jitter)
  useEffect(() => {
    if (state !== "speaking") {
      if (state !== "listening") audioLevelRef.current = 0;
      return;
    }
    let animId = 0;
    let phase = 0;
    const step = () => {
      phase += 0.07;
      const smooth =
        0.4 + Math.sin(phase) * 0.2 + Math.sin(phase * 1.6 + 0.8) * 0.1;
      audioLevelRef.current = Math.max(0.18, Math.min(0.82, smooth));
      animId = window.requestAnimationFrame(step);
    };
    animId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(animId);
  }, [state]);

  const stopAllAudio = useCallback(() => {
    ttsSeqRef.current += 1;
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  // Unlock a single reusable HTMLAudioElement inside user gesture handlers using a silent WAV
  const unlockAudioElement = useCallback(() => {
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

  const speakText = useCallback(async (rawText: string) => {
    ttsSeqRef.current += 1;
    const seq = ttsSeqRef.current;
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }

    const text = sanitizeForSpeech(rawText);
    if (!text) {
      setState("standby");
      return;
    }

    const controller = new AbortController();
    ttsAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 26000);

    try {
      setState("speaking");
      const blob = await fetchNeuralSpeechBlob(text, controller.signal);
      window.clearTimeout(timeoutId);

      if (seq !== ttsSeqRef.current) return;
      if (!blob) {
        console.warn("[INDHU Audio] /api/tts returned fallback JSON or empty audio.");
        setState("standby");
        return;
      }

      const audio = activeAudioRef.current || new Audio();
      activeAudioRef.current = audio;
      await playSpeechBlob(
        audio,
        blob,
        () => {
          if (seq === ttsSeqRef.current) setState("standby");
        },
        () => {
          if (seq === ttsSeqRef.current) setState("standby");
        }
      );
    } catch (err) {
      window.clearTimeout(timeoutId);
      console.warn("[INDHU Audio] Playback failed:", err);
      if (seq === ttsSeqRef.current) {
        setState("standby");
      }
    }
  }, []);

  const handleSendMessage = useCallback(
    async (text: string, uploaded: ChatAttachment[] = []) => {
      const trimmed = text.trim();
      let outgoing = [...uploaded];
      if (cameraEnabled && cameraStreamRef.current) {
        const camFrame = await captureCameraFrame();
        if (camFrame) outgoing = [camFrame, ...outgoing];
      }
      if (!trimmed && outgoing.length === 0) return;

      unlockAudioElement();
      if (chatAbortRef.current) {
        chatAbortRef.current.abort();
      }
      stopAllAudio();

      const controller = new AbortController();
      chatAbortRef.current = controller;

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: trimmed || (outgoing.length > 0 ? "Shared media with INDHU" : ""),
        ...(outgoing.length > 0
          ? {
              attachments: outgoing.map((a) => ({
                name: a.name,
                kind: a.kind,
              })),
            }
          : {}),
      };
      const assistantId = `a-${Date.now()}`;

      setMessages((prev) => [
        ...prev,
        userMsg,
        { id: assistantId, role: "assistant", content: "", tools: [] },
      ]);
      setState("thinking");

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            message: trimmed,
            previousInteractionId: interactionId,
            attachments: outgoing.map(({ name, kind, mimeType, data }) => ({
              name,
              kind,
              mimeType,
              data,
            })),
          }),
        });

        if (!res.ok || !res.body) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          const errText = errJson.error || `Request failed (${res.status}).`;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, role: "system", content: errText } : m
            )
          );
          setState("standby");
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let fullText = "";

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
              name?: string;
              interactionId?: string;
              error?: string;
            };

            if (payload.type === "meta" && payload.interactionId) {
              setInteractionId(payload.interactionId);
            } else if (payload.type === "tool" && payload.name) {
              const toolName = payload.name;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, tools: [...(m.tools || []), toolName] }
                    : m
                )
              );
            } else if (payload.type === "delta" && payload.text) {
              fullText += payload.text;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: fullText } : m
                )
              );
            } else if (payload.type === "done" && payload.interactionId) {
              setInteractionId(payload.interactionId);
            } else if (payload.type === "error") {
              throw new Error(payload.error || "Streaming error");
            }
          }
        }

        if (controller.signal.aborted) return;

        if (fullText) {
          void speakText(fullText);
        } else {
          setState("standby");
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : "Failed to reach Gemini.";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, role: "system", content: msg } : m
          )
        );
        setState("standby");
      } finally {
        if (chatAbortRef.current === controller) {
          chatAbortRef.current = null;
        }
      }
    },
    [cameraEnabled, captureCameraFrame, interactionId, speakText, stopAllAudio, unlockAudioElement]
  );

  const cleanupMicStream = useCallback(() => {
    if (pcmRecorderRef.current) {
      pcmRecorderRef.current.stop();
      pcmRecorderRef.current = null;
    }
    if (autoVadRef.current) {
      autoVadRef.current.stop();
      autoVadRef.current = null;
    }
  }, []);

  const transcribeAndSendWav = useCallback(
    async (wavBlob: Blob | null) => {
      audioLevelRef.current = 0;
      if (!wavBlob) {
        setState("standby");
        return;
      }

      setState("thinking");
      try {
        const form = new FormData();
        form.append("audio", wavBlob, "voice.wav");
        const res = await fetch("/api/transcribe", {
          method: "POST",
          body: form,
        });
        const data = (await res.json()) as { transcript?: string; error?: string };
        if (!res.ok) {
          throw new Error(data.error || "Transcription failed.");
        }
        const transcript = data.transcript?.trim();
        if (transcript) {
          await handleSendMessage(transcript);
        } else {
          setState("standby");
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Could not transcribe voice input.";
        setMessages((prev) => [
          ...prev,
          { id: `sys-${Date.now()}`, role: "system", content: msg },
        ]);
        setState("standby");
      }
    },
    [handleSendMessage]
  );

  const toggleVoiceInput = useCallback(async () => {
    if (micBusyRef.current) return;
    unlockAudioElement();

    if (stateRef.current === "speaking") {
      stopAllAudio();
      setState("standby");
      return;
    }

    if (autoVadRef.current) {
      autoVadRef.current.stop();
      autoVadRef.current = null;
      if (stateRef.current === "listening") {
        micBusyRef.current = true;
        return;
      }
    }

    if (stateRef.current === "listening" && pcmRecorderRef.current) {
      micBusyRef.current = true;
      pcmRecorderRef.current.stop();
      pcmRecorderRef.current = null;
      return;
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          role: "system",
          content:
            "Microphone capture is unavailable in this browser—type below to talk to INDHU.",
        },
      ]);
      return;
    }

    micBusyRef.current = true;
    try {
      const handle = await startPcmRecorder({
        vadSilenceMs: 1200,
        maxWaitMs: 9000,
        onLevel: (lvl) => {
          audioLevelRef.current = lvl;
        },
        onStop: async (wavBlob) => {
          pcmRecorderRef.current = null;
          micBusyRef.current = false;
          await transcribeAndSendWav(wavBlob);
        },
      });
      pcmRecorderRef.current = handle;
      micBusyRef.current = false;
      setState("listening");
    } catch {
      micBusyRef.current = false;
      cleanupMicStream();
      setState("standby");
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          role: "system",
          content:
            "Microphone permission was denied or unavailable. Allow mic access in your browser or type below.",
        },
      ]);
    }
  }, [cleanupMicStream, stopAllAudio, transcribeAndSendWav, unlockAudioElement]);

  handleSendRef.current = handleSendMessage;
  toggleVoiceRef.current = toggleVoiceInput;

  useEffect(() => {
    try {
      const busyOrAutoVad = state !== "standby" || (cameraEnabled && autoVadEnabled);
      localStorage.setItem("indhu-hud-busy", busyOrAutoVad ? "1" : "0");
    } catch {
      // Ignore storage errors
    }
  }, [autoVadEnabled, cameraEnabled, state]);

  // Default for video conversations with INDHU: auto-turn mic ON on speech, OFF on silence
  useEffect(() => {
    if (!cameraEnabled || !autoVadEnabled || state !== "standby") {
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return;
    }

    let cancelled = false;
    const armTimer = window.setTimeout(() => {
      if (cancelled || stateRef.current !== "standby" || pcmRecorderRef.current) {
        return;
      }
      void startPcmRecorder({
        waitForSpeech: true,
        vadSilenceMs: 1200,
        maxWaitMs: 0,
        onSpeechStart: () => {
          if (cancelled) return;
          unlockAudioElement();
          setState("listening");
        },
        onSpeechEnd: () => {
          audioLevelRef.current = 0;
        },
        onLevel: (lvl) => {
          audioLevelRef.current = lvl;
        },
        onStop: async (wavBlob) => {
          autoVadRef.current = null;
          micBusyRef.current = false;
          if (cancelled && !wavBlob) return;
          await transcribeAndSendWav(wavBlob);
        },
      })
        .then((handle) => {
          if (cancelled) {
            handle.stop();
            return;
          }
          autoVadRef.current = handle;
        })
        .catch(() => {
          autoVadRef.current = null;
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(armTimer);
      if (autoVadRef.current && stateRef.current === "standby") {
        autoVadRef.current.stop();
        autoVadRef.current = null;
      }
    };
  }, [autoVadEnabled, cameraEnabled, state, transcribeAndSendWav, unlockAudioElement]);

  // Hydrate & sync Wake Word ('Hey INDHU') across HUD & Dynamic Island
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
      channel.onmessage = (
        ev: MessageEvent<{ type?: string; enabled?: boolean; command?: string }>
      ) => {
        if (ev.data?.type === "wake-toggle" && typeof ev.data.enabled === "boolean") {
          setWakeWordEnabled(ev.data.enabled);
        } else if (ev.data?.type === "wake") {
          const cmd = (ev.data.command || "").trim();
          if (cmd.length >= 2) {
            void handleSendRef.current(cmd);
          } else if (stateRef.current === "standby") {
            void toggleVoiceRef.current();
          }
        }
      };
    }

    return () => {
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, []);

  // In standalone browser mode, run wake listener directly (Electron uses the persistent Island background listener)
  useEffect(() => {
    if (
      !wakeWordEnabled ||
      state !== "standby" ||
      (cameraEnabled && autoVadEnabled) ||
      window.indhuDesktop?.isElectron
    ) {
      return;
    }
    return startWakeListener({
      isPaused: () => stateRef.current !== "standby",
      onWake: (command) => {
        window.indhuDesktop?.openMainHud?.();
        if (command.length >= 2) {
          void handleSendRef.current(command);
        } else {
          void toggleVoiceRef.current();
        }
      },
      onPermissionDenied: () => setWakeWordEnabled(false),
    });
  }, [autoVadEnabled, cameraEnabled, state, wakeWordEnabled]);

  const theme = HUD_THEMES[settings.theme];

  return (
    <main
      className="relative h-screen w-screen overflow-hidden px-5 pt-5 sm:px-8 sm:pt-6"
      style={{
        background: `radial-gradient(circle at 50% 45%, ${theme.bgFrom} 0%, ${theme.bgTo} 72%)`,
      }}
    >
      {/* Top HUD Bar */}
      <header className="relative z-20 flex items-start justify-between gap-4">
        <div className="max-w-xs space-y-2">
          <button
            type="button"
            aria-expanded={overviewOpen}
            onClick={() => setOverviewOpen((v) => !v)}
            className="group flex flex-col items-start gap-1.5 text-left"
          >
            <div className="relative h-0.5 w-48 overflow-visible rounded-full bg-white/20">
              <span
                className="block h-full w-full rounded-full opacity-80"
                style={{
                  background: `linear-gradient(90deg, ${theme.primary}, transparent)`,
                }}
              />
              <span
                className={`absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-white transition-all duration-300 ${
                  overviewOpen ? "left-[calc(100%-10px)]" : "left-0"
                }`}
                style={{ boxShadow: `0 0 12px ${theme.primary}` }}
              />
            </div>
            <span className="font-hud-mono text-[11px] tracking-[0.26em] text-slate-300 uppercase group-hover:text-white">
              {ASSISTANT_CONFIG.name} // OVERVIEW
            </span>
          </button>

          <div className="flex items-baseline gap-4">
            <span className="text-3xl font-light tracking-tight text-white">
              {clock.time}
            </span>
            <span
              className="font-hud-mono text-xs tracking-[0.2em]"
              style={{ color: theme.primary }}
            >
              {apiConfigured ? "GEMINI ONLINE" : "KEY NEEDED"}
            </span>
          </div>

          <div className="font-hud-mono flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tracking-[0.18em] text-slate-400">
            <span>{clock.date}</span>
            <span>·</span>
            <span>{clock.greeting}</span>
          </div>

          {overviewOpen && (
            <div className="mt-2 space-y-2 rounded-xl border border-white/12 bg-slate-950/75 p-3 text-xs text-slate-300 backdrop-blur-xl">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Assistant</span>
                <span className="font-hud-mono text-white">{ASSISTANT_CONFIG.name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">PC Control</span>
                <span className="font-hud-mono text-teal-300">ACTIVE</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Saved Memories</span>
                <span className="font-hud-mono text-teal-300">{memoryFactCount}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Model</span>
                <span className="font-hud-mono text-teal-300">{modelName}</span>
              </div>
              <div className="flex items-center justify-between border-t border-white/10 pt-2">
                <span className="text-slate-400">Saved Chats</span>
                <button
                  type="button"
                  onClick={() =>
                    void fetch("/api/memory", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "open_archive" }),
                    })
                  }
                  className="font-hud-mono text-[11px] text-teal-300 underline hover:text-teal-100"
                >
                  Open Folder ({archives.length})
                </button>
              </div>
              {archives.length > 0 && (
                <div className="max-h-24 space-y-1 overflow-y-auto pt-1">
                  {archives.slice(0, 5).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        void fetch(
                          `/api/memory?archive=${encodeURIComponent(item.id)}`
                        )
                          .then((r) => r.json())
                          .then((d: { messages?: ChatMessage[] }) => {
                            if (Array.isArray(d.messages)) {
                              setMessages(d.messages);
                              setOverviewOpen(false);
                            }
                          })
                          .catch(() => {});
                      }}
                      className="block w-full truncate rounded-lg bg-white/5 px-2 py-1 text-left text-[11px] text-slate-200 hover:bg-white/12"
                    >
                      {item.title} ({item.messageCount})
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center">
          <div className="font-hud-mono hidden items-center gap-1.5 rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-[11px] tracking-[0.18em] text-slate-300 md:flex">
            <Sparkles className="h-3.5 w-3.5" style={{ color: theme.accent }} />
            <span>{modelName}</span>
          </div>

          <button
            type="button"
            onClick={() => {
              if (window.indhuDesktop?.showIsland) {
                window.indhuDesktop.showIsland();
              } else {
                window.open("/island", "_blank");
              }
            }}
            className="font-hud-mono hidden sm:flex items-center gap-1.5 rounded-full border border-teal-400/25 bg-black/60 px-3.5 py-1.5 text-[11px] tracking-[0.18em] text-teal-200 transition hover:border-teal-300/60 hover:bg-black/80"
          >
            <PictureInPicture2 className="h-3.5 w-3.5" />
            ISLAND BAR
          </button>

          <button
            type="button"
            onClick={() => setDialOpen((v) => !v)}
            className="font-hud-mono flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-4 py-1.5 text-[11px] tracking-[0.2em] text-white transition hover:border-teal-300/60 hover:bg-teal-400/15"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            DESIGN DIAL
          </button>
        </div>
      </header>

      {/* Center Stage: Locked fixed center so chat growth NEVER shakes the screen */}
      <section className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center pb-28">
        <IndhuOrb
          state={state}
          settings={settings}
          audioLevelRef={audioLevelRef}
          onOrbClick={() => void toggleVoiceInput()}
        />
      </section>

      {/* Bottom Floating Command Dock */}
      <footer className="fixed inset-x-0 bottom-4 z-20 px-4 sm:px-8">
        <CommandHud
          messages={messages}
          state={state}
          isListening={state === "listening"}
          wakeWordEnabled={wakeWordEnabled}
          cameraEnabled={cameraEnabled}
          cameraStream={cameraStream}
          autoVadEnabled={autoVadEnabled}
          apiConfigured={apiConfigured}
          archiveCount={archives.length}
          inputRef={inputRef}
          onToggleListening={() => void toggleVoiceInput()}
          onToggleAutoVad={() => setAutoVadEnabled((v) => !v)}
          onToggleCamera={() => void toggleCamera()}
          onCaptureCameraPhoto={() => {
            void captureCameraFrame().then((frame) => {
              if (frame) {
                void handleSendMessage("Look at me / my camera and respond, Boss!", [frame]);
              }
            });
          }}
          onToggleWakeWord={() => {
            unlockAudioElement();
            setWakeWordEnabled((v) => {
              const next = !v;
              try {
                localStorage.setItem(WAKE_STORAGE_KEY, String(next));
                if (typeof BroadcastChannel !== "undefined") {
                  const ch = new BroadcastChannel(WAKE_CHANNEL);
                  ch.postMessage({ type: "wake-toggle", enabled: next });
                  ch.close();
                }
              } catch {
                // Ignore sync errors
              }
              return next;
            });
          }}
          onSendMessage={handleSendMessage}
          onArchiveChat={() => {
            stopAllAudio();
            setMessages([]);
            setInteractionId(null);
            setState("standby");
            void fetch("/api/memory", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "archive" }),
            })
              .then((r) => r.json())
              .then(
                (d: {
                  archives?: Array<{
                    id: string;
                    filename: string;
                    title: string;
                    messageCount: number;
                  }>;
                }) => {
                  if (Array.isArray(d.archives)) setArchives(d.archives);
                }
              )
              .catch(() => {});
          }}
          onClearChat={() => {
            stopAllAudio();
            setMessages([]);
            setInteractionId(null);
            setState("standby");
            void fetch("/api/memory?scope=messages", { method: "DELETE" });
          }}
          onOpenArchiveFolder={() => {
            void fetch("/api/memory", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "open_archive" }),
            });
          }}
        />
      </footer>

      {/* Dockable Visual Dial Drawer */}
      <DesignDial
        open={dialOpen}
        side={dialSide}
        settings={settings}
        onChange={updateSettings}
        onToggleSide={() => setDialSide((s) => (s === "right" ? "left" : "right"))}
        onClose={() => setDialOpen(false)}
      />
    </main>
  );
}
