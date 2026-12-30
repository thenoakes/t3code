// Fork: the build behind the Nexus wordmark popover, and whether it can update itself.
import * as Schema from "effect/Schema";

export const NexusBuildUpdateUnavailable = Schema.Literals([
  "development",
  "no-source",
  "not-on-nexus",
  "uncommitted-changes",
  "unsupported-platform",
]);
export type NexusBuildUpdateUnavailable = typeof NexusBuildUpdateUnavailable.Type;

/** The stages of an update, in order; `ready` waits for the user to restart. */
export const NexusBuildPhase = Schema.Literals([
  "fetching",
  "dependencies",
  "compiling",
  "staging",
  "packaging",
  "verifying",
  "ready",
  "restarting",
]);
export type NexusBuildPhase = typeof NexusBuildPhase.Type;

export const NexusBuildStatusSchema = Schema.Struct({
  /** The upstream version this build is based on. */
  version: Schema.String,
  /** Nexus's own version; null when run from source. */
  nexusVersion: Schema.NullOr(Schema.String),
  /** The commit this build came from; the checkout's HEAD in a development build. */
  commit: Schema.NullOr(Schema.String),
  builtAt: Schema.NullOr(Schema.String),
  sourceRoot: Schema.NullOr(Schema.String),
  /** Commits on the checkout's nexus branch or origin/nexus that this build lacks; null when unknown. */
  behind: Schema.NullOr(Schema.Number),
  /** The newest of those commits, newest first. */
  pending: Schema.Array(
    Schema.Struct({
      hash: Schema.String,
      subject: Schema.String,
      /** The message after the subject line. */
      body: Schema.String,
      author: Schema.String,
      /** ISO 8601, when the commit was authored. */
      date: Schema.String,
    }),
  ),
  updateUnavailable: Schema.NullOr(NexusBuildUpdateUnavailable),
  /** True from Update until the build fails or Nexus quits to install it, `ready` included. */
  updating: Schema.Boolean,
  /** The running update; null when none is. */
  progress: Schema.NullOr(
    Schema.Struct({
      phase: NexusBuildPhase,
      /** ISO 8601. */
      startedAt: Schema.String,
      /** ISO 8601, when the current phase began. */
      phaseStartedAt: Schema.String,
      /** The newest lines of the build's output. */
      tail: Schema.Array(Schema.String),
    }),
  ),
  /** Why the last update failed; null after a success or before any update. */
  failure: Schema.NullOr(
    Schema.Struct({
      phase: NexusBuildPhase,
      message: Schema.String,
      tail: Schema.Array(Schema.String),
    }),
  ),
});
export type NexusBuildStatus = typeof NexusBuildStatusSchema.Type;

export interface NexusBuildBridge {
  readonly getStatus: () => Promise<NexusBuildStatus>;
  readonly update: () => Promise<NexusBuildStatus>;
  /** Quits Nexus and installs the build an update left `ready`. */
  readonly restart: () => Promise<NexusBuildStatus>;
}
