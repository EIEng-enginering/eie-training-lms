"use client";

import { useEffect, useRef, useState } from "react";

type Trace = { x: number[]; y: number[]; name: string };

/**
 * Minimal line chart for FDS HRR/device time series. Uses plotly.js-dist-min
 * directly (imperative Plotly.newPlot), matching the pattern already used
 * for the other calculation modules' scene/contour plots
 * (src/components/calculations/JetFireScene3D.tsx and siblings).
 */
export function FdsChart({ title, xLabel, yLabel, traces }: { title: string; xLabel: string; yLabel: string; traces: Trace[] }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;

    import("plotly.js-dist-min")
      .then((mod) => {
        if (cancelled) return;
        const Plotly = "default" in mod ? (mod.default as typeof mod) : mod;
        if (typeof Plotly.newPlot !== "function") {
          setError("Plotly did not load, so this chart could not be drawn.");
          return;
        }
        const data = traces.map((t) => ({ x: t.x, y: t.y, name: t.name, mode: "lines", type: "scatter" as const }));
        const layout = {
          title: { text: title },
          xaxis: { title: { text: xLabel } },
          yaxis: { title: { text: yLabel } },
          margin: { t: 40, r: 20, b: 40, l: 55 },
          height: 320,
          legend: { orientation: "h" as const },
        };
        Plotly.newPlot(host, data, layout, { displaylogo: false, responsive: true });
      })
      .catch(() => setError("Chart library failed to load."));

    return () => {
      cancelled = true;
    };
  }, [title, xLabel, yLabel, traces]);

  if (error) {
    return <p className="text-sm text-red-600">{error}</p>;
  }
  return <div ref={hostRef} className="w-full" />;
}
