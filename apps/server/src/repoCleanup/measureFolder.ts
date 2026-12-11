// oxlint-disable effecttsgo/node-builtin-import -- du-style size walk over a worktree reads raw stat data.
// Fork: the Cleanup panel's estimate of what removing a worktree frees.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import { isNetworkPath } from "@t3tools/shared/path";
import { parse as parseYaml } from "yaml";

const MAX_ENTRIES = 3_000_000;
const CONCURRENCY = 32;

/**
 * pnpm clones packages from its store when both share a device, so those files share blocks with
 * the store and removing them frees almost nothing.
 */
async function sharedPnpmVirtualStore(root: string): Promise<string | null> {
  try {
    const nodeModules = NodePath.join(root, "node_modules");
    const manifest = parseYaml(
      await NodeFSP.readFile(NodePath.join(nodeModules, ".modules.yaml"), "utf8"),
    ) as {
      storeDir?: unknown;
      virtualStoreDir?: unknown;
    };
    if (typeof manifest.storeDir !== "string" || isNetworkPath(manifest.storeDir)) return null;
    const virtualDir =
      typeof manifest.virtualStoreDir === "string" ? manifest.virtualStoreDir : ".pnpm";
    if (isNetworkPath(virtualDir)) return null;
    const virtualStore = NodePath.resolve(nodeModules, virtualDir);
    const [store, virtual] = await Promise.all([
      NodeFSP.stat(manifest.storeDir),
      NodeFSP.stat(virtualStore),
    ]);
    return store.dev === virtual.dev ? virtualStore : null;
  } catch {
    return null;
  }
}

/**
 * Allocated bytes of the folder's files that only it holds: symlinks, hardlinked files and a
 * pnpm store clone are skipped. Null when the walk is cut short.
 */
export async function measureFolder(root: string, signal: AbortSignal): Promise<number | null> {
  const skipped = await sharedPnpmVirtualStore(root);
  const pending = [root];
  let entries = 0;
  let bytes = 0;
  const visit = async (target: string) => {
    const stat = await NodeFSP.lstat(target);
    if (stat.isDirectory()) {
      if (target === skipped) return;
      const names = await NodeFSP.readdir(target);
      entries += names.length;
      for (const name of names) pending.push(NodePath.join(target, name));
    } else if (stat.isFile() && stat.nlink === 1) {
      bytes += stat.blocks * 512;
    }
  };
  while (pending.length > 0) {
    if (signal.aborted || entries > MAX_ENTRIES) return null;
    await Promise.all(
      pending.splice(-CONCURRENCY).map((target) => visit(target).catch(() => undefined)),
    );
  }
  return bytes;
}
