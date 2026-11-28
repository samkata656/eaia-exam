"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

/**
 * Dashboard version of the triage pipeline: every new ticket fires an orange signal that
 * runs through the stages and lands in the lane matching its outcome. Updates flash their lane.
 * Pure SVG + one requestAnimationFrame loop writing positions straight to the DOM (no React re-render per frame).
 * prefers-reduced-motion: no travelling signal, the lane counter just flashes.
 */
export type LaneKey = "answered" | "waiting" | "manual" | "rejected";
export type LivePipelineHandle = { fire: (lane: LaneKey, full: boolean) => void };

const STAGES = ["Order", "Guard", "Sentiment", "Dept", "Handbook", "Rules"];
const LANES: { key: LaneKey; label: string; y: number; color: string }[] = [
  { key: "answered", label: "Answered", y: 18, color: "var(--color-ok)" },
  { key: "waiting", label: "Waiting approval", y: 46, color: "var(--color-warn)" },
  { key: "manual", label: "Manual review", y: 74, color: "var(--color-signal-blue)" },
  { key: "rejected", label: "Rejected / closed", y: 102, color: "var(--color-ch-300)" },
];
const X0 = 24;
const XR = 610; // rules node
const XL = 800; // lane end
const MID = 60;
const stageX = (i: number) => X0 + ((XR - X0) * i) / (STAGES.length - 1);
const lanePath = (y: number) => `M ${X0} ${MID} H ${XR} C ${XR + 90} ${MID}, ${XR + 80} ${y}, ${XR + 160} ${y} H ${XL}`;

type Pulse = { el: SVGCircleElement; path: SVGPathElement; start: number; from: number; len: number; dur: number };

export const LivePipeline = forwardRef<LivePipelineHandle, { counts: Record<LaneKey, number> }>(function LivePipeline({ counts }, ref) {
  const svgRef = useRef<SVGSVGElement>(null);
  const pathRefs = useRef<Record<string, SVGPathElement | null>>({});
  const countRefs = useRef<Record<string, SVGTextElement | null>>({});
  const pulses = useRef<Pulse[]>([]);
  const raf = useRef(0);
  const reduced = useRef(false);

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return () => cancelAnimationFrame(raf.current);
  }, []);

  const flash = (lane: LaneKey) => {
    const t = countRefs.current[lane];
    t?.animate([{ fill: "var(--color-signal)" }, { fill: "var(--color-paper)" }], { duration: 1200, easing: "ease-out" });
  };

  const loop = (now: number) => {
    pulses.current = pulses.current.filter((p) => {
      const k = Math.min(1, (now - p.start) / p.dur);
      const eased = 1 - Math.pow(1 - k, 2);
      const pt = p.path.getPointAtLength(p.from + (p.len - p.from) * eased);
      p.el.setAttribute("cx", String(pt.x));
      p.el.setAttribute("cy", String(pt.y));
      if (k >= 1) {
        p.el.remove();
        return false;
      }
      return true;
    });
    if (pulses.current.length) raf.current = requestAnimationFrame(loop);
  };

  useImperativeHandle(ref, () => ({
    fire(lane, full) {
      const path = pathRefs.current[lane];
      const svg = svgRef.current;
      if (!path || !svg) return;
      if (reduced.current) {
        flash(lane);
        return;
      }
      const len = path.getTotalLength();
      const from = full ? 0 : len * 0.62;
      const el = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      el.setAttribute("r", "3.5");
      el.setAttribute("fill", "var(--color-signal)");
      svg.appendChild(el);
      pulses.current.push({ el, path, start: performance.now(), from, len, dur: full ? 2600 : 900 });
      window.setTimeout(() => flash(lane), full ? 2500 : 850);
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(loop);
    },
  }));

  return (
    <div className="overflow-x-auto rounded-[18px] border border-ch-800 bg-ch-900/60 px-3 py-3">
      <svg ref={svgRef} viewBox="0 0 1000 120" className="h-[110px] min-w-[640px] w-full" role="img" aria-label="Live triage pipeline">
        {LANES.map((l) => (
          <path
            key={l.key}
            ref={(el) => {
              pathRefs.current[l.key] = el;
            }}
            d={lanePath(l.y)}
            fill="none"
            stroke="var(--color-ch-700)"
            strokeWidth={1}
          />
        ))}
        <path d={`M ${X0} ${MID} H ${XR}`} fill="none" stroke="var(--color-ch-500)" strokeWidth={1} className="ht-flow-dash" />
        {STAGES.map((s, i) => (
          <g key={s}>
            <circle cx={stageX(i)} cy={MID} r={5} fill="var(--color-core)" stroke="var(--color-ch-500)" strokeWidth={2} />
            <text x={stageX(i)} y={MID - 14} textAnchor="middle" className="fill-ch-300 font-mono" fontSize="10" letterSpacing="1.2">
              {s.toUpperCase()}
            </text>
          </g>
        ))}
        {LANES.map((l) => (
          <g key={l.key}>
            <circle cx={XL} cy={l.y} r={4} fill={l.color} />
            <text x={XL + 14} y={l.y + 4} className="fill-ch-300 font-mono" fontSize="11">
              {l.label}
            </text>
            <text
              ref={(el) => {
                countRefs.current[l.key] = el;
              }}
              x={985}
              y={l.y + 4}
              textAnchor="end"
              className="fill-paper font-mono"
              fontSize="13"
            >
              {counts[l.key] ?? 0}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
});

export function laneFor(status: string): LaneKey {
  if (status === "Auto-answered" || status === "Approved & sent") return "answered";
  if (status === "Waiting for approval") return "waiting";
  if (status === "Rejected" || status === "Closed") return "rejected";
  return "manual";
}
