export const WAKE_STORAGE_KEY = "indhu-wake-enabled";
export const WAKE_CHANNEL = "indhu-wake-sync";

interface SpeechRecognitionEventLike {
  results: ArrayLike<{
    isFinal?: boolean;
    [index: number]: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface WakeListenerOptions {
  isPaused: () => boolean;
  onWake: (command: string) => void;
  onPermissionDenied?: () => void;
}

/**
 * Extracts trailing command when wake word ("Hey INDHU" / "INDHU") is detected.
 * Returns null if transcript does not contain the wake phrase.
 */
export function parseWakeCommand(raw: string): string | null {
  const cleaned = raw.trim();
  const explicitMatch = cleaned.match(
    /\b(?:hey|hi|ok|okay)?\s*(?:indhu|indu|indho|hindu|endhu)\b[:,]?\s*(.*)/i
  );
  if (explicitMatch) return (explicitMatch[1] || "").trim();

  const phoneticHeyMatch = cleaned.match(
    /\b(?:hey|hi|ok|okay)\s+(?:in\s*do|into|endo)\b[:,]?\s*(.*)/i
  );
  if (phoneticHeyMatch) return (phoneticHeyMatch[1] || "").trim();

  return null;
}

/**
 * Encodes floating-point mono PCM frames [-1..1] into a 16-bit PCM WAV Blob.
 */
export function encodePcmWav(frames: Float32Array[], sampleRate: number): Blob {
  let totalSamples = 0;
  for (const frame of frames) totalSamples += frame.length;

  const buffer = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + totalSamples * 2, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, totalSamples * 2, true);

  let offset = 44;
  for (const frame of frames) {
    for (let i = 0; i < frame.length; i++) {
      const clamped = Math.max(-1, Math.min(1, frame[i]));
      view.setInt16(
        offset,
        clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
        true
      );
      offset += 2;
    }
  }

  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * Dual-mode wake listener:
 * 1) Uses Web SpeechRecognition where supported & online (Chrome/Edge).
 * 2) Falls back to continuous PCM pre-roll energy detection + WAV /api/transcribe
 *    when running in Electron (INDHU.exe) or browsers without Web Speech keys.
 */
export function startWakeListener(options: WakeListenerOptions): () => void {
  if (typeof window === "undefined") return () => {};

  let stopped = false;
  let fallbackStop: (() => void) | null = null;
  let activeRec: SpeechRecognitionLike | null = null;

  const startEnergyWake = async () => {
    if (stopped || fallbackStop) return;
    if (!navigator.mediaDevices?.getUserMedia) return;

    let cancelled = false;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let scriptNode: ScriptProcessorNode | null = null;
    let muteGain: GainNode | null = null;

    let preRoll: Float32Array[] = [];
    let capturedFrames: Float32Array[] = [];
    let capturing = false;
    let captureStart = 0;
    let lastSpeechAt = 0;
    let noiseFloor = 0.005;
    let transcribing = false;
    let cooldownUntil = 0;

    const cleanup = () => {
      cancelled = true;
      try {
        if (scriptNode) {
          scriptNode.onaudioprocess = null;
          scriptNode.disconnect();
        }
        muteGain?.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      if (audioCtx) void audioCtx.close().catch(() => {});
      if (stream) stream.getTracks().forEach((t) => t.stop());
      scriptNode = null;
      muteGain = null;
      audioCtx = null;
      stream = null;
      preRoll = [];
      capturedFrames = [];
    };

    fallbackStop = cleanup;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (stopped || cancelled) {
        cleanup();
        return;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      try {
        audioCtx = new AudioCtx({ sampleRate: 16000 });
      } catch {
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state === "suspended") {
        void audioCtx.resume().catch(() => {});
      }

      const sampleRate = audioCtx.sampleRate;
      const maxPreRollFrames = Math.max(4, Math.ceil((0.75 * sampleRate) / 2048));
      const source = audioCtx.createMediaStreamSource(stream);
      scriptNode = audioCtx.createScriptProcessor(2048, 1, 1);
      muteGain = audioCtx.createGain();
      muteGain.gain.value = 0;

      source.connect(scriptNode);
      scriptNode.connect(muteGain);
      muteGain.connect(audioCtx.destination);

      const submitWakeClip = async (framesToSend: Float32Array[]) => {
        if (cancelled || stopped || options.isPaused() || framesToSend.length === 0) {
          return;
        }
        const wavBlob = encodePcmWav(framesToSend, sampleRate);
        if (wavBlob.size < 8000) return;

        transcribing = true;
        try {
          const form = new FormData();
          form.append("audio", wavBlob, "wake.wav");
          const res = await fetch("/api/transcribe", {
            method: "POST",
            body: form,
          });
          if (!res.ok) return;
          const data = (await res.json()) as { transcript?: string };
          const cmd = data.transcript ? parseWakeCommand(data.transcript) : null;
          if (cmd !== null && !cancelled && !stopped && !options.isPaused()) {
            cooldownUntil = Date.now() + 2600;
            options.onWake(cmd);
          }
        } catch {
          // Ignore transient wake transcription errors
        } finally {
          transcribing = false;
        }
      };

      scriptNode.onaudioprocess = (ev) => {
        if (cancelled || stopped) return;
        const now = Date.now();

        if (options.isPaused() || now < cooldownUntil || transcribing) {
          capturing = false;
          capturedFrames = [];
          preRoll = [];
          return;
        }

        const input = ev.inputBuffer.getChannelData(0);
        const frameCopy = new Float32Array(input.length);
        frameCopy.set(input);

        let sum = 0;
        for (let i = 0; i < frameCopy.length; i++) {
          sum += frameCopy[i] * frameCopy[i];
        }
        const rms = Math.sqrt(sum / frameCopy.length);
        const startThreshold = Math.max(0.012, noiseFloor * 2.1);
        const keepThreshold = Math.max(0.009, noiseFloor * 1.65);

        if (!capturing) {
          preRoll.push(frameCopy);
          if (preRoll.length > maxPreRollFrames) preRoll.shift();

          if (rms <= startThreshold) {
            noiseFloor = noiseFloor * 0.92 + rms * 0.08;
            return;
          }

          // Start capturing WITH full 750ms pre-roll so 'Hey' / 'Indhu' is never clipped
          capturing = true;
          captureStart = now;
          lastSpeechAt = now;
          capturedFrames = [...preRoll];
          preRoll = [];
          return;
        }

        capturedFrames.push(frameCopy);
        if (rms > keepThreshold) {
          lastSpeechAt = now;
        } else if (now - lastSpeechAt > 720 || now - captureStart > 4200) {
          const toSend = capturedFrames;
          capturedFrames = [];
          capturing = false;
          void submitWakeClip(toSend);
        }
      };
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        options.onPermissionDenied?.();
      }
      cleanup();
    }
  };

  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

  // Electron doesn't ship Chrome's Web Speech API key; go straight to energy-gated transcription there
  const preferSpeechApi =
    Boolean(SpeechRec) && !window.indhuDesktop?.isElectron;

  if (!preferSpeechApi || !SpeechRec) {
    void startEnergyWake();
    return () => {
      stopped = true;
      fallbackStop?.();
    };
  }

  const rec = new SpeechRec();
  rec.lang = "en-US";
  rec.continuous = true;
  rec.interimResults = false;

  rec.onresult = (ev) => {
    if (stopped || options.isPaused()) return;
    const last = ev.results[ev.results.length - 1];
    const text = last?.[0]?.transcript?.trim() || "";
    const cmd = parseWakeCommand(text);
    if (cmd === null) return;
    options.onWake(cmd);
  };

  rec.onerror = (ev) => {
    if (stopped) return;
    if (ev.error === "not-allowed") {
      options.onPermissionDenied?.();
      return;
    }
    if (ev.error === "network" || ev.error === "service-not-allowed") {
      try {
        rec.stop();
      } catch {
        // Ignore
      }
      activeRec = null;
      void startEnergyWake();
    }
  };

  rec.onend = () => {
    if (!stopped && activeRec === rec && !fallbackStop) {
      try {
        rec.start();
      } catch {
        // Ignore restart race
      }
    }
  };

  try {
    rec.start();
    activeRec = rec;
  } catch {
    void startEnergyWake();
  }

  return () => {
    stopped = true;
    if (activeRec) {
      try {
        activeRec.stop();
      } catch {
        // Ignore
      }
      activeRec = null;
    }
    fallbackStop?.();
  };
}
