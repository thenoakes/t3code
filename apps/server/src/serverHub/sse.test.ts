// Fork: the Server hub feature.
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { parseSseLines } from "./sse.ts";

const parse = (lines: ReadonlyArray<string>) =>
  Stream.runCollect(parseSseLines(Stream.fromIterable(lines)));

it.effect("emits an event at each blank line", () =>
  Effect.gen(function* () {
    expect(
      yield* parse(["event: status", 'data: {"a":1}', "", "data: two", "data: lines", ""]),
    ).toEqual([
      { event: "status", data: '{"a":1}' },
      { event: "message", data: "two\nlines" },
    ]);
  }),
);

it.effect("skips comments, unknown fields and empty events, and holds a partial event", () =>
  Effect.gen(function* () {
    expect(
      yield* parse([": keep-alive", "", "id: 7", "retry: 1", "", "event: status", "data: x"]),
    ).toEqual([]);
  }),
);
