import { createHiveitRoute } from "@hiveit/next";

/**
 * The one route browsers post to. Events travel first-party to this app, and
 * the handler forwards them to the hiveit service with the write key, so no
 * key ever ships to the browser and no ad blocker sees a third-party host.
 */
export const { POST } = createHiveitRoute({
  target: process.env.HIVEIT_URL ?? "http://localhost:3000",
  apiKey: process.env.HIVEIT_WRITE_KEY,
});
