import type { HiveitClient } from "./client.ts";
import type { Properties } from "./types.ts";

export interface IdentityState {
  /** The id events are sent under: the anonymous id until identify() is called. */
  readonly distinctId: string;
  readonly anonymousId: string;
  readonly isIdentified: boolean;
}

/** Where a user's identity lives between calls (memory, localStorage, cookies). */
export interface IdentityStore {
  load(): IdentityState | null;
  save(state: IdentityState): void;
}

export class MemoryIdentityStore implements IdentityStore {
  private state: IdentityState | null;

  constructor(initial: IdentityState | null = null) {
    this.state = initial;
  }

  load(): IdentityState | null {
    return this.state;
  }

  save(state: IdentityState): void {
    this.state = state;
  }
}

export interface TrackOptions {
  readonly timestamp?: Date | undefined;
}

interface UserClientDependencies {
  readonly store?: IdentityStore | undefined;
  readonly generateId: () => string;
}

/**
 * One end user's view of the client. Starts anonymous with a generated id;
 * `identify()` links that anonymous history to a known user exactly once.
 * Identifying a different user afterwards switches identity without merging,
 * so two real people are never joined by accident.
 */
export class UserClient {
  private readonly client: HiveitClient;
  private readonly store: IdentityStore;
  private readonly generateId: () => string;
  private state: IdentityState;

  constructor(client: HiveitClient, deps: UserClientDependencies) {
    this.client = client;
    this.store = deps.store ?? new MemoryIdentityStore();
    this.generateId = deps.generateId;
    const loaded = this.store.load();
    this.state = loaded ?? this.anonymousState();
    if (loaded === null) {
      this.store.save(this.state);
    }
  }

  get distinctId(): string {
    return this.state.distinctId;
  }

  get anonymousId(): string {
    return this.state.anonymousId;
  }

  get isIdentified(): boolean {
    return this.state.isIdentified;
  }

  track(event: string, properties?: Properties, options: TrackOptions = {}): void {
    this.client.capture({
      event,
      distinctId: this.state.distinctId,
      properties,
      timestamp: options.timestamp,
    });
  }

  identify(distinctId: string, properties?: Properties): void {
    if (!this.state.isIdentified) {
      // First identification: merge the anonymous history into this user.
      this.client.identify({ distinctId, anonymousId: this.state.anonymousId, properties });
    } else {
      // Already identified: update properties, or switch users without merging.
      this.client.identify({ distinctId, properties });
    }
    this.setState({ distinctId, anonymousId: this.state.anonymousId, isIdentified: true });
  }

  alias(alias: string): void {
    this.client.alias({ distinctId: this.state.distinctId, alias });
  }

  /** Forgets the current user (log out): a fresh anonymous id from here on. */
  reset(): void {
    this.setState(this.anonymousState());
  }

  private anonymousState(): IdentityState {
    const anonymousId = this.generateId();
    return { distinctId: anonymousId, anonymousId, isIdentified: false };
  }

  private setState(state: IdentityState): void {
    this.state = state;
    this.store.save(state);
  }
}
