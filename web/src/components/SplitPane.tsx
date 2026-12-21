// Tiny dependency-free resizable split pane (horizontal).
import { useCallback, useRef, useState, type ReactNode } from 'react';

interface Props {
  left: ReactNode;
  right: ReactNode;
  /** initial width of the left side in % */
  initial?: number;
  min?: number;
  max?: number;
  storageKey?: string;
  className?: string;
}

export default function SplitPane({ left, right, initial = 50, min = 10, max = 90, storageKey, className = '' }: Props) {
  const [pct, setPct] = useState(() => {
    const saved = storageKey ? Number(localStorage.getItem(storageKey)) : NaN;
    return Number.isFinite(saved) && saved > 0 ? saved : initial;
  });
  const box = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      setDragging(true);
      const move = (ev: PointerEvent) => {
        const rect = box.current!.getBoundingClientRect();
        const next = Math.min(max, Math.max(min, ((ev.clientX - rect.left) / rect.width) * 100));
        setPct(next);
        if (storageKey) localStorage.setItem(storageKey, String(next));
      };
      const up = () => {
        setDragging(false);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    },
    [min, max, storageKey],
  );

  return (
    <div ref={box} className={`flex h-full w-full min-w-0 ${className}`}>
      <div style={{ width: `${pct}%` }} className="h-full min-w-0 overflow-hidden">
        {left}
      </div>
      <div
        onPointerDown={onPointerDown}
        className="w-1.5 shrink-0 cursor-col-resize bg-slate-200 transition-colors hover:bg-emerald-400"
      />
      <div className="relative h-full min-w-0 flex-1 overflow-hidden">
        {right}
        {/* stops the PDF iframe from swallowing pointer events while dragging */}
        {dragging && <div className="absolute inset-0 z-50 cursor-col-resize" />}
      </div>
    </div>
  );
}
