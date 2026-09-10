import type { IdentityRepository } from "./repository.ts";
import type { DistinctIdMapping, MappingCursor } from "./types.ts";

/** Where mirrored mapping rows go (ClickHouse in production). Upserts must be idempotent. */
export interface MappingSink {
  upsertMappings(rows: readonly DistinctIdMapping[]): Promise<void>;
}

export interface IdentityMirrorOptions {
  readonly pollIntervalMs: number;
  /** Rows updated within this window before the cursor are re-copied each pass, covering slow commits. */
  readonly overlapMs: number;
  readonly batchSize: number;
}

export interface IdentityMirrorMetrics {
  mirrorCopied(count: number): void;
  mirrorFailed(): void;
}

export const noopIdentityMirrorMetrics: IdentityMirrorMetrics = {
  mirrorCopied() {},
  mirrorFailed() {},
};

export interface IdentityMirrorLogger {
  info(context: object, message: string): void;
  error(context: object, message: string): void;
}

const EPOCH: MappingCursor = { updatedAt: new Date(0), version: 0 };

/**
 * Copies the distinct id -> person mapping from Postgres into ClickHouse by
 * polling a (updated_at, version) keyset cursor. Copies are idempotent, the
 * cursor restarts from the epoch on boot (a full resync, cheap for a table
 * with one row per identified id), and each pass re-reads an overlap window
 * so a transaction that committed late is not missed. Queries see identity
 * changes within one poll interval.
 */
export class IdentityMirrorSync {
  private readonly source: Pick<IdentityRepository, "listDistinctIdMappings">;
  private readonly sink: MappingSink;
  private readonly options: IdentityMirrorOptions;
  private readonly metrics: IdentityMirrorMetrics;
  private readonly logger: IdentityMirrorLogger;
  private cursor: MappingCursor = EPOCH;
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<void> | null = null;

  constructor(
    source: Pick<IdentityRepository, "listDistinctIdMappings">,
    sink: MappingSink,
    options: IdentityMirrorOptions,
    logger: IdentityMirrorLogger,
    metrics: IdentityMirrorMetrics = noopIdentityMirrorMetrics,
  ) {
    this.source = source;
    this.sink = sink;
    this.options = options;
    this.logger = logger;
    this.metrics = metrics;
  }

  /** One pass over everything changed since the cursor (minus the overlap). Returns rows copied. */
  async syncOnce(): Promise<number> {
    let cursor = this.startingCursor();
    let copied = 0;
    for (;;) {
      const rows = await this.source.listDistinctIdMappings(cursor, this.options.batchSize);
      const last = rows[rows.length - 1];
      if (last === undefined) {
        break;
      }
      await this.sink.upsertMappings(rows);
      copied += rows.length;
      cursor = { updatedAt: last.updatedAt, version: last.version };
      if (rows.length < this.options.batchSize) {
        break;
      }
    }
    if (copied > 0) {
      this.cursor = cursor;
      this.metrics.mirrorCopied(copied);
    }
    return copied;
  }

  /** Polls in the background. Failed passes are logged and retried next interval. */
  start(): void {
    if (this.timer !== null) {
      return;
    }
    this.logger.info({ pollIntervalMs: this.options.pollIntervalMs }, "identity mirror started");
    this.timer = setInterval(() => {
      if (this.inFlight === null) {
        this.inFlight = this.tick().finally(() => {
          this.inFlight = null;
        });
      }
    }, this.options.pollIntervalMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.inFlight !== null) {
      await this.inFlight;
    }
  }

  /** Without an overlap, continue strictly after the last row; with one, re-read the window. */
  private startingCursor(): MappingCursor {
    if (this.options.overlapMs === 0) {
      return this.cursor;
    }
    return {
      updatedAt: new Date(this.cursor.updatedAt.getTime() - this.options.overlapMs),
      version: 0,
    };
  }

  private async tick(): Promise<void> {
    try {
      await this.syncOnce();
    } catch (error) {
      this.metrics.mirrorFailed();
      this.logger.error({ err: error }, "identity mirror pass failed; will retry");
    }
  }
}
