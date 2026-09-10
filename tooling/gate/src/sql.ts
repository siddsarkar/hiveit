/**
 * Just enough SQL lexing for a linter: comments and string contents are
 * blanked (keeping line structure), then statements are split on top-level
 * semicolons. Rules then match against normalised statement text without
 * ever being fooled by a keyword inside a comment or a literal.
 */

/** Replaces comments with spaces and string contents with empty literals, preserving newlines. */
export function stripSqlNoise(sql: string): string {
  let out = "";
  let index = 0;
  while (index < sql.length) {
    const char = sql[index] ?? "";
    const next = sql[index + 1] ?? "";
    if (char === "-" && next === "-") {
      // Line comment: keep the newline so line numbers survive.
      while (index < sql.length && sql[index] !== "\n") {
        out += " ";
        index += 1;
      }
      continue;
    }
    if (char === "/" && next === "*") {
      const end = sql.indexOf("*/", index + 2);
      const stop = end === -1 ? sql.length : end + 2;
      for (; index < stop; index += 1) {
        out += sql[index] === "\n" ? "\n" : " ";
      }
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      // A quoted literal or identifier: keep the quotes, blank the inside.
      out += char;
      index += 1;
      while (index < sql.length) {
        const inner = sql[index] ?? "";
        if (inner === char && sql[index + 1] === char) {
          // Doubled quote is an escaped quote.
          index += 2;
          continue;
        }
        if (inner === char) {
          break;
        }
        out += inner === "\n" ? "\n" : " ";
        index += 1;
      }
      out += char;
      index += 1;
      continue;
    }
    if (char === "$" && next === "$") {
      // Dollar-quoted body (functions, DO blocks): blank it wholesale.
      const end = sql.indexOf("$$", index + 2);
      const stop = end === -1 ? sql.length : end + 2;
      for (; index < stop; index += 1) {
        out += sql[index] === "\n" ? "\n" : " ";
      }
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

export interface Statement {
  /** Whitespace-collapsed, upper-cased, comment- and literal-free text for matching. */
  readonly normalized: string;
  /** 1-based line where the statement starts in the original file. */
  readonly line: number;
}

/** Splits noise-stripped SQL into statements on top-level semicolons. */
export function splitStatements(sql: string): Statement[] {
  const stripped = stripSqlNoise(sql);
  const statements: Statement[] = [];
  let start = 0;
  let depth = 0;
  const flush = (end: number): void => {
    const raw = stripped.slice(start, end);
    // Blanked literals collapse to '' so rules see the shape, not the length.
    const normalized = raw.replace(/'\s*'/g, "''").replace(/\s+/g, " ").trim().toUpperCase();
    if (normalized.length > 0) {
      const leading = raw.length - raw.trimStart().length;
      const line = stripped.slice(0, start + leading).split("\n").length;
      statements.push({ normalized, line });
    }
  };
  for (let index = 0; index < stripped.length; index += 1) {
    const char = stripped[index];
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth = Math.max(0, depth - 1);
    } else if (char === ";" && depth === 0) {
      flush(index);
      start = index + 1;
    }
  }
  flush(stripped.length);
  return statements;
}
