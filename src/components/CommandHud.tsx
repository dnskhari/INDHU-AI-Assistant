"use client";

import {
  ChangeEvent,
  FormEvent,
  RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Archive,
  Camera,
  Cpu,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Radio,
  Send,
  Trash2,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import { ASSISTANT_CONFIG, AssistantState } from "@/config/assistant";

export interface ChatAttachment {
  id: string;
  name: string;
  kind: "image" | "document" | "video" | "audio" | "text";
  mimeType: string;
  data: string;
  sizeBytes: number;
  previewUrl?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  tools?: string[];
  attachments?: Array<{ name: string; kind: ChatAttachment["kind"] }>;
}

interface CommandHudProps {
  messages: ChatMessage[];
  state: AssistantState;
  isListening: boolean;
  wakeWordEnabled: boolean;
  cameraEnabled: boolean;
  cameraStream: MediaStream | null;
  autoVadEnabled: boolean;
  apiConfigured: boolean | null;
  archiveCount: number;
  inputRef: RefObject<HTMLInputElement | null>;
  onToggleListening: () => void;
  onToggleWakeWord: () => void;
  onToggleCamera: () => void;
  onToggleAutoVad: () => void;
  onCaptureCameraPhoto: () => void;
  onSendMessage: (text: string, attachments?: ChatAttachment[]) => Promise<void>;
  onArchiveChat: () => void;
  onClearChat: () => void;
  onOpenArchiveFolder: () => void;
}

const STARTER_PROMPTS = [
  `Hey ${ASSISTANT_CONFIG.name}, how are you?`,
  "Check my laptop battery & RAM",
  "Open Chrome for me",
];

const MAX_FILE_BYTES = 16 * 1024 * 1024; // 16 MB inline cap

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function readFileAttachment(file: File): Promise<ChatAttachment> {
  const mime = file.type || "application/octet-stream";
  const lower = file.name.toLowerCase();
  const isTextLike =
    mime.startsWith("text/") ||
    /\.(txt|md|csv|json|log|js|ts|tsx|py|html|css|xml|yaml|yml)$/i.test(lower);

  if (isTextLike) {
    const textContent = await file.text();
    return {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      kind: "text",
      mimeType: mime || "text/plain",
      data: textContent,
      sizeBytes: file.size,
    };
  }

  const buf = await file.arrayBuffer();
  const base64 = arrayBufferToBase64(buf);
  let kind: ChatAttachment["kind"] = "document";
  let previewUrl: string | undefined;

  if (mime.startsWith("image/")) {
    kind = "image";
    previewUrl = URL.createObjectURL(file);
  } else if (mime.startsWith("video/")) {
    kind = "video";
  } else if (mime.startsWith("audio/")) {
    kind = "audio";
  }

  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: file.name,
    kind,
    mimeType: mime,
    data: base64,
    sizeBytes: file.size,
    previewUrl,
  };
}

export function CommandHud({
  messages,
  state,
  isListening,
  wakeWordEnabled,
  cameraEnabled,
  cameraStream,
  autoVadEnabled,
  apiConfigured,
  archiveCount,
  inputRef,
  onToggleListening,
  onToggleWakeWord,
  onToggleCamera,
  onToggleAutoVad,
  onCaptureCameraPhoto,
  onSendMessage,
  onArchiveChat,
  onClearChat,
  onOpenArchiveFolder,
}: CommandHudProps) {
  const [input, setInput] = useState("");
  const [showTranscript, setShowTranscript] = useState(true);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (cameraEnabled && cameraStream) {
      el.srcObject = cameraStream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [cameraEnabled, cameraStream]);

  const isBusy = state === "thinking";

  const handleFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    setUploadNotice(null);
    const next: ChatAttachment[] = [];
    for (const file of files.slice(0, 5)) {
      if (file.size > MAX_FILE_BYTES) {
        setUploadNotice(`${file.name} exceeds 16 MB inline upload limit.`);
        continue;
      }
      try {
        next.push(await readFileAttachment(file));
      } catch {
        setUploadNotice(`Could not read ${file.name}.`);
      }
    }
    if (next.length > 0) {
      setAttachments((prev) => [...prev, ...next].slice(0, 6));
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if ((!trimmed && attachments.length === 0) || isBusy) return;

    const outgoingAttachments = attachments;
    setInput("");
    setAttachments([]);
    setShowTranscript(true);
    await onSendMessage(trimmed, outgoingAttachments);
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-2.5">
      {apiConfigured === false && (
        <div className="rounded-xl border border-amber-400/35 bg-amber-950/40 px-3.5 py-2 text-xs text-amber-200 backdrop-blur-md">
          <span className="font-hud-mono mr-2 text-amber-300">SETUP:</span>
          Add <code className="rounded bg-black/40 px-1 py-0.5">GEMINI_API_KEY</code> to{" "}
          <code className="rounded bg-black/40 px-1 py-0.5">.env.local</code> and restart{" "}
          {ASSISTANT_CONFIG.name}.
        </div>
      )}

      {/* Live Video Call Self-View PiP when Camera Access is active */}
      {cameraEnabled && cameraStream && (
        <div className="flex justify-end">
          <div className="relative overflow-hidden rounded-2xl border border-teal-400/40 bg-slate-950/85 shadow-2xl backdrop-blur-xl">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="h-28 w-44 -scale-x-100 object-cover"
            />
            <div className="absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent px-2 py-1">
              <span className="font-hud-mono flex items-center gap-1 text-[9px] tracking-wider text-emerald-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                LIVE CAM
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onCaptureCameraPhoto}
                  title="Snap frame & send to INDHU"
                  className="rounded-full bg-teal-400/25 p-1 text-teal-200 hover:bg-teal-400/40"
                >
                  <Camera className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={onToggleCamera}
                  title="Turn off camera"
                  className="rounded-full bg-rose-500/25 p-1 text-rose-200 hover:bg-rose-500/45"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Current Session Transcript Card (auto-archived to file, kept off front page on startup) */}
      {showTranscript && messages.length > 0 && (
        <div className="max-h-40 overflow-y-auto rounded-2xl border border-white/12 bg-slate-950/75 p-3 backdrop-blur-xl">
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-white/10 pb-1.5">
            <span className="font-hud-mono text-[10px] tracking-[0.22em] text-teal-300 uppercase">
              {ASSISTANT_CONFIG.name} // SESSION
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onArchiveChat}
                title="Cut & save this conversation to file and clear screen"
                className="flex items-center gap-1 text-[11px] text-teal-300 hover:text-teal-100"
              >
                <Archive className="h-3 w-3" />
                Save & Clear
              </button>
              <button
                type="button"
                onClick={onOpenArchiveFolder}
                title={`Open saved conversation files (${archiveCount})`}
                className="flex items-center gap-1 text-[11px] text-slate-300 hover:text-white"
              >
                <FolderOpen className="h-3 w-3" />
                Files{archiveCount > 0 ? ` (${archiveCount})` : ""}
              </button>
              <button
                type="button"
                onClick={onClearChat}
                title="Discard without saving"
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-300"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
          <div className="space-y-2.5 text-sm">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <span className="font-hud-mono mb-0.5 text-[10px] tracking-wider text-slate-400 uppercase">
                  {msg.role === "user" ? "BOSS" : ASSISTANT_CONFIG.name}
                </span>

                {msg.tools && msg.tools.length > 0 && (
                  <div className="mb-1 flex flex-wrap gap-1">
                    {msg.tools.map((tool, i) => (
                      <span
                        key={`${msg.id}-t-${i}`}
                        className="font-hud-mono inline-flex items-center gap-1 rounded-full border border-teal-400/35 bg-teal-500/15 px-2 py-0.5 text-[10px] text-teal-200"
                      >
                        <Cpu className="h-2.5 w-2.5" />
                        {tool.replace(/_/g, " ")}
                      </span>
                    ))}
                  </div>
                )}

                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="mb-1 flex flex-wrap justify-end gap-1">
                    {msg.attachments.map((att, idx) => (
                      <span
                        key={`${msg.id}-att-${idx}`}
                        className="font-hud-mono inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/8 px-2 py-0.5 text-[10px] text-slate-200"
                      >
                        {att.kind === "image" ? (
                          <ImageIcon className="h-2.5 w-2.5 text-teal-300" />
                        ) : att.kind === "video" ? (
                          <Video className="h-2.5 w-2.5 text-teal-300" />
                        ) : (
                          <FileText className="h-2.5 w-2.5 text-teal-300" />
                        )}
                        {att.name}
                      </span>
                    ))}
                  </div>
                )}

                <div
                  className={`max-w-[90%] rounded-xl px-3 py-2 leading-relaxed whitespace-pre-wrap ${
                    msg.role === "user"
                      ? "border border-teal-400/25 bg-teal-500/20 text-teal-50"
                      : msg.role === "system"
                      ? "border border-amber-400/25 bg-amber-500/15 text-amber-200"
                      : "border border-white/10 bg-white/8 text-slate-100"
                  }`}
                >
                  {msg.content || (state === "thinking" ? "Working on it, Boss..." : "")}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick Starter Chips when current conversation is clean */}
      {messages.length === 0 && (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => {
                setShowTranscript(true);
                void onSendMessage(prompt);
              }}
              className="rounded-full border border-white/12 bg-white/5 px-3 py-1 text-xs text-slate-300 transition hover:border-teal-400/40 hover:bg-teal-500/10 hover:text-white"
            >
              {prompt}
            </button>
          ))}
          {archiveCount > 0 && (
            <button
              type="button"
              onClick={onOpenArchiveFolder}
              className="font-hud-mono inline-flex items-center gap-1.5 rounded-full border border-teal-400/25 bg-teal-500/10 px-3 py-1 text-[11px] text-teal-200 transition hover:bg-teal-500/20"
            >
              <FolderOpen className="h-3 w-3" />
              Saved Chats ({archiveCount})
            </button>
          )}
        </div>
      )}

      {/* Uploaded Photo / Document / Video Strip */}
      {(attachments.length > 0 || uploadNotice) && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/12 bg-slate-950/75 px-3 py-2 backdrop-blur-xl">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center gap-1.5 rounded-full border border-teal-400/30 bg-teal-500/12 py-1 pr-1.5 pl-2 text-xs text-teal-100"
            >
              {att.previewUrl ? (
                <img
                  src={att.previewUrl}
                  alt={att.name}
                  className="h-5 w-5 rounded-full object-cover"
                />
              ) : att.kind === "video" ? (
                <Video className="h-3.5 w-3.5 text-teal-300" />
              ) : (
                <FileText className="h-3.5 w-3.5 text-teal-300" />
              )}
              <span className="max-w-[140px] truncate">{att.name}</span>
              <button
                type="button"
                onClick={() => removeAttachment(att.id)}
                aria-label={`Remove ${att.name}`}
                className="rounded-full p-0.5 text-slate-300 hover:bg-white/15 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          {uploadNotice && (
            <span className="text-[11px] text-amber-300">{uploadNotice}</span>
          )}
        </div>
      )}

      {/* Command Input Bar with Photo/Doc/Video Upload & Live Camera */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/80 p-1.5 shadow-xl backdrop-blur-xl"
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,video/*,audio/*,.pdf,.txt,.md,.csv,.json,.log,.js,.ts,.py"
          onChange={(e) => void handleFilePick(e)}
          className="hidden"
        />

        <button
          type="button"
          onClick={onToggleListening}
          aria-label={isListening ? "Stop voice input" : "Start voice input"}
          title="Tap once to speak (auto-sends when you pause)"
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition ${
            isListening
              ? "border-teal-300 bg-teal-500/30 text-teal-100 shadow-[0_0_16px_rgba(20,184,166,0.5)]"
              : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
          }`}
        >
          {isListening ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Upload photo, document, or video"
          title="Upload Photo, Document (PDF/Text), or Video"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-300 transition hover:border-teal-400/40 hover:bg-teal-500/15 hover:text-teal-200"
        >
          <Paperclip className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleCamera}
          aria-label={cameraEnabled ? "Turn off video camera" : "Turn on video camera"}
          title={
            cameraEnabled
              ? "Live Camera ON — INDHU sees you while talking"
              : "Enable Camera to video-talk with INDHU (Auto-Mic default)"
          }
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition ${
            cameraEnabled
              ? "border-emerald-400/60 bg-emerald-500/25 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.4)]"
              : "border-white/10 bg-white/5 text-slate-300 hover:border-teal-400/40 hover:bg-teal-500/15 hover:text-teal-200"
          }`}
        >
          {cameraEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
        </button>

        {cameraEnabled && (
          <button
            type="button"
            onClick={onToggleAutoVad}
            aria-label="Toggle automatic voice-detection mic"
            title={
              autoVadEnabled
                ? "Auto-Mic ON (default): Mic turns ON when you speak and OFF when you stop"
                : "Auto-Mic OFF: Tap Mic manually to speak"
            }
            className={`font-hud-mono hidden sm:flex h-8 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[10px] tracking-wider transition ${
              autoVadEnabled
                ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                : "border-white/10 bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white"
            }`}
          >
            {autoVadEnabled ? "AUTO MIC" : "MANUAL MIC"}
          </button>
        )}

        <button
          type="button"
          onClick={onToggleWakeWord}
          aria-label="Toggle hands-free wake word"
          title={
            wakeWordEnabled
              ? "Hands-Free Wake Word ('INDHU') ON"
              : "Enable Hands-Free Wake Word ('INDHU')"
          }
          className={`font-hud-mono hidden sm:flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[10px] tracking-wider transition ${
            wakeWordEnabled
              ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
              : "border-white/10 bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white"
          }`}
        >
          <Radio className={`h-3 w-3 ${wakeWordEnabled ? "animate-pulse" : ""}`} />
          {wakeWordEnabled ? "WAKE: ON" : "WAKE"}
        </button>

        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            cameraEnabled && autoVadEnabled
              ? "Video live — just speak (mic auto-toggles ON/OFF)..."
              : cameraEnabled
              ? "Camera live — ask INDHU anything..."
              : wakeWordEnabled
              ? "Say 'INDHU...' hands-free or type here..."
              : `Talk, upload media, or type to ${ASSISTANT_CONFIG.name}...`
          }
          className="min-w-0 flex-1 bg-transparent px-2 text-sm text-white placeholder:text-slate-400 focus:outline-none"
        />

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => setShowTranscript((v) => !v)}
            aria-label="Toggle chat log"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <MessageSquare className="h-4 w-4" />
          </button>
        )}

        <button
          type="submit"
          disabled={(!input.trim() && attachments.length === 0) || isBusy}
          aria-label="Send message"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-400 text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
