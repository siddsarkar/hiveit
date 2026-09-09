import { integrationEnv } from "./env.ts";

/** Fail fast with a clear message instead of every file timing out on a missing database. */
export default function setup(): void {
  integrationEnv();
}
