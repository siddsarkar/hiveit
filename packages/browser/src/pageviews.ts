import type { HistoryLike, WindowLike } from "./events.ts";

/**
 * Calls `onChange` whenever the URL changes, including the pushState and
 * replaceState calls that client-side routers use and that fire no event of
 * their own. The patch is installed once and fully reverted by `stop()`, so
 * the SDK leaves no trace of itself behind.
 */
export function watchNavigation(scope: WindowLike, onChange: () => void): () => void {
  const history = scope.history;
  let lastUrl = scope.location?.href ?? "";

  const notifyIfChanged = (): void => {
    const current = scope.location?.href ?? "";
    if (current !== lastUrl) {
      lastUrl = current;
      onChange();
    }
  };

  const onPopState = (): void => notifyIfChanged();
  scope.addEventListener("popstate", onPopState);

  let restoreHistory = (): void => {};
  if (history !== undefined) {
    const original: Pick<HistoryLike, "pushState" | "replaceState"> = {
      pushState: history.pushState,
      replaceState: history.replaceState,
    };
    const patch = (method: "pushState" | "replaceState"): void => {
      history[method] = function patched(
        this: HistoryLike,
        ...args: Parameters<HistoryLike["pushState"]>
      ) {
        original[method].apply(this, args);
        // The router has already updated location by now; compare and report.
        notifyIfChanged();
      };
    };
    patch("pushState");
    patch("replaceState");
    restoreHistory = () => {
      history.pushState = original.pushState;
      history.replaceState = original.replaceState;
    };
  }

  return () => {
    scope.removeEventListener("popstate", onPopState);
    restoreHistory();
  };
}
