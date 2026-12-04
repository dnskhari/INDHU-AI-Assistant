import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface StoredVoiceprint {
  ownerName: string;
  enabled: boolean;
  mimeType: string;
  audioB64: string;
  enrolledAt: string;
}

function getVoiceprintPath(): string {
  const appData =
    process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  const dir = path.join(appData, "indhu-ai-assistant");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, "indhu-voiceprint.json");
}

export function getVoiceprint(): StoredVoiceprint | null {
  try {
    const file = getVoiceprintPath();
    if (!fs.existsSync(file)) return null;
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw) as Partial<StoredVoiceprint>;
    if (!parsed.audioB64 || !parsed.mimeType) return null;
    return {
      ownerName: parsed.ownerName || "Hari",
      enabled: parsed.enabled !== false,
      mimeType: parsed.mimeType,
      audioB64: parsed.audioB64,
      enrolledAt: parsed.enrolledAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveVoiceprint(
  audioB64: string,
  mimeType: string,
  ownerName = "Hari"
): StoredVoiceprint {
  const data: StoredVoiceprint = {
    ownerName,
    enabled: true,
    mimeType,
    audioB64,
    enrolledAt: new Date().toISOString(),
  };
  fs.writeFileSync(getVoiceprintPath(), JSON.stringify(data, null, 2), "utf8");
  return data;
}

export function setVoiceprintEnabled(enabled: boolean): StoredVoiceprint | null {
  const current = getVoiceprint();
  if (!current) return null;
  const updated: StoredVoiceprint = { ...current, enabled };
  fs.writeFileSync(getVoiceprintPath(), JSON.stringify(updated, null, 2), "utf8");
  return updated;
}

export function clearVoiceprint(): void {
  try {
    const file = getVoiceprintPath();
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // Ignore delete errors
  }
}
