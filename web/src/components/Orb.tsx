import { useEffect, useRef } from "react";
import type { OrbState } from "../types.ts";

interface OrbProps {
  state: OrbState;
  /** Microphone or speech level, 0 to 1. */
  level: number;
  /** Brief warm tint after a manual stop or a barge-in. */
  interrupted?: boolean;
}

const ANGLES = 54;
const TIERS = 3;

/**
 * AELI's voice halo. Two canvas layers:
 * a hollow ice-white breathing ring, and three rings of micro-dots that react
 * to the live level and to the current state.
 */
export default function Orb({ state, level, interrupted = false }: OrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const levelRef = useRef(level);
  const interruptedRef = useRef(interrupted);
  const smooth = useRef(0);
  const energy = useRef(0.15);
  const tint = useRef(0);
  const tintColor = useRef<[number, number, number]>([251, 113, 133]);

  stateRef.current = state;
  levelRef.current = level;
  interruptedRef.current = interrupted;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let t = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    };
    resize();
    window.addEventListener("resize", resize);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const unit = Math.min(w, h) * 0.47;
      const s = stateRef.current;

      ctx.clearRect(0, 0, w, h);
      t += 1 / 60;

      // Smooth the live level. Fast attack, calm release.
      const raw = Math.min(1, Math.max(0, levelRef.current));
      smooth.current += (raw - smooth.current) * (raw > smooth.current ? 0.24 : 0.09);
      const mic = smooth.current;

      const targetEnergy =
        s === "speaking"
          ? 0.6 + mic * 0.4
          : s === "listening"
            ? 0.32 + mic * 0.68
            : s === "thinking" || s === "analysing"
              ? 0.42
              : s === "executing"
                ? 0.5
                : s === "error"
                  ? 0.28
                  : 0.12;
      energy.current += (targetEnergy - energy.current) * 0.05;
      const e = energy.current;

      // Warm tint on an error or a stop, then a clean return to ice white.
      const warmActive = interruptedRef.current || s === "error";
      if (interruptedRef.current) tintColor.current = [245, 158, 11];
      else if (s === "error") tintColor.current = [251, 113, 133];
      tint.current += ((warmActive ? 1 : 0) - tint.current) * 0.05;
      const mix = tint.current;
      const [wr, wg, wb] = tintColor.current;
      const r = Math.round(235 + (wr - 235) * mix);
      const g = Math.round(245 + (wg - 245) * mix);
      const b = Math.round(255 + (wb - 255) * mix);
      const ice = `${r}, ${g}, ${b}`;

      const thinking = s === "thinking" || s === "analysing";
      const speaking = s === "speaking";
      const listening = s === "listening";
      const breath = 0.5 + 0.5 * Math.sin(t * (s === "idle" ? 0.55 : 0.85));
      const speechPulse = 0.5 + 0.5 * Math.sin(t * 5.1);

      // ----- inner fluid halo -----
      const haloR =
        unit *
        (0.5 +
          breath * 0.008 +
          mic * 0.018 +
          (speaking ? speechPulse * 0.014 : 0) -
          (thinking ? 0.022 + breath * 0.008 : 0));

      ctx.save();
      ctx.globalCompositeOperation = "lighter";

      const mist = ctx.createRadialGradient(cx, cy, haloR * 0.1, cx, cy, haloR * 1.22);
      mist.addColorStop(0, `rgba(${ice}, ${0.028 + e * 0.035})`);
      mist.addColorStop(0.46, `rgba(${ice}, ${0.065 + e * 0.05})`);
      mist.addColorStop(0.72, `rgba(${ice}, ${0.1 + e * 0.09})`);
      mist.addColorStop(0.9, `rgba(${ice}, ${0.026 + e * 0.03})`);
      mist.addColorStop(1, `rgba(${ice}, 0)`);
      ctx.fillStyle = mist;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR * 1.22, 0, Math.PI * 2);
      ctx.fill();

      // Five overlapping organic rings form the hollow luminous ring.
      for (let ring = 0; ring < 5; ring++) {
        const offset = (ring - 2) * unit * 0.012;
        const speed = ring % 2 === 0 ? 1 : -0.82;
        const alpha = (0.14 + e * 0.24) * (ring === 2 ? 1.15 : 0.82);
        const width = (0.9 + (ring === 2 ? 0.7 : 0.15) + e * 0.9) * dpr;

        ctx.beginPath();
        const steps = 180;
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const wobble =
            Math.sin(a * 3 + t * 0.55 * speed + ring * 0.9) * unit * 0.012 +
            Math.sin(a * 5 - t * 0.72 + ring * 1.6) * unit * 0.006 +
            Math.sin(a * 2 + t * 0.34 + ring) * unit * 0.009;
          const voiceRipple =
            mic * unit * 0.018 * Math.sin(a * 7 + t * 3.4 + ring * 0.7) +
            (speaking ? unit * 0.01 * Math.sin(a * 11 + t * 4.2) : 0);
          const rr = haloR + offset + wobble + voiceRipple;
          const x = cx + Math.cos(a) * rr;
          const y = cy + Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(${ice}, ${alpha})`;
        ctx.lineWidth = width;
        ctx.shadowColor = `rgba(${ice}, ${0.3 + e * 0.25})`;
        ctx.shadowBlur = (8 + e * 20) * dpr;
        ctx.stroke();
      }

      // A soft inner rim keeps the centre hollow but alive.
      ctx.beginPath();
      ctx.arc(cx, cy, haloR * 0.78, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${ice}, ${0.045 + e * 0.06})`;
      ctx.lineWidth = 1 * dpr;
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.restore();

      // ----- radial micro-dot constellation -----
      const waveAngle = t * 1.15;
      for (let tier = 0; tier < TIERS; tier++) {
        const tierR = unit * (0.655 + tier * 0.112);
        const spin = t * (tier === 1 ? -0.018 : 0.014);
        for (let i = 0; i < ANGLES; i++) {
          const a = (i / ANGLES) * Math.PI * 2 + spin;
          const rotationWave = thinking ? Math.pow(Math.max(0, Math.cos(a - waveAngle - tier * 0.12)), 9) : 0;
          const speakWave = speaking ? 0.5 + 0.5 * Math.sin(t * 4.7 - tier * 0.75 + Math.cos(a) * 1.4) : 0;
          const listenWave = listening ? 0.55 + 0.45 * Math.sin(a * 3 + t * 2.2 + tier * 0.5) : 0;
          const idleWave = 0.5 + 0.5 * Math.sin(t * 0.6 - a * 2 + tier);

          const push =
            (listening ? mic * listenWave * 0.022 : 0) +
            (speaking ? speechPulse * 0.006 + mic * 0.008 : 0) +
            rotationWave * 0.01;

          const rr = tierR + unit * push;
          const x = cx + Math.cos(a) * rr;
          const y = cy + Math.sin(a) * rr;

          let alpha = 0.1;
          if (listening) alpha = 0.16 + mic * (0.52 + tier * 0.06) * listenWave;
          else if (thinking) alpha = 0.12 + rotationWave * 0.62 + tier * 0.018;
          else if (speaking) alpha = 0.16 + speakWave * (0.3 + mic * 0.2) + e * 0.1;
          else if (s === "executing") alpha = 0.12 + rotationWave * 0.4 + e * 0.08;
          else if (s === "error") alpha = 0.14 + breath * 0.09;
          else alpha = 0.09 + idleWave * 0.055 + tier * 0.008;

          const dotR =
            (1.15 +
              tier * 0.1 +
              (listening ? mic * listenWave * 0.55 : 0) +
              (thinking ? rotationWave * 0.8 : 0) +
              (speaking ? speakWave * 0.35 : 0)) *
            dpr;

          ctx.beginPath();
          ctx.arc(x, y, Math.max(0.5 * dpr, dotR), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${ice}, ${Math.min(0.95, Math.max(0.04, alpha))})`;
          ctx.fill();
        }
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      observer?.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="orb-canvas" aria-label={`AELI is ${state}`} role="img" />;
}
