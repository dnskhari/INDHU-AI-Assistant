/**
 * Fetches neural speech audio from /api/tts with an automatic retry on
 * transient network or WebSocket blips so INDHU keeps her warm voice.
 */
export async function fetchNeuralSpeechBlob(
  text: string,
  signal?: AbortSignal
): Promise<Blob | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal?.aborted) return null;
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
        body: JSON.stringify({ text }),
      });
      const ct = res.headers.get("content-type") || "";
      if (res.ok && !ct.includes("application/json")) {
        const blob = await res.blob();
        if (blob.size > 0) return blob;
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
        return null;
      }
    }
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
    }
  }
  return null;
}

/**
 * Plays an audio Blob cleanly on a reusable HTMLAudioElement without leaking
 * stale onerror/onended listeners from previous turns.
 */
export async function playSpeechBlob(
  audio: HTMLAudioElement,
  blob: Blob,
  onDone: () => void,
  onError: () => void
): Promise<void> {
  const url = URL.createObjectURL(blob);
  audio.onended = null;
  audio.onerror = null;
  audio.pause();
  audio.volume = 1;
  audio.src = url;

  audio.onended = () => {
    URL.revokeObjectURL(url);
    onDone();
  };
  audio.onerror = () => {
    URL.revokeObjectURL(url);
    onError();
  };

  try {
    await audio.play();
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}
