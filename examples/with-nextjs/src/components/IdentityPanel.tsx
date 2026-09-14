"use client";

import { useAnalytics } from "@hiveit/next/client";
import { type FormEvent, useState } from "react";
import { useHydrated } from "./useHydrated.ts";

export function IdentityPanel() {
  const analytics = useAnalytics();
  const hydrated = useHydrated();
  // The id lives in localStorage, so it is only known after hydration; a render
  // counter forces a re-read after identify/reset change it.
  const [, rerender] = useState(0);
  const [email, setEmail] = useState("");

  function onIdentify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = email.trim();
    if (trimmed.length === 0) {
      return;
    }
    analytics.identify(trimmed, { email: trimmed });
    rerender((n) => n + 1);
  }

  function onReset() {
    analytics.reset();
    rerender((n) => n + 1);
  }

  return (
    <>
      <form onSubmit={onIdentify}>
        <input
          type="email"
          name="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          data-hiveit-no-capture
        />
        <button type="submit">Identify</button>
        <button type="button" className="secondary" onClick={onReset}>
          Reset (log out)
        </button>
      </form>
      <p className="status">
        {hydrated ? (
          <>
            distinct id <code>{analytics.distinctId}</code>{" "}
            {analytics.isIdentified ? "(identified)" : "(anonymous)"}
          </>
        ) : (
          "distinct id: loading"
        )}
      </p>
    </>
  );
}
