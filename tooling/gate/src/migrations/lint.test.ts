import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checksumOf, type Finding, lintMigrations, type MigrationInput } from "./lint.ts";
import { CLICKHOUSE_RULES, POSTGRES_RULES } from "./rules.ts";

const file = (name: string, sql: string): MigrationInput => ({ name, sql });
const rulesOf = (findings: Finding[]) => findings.map((finding) => finding.rule);

function postgres(...files: MigrationInput[]): Finding[] {
  return lintMigrations({ engine: "postgres", files });
}

function clickhouse(...files: MigrationInput[]): Finding[] {
  return lintMigrations({ engine: "clickhouse", files });
}

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

function realMigrations(engine: "postgres" | "clickhouse"): MigrationInput[] {
  const dir = join(REPO_ROOT, "apps", "api", "migrations", engine);
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => file(name, readFileSync(join(dir, name), "utf8")));
}

describe("the repository's own migrations", () => {
  it("pass every rule, so the gate starts green", () => {
    expect(lintMigrations({ engine: "postgres", files: realMigrations("postgres") })).toEqual([]);
    expect(lintMigrations({ engine: "clickhouse", files: realMigrations("clickhouse") })).toEqual(
      [],
    );
  });
});

describe("naming and sequence", () => {
  it("requires NNNN_snake_case.sql, contiguous from 0001, no duplicates", () => {
    const findings = postgres(
      file("0001_a.sql", "CREATE TABLE a (id int);"),
      file("0001_b.sql", "CREATE TABLE b (id int);"),
      file("0003_c.sql", "CREATE TABLE c (id int);"),
      file("4_bad.sql", "CREATE TABLE d (id int);"),
      file("0005_Bad-Name.sql", "CREATE TABLE e (id int);"),
    );
    expect(findings.map((finding) => [finding.file, finding.rule])).toEqual([
      ["0001_b.sql", "sequence-duplicate"],
      ["0003_c.sql", "sequence-gap"],
      ["0005_Bad-Name.sql", "naming"],
      ["4_bad.sql", "naming"],
    ]);
    expect(postgres(file("0002_first.sql", "CREATE TABLE a (id int);"))[0]?.rule).toBe(
      "sequence-gap",
    );
  });
});

describe("immutability against a baseline", () => {
  const committed = file("0001_a.sql", "CREATE TABLE a (id int);");
  const baseline = new Map([[committed.name, checksumOf(committed.sql)]]);

  it("accepts unchanged files plus new ones numbered after them", () => {
    const findings = lintMigrations({
      engine: "postgres",
      files: [committed, file("0002_b.sql", "CREATE TABLE b (id int);")],
      baseline,
    });
    expect(findings).toEqual([]);
  });

  it("rejects edits, deletions and out-of-order additions", () => {
    const edited = lintMigrations({
      engine: "postgres",
      files: [file("0001_a.sql", "CREATE TABLE a (id int, extra int);")],
      baseline,
    });
    expect(rulesOf(edited)).toEqual(["immutable-modified"]);

    const deleted = lintMigrations({ engine: "postgres", files: [], baseline });
    expect(rulesOf(deleted)).toEqual(["immutable-deleted"]);

    const reordered = lintMigrations({
      engine: "postgres",
      files: [file("0001_z.sql", "CREATE TABLE z (id int);"), file("0002_a.sql", committed.sql)],
      baseline: new Map([["0002_a.sql", checksumOf(committed.sql)]]),
    });
    expect(rulesOf(reordered)).toContain("sequence-out-of-order");
  });
});

describe("postgres expand/contract rules", () => {
  it.each([
    ["drop-table", "DROP TABLE old;"],
    ["drop-column", "ALTER TABLE t DROP COLUMN legacy;"],
    ["drop-column", "ALTER TABLE t DROP IF EXISTS legacy;"],
    ["drop-constraint", "ALTER TABLE t DROP CONSTRAINT t_check;"],
    ["drop-object", "DROP INDEX t_idx;"],
    ["drop-object", "DROP SEQUENCE s;"],
    ["rename", "ALTER TABLE t RENAME TO u;"],
    ["rename", "ALTER TABLE t RENAME COLUMN a TO b;"],
    ["alter-column-type", "ALTER TABLE t ALTER COLUMN a TYPE bigint;"],
    ["alter-column-type", "ALTER TABLE t ALTER a SET DATA TYPE text;"],
    ["set-not-null", "ALTER TABLE t ALTER COLUMN a SET NOT NULL;"],
    ["add-column-not-null-without-default", "ALTER TABLE t ADD COLUMN a text NOT NULL;"],
    ["add-validated-constraint", "ALTER TABLE t ADD CONSTRAINT c CHECK (a > 0);"],
    ["add-validated-constraint", "ALTER TABLE t ADD UNIQUE (a);"],
    ["truncate", "TRUNCATE t;"],
    ["data-mutation", "DELETE FROM t WHERE a = 1;"],
    ["data-mutation", "UPDATE t SET a = 1;"],
  ])("flags %s for `%s`", (rule, sql) => {
    const findings = postgres(file("0001_x.sql", sql));
    expect(rulesOf(findings)).toEqual([rule]);
    expect(findings[0]?.category).toBe("contract");
    expect(findings[0]?.message).toContain(`allow ${rule} because`);
  });

  it.each([
    "CREATE TABLE t (id uuid PRIMARY KEY, name text NOT NULL DEFAULT '');",
    "ALTER TABLE t ADD COLUMN a text;",
    "ALTER TABLE t ADD COLUMN a text NOT NULL DEFAULT '';",
    "ALTER TABLE t ADD COLUMN a int GENERATED ALWAYS AS IDENTITY NOT NULL;",
    "ALTER TABLE t ALTER COLUMN a DROP NOT NULL;",
    "ALTER TABLE t ALTER COLUMN a DROP DEFAULT;",
    "ALTER TABLE t ADD CONSTRAINT c CHECK (a > 0) NOT VALID;",
    "ALTER TABLE t VALIDATE CONSTRAINT c;",
    "CREATE INDEX t_a ON t (a);",
    "CREATE SEQUENCE s;",
    "-- DROP TABLE mentioned in a comment only\nCREATE TABLE t (note text DEFAULT 'DROP TABLE');",
  ])("accepts the expand step `%s`", (sql) => {
    expect(postgres(file("0001_x.sql", sql))).toEqual([]);
  });

  it("never allows transaction control", () => {
    const findings = postgres(file("0001_x.sql", "BEGIN; CREATE TABLE t (id int); COMMIT;"));
    expect(rulesOf(findings)).toEqual(["transaction-control", "transaction-control"]);
    expect(findings[0]?.category).toBe("error");
  });

  it("reports the statement's line", () => {
    const findings = postgres(file("0001_x.sql", "CREATE TABLE t (id int);\n\n\nDROP TABLE old;"));
    expect(findings[0]?.line).toBe(4);
  });
});

describe("allow markers", () => {
  it("lets a contract step through when it carries a reason", () => {
    const sql = [
      "-- hiveit-migration: allow drop-table because the table was replaced by events_v2 two releases ago",
      "DROP TABLE events_v1;",
    ].join("\n");
    expect(postgres(file("0001_x.sql", sql))).toEqual([]);
  });

  it("rejects markers with no real reason, unknown rules, unallowable rules and unused markers", () => {
    const findings = postgres(
      file(
        "0001_x.sql",
        [
          "-- hiveit-migration: allow drop-table because ok",
          "-- hiveit-migration: allow made-up-rule because this rule does not exist at all",
          "-- hiveit-migration: allow transaction-control because I really want to",
          "-- hiveit-migration: allow truncate because nothing here truncates anything",
          "DROP TABLE old;",
        ].join("\n"),
      ),
    );
    expect(rulesOf(findings).sort()).toEqual(
      [
        "allow-marker-reason",
        "allow-marker-unknown-rule",
        "allow-marker-not-allowable",
        "allow-marker-unused",
      ].sort(),
    );
    // The reasonless marker still counts as an allow: the reason finding is the only complaint.
    expect(rulesOf(findings)).not.toContain("drop-table");
  });
});

describe("clickhouse rules", () => {
  it.each([
    "CREATE TABLE IF NOT EXISTS t (id UUID) ENGINE = MergeTree ORDER BY id",
    "CREATE MATERIALIZED VIEW IF NOT EXISTS v TO t AS SELECT 1",
    "ALTER TABLE t ADD COLUMN IF NOT EXISTS a String",
    "ALTER TABLE t ON CLUSTER c ADD INDEX IF NOT EXISTS i a TYPE minmax",
    "ALTER TABLE t MODIFY TTL timestamp + INTERVAL 90 DAY",
    "ALTER TABLE t MODIFY SETTING index_granularity = 8192",
    "CREATE OR REPLACE VIEW v AS SELECT 1",
  ])("accepts the idempotent form `%s`", (sql) => {
    expect(clickhouse(file("0001_x.sql", sql))).toEqual([]);
  });

  it("rejects statements that are not safe to run twice", () => {
    for (const sql of [
      "CREATE TABLE t (id UUID) ENGINE = MergeTree ORDER BY id",
      "ALTER TABLE t ADD COLUMN a String",
      "INSERT INTO t VALUES (1)",
    ]) {
      const findings = clickhouse(file("0001_x.sql", sql));
      expect(rulesOf(findings)).toContain("idempotent");
      expect(findings.find((finding) => finding.rule === "idempotent")?.category).toBe("error");
    }
  });

  it("requires exactly one statement per file", () => {
    const findings = clickhouse(
      file(
        "0001_x.sql",
        "CREATE TABLE IF NOT EXISTS a (id UUID) ENGINE = MergeTree ORDER BY id; CREATE TABLE IF NOT EXISTS b (id UUID) ENGINE = MergeTree ORDER BY id",
      ),
    );
    expect(rulesOf(findings)).toEqual(["single-statement"]);
    expect(rulesOf(clickhouse(file("0001_x.sql", "-- empty")))).toEqual(["single-statement"]);
  });

  it.each([
    ["drop-table", "DROP TABLE IF EXISTS t"],
    ["drop-column", "ALTER TABLE t DROP COLUMN IF EXISTS a"],
    ["modify-column", "ALTER TABLE t MODIFY COLUMN a UInt64"],
  ])("flags the idempotent-but-contract form %s", (rule, sql) => {
    expect(rulesOf(clickhouse(file("0001_x.sql", sql)))).toEqual([rule]);
  });

  it.each([
    ["rename", "RENAME TABLE a TO b"],
    ["mutation", "ALTER TABLE t DELETE WHERE 1"],
    ["mutation", "TRUNCATE TABLE t"],
  ])("flags %s alongside the idempotency error", (rule, sql) => {
    expect(rulesOf(clickhouse(file("0001_x.sql", sql)))).toEqual(
      expect.arrayContaining([rule, "idempotent"]),
    );
  });
});

describe("rule tables", () => {
  it("have unique ids per engine", () => {
    for (const rules of [POSTGRES_RULES, CLICKHOUSE_RULES]) {
      const ids = rules.map((rule) => rule.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
