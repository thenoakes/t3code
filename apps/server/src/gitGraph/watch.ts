// Fork: tells the Git graph when the refs it draws move, from any checkout of the repository.
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Hash from "effect/Hash";
import * as Stream from "effect/Stream";

import type { GitGraph } from "./GitGraph.ts";
import { LARGE_OUTPUT_BYTES, type Runner, stdoutLines } from "./runner.ts";

// The graph draws these; Nexus's own refs/t3 checkpoints move on every agent turn and are left out.
const REF_NAMESPACES = ["refs/heads", "refs/remotes", "refs/tags"];
// refs/stash names only the newest stash; dropping an older one rewrites only its reflog.
const STASH_DIRS = ["refs", "logs/refs"];
// A commit, fetch or rebase writes a burst of files; the stamp is read once it settles.
const SETTLE = Duration.millis(250);

export const makeWatch = ({
  fileSystem,
  path,
  fail,
  assertKnownWorkspace,
  run,
}: Runner): Pick<GitGraph["Service"], "watchRefs"> => {
  const stamp = (cwd: string) =>
    Effect.all(
      [
        run("watchRefs", cwd, ["rev-parse", "--verify", "--quiet", "HEAD"], 4096),
        run(
          "watchRefs",
          cwd,
          ["for-each-ref", "--format=%(objectname) %(refname)", ...REF_NAMESPACES],
          LARGE_OUTPUT_BYTES,
        ),
        run("watchRefs", cwd, ["stash", "list", "--format=%H"], LARGE_OUTPUT_BYTES),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      // Compared only with the previous stamp, so a 32-bit hash is enough.
      Effect.map(([head, refs, stashes]) =>
        Hash.string(head.stdout + refs.stdout + stashes.stdout).toString(36),
      ),
    );

  // A ref namespace may not exist yet, as refs/remotes before the first fetch; it then stays
  // unwatched. `onSettled` runs once the watch is installed or has given up.
  const watchDirectory = (directory: string, recursive: boolean, onSettled: () => void) =>
    fileSystem.watch(directory, { recursive, onReady: onSettled }).pipe(
      Stream.catchReason("PlatformError", "NotFound", () => Stream.empty),
      Stream.ensuring(Effect.sync(onSettled)),
    );

  const watchRefs: GitGraph["Service"]["watchRefs"] = (input) =>
    Stream.unwrap(
      Effect.gen(function* () {
        yield* assertKnownWorkspace("watchRefs", input.cwd);
        const dirs = yield* run(
          "watchRefs",
          input.cwd,
          ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"],
          4096,
        );
        const [gitDir, commonDir] = stdoutLines(dirs.stdout);
        if (dirs.exitCode !== 0 || !gitDir || !commonDir) {
          return yield* fail("watchRefs", input.cwd, dirs.stderr.trim() || "Not a Git repository.");
        }
        const gitDirs = [...new Set([gitDir, commonDir])];
        const settled = new Set<string>();
        const allSettled = yield* Deferred.make<void>();
        const settle = (key: string) => () => {
          settled.add(key);
          if (settled.size === 2 * gitDirs.length + REF_NAMESPACES.length + STASH_DIRS.length) {
            Deferred.doneUnsafe(allSettled, Exit.void);
          }
        };
        // A reftable repository keeps refs in tables and replaces tables.list on every change; a
        // worktree's own HEAD lives in its git dir's tables.
        const reftables = gitDirs.map((directory) => {
          const reftable = path.join(directory, "reftable");
          return watchDirectory(reftable, false, settle(reftable)).pipe(
            Stream.filter((event) => path.basename(event.path) === "tables.list"),
          );
        });
        // HEAD is replaced by renaming HEAD.lock over it; deleting a packed ref rewrites packed-refs.
        const gitDirFiles = gitDirs.map((directory) =>
          watchDirectory(directory, false, settle(directory)).pipe(
            Stream.filter((event) => {
              const name = path.basename(event.path);
              return name === "HEAD" || name === "packed-refs";
            }),
          ),
        );
        const refDirs = REF_NAMESPACES.map((namespace) =>
          watchDirectory(path.join(commonDir, namespace), true, settle(namespace)),
        );
        const stashFiles = STASH_DIRS.map((directory) =>
          watchDirectory(path.join(commonDir, directory), false, settle(directory)).pipe(
            Stream.filter((event) => path.basename(event.path) === "stash"),
          ),
        );
        const changes = Stream.mergeAll([...gitDirFiles, ...refDirs, ...stashFiles, ...reftables], {
          concurrency: "unbounded",
        }).pipe(
          Stream.mapError((cause) => fail("watchRefs", input.cwd, cause.message)),
          Stream.debounce(SETTLE),
        );
        // The first stamp is read once every watch is installed, so no move falls between them.
        return Stream.merge(Stream.fromEffect(Deferred.await(allSettled)), changes).pipe(
          Stream.mapEffect(() => stamp(input.cwd)),
          // Housekeeping such as packing refs or gc touches these files and moves nothing.
          Stream.changes,
        );
      }),
    );

  return { watchRefs };
};
