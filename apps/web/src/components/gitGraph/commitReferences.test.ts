import { describe, expect, it } from "vite-plus/test";

import { linkCommitReferences, type CommitReferenceContext } from "./commitReferences";

const context: CommitReferenceContext = {
  githubUrl: "https://github.com/acme/app",
  linearTeams: new Map([["ENG", "https://linear.app/acme/issue/"]]),
};

const links = (text: string, against = context) =>
  linkCommitReferences(text, against).map((part) => (part.url ? [part.text, part.url] : part.text));

describe("linkCommitReferences", () => {
  it("links pull requests and bound Linear teams, leaving lookalikes as text", () => {
    expect(links("fix(web): ENG-12 crash (#345), see other/lib#6 not a#7 or UTF-8")).toEqual([
      "fix(web): ",
      ["ENG-12", "https://linear.app/acme/issue/ENG-12"],
      " crash (",
      ["#345", "https://github.com/acme/app/pull/345"],
      "), see ",
      ["other/lib#6", "https://github.com/other/lib/pull/6"],
      " not a#7 or UTF-8",
    ]);
  });

  it("finds a Linear key at the start of a branch name, in any case", () => {
    expect(links("Merge branch 'me/eng-9-title'")).toEqual([
      "Merge branch 'me/",
      ["eng-9", "https://linear.app/acme/issue/ENG-9"],
      "-title'",
    ]);
  });

  it("leaves pull request numbers alone off GitHub", () => {
    expect(links("Merge #12", { ...context, githubUrl: null })).toEqual(["Merge #12"]);
  });
});
