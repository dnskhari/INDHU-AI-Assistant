import { NextResponse } from "next/server";
import { ASSISTANT_CONFIG } from "@/config/assistant";
import { getGeminiModel, isGeminiConfigured } from "@/lib/gemini";

export async function GET() {
  return NextResponse.json({
    assistantName: ASSISTANT_CONFIG.name,
    provider: ASSISTANT_CONFIG.provider,
    model: getGeminiModel(),
    configured: isGeminiConfigured(),
    timestamp: new Date().toISOString(),
  });
}
