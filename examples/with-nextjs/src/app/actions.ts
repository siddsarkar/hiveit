"use server";

import { createClient } from "@hiveit/next/server";

export interface PlaceOrderResult {
  readonly ok: boolean;
  readonly message: string;
}

/**
 * A server action that tracks from the server: the place where the write key
 * is safe and where you know the outcome the browser cannot see. A client per
 * request and an explicit `flush()`, because a serverless function can be
 * frozen the moment it responds.
 */
export async function placeOrder(
  _previous: PlaceOrderResult | null,
  formData: FormData,
): Promise<PlaceOrderResult> {
  const distinctId = formData.get("distinct_id");
  const plan = formData.get("plan");
  if (typeof distinctId !== "string" || distinctId.length === 0 || typeof plan !== "string") {
    return { ok: false, message: "Missing distinct id or plan" };
  }

  const problems: string[] = [];
  const client = createClient({
    endpoint: `${process.env.HIVEIT_URL ?? "http://localhost:3000"}/e`,
    apiKey: process.env.HIVEIT_WRITE_KEY ?? "",
    onError: (error) => problems.push(error.message),
  });
  client.capture({
    event: "order_placed",
    distinctId,
    properties: { plan, total: plan === "pro" ? 4200 : 0, source: "server_action" },
  });
  await client.flush();

  return problems.length === 0
    ? { ok: true, message: `order_placed recorded for ${distinctId} (${plan})` }
    : { ok: false, message: `order_placed was not delivered: ${problems.join("; ")}` };
}
