"use client";

import { useRef } from "react";

interface MarginRulerProps {
  pageWidthPx: number;
  marginLeftPx: number;
  marginRightPx: number;
  disabled?: boolean;
  onChange: (next: { marginLeft: number; marginRight: number }) => void;
}

const MIN_MARGIN = 24;
const MAX_MARGIN = 200;
const PX_PER_INCH = 96;

export function MarginRuler({
  pageWidthPx,
  marginLeftPx,
  marginRightPx,
  disabled = false,
  onChange,
}: MarginRulerProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<"left" | "right" | null>(null);

  const inches = Math.ceil(pageWidthPx / PX_PER_INCH);

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    const side = draggingRef.current;
    if (!el || !side || disabled) return;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;

    if (side === "left") {
      const next = Math.round(Math.max(MIN_MARGIN, Math.min(MAX_MARGIN, x)));
      onChange({ marginLeft: next, marginRight: marginRightPx });
    } else {
      const fromRight = rect.width - x;
      const next = Math.round(
        Math.max(MIN_MARGIN, Math.min(MAX_MARGIN, fromRight)),
      );
      onChange({ marginLeft: marginLeftPx, marginRight: next });
    }
  };

  const startDrag = (
    side: "left" | "right",
    event: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (disabled) return;
    event.preventDefault();
    draggingRef.current = side;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateFromClientX(event.clientX);
  };

  const handleMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!draggingRef.current) return;
    updateFromClientX(event.clientX);
  };

  const endDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  };

  return (
    <div className="scroll-fade-x flex shrink-0 justify-center overflow-x-auto border-b border-border bg-muted/50 px-6 py-0.5 select-none">
      <div
        ref={trackRef}
        style={{ width: pageWidthPx }}
        className="relative h-6 shrink-0 border-x border-border bg-card"
      >
        {/* Shaded outer margin areas */}
        <div
          className="pointer-events-none absolute inset-y-0 left-0 bg-muted"
          style={{ width: marginLeftPx }}
        />
        <div
          className="pointer-events-none absolute inset-y-0 right-0 bg-muted"
          style={{ width: marginRightPx }}
        />

        {/* Inch ticks */}
        {Array.from({ length: inches + 1 }, (_, i) => {
          const left = i * PX_PER_INCH;
          if (left > pageWidthPx) return null;
          return (
            <div key={`inch-${left}`}>
              <div
                style={{ left }}
                className="pointer-events-none absolute top-0 h-2.5 w-px bg-border"
              />
              {i > 0 && left < pageWidthPx - 12 && (
                <span
                  style={{ left: left + 3 }}
                  className="pointer-events-none absolute top-0.5 font-mono text-[9px] text-muted-foreground tabular-nums"
                >
                  {i}
                </span>
              )}
              {left + PX_PER_INCH / 2 < pageWidthPx && (
                <div
                  style={{ left: left + PX_PER_INCH / 2 }}
                  className="pointer-events-none absolute bottom-0 h-1.5 w-px bg-border/80"
                />
              )}
            </div>
          );
        })}

        {/* Draggable Left Margin Handle */}
        <button
          type="button"
          disabled={disabled}
          aria-label={`Left margin ${Math.round(marginLeftPx)}px`}
          title={`Left margin: ${Math.round((marginLeftPx / PX_PER_INCH) * 100) / 100} in`}
          onPointerDown={(e) => startDrag("left", e)}
          onPointerMove={handleMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          style={{ left: marginLeftPx }}
          className="absolute top-0 bottom-0 z-10 flex w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center disabled:cursor-default"
        >
          <span className="h-4 w-1 bg-primary" />
        </button>

        {/* Draggable Right Margin Handle */}
        <button
          type="button"
          disabled={disabled}
          aria-label={`Right margin ${Math.round(marginRightPx)}px`}
          title={`Right margin: ${Math.round((marginRightPx / PX_PER_INCH) * 100) / 100} in`}
          onPointerDown={(e) => startDrag("right", e)}
          onPointerMove={handleMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          style={{ right: marginRightPx }}
          className="absolute top-0 bottom-0 z-10 flex w-3 translate-x-1/2 cursor-ew-resize items-center justify-center disabled:cursor-default"
        >
          <span className="h-4 w-1 bg-primary" />
        </button>
      </div>
    </div>
  );
}
