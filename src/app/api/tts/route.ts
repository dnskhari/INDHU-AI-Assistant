import dns from "node:dns";
import https from "node:https";
import { NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { isGeminiConfigured } from "@/lib/gemini";

dns.setDefaultResultOrder("ipv4first");

const ipv4Agent = new https.Agent({
  family: 4,
  keepAlive: true,
});

interface TtsBody {
  text?: string;
}

let cachedTts: { tts: MsEdgeTTS; voice: string } | null = null;
let synthQueue: Promise<unknown> = Promise.resolve();

function resetCachedTts() {
  if (!cachedTts) return;
  try {
    cachedTts.tts.close();
  } catch {
    // Ignore close error
  }
  cachedTts = null;
}

async function connectEdgeTts(
  voiceName: string,
  timeoutMs = 5500
): Promise<MsEdgeTTS | null> {
  const tts = new MsEdgeTTS({ agent: ipv4Agent });
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const ok = await Promise.race([
      tts
        .setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
        .then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    if (ok) return tts;
    try {
      tts.close();
    } catch {
      // Ignore
    }
    return null;
  } catch {
    try {
      tts.close();
    } catch {
      // Ignore
    }
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function streamOnTts(
  tts: MsEdgeTTS,
  spokenText: string,
  timeoutMs = 15000
): Promise<Buffer | null> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const work = (async () => {
      const { audioStream } = tts.toStream(spokenText, {
        rate: "-3%",
        pitch: "+4Hz",
      });
      const chunks: Uint8Array[] = [];
      for await (const chunk of audioStream) {
        chunks.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
      }
      const buf = Buffer.concat(chunks);
      return buf.length > 0 ? buf : null;
    })();

    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    return await Promise.race([work, timeout]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const SEQUENTIAL_VOICES = [
  "en-US-AvaNeural",
  "en-US-AvaNeural",
  "en-US-AvaNeural",
  "en-US-AvaNeural",
  "en-US-AvaNeural",
  "en-US-AvaNeural",
  "en-US-AvaNeural",
  "en-US-AvaNeural",
  "en-US-JennyNeural",
  "en-US-JennyNeural",
] as const;

async function synthesizeLockedGirlfriendVoice(
  spokenText: string
): Promise<{ buffer: Buffer; voice: string } | null> {
  // Fast path: reuse warm persistent en-US-AvaNeural socket (~500ms latency)
  if (cachedTts) {
    const warmBuf = await streamOnTts(cachedTts.tts, spokenText, 15000);
    if (warmBuf) {
      return { buffer: warmBuf, voice: cachedTts.voice };
    }
    resetCachedTts();
  }

  // Single sequential reconnects avoid triggering Edge's parallel WebSocket resets
  for (let i = 0; i < SEQUENTIAL_VOICES.length; i++) {
    const voiceName = SEQUENTIAL_VOICES[i];
    const tts = await connectEdgeTts(voiceName, 5500);
    if (tts) {
      const buf = await streamOnTts(tts, spokenText, 15000);
      if (buf) {
        cachedTts = { tts, voice: voiceName };
        return { buffer: buf, voice: voiceName };
      }
      try {
        tts.close();
      } catch {
        // Ignore
      }
    }
    await new Promise((r) => setTimeout(r, 150 + i * 80));
  }

  return null;
}

function escapeForSpeechSsml(raw: string): string {
  return raw
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/&/g, " and ")
    .replace(/[<>]/g, " ")
    .replace(/["`*_#~]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 1200);
}

export async function POST(req: NextRequest) {
  let body: TtsBody;
  try {
    body = (await req.json()) as TtsBody;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const spokenText = escapeForSpeechSsml(body.text || "");
  if (!spokenText) {
    return Response.json({ error: "Text is required." }, { status: 400 });
  }

  const resultPromise = synthQueue.then(() =>
    synthesizeLockedGirlfriendVoice(spokenText)
  );
  synthQueue = resultPromise.catch(() => null);

  const synthResult = await resultPromise;
  if (synthResult) {
    return new Response(new Uint8Array(synthResult.buffer), {
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
        "X-Tts-Engine": synthResult.voice,
      },
    });
  }

  // Secondary fallback: Gemini 3.8 TTS if Edge TTS WebSocket resets
  if (isGeminiConfigured()) {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
    for (const geminiModel of [
      "gemini-3.8-flash-tts",
      "gemini-3.8-flash-lite-tts",
    ] as const) {
      try {
        const interaction = await ai.interactions.create(
          {
            model: geminiModel,
            input: [
              {
                type: "user_input",
                content: [
                  {
                    type: "text",
                    text: spokenText,
                    annotations: [
                      {
                        type: "speech_metadata",
                        style:
                          "very warm, loving, gentle, and kind young woman's voice",
                      },
                    ],
                  },
                ],
              },
            ],
            response_format: { type: "audio" },
            generation_config: { speech_config: [{ voice: "Aoede" }] },
          },
          { retries: { strategy: "none" } }
        );
        const b64 = interaction.output_audio?.data;
        if (b64) {
          return new Response(Buffer.from(b64, "base64"), {
            headers: {
              "Content-Type": interaction.output_audio?.mime_type || "audio/wav",
              "Cache-Control": "no-store",
              "X-Tts-Engine": `${geminiModel}:Aoede`,
            },
          });
        }
        } catch (err) {
          console.warn(
            "[INDHU TTS] Gemini fallback failed for",
            geminiModel,
            err instanceof Error ? err.message : String(err)
          );
        }
    }
  }

  console.warn("[INDHU TTS] Unavailable: Edge WebSockets reset and Gemini TTS fallback failed.");
  return Response.json({ fallback: true, reason: "tts_unavailable" });
}
