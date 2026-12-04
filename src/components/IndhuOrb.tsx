"use client";

import { MutableRefObject, useEffect, useRef } from "react";
import {
  ASSISTANT_CONFIG,
  AssistantState,
  HUD_THEMES,
  HudDialSettings,
} from "@/config/assistant";

interface IndhuOrbProps {
  state: AssistantState;
  settings: HudDialSettings;
  audioLevelRef: MutableRefObject<number>;
  onOrbClick: () => void;
}

interface SpherePoint {
  theta: number;
  phi: number;
  radiusRatio: number;
  speed: number;
  size: number;
  alpha: number;
  phase: number;
  colorSlot: 0 | 1 | 2 | 3;
}

interface BgStar {
  xRatio: number;
  yRatio: number;
  size: number;
  alpha: number;
  phase: number;
  drift: number;
  colorSlot: 0 | 1 | 2 | 3;
}

interface FogPlume {
  orbitRatio: number;
  angle: number;
  angularSpeed: number;
  radius: number;
  alpha: number;
  phase: number;
  colorSlot: 0 | 1 | 2 | 3;
}

interface FogMote {
  orbitRatio: number;
  angle: number;
  angularSpeed: number;
  size: number;
  alpha: number;
  phase: number;
  colorSlot: 0 | 1 | 2 | 3;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function IndhuOrb({
  state,
  settings,
  audioLevelRef,
  onOrbClick,
}: IndhuOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const orbSlotRef = useRef<HTMLButtonElement | null>(null);
  const eqBarRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const stateRef = useRef(state);
  const settingsRef = useRef(settings);

  stateRef.current = state;
  settingsRef.current = settings;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let t = 0;
    let smoothLevel = 0;

    // 3D spherical distribution of particles inside the core
    const particles: SpherePoint[] = Array.from({ length: 260 }, (_, i) => {
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const colorSlot: 0 | 1 | 2 | 3 =
        i % 8 === 0 ? 3 : i % 3 === 0 ? 2 : i % 2 === 0 ? 1 : 0;
      return {
        theta,
        phi,
        radiusRatio: 0.16 + Math.pow(Math.random(), 0.65) * 0.8,
        speed: (Math.random() * 0.45 + 0.15) * (i % 2 === 0 ? 1 : -1),
        size: Math.random() * 1.9 + 0.65,
        alpha: Math.random() * 0.65 + 0.3,
        phase: Math.random() * Math.PI * 2,
        colorSlot,
      };
    });

    // Full-screen cosmic dust / stars across the entire viewport
    const bgStars: BgStar[] = Array.from({ length: 130 }, (_, i) => ({
      xRatio: Math.random(),
      yRatio: Math.random(),
      size: Math.random() * 1.6 + 0.4,
      alpha: Math.random() * 0.55 + 0.12,
      phase: Math.random() * Math.PI * 2,
      drift: (Math.random() - 0.5) * 0.015,
      colorSlot: i % 9 === 0 ? 3 : i % 3 === 0 ? 2 : i % 2 === 0 ? 1 : 0,
    }));

    // Swirling volumetric colored fog plumes around the orb (tuned for smooth 60fps)
    const fogPlumes: FogPlume[] = Array.from({ length: 12 }, (_, i) => ({
      orbitRatio: 0.7 + (i % 6) * 0.34 + Math.random() * 0.2,
      angle: (i / 12) * Math.PI * 2 + Math.random() * 0.5,
      angularSpeed: (0.08 + Math.random() * 0.1) * (i % 2 === 0 ? 1 : -1),
      radius: 90 + Math.random() * 110,
      alpha: 0.14 + Math.random() * 0.09,
      phase: Math.random() * Math.PI * 2,
      colorSlot: i % 7 === 0 ? 3 : i % 3 === 0 ? 2 : i % 2 === 0 ? 1 : 0,
    }));

    // Soft glowing fog motes drifting in swirling currents around the orb
    const fogMotes: FogMote[] = Array.from({ length: 40 }, (_, i) => ({
      orbitRatio: 1.02 + Math.pow(Math.random(), 0.7) * 1.35,
      angle: Math.random() * Math.PI * 2,
      angularSpeed: (0.14 + Math.random() * 0.18) * (i % 2 === 0 ? 1 : -1),
      size: 2.2 + Math.random() * 3.6,
      alpha: 0.28 + Math.random() * 0.38,
      phase: Math.random() * Math.PI * 2,
      colorSlot: i % 6 === 0 ? 3 : i % 3 === 0 ? 2 : i % 2 === 0 ? 1 : 0,
    }));

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      const width = window.innerWidth;
      const height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize);

    const render = () => {
      if (document.hidden) {
        animId = window.requestAnimationFrame(render);
        return;
      }
      const s = settingsRef.current;
      const curState = stateRef.current;
      smoothLevel += (audioLevelRef.current - smoothLevel) * 0.08;
      const level = smoothLevel;
      const theme = HUD_THEMES[s.theme];

      const width = window.innerWidth;
      const height = window.innerHeight;

      // Align the 3D orb center with the interactive orb button slot on screen
      let cx = width / 2;
      let cy = height * 0.46;
      let baseRadius = Math.min(width, height) * 0.18;
      if (orbSlotRef.current) {
        const rect = orbSlotRef.current.getBoundingClientRect();
        cx = rect.left + rect.width / 2;
        cy = rect.top + rect.height / 2;
        baseRadius = Math.min(rect.width, rect.height, s.ringDiameter) * 0.47;
      }

      const stateSpeedMult =
        curState === "thinking"
          ? 1.55
          : curState === "speaking"
          ? 1.3
          : curState === "listening"
          ? 1.1
          : 0.78;

      t += 0.015 * s.ribbonSpeed * stateSpeedMult;

      ctx.clearRect(0, 0, width, height);

      const palette = [theme.primary, theme.secondary, theme.tertiary, theme.accent];

      // 1. Full-screen cosmic ambient haze (unclipped across entire viewport)
      const pulse =
        1 +
        Math.sin(t * 1.8) * 0.035 +
        (curState === "speaking" || curState === "listening"
          ? level * 0.1 * s.voiceReactivity
          : 0);

      const maxDim = Math.max(width, height);
      const fullAura = ctx.createRadialGradient(
        cx,
        cy,
        baseRadius * 0.25,
        cx,
        cy,
        maxDim * 0.75 * pulse
      );
      fullAura.addColorStop(
        0,
        hexToRgba(theme.primary, Math.min(0.28 * s.coreGlow, 0.48))
      );
      fullAura.addColorStop(
        0.24,
        hexToRgba(theme.secondary, Math.min(0.2 * s.coreGlow, 0.36))
      );
      fullAura.addColorStop(
        0.48,
        hexToRgba(theme.tertiary, Math.min(0.09 * s.coreGlow, 0.18))
      );
      fullAura.addColorStop(1, "rgba(0, 0, 0, 0)");

      ctx.fillStyle = fullAura;
      ctx.fillRect(0, 0, width, height);

      // 1b. Swirling Colored Volumetric Fog Plumes & Fog Motes
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const plume of fogPlumes) {
        const a = plume.angle + t * plume.angularSpeed;
        const dist = baseRadius * plume.orbitRatio * (0.94 + 0.08 * Math.sin(t * 0.9 + plume.phase));
        const fx = cx + Math.cos(a) * dist * 1.18;
        const fy = cy + Math.sin(a) * dist * 0.86;
        const r = plume.radius * (0.9 + 0.15 * Math.sin(t * 1.1 + plume.phase));
        const col = palette[plume.colorSlot];
        const mist = ctx.createRadialGradient(fx, fy, 0, fx, fy, r);
        mist.addColorStop(0, hexToRgba(col, Math.min(plume.alpha * s.coreGlow, 0.28)));
        mist.addColorStop(0.5, hexToRgba(col, Math.min(plume.alpha * 0.45 * s.coreGlow, 0.14)));
        mist.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = mist;
        ctx.beginPath();
        ctx.arc(fx, fy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const mote of fogMotes) {
        const a = mote.angle + t * mote.angularSpeed;
        const dist = baseRadius * mote.orbitRatio * (0.93 + 0.09 * Math.sin(t * 1.4 + mote.phase));
        const mx = cx + Math.cos(a) * dist * 1.12;
        const my = cy + Math.sin(a) * dist * 0.88;
        const twinkle = 0.55 + 0.45 * Math.sin(t * 2.3 + mote.phase);
        const col = palette[mote.colorSlot];
        const mg = ctx.createRadialGradient(mx, my, 0, mx, my, mote.size * 2.6);
        mg.addColorStop(0, hexToRgba(col, mote.alpha * twinkle));
        mg.addColorStop(0.5, hexToRgba(col, mote.alpha * 0.35 * twinkle));
        mg.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(mx, my, mote.size * 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 2. Full-screen twinkling star dust
      for (const star of bgStars) {
        const sx = ((star.xRatio + t * star.drift * 0.06) % 1 + 1) % 1 * width;
        const sy = star.yRatio * height;
        const twinkle = 0.45 + 0.55 * Math.sin(t * 2.2 + star.phase);
        ctx.fillStyle = hexToRgba(palette[star.colorSlot], star.alpha * twinkle);
        ctx.beginPath();
        ctx.arc(sx, sy, star.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Broad sweeping full-screen background energy waves (edge-to-edge)
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let w = 0; w < 4; w++) {
        const waveGrad = ctx.createLinearGradient(0, cy - 180, width, cy + 180);
        waveGrad.addColorStop(0, hexToRgba(theme.secondary, 0));
        waveGrad.addColorStop(0.3, hexToRgba(theme.primary, 0.2 * s.coreGlow));
        waveGrad.addColorStop(0.7, hexToRgba(theme.tertiary, 0.18 * s.coreGlow));
        waveGrad.addColorStop(1, hexToRgba(theme.accent, 0));

        ctx.strokeStyle = waveGrad;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        const yOffset = (w - 1.5) * baseRadius * 0.72;
        for (let x = 0; x <= width; x += 20) {
          const norm = x / width;
          const y =
            cy +
            yOffset +
            Math.sin(norm * 5.2 + t * 0.85 + w * 1.35) * (46 + w * 16) +
            Math.cos(norm * 3.1 - t * 0.55 + w) * 28;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // 3b. Expanding holographic pulse rings radiating around the orb
      const rippleCount = curState === "standby" ? 2 : 3;
      for (let rp = 0; rp < rippleCount; rp++) {
        const progress = ((t * 0.28 + rp / rippleCount) % 1 + 1) % 1;
        const rippleR = baseRadius * (1.02 + progress * 0.85);
        const rippleAlpha = (1 - progress) * (curState === "standby" ? 0.22 : 0.36);
        ctx.strokeStyle = hexToRgba(
          rp % 2 === 0 ? theme.primary : theme.secondary,
          rippleAlpha
        );
        ctx.lineWidth = 2.2 * (1 - progress * 0.5);
        ctx.beginPath();
        ctx.arc(cx, cy, rippleR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 4. Broad, Thick Iridescent Peacock-Feather Orbital Ribbons + Orbiting Energy Nodes
      const ribbonTotal = Math.max(2, Math.min(14, s.ribbonCount));

      for (let r = 0; r < ribbonTotal; r++) {
        const startColor =
          r % 3 === 0 ? theme.secondary : r % 2 === 0 ? theme.primary : theme.tertiary;
        const endColor =
          r % 4 === 0 ? theme.accent : r % 2 === 0 ? theme.tertiary : theme.secondary;

        const tilt = (r / ribbonTotal) * Math.PI + t * 0.18 * (r % 2 === 0 ? 1 : -1);
        const orbitR = baseRadius * (1.14 + (r % 5) * 0.15);
        const wobbleAmp =
          baseRadius *
          (0.095 +
            (curState === "speaking" || curState === "listening"
              ? level * 0.14 * s.voiceReactivity
              : 0));

        const grad = ctx.createLinearGradient(
          cx - orbitR,
          cy - orbitR,
          cx + orbitR,
          cy + orbitR
        );
        grad.addColorStop(0, hexToRgba(startColor, Math.min(0.62 * s.coreGlow, 0.9)));
        grad.addColorStop(0.5, hexToRgba(theme.primary, Math.min(0.68 * s.coreGlow, 0.92)));
        grad.addColorStop(1, hexToRgba(endColor, Math.min(0.58 * s.coreGlow, 0.86)));

        ctx.beginPath();
        const steps = 76;
        let nodeX = cx;
        let nodeY = cy;
        const nodeAngle = ((t * (1.1 + (r % 3) * 0.35) + r * 1.4) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        let bestDist = Infinity;

        for (let i = 0; i <= steps; i++) {
          const theta = (i / steps) * Math.PI * 2;
          const wave =
            Math.sin(theta * 3 + t * 2.0 + r) * wobbleAmp +
            Math.cos(theta * 5 - t * 1.45 + r * 1.7) * (wobbleAmp * 0.48);
          const rx = (orbitR + wave) * (1 + 0.22 * Math.sin(r + t * 0.6));
          const ry = (orbitR + wave) * (0.72 + 0.2 * Math.cos(r * 0.9 - t * 0.45));

          const px = rx * Math.cos(theta);
          const py = ry * Math.sin(theta);

          const rotX = px * Math.cos(tilt) - py * Math.sin(tilt);
          const rotY = px * Math.sin(tilt) + py * Math.cos(tilt);

          const drawX = cx + rotX;
          const drawY = cy + rotY;
          if (i === 0) ctx.moveTo(drawX, drawY);
          else ctx.lineTo(drawX, drawY);

          const d = Math.abs(theta - nodeAngle);
          if (d < bestDist) {
            bestDist = d;
            nodeX = drawX;
            nodeY = drawY;
          }
        }
        ctx.closePath();

        // Fast GPU-friendly soft outer halo + crisp luminous ribbon core (avoids slow CPU shadowBlur)
        ctx.strokeStyle = hexToRgba(startColor, Math.min(0.18 * s.coreGlow, 0.34));
        ctx.lineWidth = r % 4 === 0 ? 8.5 : 10.5;
        ctx.stroke();

        ctx.strokeStyle = grad;
        ctx.lineWidth = r % 4 === 0 ? 3.2 : 4.2;
        ctx.stroke();

        // Crisp bright inner filament core along the broad ribbon
        ctx.strokeStyle = hexToRgba("#e6fffb", Math.min(0.42 * s.coreGlow, 0.72));
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Glowing energy firefly gliding along each orbital ribbon
        const nodeGlow = ctx.createRadialGradient(nodeX, nodeY, 0, nodeX, nodeY, 10);
        nodeGlow.addColorStop(0, "rgba(255, 255, 255, 0.95)");
        nodeGlow.addColorStop(0.35, hexToRgba(endColor, 0.75));
        nodeGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = nodeGlow;
        ctx.beginPath();
        ctx.arc(nodeX, nodeY, 10, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      ctx.restore();

      // 5. Core 3D Sphere Void (deep peacock midnight core so particles pop)
      const coreGrad = ctx.createRadialGradient(
        cx,
        cy,
        baseRadius * 0.05,
        cx,
        cy,
        baseRadius
      );
      coreGrad.addColorStop(0, hexToRgba(theme.primary, 0.22 * s.coreGlow));
      coreGrad.addColorStop(0.45, hexToRgba(theme.bgFrom, 0.88));
      coreGrad.addColorStop(1, hexToRgba(theme.bgTo, 0.97));
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.fill();

      // 6. 3D Projected Rotating Particle Sphere
      const activeCount = Math.min(particles.length, Math.max(30, s.particleDensity));
      const rotYAngle = t * 0.55;
      const rotXAngle = Math.sin(t * 0.35) * 0.35;
      const cosY = Math.cos(rotYAngle);
      const sinY = Math.sin(rotYAngle);
      const cosX = Math.cos(rotXAngle);
      const sinX = Math.sin(rotXAngle);

      const projected: Array<{
        x: number;
        y: number;
        z: number;
        size: number;
        alpha: number;
        color: string;
      }> = [];

      for (let i = 0; i < activeCount; i++) {
        const p = particles[i];
        const r =
          baseRadius *
          p.radiusRatio *
          (0.92 + 0.08 * Math.sin(t * 2.3 + p.phase));
        const theta = p.theta + t * p.speed * 0.5;

        const x0 = r * Math.sin(p.phi) * Math.cos(theta);
        const y0 = r * Math.cos(p.phi);
        const z0 = r * Math.sin(p.phi) * Math.sin(theta);

        const x1 = x0 * cosY - z0 * sinY;
        const z1 = x0 * sinY + z0 * cosY;
        const y2 = y0 * cosX - z1 * sinX;
        const z2 = y0 * sinX + z1 * cosX;

        const perspective = 1 + z2 / (baseRadius * 3.2);
        const depthFade = Math.max(0.22, Math.min(1, (z2 / baseRadius + 1.2) * 0.5));
        const twinkle = 0.65 + 0.35 * Math.sin(t * 3.2 + p.phase);

        projected.push({
          x: cx + x1 * perspective,
          y: cy + y2 * perspective,
          z: z2,
          size: Math.max(0.6, p.size * perspective),
          alpha: p.alpha * depthFade * twinkle,
          color: palette[p.colorSlot],
        });
      }

      projected.sort((a, b) => a.z - b.z);
      for (const pt of projected) {
        ctx.fillStyle = hexToRgba(pt.color, pt.alpha);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // 7. Radiant Central Core Star Glow
      const centerSpot = ctx.createRadialGradient(
        cx,
        cy,
        0,
        cx,
        cy,
        baseRadius * 0.42 * pulse
      );
      centerSpot.addColorStop(
        0,
        `rgba(245, 255, 253, ${Math.min(0.92 * s.coreGlow, 0.98)})`
      );
      centerSpot.addColorStop(0.26, hexToRgba(theme.primary, 0.62));
      centerSpot.addColorStop(0.58, hexToRgba(theme.secondary, 0.28));
      centerSpot.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = centerSpot;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 0.44 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // 8. Iridescent Blue-Green-Gold Outer Ring Border
      const ringGrad = ctx.createLinearGradient(
        cx - baseRadius,
        cy - baseRadius,
        cx + baseRadius,
        cy + baseRadius
      );
      ringGrad.addColorStop(0, hexToRgba(theme.secondary, 0.96));
      ringGrad.addColorStop(0.5, hexToRgba(theme.primary, 0.96));
      ringGrad.addColorStop(0.82, hexToRgba(theme.tertiary, 0.94));
      ringGrad.addColorStop(1, hexToRgba(theme.accent, 0.9));

      ctx.strokeStyle = ringGrad;
      ctx.lineWidth = 3.8;
      ctx.shadowColor = theme.primary;
      ctx.shadowBlur = 22 * s.coreGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // 9. Smooth 60fps audio-reactive equalizer bars (zero React re-renders)
      const eqActive = curState === "listening" || curState === "speaking";
      for (let i = 0; i < 20; i++) {
        const el = eqBarRefs.current[i];
        if (!el) continue;
        if (!eqActive) {
          el.style.height = "3px";
          continue;
        }
        const sideIdx = i < 10 ? 9 - i : i - 10;
        const wave =
          0.5 +
          0.5 * Math.sin(t * 7.5 + sideIdx * 0.75) * Math.cos(t * 3.1 - sideIdx * 0.4);
        const amp = Math.max(0.2, Math.min(1, level * 1.15));
        const px = Math.round(4 + wave * 16 * amp);
        el.style.height = `${px}px`;
      }

      animId = window.requestAnimationFrame(render);
    };

    animId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  const theme = HUD_THEMES[settings.theme];
  const stateLabel = state.toUpperCase();

  return (
    <>
      {/* Full-viewport 3D WebGL/Canvas background layer — zero box clipping */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none fixed inset-0 z-0 h-screen w-screen"
      />

      <div className="relative z-10 flex flex-col items-center justify-center select-none pointer-events-none">
        <button
          ref={orbSlotRef}
          type="button"
          onClick={onOrbClick}
          aria-label={`${ASSISTANT_CONFIG.name} is ${state}. Click to toggle voice listening.`}
          className="pointer-events-auto group relative flex h-[280px] w-[280px] sm:h-[340px] sm:w-[340px] cursor-pointer items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
        >
          {settings.showReticles && (
            <svg
              viewBox="0 0 380 380"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <circle
                cx="190"
                cy="190"
                r="164"
                fill="none"
                stroke={theme.primary}
                strokeOpacity="0.28"
                strokeWidth="1"
                strokeDasharray="3 8"
                className="hud-spin-cw origin-center"
              />
              <circle
                cx="190"
                cy="190"
                r="180"
                fill="none"
                stroke={theme.secondary}
                strokeOpacity="0.24"
                strokeWidth="1"
                strokeDasharray="18 14 4 14"
                className="hud-spin-ccw origin-center"
              />
            </svg>
          )}
        </button>

        {/* Equalizer / Telemetry Status Strip */}
        <div className="mt-2 flex flex-col items-center gap-2">
          <div className="flex h-6 items-center gap-2">
            <div className="flex items-center gap-1">
              {Array.from({ length: 10 }).map((_, idx) => {
                const active = state === "listening" || state === "speaking";
                return (
                  <span
                    key={`l-${idx}`}
                    ref={(el) => {
                      eqBarRefs.current[idx] = el;
                    }}
                    className="w-0.5 rounded-full transition-colors duration-200"
                    style={{
                      height: "3px",
                      backgroundColor: active
                        ? idx % 2 === 0
                          ? theme.primary
                          : theme.secondary
                        : "rgba(255,255,255,0.22)",
                    }}
                  />
                );
              })}
            </div>

            <span
              className="h-3.5 w-3.5 rounded-full border border-white/40 transition-transform duration-300"
              style={{
                background:
                  state === "thinking"
                    ? theme.accent
                    : `linear-gradient(135deg, ${theme.secondary}, ${theme.primary})`,
                boxShadow: `0 0 14px ${theme.primary}`,
                transform: state === "standby" ? "scale(0.85)" : "scale(1.1)",
              }}
            />

            <div className="flex items-center gap-1">
              {Array.from({ length: 10 }).map((_, idx) => {
                const active = state === "listening" || state === "speaking";
                return (
                  <span
                    key={`r-${idx}`}
                    ref={(el) => {
                      eqBarRefs.current[10 + idx] = el;
                    }}
                    className="w-0.5 rounded-full transition-colors duration-200"
                    style={{
                      height: "3px",
                      backgroundColor: active
                        ? idx % 2 === 0
                          ? theme.primary
                          : theme.tertiary
                        : "rgba(255,255,255,0.22)",
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className="font-hud-mono text-xs tracking-[0.35em]"
              style={{ color: theme.primary }}
            >
              {stateLabel}
            </span>
          </div>
          <p className="font-hud-mono text-[10px] tracking-[0.22em] text-slate-400/80 uppercase">
            {state === "listening"
              ? "Listening... Tap orb or mic to send"
              : `Tap orb to talk · Type below for ${ASSISTANT_CONFIG.name}`}
          </p>
        </div>
      </div>
    </>
  );
}
