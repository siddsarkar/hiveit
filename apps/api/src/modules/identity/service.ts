import type { AnalyticsEvent } from "../events/event.ts";
import { toIdentityCommand } from "./events.ts";
import type { IdentityRepository } from "./repository.ts";
import type { IdentityResult, Person } from "./types.ts";

export interface IdentityLogger {
  info(context: object, message: string): void;
  debug(context: object, message: string): void;
}

export class IdentityService {
  private readonly repository: IdentityRepository;
  private readonly logger: IdentityLogger;

  constructor(repository: IdentityRepository, logger: IdentityLogger) {
    this.repository = repository;
    this.logger = logger;
  }

  /**
   * Applies the identity semantics of `$identify` and `$create_alias` events
   * in order; other events pass through untouched. Runs before the batch is
   * buffered, so a failure here fails the request and the SDK retries the
   * whole batch, which is safe because every command is idempotent.
   */
  async applyEvents(events: readonly AnalyticsEvent[]): Promise<IdentityResult[]> {
    const results: IdentityResult[] = [];
    for (const event of events) {
      const identity = toIdentityCommand(event);
      if (identity === null) {
        continue;
      }
      const result =
        identity.kind === "identify"
          ? await this.repository.identify(identity.command)
          : await this.repository.alias(identity.command);
      results.push(result);
      const context = { kind: identity.kind, outcome: result.outcome, projectId: event.projectId };
      if (result.outcome === "refused_both_identified") {
        // Worth a look: the SDK tried to join two known users.
        this.logger.info(context, "identity merge refused");
      } else {
        this.logger.debug(context, "identity command applied");
      }
    }
    return results;
  }

  findPerson(projectId: string, distinctId: string): Promise<Person | null> {
    return this.repository.findPersonByDistinctId(projectId, distinctId);
  }
}
