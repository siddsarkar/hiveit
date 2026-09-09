import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checksumOf, MigrationError, planMigrations, readMigrationFiles } from "./files.ts";

const directories: string[] = [];

async function directoryWith(files: Record<string, string>): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "hiveit-migrations-"));
  directories.push(directory);
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(directory, name), content, "utf8");
  }
  return directory;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe("readMigrationFiles", () => {
  it("reads .sql files in lexical order with checksums, ignoring other files", async () => {
    const directory = await directoryWith({
      "0002_second.sql": "SELECT 2",
      "0001_first.sql": "SELECT 1",
      "README.md": "not a migration",
    });
    const migrations = await readMigrationFiles(directory);
    expect(migrations.map((migration) => migration.name)).toEqual([
      "0001_first.sql",
      "0002_second.sql",
    ]);
    expect(migrations[0]?.checksum).toBe(checksumOf("SELECT 1"));
  });

  it("rejects file names outside the convention", async () => {
    const directory = await directoryWith({ "1_First-Thing.sql": "SELECT 1" });
    await expect(readMigrationFiles(directory)).rejects.toBeInstanceOf(MigrationError);
  });
});

describe("planMigrations", () => {
  const first = { name: "0001_a.sql", sql: "A", checksum: checksumOf("A") };
  const second = { name: "0002_b.sql", sql: "B", checksum: checksumOf("B") };

  it("returns only migrations that have not been applied", () => {
    expect(planMigrations([first, second], new Map([[first.name, first.checksum]]))).toEqual([
      second,
    ]);
    expect(planMigrations([first, second], new Map())).toEqual([first, second]);
  });

  it("fails when an applied migration was edited", () => {
    expect(() => planMigrations([first], new Map([[first.name, checksumOf("A edited")]]))).toThrow(
      MigrationError,
    );
  });
});
