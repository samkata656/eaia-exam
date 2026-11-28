"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * "Live triage pipeline" – the card's border IS the pipeline.
 * Seven stage nodes sit on the card's perimeter; while a request is processed an orange
 * signal travels along the border from node to node. Idle: a faint dash drifts along the edge.
 * prefers-reduced-motion: no travel, nodes simply switch state.
 */
export type PipelineState = "idle" | "running" | "success" | "error";

type Props = {
  labels: readonly string[];
  /** index of the stage currently being processed (0..labels.length-1) */
  stage: number;
  state: PipelineState;
  /** stage index that failed (state = error) */
  errorStage?: number;
  children: React.ReactNode;
  className?: string;
};

const R = 18; // corner radius (matches rounded-[18px])

function roundedRectPath(w: number, h: number, r: number) {
  // clockwise from top-left corner end
  return [
    `M ${r} 0.5`,
    `H ${w - r}`,
    `A ${r - 0.5} ${r - 0.5} 0 0 1 ${w - 0.5} ${r}`,
    `V ${h - r}`,
    `A ${r - 0.5} ${r - 0.5} 0 0 1 ${w - r} ${h - 0.5}`,
    `H ${r}`,
    `A ${r - 0.5} ${r - 0.5} 0 0 1 0.5 ${h - r}`,
    `V ${r}`,
    `A ${r - 0.5} ${r - 0.5} 0 0 1 ${r} 0.5`,
    "Z",
  ].join(" ");
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

export function PerimeterPipeline({ labels, stage, state, errorStage, children, className = "" }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [nodes, setNodes] = useState<{ x: number; y: number; at: number }[]>([]);
  const [total, setTotal] = useState(0);
  const [pulse, setPulse] = useState<{ x: number; y: number } | null>(null);
  const progressRef = useRef(0); // current distance along the path (for the rAF loop)
  const [progress, setProgress] = useState(0); // same value, for rendering
  const reduced = usePrefersReducedMotion();

  // measure card
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      setSize({ w: Math.round(width), h: Math.round(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // place nodes evenly along the perimeter, starting at the top-left
  useLayoutEffect(() => {
    const p = pathRef.current;
    if (!p || !size.w) return;
    const len = p.getTotalLength();
    setTotal(len);
    const start = len * 0.02;
    const span = len * 0.9;
    setNodes(
      labels.map((_, i) => {
        const at = start + (span * i) / (labels.length - 1);
        const pt = p.getPointAtLength(at);
        return { x: pt.x, y: pt.y, at };
      }),
    );
  }, [size, labels]);

  // where the signal should be
  const targetIndex = state === "success" ? labels.length - 1 : state === "error" ? (errorStage ?? 0) : stage;
  const target = nodes[targetIndex]?.at ?? 0;

  /** Move the signal to distance d along the border (called from rAF callbacks only). */
  const place = useCallback((d: number) => {
    const p = pathRef.current;
    progressRef.current = d;
    setProgress(d);
    if (p) {
      const pt = p.getPointAtLength(d);
      setPulse({ x: pt.x, y: pt.y });
    }
  }, []);

  // animate the signal toward the target stage
  useEffect(() => {
    if (!nodes.length) return;
    let raf = 0;
    if (state === "idle") {
      raf = requestAnimationFrame(() => {
        progressRef.current = 0;
        setProgress(0);
        setPulse(null);
      });
      return () => cancelAnimationFrame(raf);
    }
    if (reduced || state === "error") {
      raf = requestAnimationFrame(() => place(target));
      return () => cancelAnimationFrame(raf);
    }
    let last = performance.now();
    const speed = state === "success" ? 1.6 : 0.45; // px per ms
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      const next = Math.min(target, progressRef.current + dt * speed);
      place(next);
      if (next < target) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, state, nodes.length, reduced, place]);

  const reached = (i: number) => {
    if (state === "idle") return false;
    if (state === "success") return true;
    return (nodes[i]?.at ?? Infinity) <= progress + 0.5;
  };

  const stroke = (i: number) => {
    if (state === "error" && i === (errorStage ?? 0)) return "var(--color-err)";
    if (state === "success") return "var(--color-ok)";
    return reached(i) ? "var(--color-signal)" : "var(--color-ch-500)";
  };

  // trail: the travelled part of the border
  const travelled = state === "success" ? total : progress;

  return (
    <div ref={wrapRef} className={`relative rounded-[18px] ${className}`}>
      {size.w > 0 && (
        <svg
          className="pointer-events-none absolute inset-0 overflow-visible"
          width={size.w}
          height={size.h}
          viewBox={`0 0 ${size.w} ${size.h}`}
          aria-hidden="true"
        >
          <path ref={pathRef} d={roundedRectPath(size.w, size.h, R)} fill="none" stroke="var(--color-ch-700)" strokeWidth={1} />
          {state === "idle" && !reduced && (
            <path
              d={roundedRectPath(size.w, size.h, R)}
              fill="none"
              stroke="var(--color-ch-500)"
              strokeWidth={1}
              strokeDasharray={`60 ${Math.max(1, total - 60)}`}
              className="ht-idle-drift"
              style={{ ["--ht-len" as string]: `${total}px` }}
            />
          )}
          {state !== "idle" && total > 0 && (
            <path
              d={roundedRectPath(size.w, size.h, R)}
              fill="none"
              stroke={state === "success" ? "var(--color-ok)" : state === "error" ? "var(--color-err)" : "var(--color-signal)"}
              strokeWidth={1.5}
              strokeDasharray={`${travelled} ${total}`}
              style={{ transition: "stroke 300ms var(--ease-signal)" }}
            />
          )}
          {nodes.map((n, i) => (
            <g key={i}>
              {state === "running" && i === stage && !reduced && (
                <circle cx={n.x} cy={n.y} r={6} fill="none" stroke="var(--color-signal)" strokeWidth={1.5} className="ht-node-ring" />
              )}
              <circle cx={n.x} cy={n.y} r={4.5} fill="var(--color-core)" stroke={stroke(i)} strokeWidth={2} />
            </g>
          ))}
          {pulse && state === "running" && (
            <circle cx={pulse.x} cy={pulse.y} r={3} fill="var(--color-signal)" />
          )}
        </svg>
      )}

      {/* stage labels outside the card on wide screens */}
      {size.w > 0 && (
        <ol className="pointer-events-none absolute inset-0 hidden xl:block" aria-hidden="true">
          {nodes.map((n, i) => {
            const onTop = n.y < 2;
            const onRight = n.x > size.w - 2;
            const onBottom = n.y > size.h - 2;
            const style: React.CSSProperties = onTop
              ? { left: n.x, top: -26, transform: "translateX(-50%)" }
              : onRight
                ? { left: n.x + 14, top: n.y, transform: "translateY(-50%)" }
                : onBottom
                  ? { left: n.x, top: size.h + 10, transform: "translateX(-50%)" }
                  : { left: n.x - 14, top: n.y, transform: "translate(-100%,-50%)" };
            return (
              <li
                key={i}
                className="absolute whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.14em] transition-colors duration-300"
                style={{ ...style, color: reached(i) || state === "success" ? stroke(i) : "var(--color-ch-500)" }}
              >
                {String(i + 1).padStart(2, "0")} {labels[i]}
              </li>
            );
          })}
        </ol>
      )}

      <div className="relative">{children}</div>
    </div>
  );
}
