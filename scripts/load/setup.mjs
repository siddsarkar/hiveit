#!/usr/bin/env node
// Creates the projects the load scenarios write to and read from, one write key and
// one read key each, and stores them in scripts/load/out/keys.json (gitignored: it
// holds secrets). The per-key rate limit is why there are many: capacity runs spread
// their requests over all of them so the limiter is not what they measure.
//
//   HIVEIT_ADMIN_TOKEN=... node scripts/load/setup.mjs [http://localhost:3000] [--projects 20] [--prefix load] [--fresh]
//
// Re-running tops the file up to --projects for the same base URL; --fresh starts over.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  adminToken,
  ensureOutDir,
  fail,
  flagNumber,
  hostUrl,
  KEYS_FILE,
  parseArgs,
  request,
  waitForReady,
} from "./lib.mjs";

const { flags, positional } = parseArgs(process.argv.slice(2));
const baseUrl = hostUrl(positional);
const wanted = flagNumber(flags, "projects", 20);
const prefix = typeof flags.get("prefix") === "string" ? flags.get("prefix") : "load";
const token = adminToken();

await waitForReady(baseUrl);
ensureOutDir();

let existing = [];
if (!flags.has("fresh") && existsSync(KEYS_FILE)) {
  const previous = JSON.parse(readFileSync(KEYS_FILE, "utf8"));
  if (previous.base_url === baseUrl && Array.isArray(previous.projects)) {
    existing = previous.projects;
  }
}
if (existing.length >= wanted) {
  console.log(`setup: ${KEYS_FILE} already holds ${existing.length} projects for ${baseUrl}`);
  process.exit(0);
}

const created = [];
for (let index = existing.length; index < wanted; index += 1) {
  const name = `${prefix}-${String(index).padStart(2, "0")}-${Date.now().toString(36)}`;
  const response = await request(baseUrl, "/api/v1/admin/projects", {
    method: "POST",
    token,
    body: { name },
  });
  if (response.status !== 201) {
    fail(`create project ${name} returned ${response.status}: ${JSON.stringify(response.body)}`);
  }
  const writeKey = response.body.api_keys.find((key) => key.kind === "write")?.secret;
  const readKey = response.body.api_keys.find((key) => key.kind === "read")?.secret;
  if (!writeKey || !readKey) {
    fail(`project ${name} was created without both keys`);
  }
  created.push({
    index,
    id: response.body.project.id,
    name,
    write_key: writeKey,
    read_key: readKey,
  });
}

const projects = [...existing, ...created];
const file = { base_url: baseUrl, created_at: new Date().toISOString(), projects };
writeFileSync(KEYS_FILE, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
console.log(`setup: created ${created.length} projects, ${projects.length} in ${KEYS_FILE}`);
