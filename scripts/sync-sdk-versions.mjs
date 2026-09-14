// Keeps each SDK's src/version.ts equal to its package.json version.
//
// The SDKs report their version to the service in every batch, and version.test.ts
// fails when the two drift. `changeset version` only edits package.json, so the
// root "version-packages" script runs this right after it. Pass --check to fail
// instead of writing, which is what the release workflow does.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const check = process.argv.includes("--check");
const packagesDir = fileURLToPath(new URL("../packages/", import.meta.url));
let drift = 0;

for (const name of readdirSync(packagesDir)) {
  const dir = join(packagesDir, name);
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  } catch {
    continue;
  }
  const file = join(dir, "src", "version.ts");
  let current;
  try {
    current = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  const next = current.replace(
    /export const VERSION = "[^"]*";/,
    `export const VERSION = "${manifest.version}";`,
  );
  if (next === current) continue;
  drift += 1;
  if (check) {
    console.error(
      `${manifest.name}: src/version.ts does not match package.json (${manifest.version})`,
    );
  } else {
    writeFileSync(file, next);
    console.log(`${manifest.name}: src/version.ts -> ${manifest.version}`);
  }
}

if (check && drift > 0) process.exit(1);
if (drift === 0) console.log("SDK versions are in sync.");
