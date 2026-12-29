import { useRef, useState } from "react";
import type { CropRect, Snapshot } from "../lib/screen.ts";

interface Props {
  snapshot: Snapshot;
  /** Called with the chosen rectangle in snapshot pixels, or null to cancel. */
  onSelect: (rect: CropRect | null) => void;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Drag a rectangle over the frozen snapshot to choose the screen region. */
export default function RegionPicker({ snapshot, onSelect }: Props) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<Box | null>(null);

  const local = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = layerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return { x: clamp(event.clientX - rect.left, 0, rect.width), y: clamp(event.clientY - rect.top, 0, rect.height), rect };
  };

  const down = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const p = local(event);
    if (!p) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    startRef.current = { x: p.x, y: p.y };
    setBox({ x: p.x, y: p.y, w: 0, h: 0 });
  };

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = startRef.current;
    if (!start) return;
    const p = local(event);
    if (!p) return;
    setBox({
      x: Math.min(start.x, p.x),
      y: Math.min(start.y, p.y),
      w: Math.abs(p.x - start.x),
      h: Math.abs(p.y - start.y),
    });
  };

  const up = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return;
    startRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* already released */
    }
  };

  const confirm = () => {
    const rect = layerRef.current?.getBoundingClientRect();
    if (!box || !rect || rect.width < 1 || rect.height < 1 || box.w < 8 || box.h < 8) return;
    const rx = snapshot.width / rect.width;
    const ry = snapshot.height / rect.height;
    onSelect({ x: box.x * rx, y: box.y * ry, w: box.w * rx, h: box.h * ry });
  };

  return (
    <div className="region-overlay" role="dialog" aria-label="Choose the screen region">
      <div className="region-head">
        <span>Drag a rectangle over the part of the screen AELI should look at.</span>
      </div>
      <div className="region-frame">
        <img src={snapshot.dataUrl} alt="Screen snapshot for region selection" draggable={false} />
        <div
          ref={layerRef}
          className="region-layer"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          {box && <div className="region-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
        </div>
      </div>
      <div className="region-actions">
        <button type="button" className="btn primary" onClick={confirm} disabled={!box || box.w < 8 || box.h < 8}>
          Use this region
        </button>
        <button type="button" className="btn" onClick={() => onSelect(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
