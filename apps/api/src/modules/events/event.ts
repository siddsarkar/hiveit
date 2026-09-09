/** An event as stored: normalised, project-scoped, with server-side timestamps resolved. */
export interface AnalyticsEvent {
  readonly projectId: string;
  readonly eventId: string;
  readonly name: string;
  readonly distinctId: string;
  readonly timestamp: Date;
  readonly receivedAt: Date;
  readonly properties: Readonly<Record<string, unknown>>;
  readonly sdk: SdkInfo | null;
}

export interface SdkInfo {
  readonly name: string;
  readonly version: string;
}
