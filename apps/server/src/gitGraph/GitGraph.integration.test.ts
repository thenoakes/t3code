import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";
import * as GitGraph from "./GitGraph.ts";

const layer = (workspaceRoot: string) =>
  GitGraph.layer.pipe(
    Layer.provide(
      Layer.mock(KnownWorkspaces.KnownWorkspaces)({ contains: () => Effect.succeed(false) }),
    ),
    Layer.provideMerge(GitVcsDriver.layer),
    Layer.provide(ServerConfig.layerTest(workspaceRoot, { prefix: "t3-git-graph-base-" })),
    Layer.provideMerge(VcsProcess.layer),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );

const git = (cwd: string, ...args: string[]) =>
  Effect.gen(function* () {
    const driver = yield* GitVcsDriver.GitVcsDriver;
    const result = yield* driver.execute({
      operation: "GitGraph.test",
      cwd,
      args: ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args],
    });
    return result.stdout.trim();
  });

it.layer(NodeServices.layer)("GitGraph", (it) => {
  it.effect("pages history, labels refs and reads a commit", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const outside = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-outside-" });

      yield* Effect.gen(function* () {
        const graph = yield* GitGraph.GitGraph;
        yield* git(repo, "init", "-q", "-b", "main");
        assert.deepStrictEqual(
          yield* graph.log({ cwd: repo, scope: "current", skip: 0, limit: 10 }),
          { commits: [], hasMore: false },
        );

        yield* git(repo, "commit", "-q", "--allow-empty", "-m", "first");
        yield* git(repo, "tag", "v1");
        yield* git(repo, "switch", "-q", "-c", "feature");
        yield* git(repo, "commit", "-q", "--allow-empty", "-m", "on feature");
        yield* git(repo, "switch", "-q", "main");
        yield* git(repo, "commit", "-q", "--allow-empty", "-m", "second\n\nbody");
        const head = yield* git(repo, "rev-parse", "HEAD");
        yield* git(repo, "update-ref", "refs/remotes/origin/main", head);
        yield* git(repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
        yield* git(repo, "update-ref", "refs/t3/checkpoints/x", head);

        const current = yield* graph.log({ cwd: repo, scope: "current", skip: 0, limit: 1 });
        assert.strictEqual(current.hasMore, true);
        assert.deepStrictEqual(current.commits[0]?.refs, [
          { kind: "head", name: "main" },
          { kind: "remote", name: "origin/main" },
        ]);
        assert.strictEqual(current.commits[0]?.subject, "second");

        const next = yield* graph.log({ cwd: repo, scope: "current", skip: 1, limit: 5 });
        assert.deepStrictEqual(
          next.commits.map((commit) => [commit.subject, commit.refs]),
          [["first", [{ kind: "tag", name: "v1" }]]],
        );
        assert.strictEqual(next.hasMore, false);

        const all = yield* graph.log({ cwd: repo, scope: "all", skip: 0, limit: 10 });
        assert.deepStrictEqual(all.commits.map((commit) => commit.subject).toSorted(), [
          "first",
          "on feature",
          "second",
        ]);

        const worktree = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-worktree-" });
        yield* git(repo, "worktree", "add", "-q", worktree, "feature");
        const worktreeRoot = yield* git(worktree, "rev-parse", "--show-toplevel");
        const withWorktree = yield* graph.log({ cwd: repo, scope: "all", skip: 0, limit: 10 });
        assert.deepStrictEqual(
          withWorktree.commits.find((commit) => commit.subject === "on feature")?.refs,
          [{ kind: "branch", name: "feature", worktreePath: worktreeRoot }],
        );
        yield* git(repo, "worktree", "remove", worktree);

        const details = yield* graph.commitDetails({ cwd: repo, hash: head });
        assert.strictEqual(details.message, "second\n\nbody");
        assert.strictEqual(details.author, "Ada");
        assert.strictEqual(details.parents.length, 1);

        const error = yield* graph
          .log({ cwd: outside, scope: "current", skip: 0, limit: 1 })
          .pipe(Effect.flip);
        assert.strictEqual(error._tag, "GitGraphError");
      }).pipe(Effect.provide(layer(repo)));
    }),
  );
});
