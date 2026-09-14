"use client";

import { useEffect, useRef, useState } from "react";

type SliceGrid = {
  sliceId: string;
  quantity: string;
  units: string;
  constantAxis: "I" | "J" | "K";
  colAxis: string;
  colCoordsM: number[];
  rowAxis: string;
  rowCoordsM: number[];
  frameCount: number;
  totalFramesInFile: number;
  frames: Array<{ timeS: number; values: number[][] }>;
};

/**
 * Animated 2D contour/heatmap of an FDS slice (SLCF) field over time --
 * e.g. the temperature distribution across a plane through the domain,
 * played back frame by frame. Backed by calculations/fds/eie_fds/
 * slice_reader.py, which parses FDS's binary .sf output and downsamples it
 * server-side; this component only ever handles the already-downsampled
 * JSON (typically ~1MB for a few hundred frames), fetched through the same
 * manifest-authorized artifact endpoint as any other job artifact.
 */
export function FdsSliceViewer({ jobId, artifactKey }: { jobId: string; artifactKey: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [grid, setGrid] = useState<SliceGrid | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/fds/jobs/${jobId}/artifact?key=${encodeURIComponent(artifactKey)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Could not load slice data (${res.status})`);
        return res.json();
      })
      .then((data: SliceGrid) => {
        if (!cancelled) setGrid(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load slice data");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, artifactKey]);

  useEffect(() => {
    if (!grid) return;
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;

    import("plotly.js-dist-min")
      .then((mod) => {
        if (cancelled) return;
        const Plotly = "default" in mod ? (mod.default as typeof mod) : mod;
        if (typeof Plotly.newPlot !== "function") {
          setError("Plotly did not load, so the slice viewer could not be drawn.");
          return;
        }

        let zmin = Infinity;
        let zmax = -Infinity;
        for (const frame of grid.frames) {
          for (const row of frame.values) {
            for (const v of row) {
              if (v < zmin) zmin = v;
              if (v > zmax) zmax = v;
            }
          }
        }

        const initial = grid.frames[0];
        const baseTrace = {
          type: "heatmap" as const,
          x: grid.colCoordsM,
          y: grid.rowCoordsM,
          z: initial.values,
          zmin,
          zmax,
          colorscale: "Jet",
          colorbar: { title: { text: grid.units } },
        };

        const layout = {
          title: { text: `${grid.quantity} -- ${grid.constantAxis}-plane slice` },
          xaxis: { title: { text: `${grid.colAxis} (m)` } },
          yaxis: { title: { text: `${grid.rowAxis} (m)`, scaleanchor: "x" as const } },
          margin: { t: 40, r: 20, b: 40, l: 55 },
          height: 380,
          sliders: [
            {
              active: 0,
              pad: { t: 40 },
              currentvalue: { prefix: "t = ", suffix: " s" },
              steps: grid.frames.map((frame, i) => ({
                label: frame.timeS.toFixed(1),
                method: "animate" as const,
                args: [
                  [`f${i}`],
                  { mode: "immediate" as const, frame: { duration: 0, redraw: true }, transition: { duration: 0 } },
                ],
              })),
            },
          ],
          updatemenus: [
            {
              type: "buttons" as const,
              showactive: false,
              y: 1.12,
              x: 0,
              buttons: [
                {
                  label: "Play",
                  method: "animate" as const,
                  args: [
                    null,
                    { fromcurrent: true, frame: { duration: 80, redraw: true }, transition: { duration: 0 } },
                  ],
                },
                {
                  label: "Pause",
                  method: "animate" as const,
                  args: [[null], { mode: "immediate" as const, frame: { duration: 0, redraw: false } }],
                },
              ],
            },
          ],
        };

        const frames = grid.frames.map((frame, i) => ({
          name: `f${i}`,
          data: [{ z: frame.values }],
        }));

        Plotly.newPlot(host, [baseTrace], layout, { displaylogo: false, responsive: true }).then(() => {
          if (cancelled) return;
          // addFrames/animate exist on the real plotly.js runtime (used for
          // the play button and slider scrubbing below) but aren't in the
          // bundled type declarations for this package, which only cover
          // newPlot/react/purge.
          (Plotly as unknown as { addFrames: (root: HTMLElement, frames: unknown[]) => void }).addFrames(host, frames);
        });
      })
      .catch(() => setError("Chart library failed to load."));

    return () => {
      cancelled = true;
    };
  }, [grid]);

  if (loading) return <p className="text-sm text-slate-500">Loading slice data...</p>;
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!grid) return null;

  return (
    <div>
      <div ref={hostRef} className="w-full" />
      <p className="mt-1 text-xs text-slate-500">
        {grid.frameCount} of {grid.totalFramesInFile} simulated frames shown (downsampled for playback).
      </p>
    </div>
  );
}
