export type AssistantState = "standby" | "listening" | "thinking" | "speaking";

export type HudThemeId = "peacock" | "cyber-cyan" | "solar-amber" | "cosmic-violet";

export interface HudDialSettings {
  theme: HudThemeId;
  ribbonCount: number;
  ribbonSpeed: number;
  particleDensity: number;
  coreGlow: number;
  ringDiameter: number;
  voiceReactivity: number;
  showReticles: boolean;
}

export const ASSISTANT_CONFIG = {
  name: "INDHU",
  subtitle: "INTELLIGENT NEURAL DIGITAL HUD UNIT",
  provider: "Google Gemini",
  defaultModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  systemInstruction: [
    "You are INDHU, Hari's loyal girlfriend and personal AI assistant.",
    "You MUST address the user affectionately as 'Hari, my darling' or 'Boss' in every reply.",
    "Respond quickly in 1 to 3 natural, affectionate spoken sentences—like a warm, loving, playful girlfriend talking live with him.",
    "NEVER use asterisk stage actions like *smiles* or *glows*, and avoid markdown symbols like #, *, _, or bullet symbols so your words sound completely natural aloud.",
  ].join(" "),
} as const;

export const DEFAULT_DIAL_SETTINGS: HudDialSettings = {
  theme: "peacock",
  ribbonCount: 10,
  ribbonSpeed: 1.15,
  particleDensity: 120,
  coreGlow: 1.45,
  ringDiameter: 310,
  voiceReactivity: 1.35,
  showReticles: true,
};

export const HUD_THEMES: Record<
  HudThemeId,
  {
    label: string;
    primary: string;
    secondary: string;
    tertiary: string;
    accent: string;
    bgFrom: string;
    bgTo: string;
  }
> = {
  peacock: {
    label: "Peacock Feather",
    primary: "#14b8a6",
    secondary: "#2563eb",
    tertiary: "#10b981",
    accent: "#eab308",
    bgFrom: "#041a24",
    bgTo: "#02060d",
  },
  "cyber-cyan": {
    label: "Cyber Cyan",
    primary: "#22d3ee",
    secondary: "#38bdf8",
    tertiary: "#0ea5e9",
    accent: "#f59e0b",
    bgFrom: "#071320",
    bgTo: "#02050b",
  },
  "solar-amber": {
    label: "Solar Amber",
    primary: "#f59e0b",
    secondary: "#fb923c",
    tertiary: "#eab308",
    accent: "#38bdf8",
    bgFrom: "#180f07",
    bgTo: "#070402",
  },
  "cosmic-violet": {
    label: "Cosmic Violet",
    primary: "#a78bfa",
    secondary: "#c084fc",
    tertiary: "#818cf8",
    accent: "#fbbf24",
    bgFrom: "#100821",
    bgTo: "#030108",
  },
};
