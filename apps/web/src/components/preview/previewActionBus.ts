export type PreviewAction =
  | "toggle-panel"
  | "refresh"
  | "back"
  | "forward"
  | "focus-url"
  | "zoom-in"
  | "zoom-out"
  | "reset-zoom"
  | "find";

const EVENT_NAME = "t3code:preview-action";

/**
 * An action for the right panel of one window: `view`, which is this page's unless a thread
 * pop-out sends or hears it. Each window's panel belongs to a different thread.
 */
export function dispatchPreviewAction(action: PreviewAction, view?: Window): void {
  if (typeof window === "undefined") return;
  (view ?? window).dispatchEvent(new CustomEvent<PreviewAction>(EVENT_NAME, { detail: action }));
}

export function subscribePreviewAction(
  listener: (action: PreviewAction) => void,
  view?: Window,
): () => void {
  if (typeof window === "undefined") return () => {};
  const target = view ?? window;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<PreviewAction>).detail;
    if (typeof detail === "string") listener(detail);
  };
  target.addEventListener(EVENT_NAME, handler);
  return () => target.removeEventListener(EVENT_NAME, handler);
}

// Fork: side-by-side browsers.
const NAVIGATE_EVENT_NAME = "t3code:preview-navigate";
const WEBVIEW_FOCUS_EVENT_NAME = "t3code:preview-webview-focus";

interface PreviewNavigateRequest {
  readonly tabId: string;
  readonly url: string;
}

/** Asks the browser view showing `tabId` to open `url`, as if it were typed in its address bar. */
export function requestPreviewNavigate(request: PreviewNavigateRequest): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT_NAME, { detail: request }));
}

export function subscribePreviewNavigate(
  listener: (request: PreviewNavigateRequest) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => listener((event as CustomEvent<PreviewNavigateRequest>).detail);
  window.addEventListener(NAVIGATE_EVENT_NAME, handler);
  return () => window.removeEventListener(NAVIGATE_EVENT_NAME, handler);
}

/** A page's webview took focus; its clicks never reach the panel's DOM. */
export function announcePreviewWebviewFocus(tabId: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(WEBVIEW_FOCUS_EVENT_NAME, { detail: tabId }));
}

export function subscribePreviewWebviewFocus(listener: (tabId: string) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => listener((event as CustomEvent<string>).detail);
  window.addEventListener(WEBVIEW_FOCUS_EVENT_NAME, handler);
  return () => window.removeEventListener(WEBVIEW_FOCUS_EVENT_NAME, handler);
}
