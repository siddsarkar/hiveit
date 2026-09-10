import { createHash } from "node:crypto";
import { splitStatements } from "../sql.ts";
import { type Engine, type RuleCategory, rulesFor } from "./rules.ts";

export type { Engine, RuleCategory };

export interface MigrationInput {
  /** File name without directory, e.g. `0004_add_reports_kind.sql`. */
  readonly name: string;
  readonly sql: string;
}

/** What the base ref had: name -> sha256 of contents. Files here may not change. */
export type MigrationBaseline = ReadonlyMap<string, string>;

export interface Finding {
  readonly file: string;
  readonly line?: number;
  readonly rule: string;
  readonly category: RuleCategory;
  readonly message: string;
}

export interface LintOptions {
  readonly engine: Engine;
  readonly files: readonly MigrationInput[];
  readonly baseline?: MigrationBaseline;
}

const FILE_NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;
const ALLOW_MARKER = /^\s*--\s*hiveit-migration:\s*allow\s+(\S+)\s+because\s+(.*?)\s*$/gm;
const MIN_REASON_LENGTH = 12;

export function checksumOf(sql: string): string {
  return createHash("sha256").update(sql).digest("hex");
}

interface AllowMarker {
  readonly rule: string;
  readonly reason: string;
  readonly line: number;
}

function parseAllowMarkers(sql: string): AllowMarker[] {
  const markers: AllowMarker[] = [];
  for (const match of sql.matchAll(ALLOW_MARKER)) {
    markers.push({
      rule: match[1] ?? "",
      reason: match[2] ?? "",
      line: sql.slice(0, match.index).split("\n").length,
    });
  }
  return markers;
}

/**
 * Lints one engine's migration directory. Pure: hand it file contents and,
 * optionally, what the base ref contained, and it returns findings. Empty
 * findings means the migrations may ship.
 */
export function lintMigrations(options: LintOptions): Finding[] {
  const findings: Finding[] = [];
  const rules = rulesFor(options.engine);
  const known = new Set(rules.map((rule) => rule.id));

  // Naming and numbering are about the set as a whole.
  const numbered: Array<{ name: string; number: number }> = [];
  for (const file of options.files) {
    const match = FILE_NAME.exec(file.name);
    if (match === null) {
      findings.push({
        file: file.name,
        rule: "naming",
        category: "error",
        message: "must be named NNNN_snake_case_description.sql",
      });
      continue;
    }
    numbered.push({ name: file.name, number: Number(match[1]) });
  }
  numbered.sort((a, b) => a.number - b.number || a.name.localeCompare(b.name));
  for (const [index, entry] of numbered.entries()) {
    const previous = numbered[index - 1];
    if (previous !== undefined && previous.number === entry.number) {
      findings.push({
        file: entry.name,
        rule: "sequence-duplicate",
        category: "error",
        message: `shares number ${pad(entry.number)} with ${previous.name}`,
      });
    } else if (entry.number !== (previous?.number ?? 0) + 1) {
      findings.push({
        file: entry.name,
        rule: "sequence-gap",
        category: "error",
        message: `expected number ${pad((previous?.number ?? 0) + 1)}; migrations are contiguous from 0001`,
      });
    }
  }

  // Applied migrations are immutable, and new ones must sort after them.
  if (options.baseline !== undefined) {
    const present = new Map(options.files.map((file) => [file.name, file]));
    let highestBaseline = 0;
    for (const [name, checksum] of options.baseline) {
      const match = FILE_NAME.exec(name);
      if (match !== null) {
        highestBaseline = Math.max(highestBaseline, Number(match[1]));
      }
      const current = present.get(name);
      if (current === undefined) {
        findings.push({
          file: name,
          rule: "immutable-deleted",
          category: "error",
          message: "was already committed and may have been applied; migrations are never deleted",
        });
      } else if (checksumOf(current.sql) !== checksum) {
        findings.push({
          file: name,
          rule: "immutable-modified",
          category: "error",
          message:
            "was already committed and may have been applied; write a new migration instead of editing this one",
        });
      }
    }
    for (const entry of numbered) {
      if (!options.baseline.has(entry.name) && entry.number <= highestBaseline) {
        findings.push({
          file: entry.name,
          rule: "sequence-out-of-order",
          category: "error",
          message: `new migrations must be numbered after ${pad(highestBaseline)}, the latest already committed`,
        });
      }
    }
  }

  // Statement rules, per file, with allow markers.
  for (const file of options.files) {
    const markers = parseAllowMarkers(file.sql);
    const usedMarkers = new Set<string>();
    for (const marker of markers) {
      const rule = rules.find((candidate) => candidate.id === marker.rule);
      if (!known.has(marker.rule)) {
        findings.push({
          file: file.name,
          line: marker.line,
          rule: "allow-marker-unknown-rule",
          category: "error",
          message: `no rule named "${marker.rule}" for ${options.engine}; known: ${[...known].join(", ")}`,
        });
      } else if (rule?.category === "error") {
        findings.push({
          file: file.name,
          line: marker.line,
          rule: "allow-marker-not-allowable",
          category: "error",
          message: `"${marker.rule}" is a hard error and cannot be allowed`,
        });
      }
      if (marker.reason.length < MIN_REASON_LENGTH) {
        findings.push({
          file: file.name,
          line: marker.line,
          rule: "allow-marker-reason",
          category: "error",
          message: `give a real reason after "because" (at least ${MIN_REASON_LENGTH} characters)`,
        });
      }
    }

    const statements = splitStatements(file.sql);
    if (options.engine === "clickhouse" && statements.length !== 1) {
      findings.push({
        file: file.name,
        rule: "single-statement",
        category: "error",
        message: `contains ${statements.length} statements; ClickHouse runs one per file`,
      });
    }
    for (const statement of statements) {
      for (const rule of rules) {
        if (!rule.matches(statement.normalized)) {
          continue;
        }
        const allowed =
          rule.category === "contract" && markers.some((marker) => marker.rule === rule.id);
        if (allowed) {
          usedMarkers.add(rule.id);
          continue;
        }
        findings.push({
          file: file.name,
          line: statement.line,
          rule: rule.id,
          category: rule.category,
          message:
            rule.category === "contract"
              ? `${rule.description}; if this contract step is intended, add "-- hiveit-migration: allow ${rule.id} because <reason>" and ship it through the restricted pipeline`
              : rule.description,
        });
      }
    }
    for (const marker of markers) {
      const rule = rules.find((candidate) => candidate.id === marker.rule);
      // An unallowable marker was already reported; only contract markers can be "unused".
      if (rule?.category === "contract" && !usedMarkers.has(marker.rule)) {
        findings.push({
          file: file.name,
          line: marker.line,
          rule: "allow-marker-unused",
          category: "error",
          message: `allows "${marker.rule}" but no statement triggers it; remove the marker`,
        });
      }
    }
  }

  return findings.sort(
    (a, b) =>
      a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0) || a.rule.localeCompare(b.rule),
  );
}

function pad(number: number): string {
  return String(number).padStart(4, "0");
}
