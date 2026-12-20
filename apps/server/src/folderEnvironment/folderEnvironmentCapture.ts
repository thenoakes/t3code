// Fork: Nexus folder environments. Reading what a login shell exports, and what starting it in a
// folder changes compared with starting it at home.
const START = "__NEXUS_FOLDER_ENV_START__";
const END = "__NEXUS_FOLDER_ENV_END__";

const POSIX_SHELLS = new Set(["bash", "zsh", "sh", "ksh", "ksh93", "dash", "ash"]);
const DEBUG_TRAP_SHELLS = new Set(["bash", "zsh", "sh", "ksh", "ksh93"]);
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Differ with the folder or the shell process itself, never with what a folder sets up. */
const IGNORED = new Set(["PWD", "OLDPWD", "SHLVL", "_"]);

/** The `-ilc` line that prints the shell's exported environment, or undefined for an unsupported shell. */
export function buildFolderEnvironmentCommand(shell: string): string | undefined {
  const name = (shell.split("/").pop() ?? shell).toLowerCase();
  if (!POSIX_SHELLS.has(name) && name !== "fish") return undefined;
  // An absolute env skips any alias a profile defines; -0 keeps values with newlines whole.
  const print = `printf '%s' '${START}'; /usr/bin/env -0; printf '%s' '${END}'`;
  // A DEBUG trap that echoes each command (e.g. into the terminal title) would print into the output.
  return DEBUG_TRAP_SHELLS.has(name)
    ? `(trap - DEBUG) 2>/dev/null && trap - DEBUG; ${print}`
    : print;
}

/** The variables `buildFolderEnvironmentCommand` printed, ignoring anything a profile printed around them. */
export function parseFolderEnvironment(output: string): Record<string, string> | undefined {
  const start = output.indexOf(START);
  const end = output.lastIndexOf(END);
  if (start === -1 || end < start) return undefined;
  const environment: Record<string, string> = {};
  for (const entry of output.slice(start + START.length, end).split("\0")) {
    const equals = entry.indexOf("=");
    if (equals <= 0) continue;
    const name = entry.slice(0, equals);
    if (NAME.test(name)) environment[name] = entry.slice(equals + 1);
  }
  return environment;
}

/** Names whose values differ between two captures in the same folder, such as session ids. */
export function volatileNames(
  first: Readonly<Record<string, string>>,
  second: Readonly<Record<string, string>>,
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const name of new Set([...Object.keys(first), ...Object.keys(second)])) {
    if (first[name] !== second[name]) names.add(name);
  }
  return names;
}

export interface FolderEnvironmentDelta {
  readonly pathAdded: ReadonlyArray<string>;
  readonly pathRemoved: ReadonlyArray<string>;
  /** Other variables the folder sets or changes, by name, sorted. */
  readonly variables: Readonly<Record<string, string>>;
}

const pathEntries = (value: string | undefined) => [
  ...new Set((value ?? "").split(":").filter(Boolean)),
];

/** What the folder's capture changes compared with the home capture. Unset variables are ignored. */
export function folderEnvironmentDelta(input: {
  readonly home: Readonly<Record<string, string>>;
  readonly folder: Readonly<Record<string, string>>;
  readonly volatile: ReadonlySet<string>;
}): FolderEnvironmentDelta {
  const homePath = pathEntries(input.home.PATH);
  const folderPath = pathEntries(input.folder.PATH);
  const homeSet = new Set(homePath);
  const folderSet = new Set(folderPath);
  const variables: Record<string, string> = {};
  for (const name of Object.keys(input.folder).toSorted()) {
    if (name === "PATH" || IGNORED.has(name) || input.volatile.has(name)) continue;
    const value = input.folder[name]!;
    if (input.home[name] !== value) variables[name] = value;
  }
  return {
    pathAdded: folderPath.filter((entry) => !homeSet.has(entry)),
    pathRemoved: homePath.filter((entry) => !folderSet.has(entry)),
    variables,
  };
}

export function isEmptyDelta(delta: FolderEnvironmentDelta): boolean {
  return (
    delta.pathAdded.length === 0 &&
    delta.pathRemoved.length === 0 &&
    Object.keys(delta.variables).length === 0
  );
}

/**
 * The variables to give a process in the folder, on top of `basePath`, the PATH it would otherwise
 * get. Added folders go first; removed ones are taken out; the rest keep their order.
 */
export function applyFolderEnvironmentDelta(
  delta: FolderEnvironmentDelta,
  basePath: string | undefined,
): Record<string, string> {
  if (delta.pathAdded.length === 0 && delta.pathRemoved.length === 0) return { ...delta.variables };
  const added = new Set(delta.pathAdded);
  const removed = new Set(delta.pathRemoved);
  const rest = pathEntries(basePath).filter((entry) => !added.has(entry) && !removed.has(entry));
  return { ...delta.variables, PATH: [...delta.pathAdded, ...rest].join(":") };
}
