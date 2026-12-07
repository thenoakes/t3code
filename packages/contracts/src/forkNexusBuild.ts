// Fork: the build behind the Nexus wordmark popover, and whether it can update itself.
import * as Schema from "effect/Schema";

export const NexusBuildUpdateUnavailable = Schema.Literals([
  "development",
  "no-source",
  "not-on-nexus",
  "uncommitted-changes",
]);
export type NexusBuildUpdateUnavailable = typeof NexusBuildUpdateUnavailable.Type;

export const NexusBuildStatusSchema = Schema.Struct({
  version: Schema.String,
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
  updating: Schema.Boolean,
  lastError: Schema.NullOr(Schema.String),
});
export type NexusBuildStatus = typeof NexusBuildStatusSchema.Type;

export interface NexusBuildBridge {
  readonly getStatus: () => Promise<NexusBuildStatus>;
  readonly update: () => Promise<NexusBuildStatus>;
}
