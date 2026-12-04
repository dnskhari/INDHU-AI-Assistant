import { GoogleGenAI } from "@google/genai";
import { ASSISTANT_CONFIG } from "@/config/assistant";

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== "your_gemini_api_key_here");
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    throw new Error(
      "GEMINI_API_KEY is missing. Add it to .env.local to connect INDHU to Gemini AI."
    );
  }
  return new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || ASSISTANT_CONFIG.defaultModel;
}
