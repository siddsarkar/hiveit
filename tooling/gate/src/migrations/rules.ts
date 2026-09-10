/**
 * What a migration may and may not do, as named rules. The premise is
 * expand/contract: a migration that ships with a deploy must keep the
 * previous version of the code working, because the old and the new version
 * overlap during a rollout and a rollback re-runs the old code against the
 * new schema. Anything that breaks that is a `contract` step, which needs an
 * explicit allow marker with a reason and, in the agent pipeline, a
 * restricted ticket. `error` rules can never be allowed.
 */

export type Engine = "postgres" | "clickhouse";
export type RuleCategory = "contract" | "error";

export interface Rule {
  readonly id: string;
  readonly category: RuleCategory;
  readonly description: string;
  /** Matches against the normalised (upper-cased, noise-free) statement text. */
  readonly matches: (statement: string) => boolean;
}

const re = (pattern: RegExp) => (statement: string) => pattern.test(statement);

export const POSTGRES_RULES: readonly Rule[] = [
  {
    id: "transaction-control",
    category: "error",
    description: "the runner wraps every migration in its own transaction",
    matches: re(/^(BEGIN|START TRANSACTION|COMMIT|ROLLBACK|END)\b/),
  },
  {
    id: "drop-table",
    category: "contract",
    description: "drops a table the previous version may still read or write",
    matches: re(/^DROP TABLE\b/),
  },
  {
    id: "drop-column",
    category: "contract",
    description: "drops a column the previous version may still read or write",
    matches: re(
      /^ALTER TABLE .*\bDROP (?!CONSTRAINT\b|DEFAULT\b|NOT NULL\b|IDENTITY\b|EXPRESSION\b)(COLUMN )?(IF EXISTS )?\S+/,
    ),
  },
  {
    id: "drop-constraint",
    category: "contract",
    description: "removes a guarantee the previous version relies on",
    matches: re(/^ALTER TABLE .*\bDROP CONSTRAINT\b/),
  },
  {
    id: "drop-object",
    category: "contract",
    description: "drops an index, view, sequence, type, function or schema still in use",
    matches: re(/^DROP (INDEX|VIEW|MATERIALIZED VIEW|SEQUENCE|TYPE|FUNCTION|SCHEMA|TRIGGER)\b/),
  },
  {
    id: "rename",
    category: "contract",
    description: "renames something the previous version addresses by its old name",
    matches: re(/^ALTER (TABLE|INDEX|SEQUENCE|VIEW|TYPE) .*\bRENAME\b/),
  },
  {
    id: "alter-column-type",
    category: "contract",
    description: "changes a column type, which rewrites the table and can break old readers",
    matches: re(/^ALTER TABLE .*\bALTER (COLUMN )?\S+ (SET DATA )?TYPE\b/),
  },
  {
    id: "set-not-null",
    category: "contract",
    description: "adds NOT NULL to an existing column, rejecting inserts from the previous version",
    matches: re(/^ALTER TABLE .*\bSET NOT NULL\b/),
  },
  {
    id: "add-column-not-null-without-default",
    category: "contract",
    description:
      "adds a NOT NULL column with no default, so inserts from the previous version fail",
    matches: (statement) =>
      /^ALTER TABLE .*\bADD (COLUMN )?/.test(statement) &&
      /\bNOT NULL\b/.test(statement) &&
      !/\bDEFAULT\b/.test(statement) &&
      !/\bGENERATED\b/.test(statement),
  },
  {
    id: "add-validated-constraint",
    category: "contract",
    description:
      "adds a constraint that is validated immediately; use NOT VALID, then VALIDATE in a later migration",
    matches: (statement) =>
      /^ALTER TABLE .*\bADD (CONSTRAINT \S+ )?(CHECK|FOREIGN KEY|UNIQUE|PRIMARY KEY|EXCLUDE)\b/.test(
        statement,
      ) && !/\bNOT VALID\b/.test(statement),
  },
  {
    id: "truncate",
    category: "contract",
    description: "destroys data",
    matches: re(/^TRUNCATE\b/),
  },
  {
    id: "data-mutation",
    category: "contract",
    description:
      "changes rows inside the migration transaction; backfills belong in a job, not a boot-time migration",
    matches: re(/^(DELETE FROM|UPDATE)\b/),
  },
];

/** Statement shapes ClickHouse can safely re-run; everything else is a non-idempotent error. */
const CLICKHOUSE_IDEMPOTENT_FORMS = [
  /^CREATE (TABLE|DATABASE|DICTIONARY|VIEW|MATERIALIZED VIEW) IF NOT EXISTS\b/,
  /^CREATE OR REPLACE (VIEW|DICTIONARY|FUNCTION)\b/,
  /^ALTER TABLE \S+ (ON CLUSTER \S+ )?(ADD (COLUMN|INDEX|PROJECTION) IF NOT EXISTS|DROP (COLUMN|INDEX|PROJECTION) IF EXISTS|MODIFY (COLUMN|SETTING|TTL|ORDER BY|COMMENT)|COMMENT COLUMN|MATERIALIZE)\b/,
  /^DROP (TABLE|VIEW|DICTIONARY|DATABASE) IF EXISTS\b/,
];

export const CLICKHOUSE_RULES: readonly Rule[] = [
  {
    id: "idempotent",
    category: "error",
    description:
      "must be safe to run twice: CREATE ... IF NOT EXISTS, ALTER TABLE ... ADD/DROP ... IF (NOT) EXISTS or MODIFY, DROP ... IF EXISTS",
    matches: (statement) => !CLICKHOUSE_IDEMPOTENT_FORMS.some((form) => form.test(statement)),
  },
  {
    id: "drop-table",
    category: "contract",
    description: "drops a table the previous version may still query",
    matches: re(/^DROP (TABLE|VIEW|DICTIONARY|DATABASE)\b/),
  },
  {
    id: "drop-column",
    category: "contract",
    description: "drops a column, index or projection the previous version may still use",
    matches: re(/^ALTER TABLE .*\bDROP (COLUMN|INDEX|PROJECTION)\b/),
  },
  {
    id: "modify-column",
    category: "contract",
    description: "changes a column, which rewrites parts and can break old inserts",
    matches: re(/^ALTER TABLE .*\bMODIFY COLUMN\b/),
  },
  {
    id: "rename",
    category: "contract",
    description: "renames something the previous version addresses by its old name",
    matches: re(/^(RENAME\b|ALTER TABLE .*\bRENAME\b)/),
  },
  {
    id: "mutation",
    category: "contract",
    description: "mutates or destroys data",
    matches: re(/^(TRUNCATE\b|ALTER TABLE .*\b(DELETE WHERE|UPDATE)\b)/),
  },
];

export function rulesFor(engine: Engine): readonly Rule[] {
  return engine === "postgres" ? POSTGRES_RULES : CLICKHOUSE_RULES;
}
