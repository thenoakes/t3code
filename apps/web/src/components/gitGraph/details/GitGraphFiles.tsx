import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ReviewDiffPreviewInput,
  ReviewDiffPreviewSourceKind,
} from "@t3tools/contracts/review";
import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import { part, plural, useGT, useMessages } from "gt-react";

import { useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";

import { DiffStatLabel } from "../../chat/DiffStatLabel";
import { Spinner } from "../../ui/spinner";
import { GitGraphCommitDiff } from "../GitGraphCommitDiff";

/** A comparison's changed files with their totals, each file's diff folded until opened. */
export function GitGraphFiles(props: {
  readonly environmentId: EnvironmentId;
  readonly previewInput: ReviewDiffPreviewInput;
  readonly sourceKind?: ReviewDiffPreviewSourceKind;
  /** Changes whenever the files may have, so a working-tree read refetches. */
  readonly revisionDetail?: string | null;
}) {
  const { environmentId, previewInput } = props;
  const sourceKind = props.sourceKind ?? "commit";
  const gt = useGT();
  const messages = useMessages();
  const query = reviewEnvironment.diffPreview({ environmentId, input: previewInput });
  const preview = useEnvironmentQuery(
    props.revisionDetail == null
      ? query
      : revisionedQuery(query, null, { detail: props.revisionDetail }),
    messages,
  );
  const source = preview.data?.sources.find((candidate) => candidate.kind === sourceKind) ?? null;
  const files = source?.files ?? [];
  const totals = files.reduce(
    (sum, file) => ({
      additions: sum.additions + file.additions,
      deletions: sum.deletions + file.deletions,
    }),
    { additions: 0, deletions: 0 },
  );
  return (
    <>
      <div className="flex shrink-0 items-center justify-between border-t border-border/60 px-3 py-1 text-muted-foreground">
        <span>
          {preview.isPending && files.length === 0 ? (
            <Spinner size="xs" tone="muted" />
          ) : (
            gt`${plural(
              { count: files.length },
              {
                one: part`${{ count: files.length }} changed file`,
                other: part`${{ count: files.length }} changed files`,
              },
            )}`
          )}
        </span>
        {files.length > 0 ? (
          <DiffStatLabel
            additions={totals.additions}
            deletions={totals.deletions}
            layout="inline"
          />
        ) : null}
      </div>
      {preview.error && files.length === 0 ? (
        <div className="px-3 py-2 text-muted-foreground">{preview.error}</div>
      ) : null}
      {source !== null && files.length > 0 ? (
        <GitGraphCommitDiff
          environmentId={environmentId}
          cwd={previewInput.cwd}
          source={source}
          previewInput={previewInput}
        />
      ) : null}
    </>
  );
}
