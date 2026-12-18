// Fork: the Git graph's row and lane geometry, shared by the graph cell and the list.
import { GIT_GRAPH_COLOR_COUNT } from "./gitGraph.logic";

export const ROW_HEIGHT = 24;
export const LANE_WIDTH = 12;
export const MID = ROW_HEIGHT / 2;
// Mid-tone hues that read on light and dark backgrounds.
const LANE_COLORS = [
  "#3b82f6",
  "#f97316",
  "#22c55e",
  "#a855f7",
  "#ec4899",
  "#14b8a6",
  "#eab308",
  "#ef4444",
] as const;

export const laneColor = (color: number): string =>
  LANE_COLORS[color % GIT_GRAPH_COLOR_COUNT] ?? LANE_COLORS[0];
export const laneX = (column: number) => column * LANE_WIDTH + LANE_WIDTH / 2;
