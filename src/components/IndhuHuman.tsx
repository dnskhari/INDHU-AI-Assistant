"use client";

import { MutableRefObject, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  ASSISTANT_CONFIG,
  AssistantState,
  HUD_THEMES,
  HudDialSettings,
} from "@/config/assistant";

interface IndhuHumanProps {
  state: AssistantState;
  settings: HudDialSettings;
  audioLevelRef: MutableRefObject<number>;
  customGlbUrl: string | null;
  onAvatarClick: () => void;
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

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Flood-fill outer pure-black studio background pixels to transparent alpha
 * while preserving dark interior hair/eyes.
 */
function buildCutoutCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const off = document.createElement("canvas");
  off.width = img.naturalWidth;
  off.height = img.naturalHeight;
  const ctx = off.getContext("2d");
  if (!ctx) return off;

  ctx.drawImage(img, 0, 0);
  const w = off.width;
  const h = off.height;
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const isBg = (idx: number) => {
    const p = idx * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    return r < 22 && g < 22 && b < 22;
  };

  const enqueue = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const idx = y * w + x;
    if (visited[idx]) return;
    if (isBg(idx)) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueue(x, 0);
    enqueue(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    enqueue(0, y);
    enqueue(w - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    data[idx * 4 + 3] = 0;
    const x = idx % w;
    const y = (idx / w) | 0;
    enqueue(x + 1, y);
    enqueue(x - 1, y);
    enqueue(x, y + 1);
    enqueue(x, y - 1);
  }

  // Soften 1px fringe adjacent to transparent background
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (data[idx * 4 + 3] === 0) continue;
      const hasEmptyNeighbor =
        data[(idx - 1) * 4 + 3] === 0 ||
        data[(idx + 1) * 4 + 3] === 0 ||
        data[(idx - w) * 4 + 3] === 0 ||
        data[(idx + w) * 4 + 3] === 0;
      if (hasEmptyNeighbor) {
        const p = idx * 4;
        const lum = Math.max(data[p], data[p + 1], data[p + 2]);
        if (lum < 48) {
          data[p + 3] = Math.round((lum / 48) * 180);
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // Softly fade the bottom edge into true transparency (no dark rectangle over the HUD)
  ctx.save();
  ctx.globalCompositeOperation = "destination-in";
  const maskGrad = ctx.createLinearGradient(0, h * 0.78, 0, h);
  maskGrad.addColorStop(0, "rgba(0, 0, 0, 1)");
  maskGrad.addColorStop(0.75, "rgba(0, 0, 0, 0.55)");
  maskGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = maskGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  return off;
}

export function IndhuHuman({
  state,
  settings,
  audioLevelRef,
  customGlbUrl,
  onAvatarClick,
}: IndhuHumanProps) {
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glbMountRef = useRef<HTMLDivElement | null>(null);
  const eqBarRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const cutoutRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const stateRef = useRef(state);
  const settingsRef = useRef(settings);
  const [glbError, setGlbError] = useState<string | null>(null);

  stateRef.current = state;
  settingsRef.current = settings;

  // Load and isolate INDHU's character portrait
  useEffect(() => {
    if (customGlbUrl) return;
    const img = new Image();
    img.src = "/avatars/indhu-human.jpg";
    img.onload = () => {
      cutoutRef.current = buildCutoutCanvas(img);
    };
  }, [customGlbUrl]);

  // Track subtle 3D parallax pointer position
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      pointerRef.current = { x: nx, y: ny };
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  // Optional real Three.js .glb 3D model viewer when customGlbUrl is provided
  useEffect(() => {
    if (!customGlbUrl || !glbMountRef.current) return;
    setGlbError(null);

    const mount = glbMountRef.current;
    const width = mount.clientWidth || window.innerWidth;
    const height = mount.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0, 1.35, 3.2);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    mount.innerHTML = "";
    mount.appendChild(renderer.domElement);

    const theme = HUD_THEMES[settingsRef.current.theme];
    const ambient = new THREE.AmbientLight(0xdffcf8, 1.4);
    const keyLight = new THREE.DirectionalLight(new THREE.Color(theme.primary), 2.2);
    keyLight.position.set(2, 3, 3);
    const rimLight = new THREE.DirectionalLight(new THREE.Color(theme.secondary), 2.0);
    rimLight.position.set(-2.5, 2, -2);
    scene.add(ambient, keyLight, rimLight);

    let modelGroup: THREE.Group | null = null;
    const loader = new GLTFLoader();
    loader.load(
      customGlbUrl,
      (gltf) => {
        const root = gltf.scene;
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        box.getSize(size);
        const center = new THREE.Vector3();
        box.getCenter(center);

        const scale = 2.0 / Math.max(size.x, size.y, size.z, 0.01);
        root.scale.setScalar(scale);
        root.position.sub(center.multiplyScalar(scale));
        root.position.y += 1.0;
        modelGroup = root;
        scene.add(root);
      },
      undefined,
      () => {
        setGlbError("Could not load that .glb file—showing INDHU portrait.");
      }
    );

    const onResize = () => {
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    let animId = 0;
    let t = 0;
    const animate = () => {
      t += 0.016;
      if (modelGroup) {
        const p = pointerRef.current;
        const curState = stateRef.current;
        const level = audioLevelRef.current;
        const targetRotY = p.x * 0.32 + Math.sin(t * 0.7) * 0.08;
        const targetRotX = p.y * 0.12;
        modelGroup.rotation.y += (targetRotY - modelGroup.rotation.y) * 0.08;
        modelGroup.rotation.x += (targetRotX - modelGroup.rotation.x) * 0.08;
        modelGroup.position.y =
          1.0 +
          Math.sin(t * 1.8) * 0.03 +
          (curState === "speaking" ? level * 0.03 : 0);
      }
      renderer.render(scene, camera);
      animId = window.requestAnimationFrame(animate);
    };
    animId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener("resize", onResize);
      renderer.dispose();
      mount.innerHTML = "";
    };
  }, [customGlbUrl]);

  // Full-screen cosmic Peacock Feather canvas + 2.5D/3D living character render
  useEffect(() => {
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let t = 0;
    let smoothPx = 0;
    let smoothPy = 0;
    let smoothLevel = 0;

    const bgStars: BgStar[] = Array.from({ length: 130 }, (_, i) => ({
      xRatio: Math.random(),
      yRatio: Math.random(),
      size: Math.random() * 1.6 + 0.4,
      alpha: Math.random() * 0.55 + 0.12,
      phase: Math.random() * Math.PI * 2,
      drift: (Math.random() - 0.5) * 0.015,
      colorSlot: i % 9 === 0 ? 3 : i % 3 === 0 ? 2 : i % 2 === 0 ? 1 : 0,
    }));

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const render = () => {
      const s = settingsRef.current;
      const curState = stateRef.current;
      smoothLevel += (audioLevelRef.current - smoothLevel) * 0.08;
      const level = smoothLevel;
      const theme = HUD_THEMES[s.theme];

      const width = window.innerWidth;
      const height = window.innerHeight;
      const cx = width / 2;
      const cy = height * 0.48;

      smoothPx += (pointerRef.current.x - smoothPx) * 0.06;
      smoothPy += (pointerRef.current.y - smoothPy) * 0.06;

      const stateSpeedMult =
        curState === "thinking"
          ? 2.0
          : curState === "speaking"
          ? 1.6
          : curState === "listening"
          ? 1.35
          : 0.78;

      t += 0.016 * s.ribbonSpeed * stateSpeedMult;
      ctx.clearRect(0, 0, width, height);

      const palette = [theme.primary, theme.secondary, theme.tertiary, theme.accent];

      // Full-screen Peacock Feather aura behind INDHU
      const pulse =
        1 +
        Math.sin(t * 2.0) * 0.04 +
        (curState === "speaking" || curState === "listening"
          ? level * 0.16 * s.voiceReactivity
          : 0);

      const maxDim = Math.max(width, height);
      const aura = ctx.createRadialGradient(cx, cy, 40, cx, cy, maxDim * 0.72 * pulse);
      aura.addColorStop(0, hexToRgba(theme.primary, Math.min(0.3 * s.coreGlow, 0.5)));
      aura.addColorStop(0.28, hexToRgba(theme.secondary, Math.min(0.2 * s.coreGlow, 0.36)));
      aura.addColorStop(0.55, hexToRgba(theme.tertiary, Math.min(0.08 * s.coreGlow, 0.16)));
      aura.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, width, height);

      // Star dust
      for (const star of bgStars) {
        const sx =
          ((((star.xRatio + t * star.drift * 0.06 - smoothPx * 0.01) % 1) + 1) % 1) *
          width;
        const sy = star.yRatio * height - smoothPy * 6;
        const twinkle = 0.45 + 0.55 * Math.sin(t * 2.2 + star.phase);
        ctx.fillStyle = hexToRgba(palette[star.colorSlot], star.alpha * twinkle);
        ctx.beginPath();
        ctx.arc(sx, sy, star.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // Sweeping holographic waves behind INDHU
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let w = 0; w < 3; w++) {
        const waveGrad = ctx.createLinearGradient(0, cy - 160, width, cy + 160);
        waveGrad.addColorStop(0, hexToRgba(theme.secondary, 0));
        waveGrad.addColorStop(0.35, hexToRgba(theme.primary, 0.16 * s.coreGlow));
        waveGrad.addColorStop(0.65, hexToRgba(theme.tertiary, 0.14 * s.coreGlow));
        waveGrad.addColorStop(1, hexToRgba(theme.accent, 0));

        ctx.strokeStyle = waveGrad;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const yOffset = (w - 1) * 110;
        for (let x = 0; x <= width; x += 24) {
          const norm = x / width;
          const y =
            cy +
            yOffset +
            Math.sin(norm * 5 + t * 0.7 + w * 1.4) * (36 + w * 16) +
            Math.cos(norm * 3 - t * 0.45 + w) * 22;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Back orbital halo rings behind character
      const haloR = Math.min(width, height) * 0.25;
      const ribbonCount = Math.max(2, Math.min(8, Math.floor(s.ribbonCount * 0.7)));
      for (let r = 0; r < ribbonCount; r++) {
        const col = r % 3 === 0 ? theme.secondary : r % 2 === 0 ? theme.primary : theme.tertiary;
        const tilt = (r / ribbonCount) * Math.PI + t * 0.14 * (r % 2 === 0 ? 1 : -1);
        const orbitR = haloR * (1.0 + (r % 3) * 0.16);
        const wobble =
          haloR *
          (0.05 +
            (curState === "speaking" || curState === "listening"
              ? level * 0.1 * s.voiceReactivity
              : 0));
        ctx.strokeStyle = hexToRgba(col, Math.min(0.42 * s.coreGlow, 0.7));
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i <= 84; i++) {
          const theta = (i / 84) * Math.PI * 2;
          const wave = Math.sin(theta * 3 + t * 1.8 + r) * wobble;
          const rx = (orbitR + wave) * 1.08;
          const ry = (orbitR + wave) * 0.78;
          const px = rx * Math.cos(theta);
          const py = ry * Math.sin(theta);
          const rotX = px * Math.cos(tilt) - py * Math.sin(tilt);
          const rotY = px * Math.sin(tilt) + py * Math.cos(tilt);
          if (i === 0) ctx.moveTo(cx + rotX, cy + rotY);
          else ctx.lineTo(cx + rotX, cy + rotY);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();

      // Render isolated 3D character portrait (if not using custom .glb)
      if (!customGlbUrl && cutoutRef.current) {
        const cutout = cutoutRef.current;
        const targetH = Math.min(height * 0.54, 460);
        const aspect = cutout.width / Math.max(1, cutout.height);
        const drawH = targetH * (1 + Math.sin(t * 1.6) * 0.012);
        const drawW = drawH * aspect;

        const floatY =
          Math.sin(t * 1.5) * 5 +
          (curState === "speaking" ? Math.sin(t * 6) * level * 3 : 0);
        const tiltDeg =
          smoothPx * 0.03 +
          (curState === "listening" ? 0.02 * Math.sin(t * 1.6) : 0);

        const drawX = cx + smoothPx * 10;
        const drawY = height * 0.4 + floatY + smoothPy * 6;

        ctx.save();
        ctx.translate(drawX, drawY);
        ctx.rotate(tiltDeg);

        // Subtle peacock rim glow around character
        ctx.shadowColor =
          curState === "thinking"
            ? theme.accent
            : curState === "speaking"
            ? theme.primary
            : theme.secondary;
        ctx.shadowBlur =
          20 * s.coreGlow +
          (curState === "speaking" || curState === "listening"
            ? level * 18 * s.voiceReactivity
            : 0);

        ctx.drawImage(cutout, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }

      // Smooth 60fps audio-reactive equalizer bars (zero React re-renders)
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
        el.style.height = `${Math.round(4 + wave * 16 * amp)}px`;
      }

      animId = window.requestAnimationFrame(render);
    };

    animId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
    };
  }, [customGlbUrl]);

  const theme = HUD_THEMES[settings.theme];
  const stateLabel = state.toUpperCase();

  return (
    <>
      <canvas
        ref={bgCanvasRef}
        className="pointer-events-none fixed inset-0 z-0 h-screen w-screen"
      />

      {customGlbUrl && (
        <div
          ref={glbMountRef}
          className="pointer-events-none fixed inset-0 z-5 h-screen w-screen"
        />
      )}

      <div className="relative z-10 flex flex-col items-center justify-end select-none pointer-events-none">
        <button
          type="button"
          onClick={onAvatarClick}
          aria-label={`${ASSISTANT_CONFIG.name} Human Form is ${state}. Click to toggle voice listening.`}
          className="pointer-events-auto h-[340px] w-[280px] sm:h-[420px] sm:w-[340px] cursor-pointer rounded-full bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60"
        />

        {glbError && (
          <p className="mb-1 rounded-full bg-amber-950/60 px-3 py-1 text-[11px] text-amber-200">
            {glbError}
          </p>
        )}

        {/* Equalizer / Telemetry Status Strip */}
        <div className="mt-1 flex flex-col items-center gap-1.5">
          <div className="flex h-6 items-center gap-2">
            <div className="flex items-center gap-1">
              {Array.from({ length: 10 }).map((_, idx) => {
                const active = state === "listening" || state === "speaking";
                return (
                  <span
                    key={`hl-${idx}`}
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
                    key={`hr-${idx}`}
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

          <span
            className="font-hud-mono text-xs tracking-[0.35em]"
            style={{ color: theme.primary }}
          >
            {stateLabel} · HUMAN FORM
          </span>
          <p className="font-hud-mono text-[10px] tracking-[0.22em] text-slate-400/80 uppercase">
            {state === "listening"
              ? "Listening... Tap INDHU or mic to send"
              : `Tap ${ASSISTANT_CONFIG.name} to talk · Switch to Orb Form top-right`}
          </p>
        </div>
      </div>
    </>
  );
}
