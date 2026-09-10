import { describe, expect, it } from "vitest";
import { splitStatements, stripSqlNoise } from "./sql.ts";

describe("stripSqlNoise", () => {
  it("blanks comments and literal contents in place, keeping newlines and quotes", () => {
    const sql = [
      "-- DROP TABLE in a comment",
      "CREATE TABLE t (name text DEFAULT 'DROP TABLE x; -- not a comment');",
      "/* multi",
      "   line DROP */ SELECT 1;",
    ].join("\n");
    const stripped = stripSqlNoise(sql);
    // Same length and line count as the input, so positions map back to the file.
    expect(stripped).toHaveLength(sql.length);
    expect(stripped.split("\n")).toHaveLength(4);
    expect(stripped).not.toContain("DROP TABLE");
    expect(stripped).toMatch(/DEFAULT ' +'\);/);
    expect(stripped).toContain("SELECT 1;");
  });

  it("treats a doubled quote as an escaped quote inside a literal", () => {
    const stripped = stripSqlNoise("SELECT 'it''s; here', 2");
    expect(stripped).toMatch(/^SELECT ' +', 2$/);
    // The semicolon inside the literal must not survive to split a statement.
    expect(stripped).not.toContain(";");
  });

  it("blanks dollar-quoted bodies and tolerates unterminated constructs", () => {
    const block = stripSqlNoise("DO $$ BEGIN DROP TABLE x; END $$; SELECT 1");
    expect(block).not.toContain("DROP TABLE");
    expect(block).toMatch(/^DO +; SELECT 1$/);
    expect(stripSqlNoise("/* never closed DROP")).toBe(" ".repeat(20));
    expect(stripSqlNoise("'never closed")).toBe(`'${" ".repeat(12)}'`);
  });
});

describe("splitStatements", () => {
  it("splits on top-level semicolons only and records the starting line", () => {
    const sql = [
      "-- header",
      "CREATE TABLE a (",
      "  f text CHECK (f IN ('x;y', 'z'))",
      ");",
      "",
      "CREATE INDEX a_f ON a (f);",
      "ALTER TABLE a ADD COLUMN g int",
    ].join("\n");
    const statements = splitStatements(sql);
    expect(statements.map((statement) => statement.line)).toEqual([2, 6, 7]);
    expect(statements[0]?.normalized).toBe("CREATE TABLE A ( F TEXT CHECK (F IN ('', '')) )");
    expect(statements[2]?.normalized).toBe("ALTER TABLE A ADD COLUMN G INT");
  });

  it("returns nothing for comment-only input", () => {
    expect(splitStatements("-- nothing here\n\n/* or here */")).toEqual([]);
  });
});
