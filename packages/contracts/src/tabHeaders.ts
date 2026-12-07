// Fork: the Tab headers optional feature. The user defines request headers, and each browser tab
// can send its own value for them to the hosts each header names.
import * as Schema from "effect/Schema";
import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const TAB_HEADER_ICONS = [
  "tag",
  "flag",
  "split",
  "branch",
  "flask",
  "globe",
  "user",
  "key",
  "server",
  "bug",
] as const;
export const TabHeaderIcon = Schema.Literals(TAB_HEADER_ICONS);
export type TabHeaderIcon = typeof TabHeaderIcon.Type;

export const TabHeaderId = TrimmedNonEmptyString.check(Schema.isMaxLength(64));
export type TabHeaderId = typeof TabHeaderId.Type;

/** An HTTP field name: an RFC 9110 token. */
export const TabHeaderName = TrimmedNonEmptyString.check(
  Schema.isMaxLength(128),
  Schema.isPattern(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/),
);

/** Shown beside the header's value in the address bar, where its name would not fit. */
export const TabHeaderKeyword = TrimmedNonEmptyString.check(Schema.isMaxLength(10));

/** A host name or IPv4 address; it also matches its subdomains. Ports are ignored. */
export const TabHeaderHost = TrimmedNonEmptyString.check(
  Schema.isMaxLength(253),
  Schema.isPattern(/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/),
);

export const TAB_HEADERS_MAX_COUNT = 16;

export const TabHeaderDefinition = Schema.Struct({
  id: TabHeaderId,
  name: TabHeaderName,
  keyword: TabHeaderKeyword,
  icon: Schema.optionalKey(TabHeaderIcon),
  /** Empty sends the header to every host. */
  hosts: Schema.Array(TabHeaderHost).check(Schema.isMaxLength(64)),
});
export type TabHeaderDefinition = typeof TabHeaderDefinition.Type;

export const TabHeaderDefinitions = Schema.Array(TabHeaderDefinition).check(
  Schema.isMaxLength(TAB_HEADERS_MAX_COUNT),
);

/** Visible ASCII and spaces, so a value cannot break the request it rides on. */
export const TabHeaderValue = TrimmedNonEmptyString.check(
  Schema.isMaxLength(1024),
  Schema.isPattern(/^[\x20-\x7e]+$/),
);
export type TabHeaderValue = typeof TabHeaderValue.Type;

/** A tab's values, by header id. */
export const PreviewTabHeaders = Schema.Record(TabHeaderId, TabHeaderValue).check(
  Schema.makeFilter((headers) => Object.keys(headers).length <= TAB_HEADERS_MAX_COUNT),
);
export type PreviewTabHeaders = typeof PreviewTabHeaders.Type;

/** A header a tab sends, with its name and hosts looked up from its definition. */
export const ResolvedTabHeader = Schema.Struct({
  name: TabHeaderName,
  value: TabHeaderValue,
  hosts: Schema.Array(TabHeaderHost),
});
export type ResolvedTabHeader = typeof ResolvedTabHeader.Type;

/** The defined headers a tab has a value for; values for deleted definitions drop out. */
export function resolveTabHeaders(
  definitions: ReadonlyArray<TabHeaderDefinition>,
  values: PreviewTabHeaders | undefined,
): ReadonlyArray<ResolvedTabHeader> {
  if (values === undefined) return [];
  return definitions.flatMap((definition) => {
    const value = values[definition.id];
    return value === undefined ? [] : [{ name: definition.name, value, hosts: definition.hosts }];
  });
}

export const tabHeadersEqual = (
  left: ReadonlyArray<ResolvedTabHeader>,
  right: ReadonlyArray<ResolvedTabHeader>,
): boolean =>
  left.length === right.length &&
  left.every(
    (header, index) =>
      header.name === right[index]!.name &&
      header.value === right[index]!.value &&
      header.hosts.join() === right[index]!.hosts.join(),
  );

export const tabHeaderMatchesHost = (hosts: ReadonlyArray<string>, host: string): boolean =>
  hosts.length === 0 || hosts.some((entry) => host === entry || host.endsWith(`.${entry}`));

/** The headers a request to `url` carries, or null when none apply. */
export function tabHeadersForUrl(
  headers: ReadonlyArray<ResolvedTabHeader>,
  url: string,
): Record<string, string> | null {
  if (headers.length === 0) return null;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  const matched = headers.filter((header) => tabHeaderMatchesHost(header.hosts, host));
  return matched.length === 0
    ? null
    : Object.fromEntries(matched.map((header) => [header.name, header.value]));
}
