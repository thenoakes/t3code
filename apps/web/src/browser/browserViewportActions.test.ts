import { describe, expect, it, vi } from "vite-plus/test";

import type { PreviewViewportSetting } from "@t3tools/contracts/preview";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";

const mocks = vi.hoisted(() => ({
  resize: Symbol("preview-resize"),
  runAtomCommand: vi.fn(),
  updatePreviewServerSnapshot: vi.fn(),
}));

vi.mock("@t3tools/client-runtime/state/runtime", () => ({
  runAtomCommand: mocks.runAtomCommand,
  squashAtomCommandFailure: (result: { readonly error: unknown }) => result.error,
}));
vi.mock("~/rpc/atomRegistry", () => ({ appAtomRegistry: {} }));
vi.mock("~/state/preview", () => ({ previewEnvironment: { resize: mocks.resize } }));
vi.mock("~/previewStateStore", () => ({
  updatePreviewServerSnapshot: mocks.updatePreviewServerSnapshot,
  readThreadPreviewState: () => ({ serverEpoch: "epoch-1" }),
}));
vi.mock("~/components/ui/toast", () => ({ toastManager: { add: vi.fn() } }));

import { scopedThreadKey } from "@t3tools/client-runtime/environment";

import { useRightPanelStore } from "~/rightPanelStore";

import { commitBrowserViewportChange, queueBrowserViewportCommit } from "./browserViewportActions";
import { previewRuntimeTabId } from "./previewRuntimeTabId";

describe("browserViewportActions", () => {
  it("commits viewport changes in order for each tab", async () => {
    let releaseFirst: (() => void) | undefined;
    let markFirstStarted: (() => void) | undefined;
    const firstPending = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const firstStarted = new Promise<void>((resolve) => {
      markFirstStarted = resolve;
    });
    const calls: Array<number> = [];
    const resize = async (setting: PreviewViewportSetting) => {
      if (setting._tag === "fill") return;
      calls.push(setting.width);
      if (setting.width === 800) {
        markFirstStarted?.();
        await firstPending;
      }
    };

    const first = queueBrowserViewportCommit("tab-serial", () =>
      resize({ _tag: "freeform", width: 800, height: 600 }),
    );
    const second = queueBrowserViewportCommit("tab-serial", () =>
      resize({ _tag: "freeform", width: 900, height: 700 }),
    );
    await firstStarted;
    expect(calls).toEqual([800]);

    releaseFirst?.();
    await Promise.all([first, second]);
    expect(calls).toEqual([800, 900]);
  });

  it("applies a change to both tabs of a split with linked viewports", async () => {
    const threadRef = {
      environmentId: EnvironmentId.make("env-1"),
      threadId: ThreadId.make("thread-split"),
    };
    useRightPanelStore.setState({
      byThreadKey: {
        [scopedThreadKey(threadRef)]: {
          isOpen: true,
          activeSurfaceId: "browser:tab-left",
          surfaces: [
            { id: "browser:tab-left", kind: "preview", resourceId: "tab-left" },
            { id: "browser:tab-right", kind: "preview", resourceId: "tab-right" },
          ],
          maximized: true,
          splitSurfaceId: "browser:tab-right",
          splitViewportsLinked: true,
        },
      },
    });
    mocks.runAtomCommand.mockResolvedValue({ _tag: "Success", value: {} });

    await commitBrowserViewportChange(
      {
        threadRef,
        tabId: "tab-right",
        runtimeTabId: previewRuntimeTabId(threadRef, "epoch-1", "tab-right"),
      },
      { _tag: "freeform", width: 768, height: 1024 },
    );

    const resizedTabs = mocks.runAtomCommand.mock.calls.map(
      ([, , request]) => (request as { input: { tabId: string } }).input.tabId,
    );
    expect(resizedTabs.toSorted()).toEqual(["tab-left", "tab-right"]);
  });
});
