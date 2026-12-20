import { describe, expect, it } from "vite-plus/test";

import {
  applyFolderEnvironmentDelta,
  buildFolderEnvironmentCommand,
  folderEnvironmentDelta,
  parseFolderEnvironment,
  volatileNames,
} from "./folderEnvironmentCapture.ts";

const printed = (entries: ReadonlyArray<string>) =>
  `profile noise\n__NEXUS_FOLDER_ENV_START__${entries.join("\0")}\0__NEXUS_FOLDER_ENV_END__`;

describe("folder environment capture", () => {
  it("supports POSIX shells and fish, not others", () => {
    expect(buildFolderEnvironmentCommand("/bin/zsh")).toContain("trap - DEBUG");
    expect(buildFolderEnvironmentCommand("/opt/homebrew/bin/fish")).not.toContain("trap");
    expect(buildFolderEnvironmentCommand("/usr/bin/nu")).toBeUndefined();
  });

  it("reads values between the markers, keeping newlines and = inside values", () => {
    expect(parseFolderEnvironment(printed(["A=1", "B=x=y\nz", "not a pair", "1BAD=no"]))).toEqual({
      A: "1",
      B: "x=y\nz",
    });
    expect(parseFolderEnvironment("no markers")).toBeUndefined();
  });

  it("finds what a folder changes, ignoring per-process and per-session values", () => {
    const home = { PATH: "/m/node/22/bin:/usr/bin", SESSION: "a", PWD: "/home", SAME: "1" };
    const folder = {
      PATH: "/m/node/26/bin:/usr/bin",
      SESSION: "b",
      PWD: "/repo",
      SAME: "1",
      MISE_DIFF: "d",
    };
    const volatile = volatileNames(home, { ...home, SESSION: "c" });
    expect(folderEnvironmentDelta({ home, folder, volatile })).toEqual({
      pathAdded: ["/m/node/26/bin"],
      pathRemoved: ["/m/node/22/bin"],
      variables: { MISE_DIFF: "d" },
    });
  });

  it("applies PATH changes to the PATH a process would otherwise get", () => {
    const delta = { pathAdded: ["/m/node/26/bin"], pathRemoved: ["/m/node/22/bin"], variables: {} };
    expect(applyFolderEnvironmentDelta(delta, "/m/node/22/bin:/opt/bin:/usr/bin")).toEqual({
      PATH: "/m/node/26/bin:/opt/bin:/usr/bin",
    });
    expect(
      applyFolderEnvironmentDelta({ pathAdded: [], pathRemoved: [], variables: { A: "1" } }, "/x"),
    ).toEqual({ A: "1" });
  });
});
