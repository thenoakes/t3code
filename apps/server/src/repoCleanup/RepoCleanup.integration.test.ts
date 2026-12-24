import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as GitManager from "../git/GitManager.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";
import * as PullRequestService from "../pullRequest/PullRequestService.ts";
import * as RepoCleanup from "./RepoCleanup.ts";

const layer = (workspaceRoot: string) =>
  RepoCleanup.layer.pipe(
    Layer.provide(
      Layer.succeed(
        KnownWorkspaces.KnownWorkspaces,
        KnownWorkspaces.KnownWorkspaces.of({
          contains: () => Effect.succeed(false),
          assertContains: (cwd) => Effect.fail(new KnownWorkspaces.UnknownWorkspaceError({ cwd })),
        }),
      ),
    ),
    Layer.provide(
      Layer.succeed(
        GitManager.GitManager,
        GitManager.GitManager.of({
          branchPullRequest: () => Effect.succeed(null),
        } as unknown as GitManager.GitManager["Service"]),
      ),
    ),
    Layer.provide(
      Layer.succeed(
        PullRequestService.PullRequestService,
        PullRequestService.PullRequestService.of({
          list: () =>
            Effect.succeed({
              viewers: {},
              providers: [],
              entries: [],
              errors: [],
              truncated: false,
              nextCursors: {},
            }),
        } as unknown as PullRequestService.PullRequestService["Service"]),
      ),
    ),
    Layer.provide(SqlitePersistence.layerMemory),
    Layer.provideMerge(GitVcsDriver.layer),
    Layer.provide(ServerConfig.layerTest(workspaceRoot, { prefix: "t3-repo-cleanup-base-" })),
    Layer.provideMerge(VcsProcess.layer),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );

const git = (cwd: string, ...args: string[]) =>
  Effect.gen(function* () {
    const driver = yield* GitVcsDriver.GitVcsDriver;
    const result = yield* driver.execute({
      operation: "RepoCleanup.test",
      cwd,
      args: ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args],
    });
    return result.stdout.trim();
  });

it.layer(NodeServices.layer)("RepoCleanup", (it) => {
  it.effect("tells merged, squash-merged and unpushed branches apart", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-repo-cleanup-" });

      yield* Effect.gen(function* () {
        const cleanup = yield* RepoCleanup.RepoCleanup;
        const commit = (name: string) =>
          Effect.gen(function* () {
            yield* fs.writeFileString(`${repo}/${name}`, name);
            yield* git(repo, "add", name);
            yield* git(repo, "commit", "-q", "-m", name);
          });

        yield* git(repo, "init", "-q", "-b", "main");
        yield* commit("base");
        yield* git(repo, "switch", "-q", "-c", "merged");
        yield* commit("merged-work");
        yield* git(repo, "switch", "-q", "main");
        yield* git(repo, "merge", "-q", "--ff-only", "merged");

        yield* git(repo, "switch", "-q", "-c", "squashed");
        yield* commit("squash-a");
        yield* commit("squash-b");
        yield* git(repo, "switch", "-q", "-c", "unpushed", "main");
        yield* commit("only-here");
        yield* git(repo, "switch", "-q", "main");
        yield* git(repo, "merge", "-q", "--squash", "squashed");
        yield* git(repo, "commit", "-q", "-m", "squash merge");

        const head = yield* git(repo, "rev-parse", "HEAD");
        yield* git(repo, "update-ref", "refs/remotes/origin/main", head);
        yield* git(repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
        yield* git(repo, "remote", "add", "origin", "https://example.invalid/repo.git");

        const result = yield* cleanup.scan({ cwd: repo, projectId: ProjectId.make("project") });
        assert.strictEqual(result.defaultBranch, "origin/main");
        const byName = new Map(result.branches.map((branch) => [branch.name, branch]));
        assert.isTrue(byName.get("main")?.isDefault);
        assert.isTrue(byName.get("merged")?.merged);
        assert.isTrue(byName.get("squashed")?.merged);
        assert.isFalse(byName.get("unpushed")?.merged);
        assert.strictEqual(byName.get("unpushed")?.unpushedCommits, 1);
        assert.strictEqual(byName.get("squashed")?.unpushedCommits, 2);

        const [main] = result.worktrees;
        assert.isTrue(main?.isMain);
        assert.strictEqual(main?.branch, "main");

        const size = yield* cleanup.measure({ cwd: repo, worktreePath: repo });
        assert.isAbove(size.bytes ?? 0, 0);
        const outside = yield* Effect.flip(
          cleanup.measure({ cwd: repo, worktreePath: `${repo}/..` }),
        );
        assert.strictEqual(outside._tag, "RepoCleanupError");
      }).pipe(Effect.provide(layer(repo)));
    }),
  );
});
