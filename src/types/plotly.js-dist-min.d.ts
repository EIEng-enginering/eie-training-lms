declare module "plotly.js-dist-min" {
  export type PlotlyHTMLElement = HTMLElement;

  export type PlotlyData = Record<string, unknown>;
  export type PlotlyLayout = Record<string, unknown>;
  export type PlotlyConfig = Record<string, unknown>;

  export function newPlot(
    root: string | HTMLElement,
    data: PlotlyData[],
    layout?: PlotlyLayout,
    config?: PlotlyConfig,
  ): Promise<PlotlyHTMLElement>;

  export function react(
    root: string | HTMLElement,
    data: PlotlyData[],
    layout?: PlotlyLayout,
    config?: PlotlyConfig,
  ): Promise<PlotlyHTMLElement>;

  export function purge(root: string | HTMLElement): void;

  const Plotly: {
    newPlot: typeof newPlot;
    react: typeof react;
    purge: typeof purge;
  };

  export default Plotly;
}
