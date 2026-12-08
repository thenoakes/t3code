// Fork: the Sign-in checks optional feature. Each check is a shell command the server host runs;
// exit 0 means the user is signed in to that tool.
import * as Schema from "effect/Schema";
import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const SIGN_IN_CHECKS_MAX_COUNT = 16;

export const SignInCheckId = TrimmedNonEmptyString.check(Schema.isMaxLength(64));
export type SignInCheckId = typeof SignInCheckId.Type;

export const SignInCheckDefinition = Schema.Struct({
  id: SignInCheckId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  checkCommand: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
  /** Run in the thread's terminal, so it can prompt or open a browser. */
  signInCommand: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
});
export type SignInCheckDefinition = typeof SignInCheckDefinition.Type;

export const SignInCheckDefinitions = Schema.Array(SignInCheckDefinition).check(
  Schema.isMaxLength(SIGN_IN_CHECKS_MAX_COUNT),
);

export const SignInCheckResult = Schema.Struct({
  id: SignInCheckId,
  name: Schema.String,
  signInCommand: Schema.String,
  signedIn: Schema.Boolean,
  /** The end of the check's output when it failed. */
  detail: Schema.optionalKey(Schema.String),
});
export type SignInCheckResult = typeof SignInCheckResult.Type;

export const SignInChecksStatus = Schema.Struct({
  /** Empty when the feature is off. */
  checks: Schema.Array(SignInCheckResult),
  checkedAt: Schema.Number,
});
export type SignInChecksStatus = typeof SignInChecksStatus.Type;
