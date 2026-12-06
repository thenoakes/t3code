// Fork: the Server hub tab's identity dialog.
import { describe, expect, it } from "vite-plus/test";

import { isIdentityDone } from "./ServerHubIdentityDialog";

const hub = "http://localhost:7244";
const type = "server-hub:identity";

describe("isIdentityDone", () => {
  it("accepts the done message from the hub's origin", () => {
    expect(isIdentityDone({ origin: hub, data: { type, done: true } }, hub, type)).toBe(true);
  });

  it("ignores another origin, another type, or a message that is not done", () => {
    expect(
      isIdentityDone({ origin: "http://evil.test", data: { type, done: true } }, hub, type),
    ).toBe(false);
    expect(isIdentityDone({ origin: hub, data: { type: "other", done: true } }, hub, type)).toBe(
      false,
    );
    expect(isIdentityDone({ origin: hub, data: { type, done: false } }, hub, type)).toBe(false);
    expect(isIdentityDone({ origin: hub, data: "text" }, hub, type)).toBe(false);
  });
});
