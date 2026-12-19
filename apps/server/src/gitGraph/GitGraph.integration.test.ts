import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";
import * as GitGraph from "./GitGraph.ts";

const layer = (workspaceRoot: string) =>
  GitGraph.layer.pipe(
    // The server's own folder is the only workspace, so every other folder is refused.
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
      Layer.effect(
        GitGraph.GitGraphWriter,
        Effect.map(GitVcsDriver.GitVcsDriver, (driver) =>
          GitGraph.GitGraphWriter.of({
            generateChangesMessage: (input) =>
              Effect.succeed({ subject: `Save ${input.scope} changes`, body: "" }),
            invalidateStatus: () => Effect.void,
            // Beside the repository, named for the branch.
            createWorktree: (input) => {
              const path = `${input.cwd}-${input.newRefName}`;
              return driver
                .execute({
                  operation: "GitGraph.test",
                  cwd: input.cwd,
                  args: ["worktree", "add", "-q", "-b", input.newRefName!, path, input.refName],
                })
                .pipe(Effect.as({ worktree: { path, refName: input.newRefName! } }));
            },
          }),
        ),
      ),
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

  it.effect("searches messages, fetches and pushes with a lease", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const remote = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-remote-" });

      yield* Effect.gen(function* () {
        const graph = yield* GitGraph.GitGraph;
        yield* git(remote, "init", "-q", "--bare");
        yield* git(repo, "init", "-q", "-b", "main");
        yield* git(repo, "remote", "add", "origin", remote);
        yield* git(repo, "commit", "-q", "--allow-empty", "-m", "first", "-m", "Fixes PROJ-12");
        yield* git(repo, "commit", "-q", "--allow-empty", "-m", "second (#34)");

        const found = yield* graph.search({ cwd: repo, scope: "current", query: "proj-12" });
        assert.deepStrictEqual(found.hashes, [yield* git(repo, "rev-parse", "HEAD~1")]);

        const fresh = yield* graph.pushPreview({ cwd: repo, branch: "main" });
        assert.deepInclude(fresh, { remote: "origin", remoteBranch: "main", remoteExists: false });
        yield* graph.push({
          cwd: repo,
          branch: "main",
          remote: "origin",
          remoteBranch: "main",
          forceWithLease: false,
        });
        assert.deepInclude(yield* graph.pushPreview({ cwd: repo, branch: "main" }), {
          isUpstream: true,
          remoteExists: true,
          ahead: 0,
          behind: 0,
        });

        yield* git(repo, "commit", "-q", "--amend", "--allow-empty", "-m", "rewritten");
        yield* graph.fetch({ cwd: repo });
        assert.deepInclude(yield* graph.pushPreview({ cwd: repo, branch: "main" }), {
          ahead: 1,
          behind: 1,
        });
        const push = { cwd: repo, branch: "main", remote: "origin", remoteBranch: "main" };
        const rejected = yield* graph.push({ ...push, forceWithLease: false }).pipe(Effect.flip);
        assert.include(rejected.detail, "rejected");
        yield* graph.push({ ...push, forceWithLease: true });
        assert.strictEqual(
          yield* git(repo, "ls-remote", "origin", "refs/heads/main"),
          `${yield* git(repo, "rev-parse", "main")}\trefs/heads/main`,
        );
      }).pipe(Effect.provide(layer(repo)));
    }),
  );

  it.effect("counts staged and unstaged changes, then commits and stashes them", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });

      yield* Effect.gen(function* () {
        const graph = yield* GitGraph.GitGraph;
        yield* git(repo, "init", "-q", "-b", "main");
        yield* git(repo, "config", "user.name", "Ada");
        yield* git(repo, "config", "user.email", "ada@example.com");
        yield* fs.writeFileString(`${repo}/tracked.txt`, "one\n");
        yield* git(repo, "add", "tracked.txt");
        yield* git(repo, "commit", "-q", "-m", "first");

        yield* fs.writeFileString(`${repo}/tracked.txt`, "two\n");
        yield* fs.writeFileString(`${repo}/staged.txt`, "new\n");
        yield* git(repo, "add", "staged.txt");
        yield* fs.writeFileString(`${repo}/untracked.txt`, "loose\n");
        assert.deepStrictEqual(yield* graph.workingChanges({ cwd: repo }), {
          staged: 1,
          unstaged: 1,
          untracked: 1,
        });

        const committed = yield* graph.commitChanges({ cwd: repo, scope: "staged" });
        assert.strictEqual(committed.subject, "Save staged changes");
        assert.strictEqual(yield* git(repo, "log", "-1", "--format=%s"), "Save staged changes");
        assert.strictEqual(
          yield* git(repo, "show", "--format=", "--name-only", "HEAD"),
          "staged.txt",
        );
        assert.deepStrictEqual(yield* graph.workingChanges({ cwd: repo }), {
          staged: 0,
          unstaged: 1,
          untracked: 1,
        });

        yield* graph.stashChanges({ cwd: repo });
        assert.deepStrictEqual(yield* graph.workingChanges({ cwd: repo }), {
          staged: 0,
          unstaged: 0,
          untracked: 0,
        });
        assert.include(yield* git(repo, "stash", "list"), "Save all changes");
      }).pipe(Effect.provide(layer(repo)));
    }),
  );

  it.effect("creates branches and tags at a commit, leaving the checkout alone", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-refs-" });

      yield* Effect.gen(function* () {
        const graph = yield* GitGraph.GitGraph;
        yield* git(repo, "init", "-q", "-b", "main");
        yield* git(repo, "commit", "-q", "--allow-empty", "-m", "first");
        const first = yield* git(repo, "rev-parse", "HEAD");
        yield* git(repo, "commit", "-q", "--allow-empty", "-m", "second");

        yield* graph.createRef({ cwd: repo, kind: "branch", name: " fix/old ", target: first });
        yield* graph.createRef({ cwd: repo, kind: "tag", name: "v0", target: first });
        assert.strictEqual(
          yield* git(repo, "rev-parse", "fix/old", "v0^{commit}"),
          `${first}\n${first}`,
        );
        assert.strictEqual(yield* git(repo, "branch", "--show-current"), "main");

        const failure = (input: Parameters<typeof graph.createRef>[0]) =>
          graph.createRef(input).pipe(
            Effect.flip,
            Effect.map((error) => error.detail),
          );
        assert.include(
          yield* failure({ cwd: repo, kind: "branch", name: "bad..name", target: first }),
          "not a valid branch name",
        );
        assert.include(
          yield* failure({ cwd: repo, kind: "tag", name: "-f", target: first }),
          "not a valid tag name",
        );
        assert.include(
          yield* failure({ cwd: repo, kind: "branch", name: "fix/old", target: first }),
          "already exists",
        );
      }).pipe(Effect.provide(layer(repo)));
    }),
  );

  it.effect("renames and deletes refs, keeping the only ref to a commit unless forced", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-delete-" });

      yield* Effect.gen(function* () {
        const graph = yield* GitGraph.GitGraph;
        yield* git(repo, "init", "-q", "-b", "main");
        yield* git(repo, "commit", "-q", "--allow-empty", "-m", "first");
        const first = yield* git(repo, "rev-parse", "HEAD");
        yield* git(repo, "switch", "-q", "-c", "side");
        yield* git(repo, "commit", "-q", "--allow-empty", "-m", "only on side");
        const side = yield* git(repo, "rev-parse", "HEAD");
        yield* git(repo, "switch", "-q", "main");
        yield* git(repo, "tag", "-a", "-m", "release", "v1", first);
        const v1 = yield* git(repo, "rev-parse", "refs/tags/v1");

        yield* graph.renameBranch({ cwd: repo, from: "side", to: "feature" });
        assert.strictEqual(yield* git(repo, "rev-parse", "feature"), side);

        const kept = yield* graph.deleteRef({
          cwd: repo,
          kind: "branch",
          name: "feature",
          force: false,
        });
        assert.deepStrictEqual(kept, { deleted: false, target: side, unreferenced: 1 });
        assert.deepStrictEqual(
          yield* graph.deleteRef({ cwd: repo, kind: "branch", name: "feature", force: true }),
          { deleted: true, target: side, unreferenced: 1 },
        );
        // Undo makes the ref again from the target it reported.
        yield* graph.createRef({ cwd: repo, kind: "branch", name: "feature", target: side });
        assert.strictEqual(yield* git(repo, "rev-parse", "feature"), side);

        assert.deepStrictEqual(
          yield* graph.deleteRef({ cwd: repo, kind: "tag", name: "v1", force: false }),
          { deleted: true, target: v1, unreferenced: 0 },
        );
        yield* graph.createRef({ cwd: repo, kind: "tag", name: "v1", target: v1 });
        assert.strictEqual(yield* git(repo, "cat-file", "-t", "v1"), "tag");

        const current = yield* graph
          .deleteRef({ cwd: repo, kind: "branch", name: "main", force: true })
          .pipe(Effect.flip);
        assert.include(current.detail, "main");
      }).pipe(Effect.provide(layer(repo)));
    }),
  );

  it.effect("previews and resets the checkout, refusing a HEAD that moved", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-reset-" });
      const file = `${repo}/a.txt`;

      yield* Effect.gen(function* () {
        const graph = yield* GitGraph.GitGraph;
        yield* git(repo, "init", "-q", "-b", "main");
        const commit = (content: string) =>
          Effect.gen(function* () {
            yield* fs.writeFileString(file, content);
            yield* git(repo, "add", "a.txt");
            yield* git(repo, "commit", "-q", "-m", content);
            return yield* git(repo, "rev-parse", "HEAD");
          });
        const first = yield* commit("1");
        const second = yield* commit("2");
        const third = yield* commit("3");
        yield* git(repo, "remote", "add", "origin", `${repo}/missing`);
        yield* git(repo, "update-ref", "refs/remotes/origin/main", second);
        yield* git(repo, "branch", "-q", "-u", "origin/main");
        yield* fs.writeFileString(file, "edited");

        assert.deepStrictEqual(yield* graph.resetPreview({ cwd: repo, target: first }), {
          head: third,
          branch: "main",
          leftBehind: 2,
          unreferenced: 1,
          pushed: 1,
          changedFiles: 1,
        });

        const moved = yield* graph
          .reset({ cwd: repo, target: first, mode: "hard", expectedHead: second })
          .pipe(Effect.flip);
        assert.include(moved.detail, "moved");
        assert.strictEqual(yield* git(repo, "rev-parse", "HEAD"), third);

        yield* graph.reset({ cwd: repo, target: first, mode: "mixed", expectedHead: third });
        assert.strictEqual(yield* git(repo, "rev-parse", "HEAD"), first);
        assert.strictEqual(yield* fs.readFileString(file), "edited");

        yield* graph.reset({ cwd: repo, target: third, mode: "mixed", expectedHead: first });
        yield* graph.reset({ cwd: repo, target: first, mode: "hard", expectedHead: third });
        assert.strictEqual(yield* git(repo, "branch", "--show-current"), "main");
        assert.strictEqual(yield* fs.readFileString(file), "1");
      }).pipe(Effect.provide(layer(repo)));
    }),
  );
});

it.effect("lists, applies, pops, moves, drops and restores stashes", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-stash-" });
    yield* Effect.addFinalizer(() =>
      fs.remove(`${repo}-stash-moved`, { recursive: true }).pipe(Effect.ignore),
    );

    yield* Effect.gen(function* () {
      const graph = yield* GitGraph.GitGraph;
      yield* git(repo, "init", "-q", "-b", "main");
      yield* fs.writeFileString(`${repo}/tracked.txt`, "one\n");
      yield* fs.writeFileString(`${repo}/other.txt`, "one\n");
      yield* git(repo, "add", ".");
      yield* git(repo, "commit", "-q", "-m", "first");
      const base = yield* git(repo, "rev-parse", "HEAD");

      // Staged, unstaged and untracked parts, under a message.
      yield* fs.writeFileString(`${repo}/tracked.txt`, "staged\n");
      yield* git(repo, "add", "tracked.txt");
      yield* fs.writeFileString(`${repo}/tracked.txt`, "unstaged\n");
      yield* fs.writeFileString(`${repo}/new.txt`, "new\n");
      yield* git(repo, "stash", "push", "-q", "-u", "-m", "my work");
      yield* fs.writeFileString(`${repo}/other.txt`, "two\n");
      yield* git(repo, "stash", "push", "-q");

      const { stashes } = yield* graph.stashes({ cwd: repo });
      assert.deepStrictEqual(
        stashes.map(({ base: stashBase, branch, message, untrackedHash }) => ({
          stashBase,
          branch,
          message,
          untracked: untrackedHash !== null,
        })),
        [
          {
            stashBase: base,
            branch: "main",
            message: `WIP on ${base.slice(0, 7)} first`,
            untracked: false,
          },
          { stashBase: base, branch: "main", message: "my work", untracked: true },
        ],
      );
      const [wip, mine] = stashes;

      // A change to one of its files is a clash, and nothing is applied.
      yield* fs.writeFileString(`${repo}/new.txt`, "mine\n");
      assert.deepStrictEqual(yield* graph.applyStash({ cwd: repo, hash: mine!.hash, drop: true }), {
        outcome: "clash",
        clashes: ["new.txt"],
      });
      yield* fs.remove(`${repo}/new.txt`);

      // Moving one to a worktree applies it there and keeps it.
      const moved = yield* graph.stashToWorktree({ cwd: repo, hash: mine!.hash });
      assert.strictEqual(moved.branch, `stash-${mine!.hash.slice(0, 7)}`);
      assert.strictEqual(
        yield* git(moved.worktreePath, "diff", "--cached", "--name-only"),
        "tracked.txt",
      );
      assert.strictEqual(
        yield* fs.readFileString(`${moved.worktreePath}/tracked.txt`),
        "unstaged\n",
      );
      assert.strictEqual(yield* fs.readFileString(`${moved.worktreePath}/new.txt`), "new\n");
      assert.strictEqual((yield* graph.stashes({ cwd: repo })).stashes.length, 2);
      yield* git(repo, "worktree", "remove", "--force", moved.worktreePath);

      // Popping restores the staged part as staged and drops the stash, the newer one included.
      assert.deepStrictEqual(yield* graph.applyStash({ cwd: repo, hash: mine!.hash, drop: true }), {
        outcome: "applied",
        clashes: [],
      });
      assert.strictEqual(yield* git(repo, "diff", "--cached", "--name-only"), "tracked.txt");
      assert.deepStrictEqual(
        (yield* graph.stashes({ cwd: repo })).stashes.map((stash) => stash.hash),
        [wip!.hash],
      );

      // Dropped, then restored under its message.
      const dropped = yield* graph.dropStash({ cwd: repo, hash: wip!.hash });
      assert.strictEqual((yield* graph.stashes({ cwd: repo })).stashes.length, 0);
      yield* graph.restoreStash({ cwd: repo, hash: wip!.hash, message: dropped.message });
      assert.deepStrictEqual((yield* graph.stashes({ cwd: repo })).stashes, [wip!]);

      const gone = yield* graph.dropStash({ cwd: repo, hash: mine!.hash }).pipe(Effect.flip);
      assert.include(gone.detail, "no longer there");
    }).pipe(Effect.provide(layer(repo)));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live("sends a new refs stamp when any checkout moves a ref, packed ones included", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-watch-" });
    const other = `${repo}-other`;
    yield* Effect.addFinalizer(() => fs.remove(other, { recursive: true }).pipe(Effect.ignore));

    yield* Effect.gen(function* () {
      const graph = yield* GitGraph.GitGraph;
      yield* git(repo, "init", "-q", "-b", "main");
      yield* git(repo, "commit", "-q", "--allow-empty", "-m", "first");
      yield* git(repo, "tag", "v1");
      yield* git(repo, "worktree", "add", "-q", "-b", "side", other);

      const stamps = yield* Queue.unbounded<string>();
      yield* graph.watchRefs({ cwd: repo }).pipe(
        Stream.runForEach((stamp) => Queue.offer(stamps, stamp)),
        Effect.forkScoped,
      );
      const nextStamp = Queue.take(stamps).pipe(Effect.timeout("5 seconds"));
      // Sent once the watches are installed.
      const first = yield* nextStamp;

      yield* git(other, "commit", "-q", "--allow-empty", "-m", "on side");
      const afterCommit = yield* nextStamp;
      assert.notStrictEqual(afterCommit, first);

      // Packing moves nothing; deleting the tag, now packed, still sends a stamp.
      yield* git(repo, "pack-refs", "--all");
      yield* git(repo, "tag", "-d", "v1");
      const afterDelete = yield* nextStamp;
      assert.notStrictEqual(afterDelete, afterCommit);

      // Dropping a stash below the newest moves no ref, only the stash reflog.
      yield* fs.writeFileString(`${repo}/a.txt`, "a");
      yield* git(repo, "stash", "push", "-q", "-u");
      const afterStash = yield* nextStamp;
      assert.notStrictEqual(afterStash, afterDelete);
      yield* fs.writeFileString(`${repo}/b.txt`, "b");
      yield* git(repo, "stash", "push", "-q", "-u");
      const afterSecond = yield* nextStamp;
      yield* git(repo, "stash", "drop", "-q", "stash@{1}");
      assert.notStrictEqual(yield* nextStamp, afterSecond);
    }).pipe(Effect.provide(layer(repo)));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live("sends a new refs stamp when a ref moves in a reftable repository", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-git-graph-reftable-" });
    const other = `${repo}-other`;
    yield* Effect.addFinalizer(() => fs.remove(other, { recursive: true }).pipe(Effect.ignore));

    yield* Effect.gen(function* () {
      const graph = yield* GitGraph.GitGraph;
      yield* git(repo, "init", "-q", "-b", "main", "--ref-format=reftable");
      yield* git(repo, "commit", "-q", "--allow-empty", "-m", "first");
      yield* git(repo, "worktree", "add", "-q", "-b", "side", other);

      const stamps = yield* Queue.unbounded<string>();
      yield* graph.watchRefs({ cwd: repo }).pipe(
        Stream.runForEach((stamp) => Queue.offer(stamps, stamp)),
        Effect.forkScoped,
      );
      const nextStamp = Queue.take(stamps).pipe(Effect.timeout("5 seconds"));
      const first = yield* nextStamp;

      yield* git(other, "commit", "-q", "--allow-empty", "-m", "on side");
      const afterCommit = yield* nextStamp;
      assert.notStrictEqual(afterCommit, first);

      yield* git(repo, "tag", "v1");
      assert.notStrictEqual(yield* nextStamp, afterCommit);
    }).pipe(Effect.provide(layer(repo)));
  }).pipe(Effect.provide(NodeServices.layer)),
);
