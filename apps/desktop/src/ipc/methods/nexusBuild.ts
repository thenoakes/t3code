// Fork: the Nexus wordmark popover.
import { NexusBuildStatusSchema } from "@t3tools/contracts/forkNexusBuild";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as NexusBuild from "../../fork/NexusBuild.ts";
import * as IpcChannels from "../channels.ts";
import { makeIpcMethod } from "../DesktopIpc.ts";

export const getNexusBuildStatus = makeIpcMethod({
  channel: IpcChannels.NEXUS_BUILD_GET_STATUS_CHANNEL,
  payload: Schema.Void,
  result: NexusBuildStatusSchema,
  handler: Effect.fn("desktop.ipc.nexusBuild.getStatus")(function* () {
    return yield* (yield* NexusBuild.NexusBuild).status;
  }),
});

export const updateNexusBuild = makeIpcMethod({
  channel: IpcChannels.NEXUS_BUILD_UPDATE_CHANNEL,
  payload: Schema.Void,
  result: NexusBuildStatusSchema,
  handler: Effect.fn("desktop.ipc.nexusBuild.update")(function* () {
    return yield* (yield* NexusBuild.NexusBuild).update;
  }),
});

export const restartNexusBuild = makeIpcMethod({
  channel: IpcChannels.NEXUS_BUILD_RESTART_CHANNEL,
  payload: Schema.Void,
  result: NexusBuildStatusSchema,
  handler: Effect.fn("desktop.ipc.nexusBuild.restart")(function* () {
    return yield* (yield* NexusBuild.NexusBuild).restart;
  }),
});
