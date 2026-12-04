"use client";

import { RotateCcw, SlidersHorizontal, X } from "lucide-react";
import {
  ASSISTANT_CONFIG,
  DEFAULT_DIAL_SETTINGS,
  HUD_THEMES,
  HudDialSettings,
  HudThemeId,
} from "@/config/assistant";

interface DesignDialProps {
  open: boolean;
  side: "left" | "right";
  settings: HudDialSettings;
  onChange: (next: HudDialSettings) => void;
  onToggleSide: () => void;
  onClose: () => void;
}

export function DesignDial({
  open,
  side,
  settings,
  onChange,
  onToggleSide,
  onClose,
}: DesignDialProps) {
  if (!open) return null;

  const update = <K extends keyof HudDialSettings>(
    key: K,
    value: HudDialSettings[K]
  ) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <aside
      role="dialog"
      aria-label={`${ASSISTANT_CONFIG.name} design dial`}
      className={`fixed top-4 bottom-4 z-40 flex w-[320px] max-w-[calc(100vw-2rem)] flex-col rounded-2xl border border-white/15 bg-slate-950/88 p-4 text-slate-100 shadow-2xl backdrop-blur-xl ${
        side === "right" ? "right-4" : "left-4"
      }`}
    >
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-teal-300" />
          <span className="font-hud-mono text-xs tracking-[0.24em] text-teal-200 uppercase">
            {ASSISTANT_CONFIG.name} DIAL
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleSide}
            className="font-hud-mono rounded-md border border-white/15 px-2 py-1 text-[10px] tracking-wider text-slate-300 hover:bg-white/10"
          >
            {side === "right" ? "TO LEFT" : "TO RIGHT"}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close design dial"
            className="rounded-md border border-white/15 p-1 text-slate-300 hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-4 flex-1 space-y-5 overflow-y-auto pr-1 text-xs">
        <div>
          <p className="font-hud-mono mb-2 text-[11px] tracking-[0.2em] text-slate-400 uppercase">
            HUD Theme
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(HUD_THEMES) as HudThemeId[]).map((themeKey) => {
              const t = HUD_THEMES[themeKey];
              const selected = settings.theme === themeKey;
              return (
                <button
                  key={themeKey}
                  type="button"
                  onClick={() => update("theme", themeKey)}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[11px] font-medium transition ${
                    selected
                      ? "border-white/50 bg-white/15 text-white"
                      : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      background: `linear-gradient(135deg, ${t.secondary}, ${t.primary}, ${t.accent})`,
                    }}
                  />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <SliderField
          label="Orbital Ribbons"
          value={settings.ribbonCount}
          min={2}
          max={14}
          step={1}
          onChange={(v) => update("ribbonCount", v)}
        />
        <SliderField
          label="Ribbon Speed"
          value={settings.ribbonSpeed}
          min={0.3}
          max={2.5}
          step={0.1}
          onChange={(v) => update("ribbonSpeed", v)}
        />
        <SliderField
          label="Core Particles"
          value={settings.particleDensity}
          min={30}
          max={220}
          step={10}
          onChange={(v) => update("particleDensity", v)}
        />
        <SliderField
          label="Core Glow"
          value={settings.coreGlow}
          min={0.5}
          max={2.0}
          step={0.05}
          onChange={(v) => update("coreGlow", v)}
        />
        <SliderField
          label="Ring Diameter (px)"
          value={settings.ringDiameter}
          min={220}
          max={340}
          step={5}
          onChange={(v) => update("ringDiameter", v)}
        />

        <div className="space-y-2.5 border-t border-white/10 pt-3">
          <label className="flex cursor-pointer items-center justify-between">
            <span className="text-slate-300">Orbital Reticle Rings</span>
            <input
              type="checkbox"
              checked={settings.showReticles}
              onChange={(e) => update("showReticles", e.target.checked)}
              className="h-4 w-4 accent-teal-400"
            />
          </label>
        </div>
      </div>

      <div className="mt-3 border-t border-white/10 pt-3">
        <button
          type="button"
          onClick={() => onChange(DEFAULT_DIAL_SETTINGS)}
          className="font-hud-mono flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 py-2 text-[11px] tracking-wider text-slate-200 hover:bg-white/10"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          RESET DEFAULTS
        </button>
      </div>
    </aside>
  );
}

function SliderField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}) {
  return (
    <label className="block space-y-1.5">
      <div className="flex items-center justify-between text-slate-300">
        <span>{label}</span>
        <span className="font-hud-mono text-[11px] text-teal-300">
          {Number.isInteger(step) ? value : value.toFixed(2)}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full cursor-pointer accent-teal-400"
      />
    </label>
  );
}
