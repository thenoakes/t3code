import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";

import type { GraphRow } from "./gitGraph.logic";
import { LANE_WIDTH, laneColor, laneX, MID, ROW_HEIGHT } from "./gitGraphGeometry";

export function GraphCell(props: {
  readonly row: GraphRow;
  readonly width: number;
  readonly mergeState: "expanded" | "collapsed" | null;
  /** Draws the uncommitted-changes row: a hollow node and a dashed line down to HEAD. */
  readonly uncommitted?: boolean;
  readonly onToggleMerge: () => void;
}) {
  const { row, mergeState } = props;
  const gt = useGT();
  const color = laneColor(row.color);
  const nodeX = laneX(row.column);
  const resumed = row.resumed[0];
  const curve = (x1: number, y1: number, x2: number, y2: number) =>
    x1 === x2
      ? `M ${x1} ${y1} L ${x2} ${y2}`
      : `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`;
  return (
    <span className="relative shrink-0" style={{ width: props.width, height: ROW_HEIGHT }}>
      <svg
        aria-hidden="true"
        width={props.width}
        height={ROW_HEIGHT}
        className="overflow-visible"
        fill="none"
        strokeWidth={1.5}
        strokeLinecap="round"
      >
        {row.passing.map((line) => (
          <path
            key={`p${line.column}`}
            d={curve(laneX(line.column), 0, laneX(line.column), ROW_HEIGHT)}
            stroke={laneColor(line.color)}
          />
        ))}
        {row.incoming.map((line) => (
          <path
            key={`i${line.column}`}
            d={curve(laneX(line.column), 0, nodeX, MID)}
            stroke={laneColor(line.color)}
          />
        ))}
        {row.outgoing.map((line) => (
          <path
            key={`o${line.column}`}
            d={curve(nodeX, MID, laneX(line.column), ROW_HEIGHT)}
            stroke={laneColor(line.color)}
            strokeDasharray={props.uncommitted ? "2 2.5" : undefined}
          />
        ))}
        {row.parked.map((line) => {
          const x = line.fromNode ? nodeX + LANE_WIDTH / 2 : laneX(line.column);
          const y = line.fromNode ? ROW_HEIGHT - 4 : MID - 3;
          return (
            <g
              key={`k${line.fromNode ? "n" : ""}${line.column}:${line.color}`}
              stroke={laneColor(line.color)}
            >
              <path d={line.fromNode ? curve(nodeX, MID, x, y) : curve(x, 0, x, y)} />
              <path d={`M ${x - 2.5} ${y} L ${x + 2.5} ${y}`} />
            </g>
          );
        })}
        {resumed ? (
          // Lines that resume here all join the node, so one marker stands for them.
          <g stroke={laneColor(resumed.color)}>
            <path d={`M ${nodeX - 2.5} 3 L ${nodeX + 2.5} 3`} />
            <path d={curve(nodeX, 3, nodeX, MID)} />
          </g>
        ) : null}
        {mergeState === null ? (
          <circle
            cx={nodeX}
            cy={MID}
            r={3.5}
            fill={props.uncommitted ? "var(--background)" : color}
            stroke={color}
          />
        ) : null}
      </svg>
      {mergeState === null ? null : (
        // Out of the tab order: the list's arrow keys fold and unfold the selected merge.
        <button
          type="button"
          tabIndex={-1}
          aria-label={mergeState === "collapsed" ? gt`Expand merge` : gt`Collapse merge`}
          aria-expanded={mergeState === "expanded"}
          className="absolute flex size-3 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border bg-background hover:bg-accent"
          style={{ left: nodeX, top: MID, borderColor: color, borderWidth: 1.5, color }}
          onClick={(event) => {
            event.stopPropagation();
            props.onToggleMerge();
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {mergeState === "collapsed" ? (
            <ChevronRightIcon aria-hidden className="size-2.5" strokeWidth={3} />
          ) : (
            <ChevronDownIcon aria-hidden className="size-2.5" strokeWidth={3} />
          )}
        </button>
      )}
    </span>
  );
}
