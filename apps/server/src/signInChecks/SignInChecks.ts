// Fork: the Sign-in checks feature. Clients decide when to check; the server only runs the
// commands, so every check reflects the host where agents run.
import * as NodeOS from "node:os";

import type {
  SignInCheckDefinition,
  SignInCheckResult,
  SignInChecksStatus,
} from "@t3tools/contracts/signInChecks";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Stream from "effect/Stream";

import * as ServerSettings from "../serverSettings.ts";

const CHECK_TIMEOUT = "30 seconds";
const DETAIL_LENGTH = 400;

export class SignInChecks extends Context.Service<
  SignInChecks,
  {
    /** Runs every configured check at once. Never fails: a check that cannot run is signed out. */
    readonly status: Effect.Effect<SignInChecksStatus>;
  }
>()("t3/signInChecks/SignInChecks") {}

const make = Effect.gen(function* () {
  const settings = yield* ServerSettings.ServerSettingsService;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const run = Effect.fn("SignInChecks.run")(function* (check: SignInCheckDefinition) {
    const outcome = yield* Effect.scoped(
      Effect.gen(function* () {
        const child = yield* spawner.spawn(
          ChildProcess.make(check.checkCommand, [], {
            cwd: NodeOS.homedir(),
            shell: true,
            stdin: "ignore",
            stdout: "ignore",
            stderr: "pipe",
          }),
        );
        const [stderr, code] = yield* Effect.all(
          [child.stderr.pipe(Stream.decodeText(), Stream.mkString), child.exitCode],
          { concurrency: "unbounded" },
        );
        return { code: Number(code), output: stderr };
      }),
    ).pipe(
      Effect.timeoutOrElse({
        duration: CHECK_TIMEOUT,
        orElse: () => Effect.succeed({ code: -1, output: "The check timed out." }),
      }),
      Effect.catch((error) => Effect.succeed({ code: -1, output: String(error) })),
    );
    const detail = outcome.output.trim().slice(-DETAIL_LENGTH);
    return {
      id: check.id,
      name: check.name,
      signInCommand: check.signInCommand,
      signedIn: outcome.code === 0,
      ...(outcome.code !== 0 && detail !== "" ? { detail } : {}),
    } satisfies SignInCheckResult;
  });

  return SignInChecks.of({
    status: Effect.gen(function* () {
      const current = yield* settings.getSettings.pipe(Effect.option);
      const checks =
        current._tag === "Some" && current.value.signInChecksEnabled
          ? current.value.signInChecks
          : [];
      const results = yield* Effect.forEach(checks, run, { concurrency: "unbounded" });
      return { checks: results, checkedAt: yield* Clock.currentTimeMillis };
    }).pipe(Effect.withSpan("SignInChecks.status")),
  });
});

export const layer: Layer.Layer<
  SignInChecks,
  never,
  ServerSettings.ServerSettingsService | ChildProcessSpawner.ChildProcessSpawner
> = Layer.effect(SignInChecks, make);
