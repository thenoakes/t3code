import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon, SearchIcon, XIcon } from "lucide-react";
import { useRef, useState, type RefObject } from "react";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";

const SEARCH_DEBOUNCE_MS = 250;

/** Finds commits by message; Enter and Shift+Enter step through them in the graph. */
export function GitGraphSearchBox({
  inputRef,
  ...props
}: {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly query: string;
  readonly hitCount: number;
  readonly truncated: boolean;
  /** The selected commit's place among the hits, or -1. */
  readonly current: number;
  readonly pending: boolean;
  readonly error: string | null;
  readonly onQueryChange: (query: string) => void;
  readonly onStep: (direction: 1 | -1) => void;
}) {
  const gt = useGT();
  const [text, setText] = useState(props.query);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commit = (value: string) => {
    clearTimeout(timerRef.current);
    props.onQueryChange(value);
  };
  const searching = text.trim() !== "";
  const pending = props.pending || text.trim() !== props.query.trim();
  const count = props.truncated ? `${props.hitCount}+` : String(props.hitCount);
  return (
    <div className="flex h-7 min-w-0 max-w-64 flex-1 items-center gap-1 rounded-md border border-input bg-background ps-2 pe-0.5 text-xs focus-within:border-ring">
      <SearchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <input
        ref={inputRef}
        type="search"
        value={text}
        placeholder={gt`Search messages`}
        aria-label={gt`Search commit messages`}
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => props.onQueryChange(value), SEARCH_DEBOUNCE_MS);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            // A changed query searches first; the next Enter steps through its hits.
            if (text === props.query) props.onStep(event.shiftKey ? -1 : 1);
            else commit(text);
          } else if (event.key === "Escape" && searching) {
            event.preventDefault();
            event.stopPropagation();
            setText("");
            commit("");
          }
        }}
      />
      {searching ? (
        <>
          {props.error && !pending ? (
            <SharedTooltipTrigger
              render={<span className="shrink-0 text-destructive-foreground" />}
              label={props.error}
            >
              {gt`Error`}
            </SharedTooltipTrigger>
          ) : (
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {pending ? (
                <Spinner size="xs" tone="muted" />
              ) : props.current >= 0 ? (
                `${props.current + 1}/${count}`
              ) : (
                count
              )}
            </span>
          )}
          <Button
            type="button"
            size="icon-micro"
            variant="ghost"
            aria-label={gt`Previous match`}
            disabled={props.hitCount === 0}
            onClick={() => props.onStep(-1)}
          >
            <ChevronUpIcon />
          </Button>
          <Button
            type="button"
            size="icon-micro"
            variant="ghost"
            aria-label={gt`Next match`}
            disabled={props.hitCount === 0}
            onClick={() => props.onStep(1)}
          >
            <ChevronDownIcon />
          </Button>
          <Button
            type="button"
            size="icon-micro"
            variant="ghost"
            aria-label={gt`Clear search`}
            onClick={() => {
              setText("");
              commit("");
            }}
          >
            <XIcon />
          </Button>
        </>
      ) : null}
    </div>
  );
}
