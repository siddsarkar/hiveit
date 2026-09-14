"use client";

import { useAnalytics } from "@hiveit/next/client";
import { useActionState } from "react";
import { placeOrder } from "../app/actions.ts";
import { useHydrated } from "./useHydrated.ts";

export function CheckoutForm() {
  const analytics = useAnalytics();
  const hydrated = useHydrated();
  const [result, action, pending] = useActionState(placeOrder, null);

  return (
    <>
      <form action={action} onSubmit={() => analytics.track("checkout_started", { plan: "pro" })}>
        {/* The browser's id travels with the form so the server event lands on the same person. */}
        <input type="hidden" name="distinct_id" value={hydrated ? analytics.distinctId : ""} />
        <input type="hidden" name="plan" value="pro" />
        <button type="submit" disabled={pending || !hydrated}>
          {pending ? "Placing order…" : "Buy Pro"}
        </button>
      </form>
      {result !== null && <p className="status">{result.message}</p>}
    </>
  );
}
