// Fork: the Tab headers optional feature. Address-bar chips for a tab's header values, and the
// popover that sets them.
import {
  type PreviewTabHeaders,
  type TabHeaderDefinition,
  tabHeaderMatchesHost,
  TabHeaderValue,
} from "@t3tools/contracts/tabHeaders";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { Tags, X } from "lucide-react";
import { type FormEvent, useState } from "react";

import { setTabHeaders } from "~/browser/tabHeaders";
import { rememberHeaderValue, useHeaderValueSuggestions } from "~/browser/tabHeaderSuggestions";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { TabHeaderIcon } from "./TabHeaderIcon";

const isHeaderValue = Schema.is(TabHeaderValue);
/** More set headers than this collapse into one chip of icons. */
const MAX_CHIPS = 2;

interface Props {
  readonly definitions: ReadonlyArray<TabHeaderDefinition>;
  readonly values: PreviewTabHeaders | undefined;
  readonly url: string;
  /** Values the thread's other tabs use, by header id. */
  readonly otherTabValues: (headerId: string) => ReadonlyArray<string>;
  readonly onChange: (values: PreviewTabHeaders | null) => void;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
};

export function PreviewTabHeadersControl({
  definitions,
  values,
  url,
  otherTabValues,
  onChange,
}: Props) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  if (definitions.length === 0) return null;
  const set = setTabHeaders(definitions, values);
  const host = hostOf(url);
  const sentHere = (definition: TabHeaderDefinition) =>
    host !== null && tabHeaderMatchesHost(definition.hosts, host);
  const summary = set.map(({ definition, value }) => `${definition.name}: ${value}`).join("\n");

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setFocusId(null);
      }}
    >
      <PopoverTrigger
        aria-label={set.length === 0 ? gt`Set tab headers` : gt`Tab headers: ${{ summary }}`}
        onClick={(event) => {
          const chip = (event.target as HTMLElement).closest<HTMLElement>("[data-header-id]");
          setFocusId(chip?.dataset.headerId ?? set[0]?.definition.id ?? null);
        }}
        render={
          set.length === 0 ? (
            <Button variant="ghost" size="icon-xs" type="button" />
          ) : (
            <button
              type="button"
              className="flex min-w-0 shrink items-center gap-0.5 rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
            />
          )
        }
      >
        {set.length === 0 ? (
          <Tags />
        ) : set.length > MAX_CHIPS ? (
          <Badge
            variant={set.some(({ definition }) => sentHere(definition)) ? "warning" : "outline"}
            size="sm"
          >
            {set.map(({ definition }) => (
              <TabHeaderIcon key={definition.id} icon={definition.icon} />
            ))}
            {set.length}
          </Badge>
        ) : (
          set.map(({ definition, value }) => (
            <Badge
              key={definition.id}
              data-header-id={definition.id}
              variant={sentHere(definition) ? "warning" : "outline"}
              size="sm"
              className="min-w-0 max-w-40"
            >
              <TabHeaderIcon icon={definition.icon} />
              <span className="shrink-0 font-medium">{definition.keyword}</span>
              <span className="min-w-0 truncate">{value}</span>
            </Badge>
          ))
        )}
      </PopoverTrigger>
      <PopoverPopup align="start" side="bottom" width="md">
        <TabHeadersForm
          definitions={definitions}
          values={values}
          focusId={focusId}
          onFocusChange={setFocusId}
          otherTabValues={otherTabValues}
          onSubmit={(next) => {
            const changed = JSON.stringify(next ?? {}) !== JSON.stringify(values ?? {});
            if (changed) onChange(next);
            setOpen(false);
          }}
        />
      </PopoverPopup>
    </Popover>
  );
}

function TabHeadersForm(props: {
  readonly definitions: ReadonlyArray<TabHeaderDefinition>;
  readonly values: PreviewTabHeaders | undefined;
  readonly focusId: string | null;
  readonly onFocusChange: (headerId: string) => void;
  readonly otherTabValues: (headerId: string) => ReadonlyArray<string>;
  readonly onSubmit: (values: PreviewTabHeaders | null) => void;
}) {
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>(() => ({
    ...props.values,
  }));
  const invalid = (id: string) => {
    const value = draft[id]?.trim() ?? "";
    return value !== "" && !isHeaderValue(value);
  };
  const anyInvalid = props.definitions.some((definition) => invalid(definition.id));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (anyInvalid) return;
    const next: Record<string, string> = {};
    for (const definition of props.definitions) {
      const value = draft[definition.id]?.trim() ?? "";
      if (value === "") continue;
      next[definition.id] = value;
      if (props.values?.[definition.id] !== value) rememberHeaderValue(definition.name, value);
    }
    props.onSubmit(Object.keys(next).length === 0 ? null : next);
  };
  const hasValues = props.definitions.some((definition) => (draft[definition.id] ?? "") !== "");

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div>
        <p className="font-medium text-sm">
          <T>Tab headers</T>
        </p>
        <p className="text-muted-foreground text-xs">
          <T>
            Sent with this tab's requests to each header's hosts. Tabs it opens inherit them, and
            changing them reloads the page.
          </T>
        </p>
      </div>
      {props.definitions.map((definition) => (
        <HeaderRow
          key={definition.id}
          definition={definition}
          value={draft[definition.id] ?? ""}
          invalid={invalid(definition.id)}
          focused={props.focusId === definition.id}
          otherTabValues={props.otherTabValues(definition.id)}
          onFocus={() => props.onFocusChange(definition.id)}
          onChange={(value) => setDraft((current) => ({ ...current, [definition.id]: value }))}
        />
      ))}
      <div className="flex justify-end gap-1">
        {hasValues ? (
          <Button variant="ghost" size="xs" type="button" onClick={() => setDraft({})}>
            <T>Clear all</T>
          </Button>
        ) : null}
        <Button size="xs" type="submit" disabled={anyInvalid}>
          <T>Apply</T>
        </Button>
      </div>
    </form>
  );
}

function HeaderRow(props: {
  readonly definition: TabHeaderDefinition;
  readonly value: string;
  readonly invalid: boolean;
  readonly focused: boolean;
  readonly otherTabValues: ReadonlyArray<string>;
  readonly onFocus: () => void;
  readonly onChange: (value: string) => void;
}) {
  const gt = useGT();
  const { definition } = props;
  const groups = useHeaderValueSuggestions(definition.name, props.otherTabValues, {
    recent: gt({ context: "recently used header values" })`Recent`,
    otherTabs: gt`Other tabs`,
  });
  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-w-0 items-center gap-1.5 text-xs">
        <TabHeaderIcon icon={definition.icon} />
        <span className="shrink-0 font-medium">{definition.keyword}</span>
        <span className="min-w-0 truncate font-mono text-muted-foreground">{definition.name}</span>
      </label>
      <div className="flex items-center gap-1">
        <Input
          size="sm"
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          onFocus={props.onFocus}
          placeholder={gt`Not sent`}
          aria-label={definition.name}
          aria-invalid={props.invalid || undefined}
          spellCheck={false}
          autoFocus={props.focused}
        />
        {props.value === "" ? null : (
          <Button
            variant="ghost"
            size="icon-xs"
            type="button"
            aria-label={gt`Clear ${{ name: definition.name }}`}
            onClick={() => props.onChange("")}
          >
            <X />
          </Button>
        )}
      </div>
      {props.invalid ? (
        <p className="text-destructive-foreground text-xs">
          <T>Visible characters and spaces only, up to 1024.</T>
        </p>
      ) : null}
      {props.focused
        ? groups.map((group) => (
            <div key={group.id} className="flex flex-wrap items-center gap-1">
              <span className="text-muted-foreground text-xs">{group.label}</span>
              {group.values.map((suggestion) => (
                <Badge
                  key={suggestion.value}
                  variant={suggestion.value === props.value ? "warning" : "outline"}
                  className="max-w-48"
                  render={<button type="button" onClick={() => props.onChange(suggestion.value)} />}
                >
                  <span className="truncate">{suggestion.value}</span>
                </Badge>
              ))}
            </div>
          ))
        : null}
    </div>
  );
}
