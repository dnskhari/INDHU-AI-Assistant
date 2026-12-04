import { NextRequest } from "next/server";
import {
  clearVoiceprint,
  getVoiceprint,
  saveVoiceprint,
  setVoiceprintEnabled,
} from "@/lib/voiceprint";

export async function GET() {
  const vp = getVoiceprint();
  return Response.json({
    enrolled: Boolean(vp?.audioB64),
    enabled: Boolean(vp?.enabled && vp?.audioB64),
    ownerName: vp?.ownerName || "Hari",
    enrolledAt: vp?.enrolledAt || null,
  });
}

export async function POST(req: NextRequest) {
  const ct = req.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    try {
      const body = (await req.json()) as { enabled?: boolean };
      if (typeof body.enabled !== "boolean") {
        return Response.json({ error: "enabled boolean required." }, { status: 400 });
      }
      const updated = setVoiceprintEnabled(body.enabled);
      return Response.json({
        enrolled: Boolean(updated?.audioB64),
        enabled: Boolean(updated?.enabled),
        ownerName: updated?.ownerName || "Hari",
        enrolledAt: updated?.enrolledAt || null,
      });
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }
  }

  try {
    const formData = await req.formData();
    const audioFile = formData.get("audio");
    if (!(audioFile instanceof Blob) || audioFile.size < 400) {
      return Response.json(
        { error: "Voice sample is too short. Speak for 2 to 3 seconds." },
        { status: 400 }
      );
    }
    const rawMime = (audioFile.type || "audio/webm").split(";")[0].trim();
    const mimeType = rawMime.startsWith("audio/") ? rawMime : "audio/webm";
    const buf = Buffer.from(await audioFile.arrayBuffer());
    const saved = saveVoiceprint(buf.toString("base64"), mimeType, "Hari");
    return Response.json({
      ok: true,
      enrolled: true,
      enabled: saved.enabled,
      ownerName: saved.ownerName,
      enrolledAt: saved.enrolledAt,
    });
  } catch {
    return Response.json({ error: "Failed to enroll voiceprint." }, { status: 400 });
  }
}

export async function DELETE() {
  clearVoiceprint();
  return Response.json({ ok: true, enrolled: false, enabled: false });
}
