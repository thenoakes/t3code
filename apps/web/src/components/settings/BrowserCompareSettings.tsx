// Fork: the Breakpoints optional feature.
import {
  BROWSER_BREAKPOINTS_MAX_COUNT,
  type BrowserBreakpoint,
  BrowserBreakpointName,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { PlusIcon, X } from "lucide-react";
import { type KeyboardEvent, useState } from "react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const isBreakpointName = Schema.is(BrowserBreakpointName);
const MIN_WIDTH = 2;
const MAX_WIDTH = 8192;

const sorted = (breakpoints: ReadonlyArray<BrowserBreakpoint>) =>
  breakpoints.toSorted((a, b) => a.minWidth - b.minWidth);

export function BrowserBreakpointsSwitchRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      nexus
      serverScoped
      {...searchableSetting("browser-breakpoints")}
      settingKeys={["browserBreakpointsEnabled"]}
      description={gt`Set a browser tab's width either side of each CSS breakpoint in one click. The widths show under the address bar while the device toolbar is on.`}
      control={
        <ScopedSwitch
          settingKeys={["browserBreakpointsEnabled"]}
          checked={settings.browserBreakpointsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ browserBreakpointsEnabled: Boolean(checked) })
          }
          aria-label={gt`Breakpoints`}
        />
      }
    />
  );
}

export function BrowserBreakpointsListRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const breakpoints = settings.browserBreakpoints;
  const save = (next: ReadonlyArray<BrowserBreakpoint>) =>
    updateSettings({ browserBreakpoints: sorted(next) });

  if (!settings.browserBreakpointsEnabled) return null;
  const addBreakpoint = () => {
    const widest = breakpoints.at(-1)?.minWidth ?? 384;
    let name = "new";
    for (let n = 2; breakpoints.some((breakpoint) => breakpoint.name === name); n += 1) {
      name = `new${n}`;
    }
    save([...breakpoints, { name, minWidth: Math.min(MAX_WIDTH, widest + 256) }]);
  };
  return (
    <SettingsRow
      nexus
      serverScoped
      {...searchableSetting("browser-breakpoint-list")}
      settingKeys={["browserBreakpoints"]}
      description={gt`Each breakpoint starts at its minimum width, as mobile-first CSS does. Match these to your own CSS.`}
      control={
        <Button
          size="sm"
          variant="outline"
          disabled={breakpoints.length >= BROWSER_BREAKPOINTS_MAX_COUNT}
          onClick={addBreakpoint}
        >
          <PlusIcon className="size-3.5" /> <T>Add breakpoint</T>
        </Button>
      }
    >
      {breakpoints.length > 0 ? (
        <ul className="mb-2 mt-1 divide-y divide-border/60 rounded-lg border border-border/60">
          {breakpoints.map((breakpoint, index) => (
            <BreakpointRow
              // Remounts the row's drafts when the saved breakpoint changes; names are unique.
              key={`${breakpoint.name}:${breakpoint.minWidth}`}
              breakpoint={breakpoint}
              others={breakpoints.filter((_, other) => other !== index)}
              onSave={(next) =>
                save(breakpoints.map((candidate, other) => (other === index ? next : candidate)))
              }
              onRemove={() => save(breakpoints.filter((_, other) => other !== index))}
            />
          ))}
        </ul>
      ) : (
        <p className="mb-2 text-muted-foreground text-xs">
          <T>No breakpoints yet.</T>
        </p>
      )}
    </SettingsRow>
  );
}

function BreakpointRow(props: {
  readonly breakpoint: BrowserBreakpoint;
  readonly others: ReadonlyArray<BrowserBreakpoint>;
  readonly onSave: (breakpoint: BrowserBreakpoint) => void;
  readonly onRemove: () => void;
}) {
  const gt = useGT();
  const [name, setName] = useState(props.breakpoint.name);
  const [width, setWidth] = useState(String(props.breakpoint.minWidth));
  const trimmedName = name.trim();
  const nameTaken = props.others.some(
    (other) => other.name.toLowerCase() === trimmedName.toLowerCase(),
  );
  const nameValid = isBreakpointName(trimmedName) && !nameTaken;
  const parsedWidth = Number(width);
  const widthValid =
    Number.isInteger(parsedWidth) && parsedWidth >= MIN_WIDTH && parsedWidth <= MAX_WIDTH;

  const commit = () => {
    if (!nameValid || !widthValid) {
      setName(props.breakpoint.name);
      setWidth(String(props.breakpoint.minWidth));
      return;
    }
    if (trimmedName === props.breakpoint.name && parsedWidth === props.breakpoint.minWidth) return;
    props.onSave({ name: trimmedName, minWidth: parsedWidth });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
  };

  return (
    <li className="flex items-center gap-2 px-3 py-2">
      <Input
        size="sm"
        className="w-32"
        value={name}
        maxLength={12}
        spellCheck={false}
        aria-label={gt`Breakpoint name`}
        aria-invalid={!nameValid}
        onChange={(event) => setName(event.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
      <Input
        size="sm"
        className="w-24"
        type="number"
        min={MIN_WIDTH}
        max={MAX_WIDTH}
        value={width}
        aria-label={gt`Minimum width in pixels`}
        aria-invalid={!widthValid}
        onChange={(event) => setWidth(event.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
      <span className="flex-1 text-muted-foreground text-xs">px</span>
      {nameTaken ? (
        <span className="text-destructive-foreground text-xs">
          <T>Another breakpoint has this name.</T>
        </span>
      ) : null}
      <Button
        size="icon-sm"
        variant="ghost-muted"
        aria-label={gt`Remove breakpoint`}
        onClick={props.onRemove}
      >
        <X />
      </Button>
    </li>
  );
}
