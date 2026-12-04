import { NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { isGeminiConfigured } from "@/lib/gemini";

export async function POST(req: NextRequest) {
  if (!isGeminiConfigured()) {
    return Response.json(
      { error: "GEMINI_API_KEY is not configured." },
      { status: 503 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return Response.json(
      { error: "Expected multipart audio form data." },
      { status: 400 }
    );
  }

  const audioFile = formData.get("audio");
  if (!(audioFile instanceof Blob) || audioFile.size === 0) {
    return Response.json({ transcript: "", skipped: "empty" });
  }

  const rawMime = (audioFile.type || "audio/wav").split(";")[0].trim();
  const mimeType = rawMime.startsWith("audio/") ? rawMime : "audio/wav";
  const arrayBuffer = await audioFile.arrayBuffer();
  if (arrayBuffer.byteLength < 2500) {
    return Response.json({ transcript: "", skipped: "too_short" });
  }
  const base64Audio = Buffer.from(arrayBuffer).toString("base64");

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  const models = ["gemini-3.5-flash-lite", "gemini-4-hydrogen"];

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      const response = await ai.interactions.create(
        {
          model,
          input: [
            {
              type: "text",
              text: "Transcribe the spoken words accurately. The assistant's name is INDHU (often spoken as Hey INDHU or Indu). Return only the transcript text, or an empty string if there is no speech.",
            },
            {
              type: "audio",
              data: base64Audio,
              mime_type: mimeType,
            },
          ],
        },
        { retries: { strategy: "none" } }
      );

      const transcript = (response.output_text || "").trim();
      return Response.json({ transcript, model });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/empty, corrupted, or malformed|invalid argument/i.test(msg)) {
        return Response.json({ transcript: "", skipped: "malformed_clip" });
      }
      const retryNext =
        i < models.length - 1 &&
        (msg.includes("503") ||
          msg.includes("429") ||
          msg.includes("404") ||
          /fetch failed|hang up|ECONNRESET|ETIMEDOUT/i.test(msg));
      if (!retryNext) {
        return Response.json({ error: msg }, { status: 502 });
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  return Response.json({ error: "Audio transcription failed." }, { status: 502 });
}
