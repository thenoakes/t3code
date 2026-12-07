// Fork: the Tab headers optional feature. Request headers the user defines; each browser tab
// can send its own value for them from the address bar.
import { TAB_HEADER_ICONS, TabHeaderDefinition, TAB_HEADERS_MAX_COUNT } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT, Var } from "gt-react";
import { MoreVertical, PlusIcon } from "lucide-react";
import { useState } from "react";

import { randomUUID } from "../../lib/utils";
import { TabHeaderIcon } from "../preview/TabHeaderIcon";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const decodeDefinition = Schema.decodeUnknownOption(TabHeaderDefinition);

/** A header from the editor's fields, or none while a field is invalid. */
function parseTabHeaderDraft(
  base: TabHeaderDefinition,
  draft: { name: string; keyword: string; icon: TabHeaderDefinition["icon"]; hosts: string },
): Option.Option<TabHeaderDefinition> {
  return decodeDefinition({
    id: base.id,
    name: draft.name.trim(),
    keyword: draft.keyword.trim(),
    ...(draft.icon === undefined ? {} : { icon: draft.icon }),
    hosts: draft.hosts
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((host) => host.toLowerCase().replace(/^\*\./, "")),
  });
}

export function TabHeadersSwitchRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      nexus
      serverScoped
      {...searchableSetting("tab-headers")}
      settingKeys={["tabHeadersEnabled"]}
      description={gt`Send your own request headers from browser tabs, with a value per tab, such as a variant or feature flag a site routes on. Set a tab's values from its address bar.`}
      control={
        <ScopedSwitch
          settingKeys={["tabHeadersEnabled"]}
          checked={settings.tabHeadersEnabled}
          onCheckedChange={(checked) => updateSettings({ tabHeadersEnabled: Boolean(checked) })}
          aria-label={gt`Tab headers`}
        />
      }
    />
  );
}

export function TabHeadersListRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const [editing, setEditing] = useState<{
    readonly header: TabHeaderDefinition;
    readonly isNew: boolean;
  } | null>(null);
  const headers = settings.tabHeaders;
  const save = (next: ReadonlyArray<TabHeaderDefinition>) => updateSettings({ tabHeaders: next });

  if (!settings.tabHeadersEnabled) return null;
  return (
    <SettingsRow
      nexus
      serverScoped
      {...searchableSetting("tab-header-list")}
      settingKeys={["tabHeaders"]}
      description={gt`Each header goes only to the hosts it lists, and their subdomains. A short keyword and icon stand in for the header's name on tabs.`}
      control={
        <Button
          size="sm"
          variant="outline"
          disabled={headers.length >= TAB_HEADERS_MAX_COUNT}
          onClick={() =>
            setEditing({
              header: {
                id: randomUUID(),
                name: "",
                keyword: "",
                icon: firstUnusedIcon(headers),
                hosts: [],
              },
              isNew: true,
            })
          }
        >
          <PlusIcon className="size-3.5" /> <T>Add header</T>
        </Button>
      }
    >
      {headers.length > 0 ? (
        <ul className="mb-2 mt-1 divide-y divide-border/60 rounded-lg border border-border/60">
          {headers.map((header) => (
            <li key={header.id} className="flex items-center gap-3 px-3 py-2.5">
              <TabHeaderIcon icon={header.icon} className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">
                  {header.keyword}{" "}
                  <span className="font-mono text-muted-foreground text-xs">{header.name}</span>
                </p>
                <p className="truncate text-muted-foreground text-xs">
                  {header.hosts.length === 0 ? gt`Every host` : header.hosts.join(" ")}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setEditing({ header, isNew: false })}
              >
                <T>Edit</T>
              </Button>
              <Menu>
                <MenuTrigger
                  render={<Button size="icon-sm" variant="ghost-muted" aria-label={gt`More`} />}
                >
                  <MoreVertical />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem
                    variant="destructive"
                    onClick={() => save(headers.filter((candidate) => candidate.id !== header.id))}
                  >
                    {gt({ context: "verb, removes a tab header" })`Remove`}
                  </MenuItem>
                </MenuPopup>
              </Menu>
            </li>
          ))}
        </ul>
      ) : null}
      {editing ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
        >
          <DialogPopup>
            <TabHeaderEditorForm
              key={editing.header.id}
              header={editing.header}
              isNew={editing.isNew}
              others={headers.filter((candidate) => candidate.id !== editing.header.id)}
              onSave={(saved) => {
                save(
                  editing.isNew
                    ? [...headers, saved]
                    : headers.map((candidate) => (candidate.id === saved.id ? saved : candidate)),
                );
                setEditing(null);
              }}
              onClose={() => setEditing(null)}
            />
          </DialogPopup>
        </Dialog>
      ) : null}
    </SettingsRow>
  );
}

const sameText = (left: string, right: string) =>
  left.trim().toLowerCase() === right.trim().toLowerCase();

const firstUnusedIcon = (headers: ReadonlyArray<TabHeaderDefinition>) =>
  TAB_HEADER_ICONS.find((icon) => !headers.some((header) => (header.icon ?? "tag") === icon)) ??
  "tag";

function TabHeaderEditorForm({
  header,
  isNew,
  others,
  onSave,
  onClose,
}: {
  header: TabHeaderDefinition;
  isNew: boolean;
  others: ReadonlyArray<TabHeaderDefinition>;
  onSave: (header: TabHeaderDefinition) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState({
    name: header.name,
    keyword: header.keyword,
    icon: header.icon,
    hosts: header.hosts.join(" "),
  });
  const nameTaken = others.find((other) => sameText(other.name, draft.name));
  const keywordTaken = others.find((other) => sameText(other.keyword, draft.keyword));
  const iconUsers = (icon: string) =>
    others.filter((other) => (other.icon ?? "tag") === icon).map((other) => other.keyword);
  const parsed = nameTaken || keywordTaken ? Option.none() : parseTabHeaderDraft(header, draft);
  const field = (key: "name" | "keyword" | "hosts") => ({
    value: draft[key],
    onChange: (event: { target: { value: string } }) => {
      const value = event.target.value;
      setDraft((current) => ({ ...current, [key]: value }));
    },
  });
  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (Option.isSome(parsed)) onSave(parsed.value);
      }}
    >
      <DialogHeader>
        <DialogTitle>{isNew ? gt`Add tab header` : gt`Edit tab header`}</DialogTitle>
        <DialogDescription>
          <T>Tabs send it only once you give it a value in a tab's address bar.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Header name</T>
          </span>
          <Input
            autoFocus
            required
            {...field("name")}
            placeholder="x-variant"
            spellCheck={false}
            aria-invalid={nameTaken ? true : undefined}
          />
          {nameTaken ? (
            <span className="block text-destructive-foreground text-xs">
              <T>
                The <Var>{nameTaken.keyword}</Var> header already sends this.
              </T>
            </span>
          ) : null}
        </label>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Keyword</T>
          </span>
          <Input
            required
            maxLength={10}
            {...field("keyword")}
            placeholder={gt`variant`}
            aria-invalid={keywordTaken ? true : undefined}
          />
          {keywordTaken ? (
            <span className="block text-destructive-foreground text-xs">
              <T>Another header uses this keyword.</T>
            </span>
          ) : (
            <span className="block text-xs text-muted-foreground">
              <T>Up to 10 characters, shown beside the value on the tab.</T>
            </span>
          )}
        </label>
        <div className="space-y-1.5 text-sm">
          <span>
            <T>Icon</T>
          </span>
          <div className="flex flex-wrap gap-1">
            {TAB_HEADER_ICONS.map((icon) => {
              const selected = (draft.icon ?? "tag") === icon;
              const users = iconUsers(icon);
              return (
                <SharedTooltipTrigger
                  key={icon}
                  disabled={users.length === 0}
                  label={gt`Used by ${{ keywords: users.join(", ") }}`}
                  render={
                    <Button
                      type="button"
                      size="icon-sm"
                      variant={selected ? "secondary" : users.length > 0 ? "ghost-muted" : "ghost"}
                      aria-label={icon}
                      aria-pressed={selected}
                      onClick={() => setDraft((current) => ({ ...current, icon }))}
                    />
                  }
                >
                  <TabHeaderIcon icon={icon} className="size-4" />
                </SharedTooltipTrigger>
              );
            })}
          </div>
          {iconUsers(draft.icon ?? "tag").length > 0 ? (
            <span className="block text-xs text-muted-foreground">
              <T>
                <Var>{iconUsers(draft.icon ?? "tag").join(", ")}</Var> also uses this icon.
              </T>
            </span>
          ) : null}
        </div>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Hosts</T>
          </span>
          {/* oxlint-disable-next-line t3code/no-untranslated-copy -- host names are code. */}
          <Input {...field("hosts")} placeholder="example.com localhost" spellCheck={false} />
          <span className="block text-xs text-muted-foreground">
            <T>Separated by spaces. Each also covers its subdomains; leave empty for every host.</T>
          </span>
        </label>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={Option.isNone(parsed)}>
          <T>Save header</T>
        </Button>
      </DialogFooter>
    </form>
  );
}
