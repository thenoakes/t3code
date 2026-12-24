import type { CodeViewItem } from "@pierre/diffs";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ReviewDiffPreviewInput, ReviewDiffPreviewSource } from "@t3tools/contracts/review";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { useRenderedAppearance } from "~/hooks/useTheme";
import { resolveFileDiffPath, useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";

import { DiffStatLabel } from "../chat/DiffStatLabel";
import { getDiffHeaderClickAction } from "../diffs/diffHeaderClick";
import { StyledDiffCodeView } from "../diffs/StyledDiffCodeView";
import { useReviewFilePatches } from "../diffs/useReviewFilePatches";
import { Button } from "../ui/button";

// Unloaded files have no lines yet, so the source's own counts stand in for Pierre's.
const REPLACE_FILE_COUNTS_CSS = `
[data-diffs-header] [data-additions-count],
[data-diffs-header] [data-deletions-count] {
  display: none !important;
}`;

/** A commit's files, each folded until its header is clicked. */
export function GitGraphCommitDiff(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly source: ReviewDiffPreviewSource;
  readonly previewInput: ReviewDiffPreviewInput;
}) {
  const gt = useGT();
  const wordWrap = useClientSettings((settings) => settings.wordWrap);
  const resolvedTheme = useRenderedAppearance();
  const diffThemeName = useDiffThemeName(resolvedTheme);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const { renderableFiles, requestFile } = useReviewFilePatches({
    environmentId: props.environmentId,
    cwd: props.cwd,
    source: props.source,
    baseRef: null,
    ignoreWhitespace: false,
    theme: resolvedTheme,
    previewInput: props.previewInput,
    preview: null,
    startsFolded: true,
  });
  const stats = new Map(props.source.files?.map((file) => [file.path, file]));

  const toggle = (path: string) => {
    if (!expanded.has(path)) requestFile(path);
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  };

  const items = renderableFiles.map((fileDiff) => {
    const path = resolveFileDiffPath(fileDiff);
    const pending = fileDiff.cacheKey?.endsWith(":pending") === true;
    const collapsed = !expanded.has(path) || pending;
    return {
      id: path,
      type: "diff" as const,
      fileDiff,
      collapsed,
      version: (collapsed ? 1 : 0) + (pending ? 2 : 0),
    };
  });

  const renderHeaderPrefix = (item: CodeViewItem<undefined>) => {
    const collapsed = item.collapsed === true;
    return (
      <Button
        size="icon-micro"
        variant="ghost-muted"
        data-diff-file-key={item.id}
        aria-expanded={!collapsed}
        aria-label={collapsed ? gt`Expand diff` : gt`Collapse diff`}
        className="mr-1"
        onClick={(event) => {
          event.stopPropagation();
          toggle(item.id);
        }}
      >
        {collapsed ? (
          <ChevronRightIcon className="size-4" />
        ) : (
          <ChevronDownIcon className="size-4" />
        )}
      </Button>
    );
  };

  const renderHeaderMetadata = (item: CodeViewItem<undefined>) => {
    const stat = stats.get(item.id);
    return stat ? <DiffStatLabel additions={stat.additions} deletions={stat.deletions} /> : null;
  };

  return (
    <div
      className="min-h-0 flex-1"
      // Headers live in shadow DOM; composedPath crosses that boundary.
      onClickCapture={(event) => {
        const action = getDiffHeaderClickAction(event.nativeEvent);
        if (action) toggle(action.fileKey);
      }}
    >
      <StyledDiffCodeView
        className="h-full overflow-auto [scrollbar-gutter:stable]"
        items={items}
        options={{
          diffStyle: "unified",
          lineDiffType: "none",
          overflow: wordWrap ? "wrap" : "scroll",
          theme: diffThemeName,
          preferredHighlighter: PREFERRED_HIGHLIGHTER,
          themeType: resolvedTheme,
          stickyHeaders: true,
        }}
        renderHeaderPrefix={renderHeaderPrefix}
        renderHeaderMetadata={renderHeaderMetadata}
        unsafeCSSExtra={REPLACE_FILE_COUNTS_CSS}
      />
    </div>
  );
}
