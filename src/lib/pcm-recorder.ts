import { encodePcmWav } from "@/lib/wake-engine";

export interface PcmRecorderHandle {
  stop: () => void;
}

export interface StartPcmRecorderOptions {
  vadSilenceMs?: number;
  maxWaitMs?: number;
  waitForSpeech?: boolean;
  onSpeechStart?: () => void;
  onSpeechEnd?: () => void;
  onLevel?: (visualLevel: number) => void;
  onStop: (wavBlob: Blob | null) => void;
}

/**
 * Records mono 16kHz 16-bit PCM WAV audio with automatic VAD silence detection.
 * Supports passive waitForSpeech mode (auto-on when user speaks, auto-off when they stop).
 * Avoids Chromium/Electron MediaRecorder WebM container truncation errors.
 */
export async function startPcmRecorder(
  options: StartPcmRecorderOptions
): Promise<PcmRecorderHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;

  let audioCtx: AudioContext;
  try {
    audioCtx = new AudioCtx({ sampleRate: 16000 });
  } catch {
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === "suspended") {
    await audioCtx.resume().catch(() => {});
  }

  const sampleRate = audioCtx.sampleRate;
  const source = audioCtx.createMediaStreamSource(stream);
  const scriptNode = audioCtx.createScriptProcessor(2048, 1, 1);
  const muteGain = audioCtx.createGain();
  muteGain.gain.value = 0;

  source.connect(scriptNode);
  scriptNode.connect(muteGain);
  muteGain.connect(audioCtx.destination);

  const maxPreRollFrames = Math.max(4, Math.ceil((0.45 * sampleRate) / 2048));
  const preRoll: Float32Array[] = [];
  const frames: Float32Array[] = [];
  const startedAt = Date.now();
  const vadSilenceMs = options.vadSilenceMs ?? 1200;
  const maxWaitMs = options.maxWaitMs ?? 9000;
  const waitForSpeech = Boolean(options.waitForSpeech);

  let smoothRms = 0.15;
  let heardSpeech = false;
  let speechHits = 0;
  let lastSpeechAt = startedAt;
  let finished = false;

  const finalize = () => {
    if (finished) return;
    finished = true;
    try {
      scriptNode.onaudioprocess = null;
      scriptNode.disconnect();
      muteGain.disconnect();
    } catch {
      // Ignore disconnect races
    }
    void audioCtx.close().catch(() => {});
    stream.getTracks().forEach((t) => t.stop());

    if (heardSpeech) {
      options.onSpeechEnd?.();
    }

    if (frames.length === 0 || !heardSpeech) {
      options.onStop(null);
      return;
    }

    const blob = encodePcmWav(frames, sampleRate);
    options.onStop(blob.size >= 3000 ? blob : null);
  };

  scriptNode.onaudioprocess = (ev) => {
    if (finished) return;
    const input = ev.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);

    let sum = 0;
    for (let i = 0; i < copy.length; i++) {
      sum += copy[i] * copy[i];
    }
    const rms = Math.sqrt(sum / copy.length);
    const now = Date.now();

    const threshold = waitForSpeech ? 0.02 : 0.015;
    if (rms > threshold) {
      speechHits += 1;
      lastSpeechAt = now;
      if (!heardSpeech && (!waitForSpeech || speechHits >= 2)) {
        heardSpeech = true;
        if (waitForSpeech && preRoll.length > 0) {
          frames.push(...preRoll);
          preRoll.length = 0;
        }
        options.onSpeechStart?.();
      }
    } else if (!heardSpeech) {
      speechHits = 0;
    }

    if (!waitForSpeech || heardSpeech) {
      frames.push(copy);
      const visualRms = Math.min(1, rms * 4.5);
      smoothRms += (Math.max(0.15, visualRms) - smoothRms) * 0.16;
      options.onLevel?.(smoothRms);
    } else {
      preRoll.push(copy);
      if (preRoll.length > maxPreRollFrames) {
        preRoll.shift();
      }
    }

    if (heardSpeech && now - lastSpeechAt > vadSilenceMs) {
      finalize();
    } else if (!heardSpeech && maxWaitMs > 0 && now - startedAt > maxWaitMs) {
      finalize();
    }
  };

  return { stop: finalize };
}
