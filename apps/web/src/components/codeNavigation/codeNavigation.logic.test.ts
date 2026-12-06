import { describe, expect, it } from "vite-plus/test";

import {
  codeLocationMenuItems,
  isCodeNavigationClick,
  mayNameSymbol,
} from "./codeNavigation.logic";

const click = (keys: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>>) => ({
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...keys,
});

describe("isCodeNavigationClick", () => {
  it("uses Cmd on macOS and Ctrl elsewhere", () => {
    expect(isCodeNavigationClick(click({ metaKey: true }), "MacIntel")).toBe(true);
    expect(isCodeNavigationClick(click({ ctrlKey: true }), "MacIntel")).toBe(false);
    expect(isCodeNavigationClick(click({ ctrlKey: true }), "Win32")).toBe(true);
    expect(isCodeNavigationClick(click({ metaKey: true }), "Linux x86_64")).toBe(false);
  });

  it("leaves other modified clicks alone", () => {
    expect(isCodeNavigationClick(click({ metaKey: true, shiftKey: true }), "MacIntel")).toBe(false);
    expect(isCodeNavigationClick(click({}), "MacIntel")).toBe(false);
  });
});

describe("codeLocationMenuItems", () => {
  const range = (line: number) => ({
    start: { line, character: 0 },
    end: { line, character: 1 },
  });

  it("shows each location's code, then its file and line", () => {
    expect(
      codeLocationMenuItems([
        { path: "/repo/src/a.ts", relativePath: "src/a.ts", range: range(4), preview: "const a" },
        { path: "/lib/dep.d.ts", range: range(0), preview: "" },
      ]),
    ).toEqual([
      { id: "0", label: "const a", detail: "a.ts:5" },
      { id: "1", label: "/lib/dep.d.ts", detail: "dep.d.ts:1" },
    ]);
  });

  it("only asks the server about tokens that can name a symbol", () => {
    expect(["useRef", "_private", "$el", "café", "x1"].every(mayNameSymbol)).toBe(true);
    expect(['"./useRef"', "42", "=>", "{", "", "1x"].some(mayNameSymbol)).toBe(false);
  });
});
