import { describe, expect, it } from "vite-plus/test";

import { shownBrowserTabLabels } from "./browserTabLabel";

describe("shownBrowserTabLabels", () => {
  const sessions = {
    a: { tabId: "a", automationOwner: "agent", label: "develop (bug)" },
    b: { tabId: "b", automationOwner: "agent", label: "branch (fixed)" },
    c: { tabId: "c" },
  };

  it("shows auto beside an agent's label, in a colour no other labelled tab uses", () => {
    const first = shownBrowserTabLabels(null, sessions.a, sessions);
    const second = shownBrowserTabLabels(null, sessions.b, sessions);
    expect(first.map((label) => label.text)).toEqual(["auto", "develop (bug)"]);
    expect(second.map((label) => label.text)).toEqual(["auto", "branch (fixed)"]);
    expect(first[1]?.color).not.toBe(second[1]?.color);
  });

  it("lets the user's own label replace both", () => {
    const own = { text: "mine", color: "red" as const };
    expect(shownBrowserTabLabels(own, sessions.a, sessions)).toEqual([own]);
  });

  it("shows nothing on an unlabelled tab the user opened", () => {
    expect(shownBrowserTabLabels(null, sessions.c, sessions)).toEqual([]);
  });
});
