// Fork: the Server hub feature.
import * as Stream from "effect/Stream";

export interface SseEvent {
  readonly event: string;
  readonly data: string;
}

interface Pending {
  readonly event: string;
  readonly data: ReadonlyArray<string>;
}

const EMPTY: Pending = { event: "message", data: [] };

/** Server-sent events from a stream of lines: a blank line ends an event, `:` lines are comments. */
export const parseSseLines = <E, R>(lines: Stream.Stream<string, E, R>) =>
  lines.pipe(
    Stream.mapAccum(
      () => EMPTY,
      (pending, line): readonly [Pending, ReadonlyArray<SseEvent>] => {
        if (line === "") {
          return pending.data.length === 0
            ? [EMPTY, []]
            : [EMPTY, [{ event: pending.event, data: pending.data.join("\n") }]];
        }
        if (line.startsWith(":")) return [pending, []];
        const colon = line.indexOf(":");
        const field = colon === -1 ? line : line.slice(0, colon);
        const raw = colon === -1 ? "" : line.slice(colon + 1);
        const value = raw.startsWith(" ") ? raw.slice(1) : raw;
        if (field === "event") return [{ ...pending, event: value }, []];
        if (field === "data") return [{ ...pending, data: [...pending.data, value] }, []];
        return [pending, []];
      },
    ),
  );
