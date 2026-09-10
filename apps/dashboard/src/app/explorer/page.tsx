"use client";

import { Suspense, useState } from "react";
import { useEvents, usePerson } from "../../api/queries.ts";
import type { EventListItem } from "../../api/types.ts";
import { useReadKey } from "../../auth/SessionProvider.tsx";
import { EventPicker } from "../../components/query/EventPicker.tsx";
import { PageHeader } from "../../components/shell/AppShell.tsx";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  TextInput,
} from "../../components/ui/primitives.tsx";
import { formatRelative, formatTimestamp } from "../../lib/dates.ts";
import { formatNumber, truncate } from "../../lib/format.ts";

const PAGE_SIZE = 50;

function propertySummary(properties: Readonly<Record<string, unknown>>): string {
  const entries = Object.entries(properties);
  if (entries.length === 0) {
    return "—";
  }
  return truncate(
    entries
      .map(([key, value]) => `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`)
      .join("  "),
    72,
  );
}

/** The person a distinct id resolves to, shown beside a selected event. */
function PersonPanel({ distinctId }: { readonly distinctId: string }) {
  const readKey = useReadKey();
  const person = usePerson(readKey, distinctId);

  if (person.isPending) {
    return <p className="text-[12px] text-ink-muted">Looking up person…</p>;
  }
  if (person.isError) {
    return (
      <p className="text-[12px] text-ink-muted">
        No person record yet. It appears after an <code className="font-mono">$identify</code>.
      </p>
    );
  }
  const record = person.data.person;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
      <dt className="text-ink-muted">Person</dt>
      <dd className="font-mono text-ink">{record.id}</dd>
      <dt className="text-ink-muted">Identified</dt>
      <dd className="text-ink">{record.is_identified ? "yes" : "no"}</dd>
      <dt className="text-ink-muted">Distinct ids</dt>
      <dd className="flex flex-wrap gap-1">
        {record.distinct_ids.map((id) => (
          <Badge key={id} tone={id === distinctId ? "accent" : "muted"}>
            {id}
          </Badge>
        ))}
      </dd>
      {Object.keys(record.properties).length > 0 && (
        <>
          <dt className="text-ink-muted">Properties</dt>
          <dd className="font-mono text-ink">{JSON.stringify(record.properties)}</dd>
        </>
      )}
    </dl>
  );
}

function Explorer() {
  const readKey = useReadKey();
  const [event, setEvent] = useState("");
  const [distinctId, setDistinctId] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<EventListItem | null>(null);

  const before = cursors.at(-1);
  const events = useEvents(readKey, {
    event: event.length > 0 ? event : undefined,
    distinct_id: distinctId.length > 0 ? distinctId : undefined,
    before,
    limit: PAGE_SIZE,
  });

  function resetPaging(): void {
    setCursors([]);
    setSelected(null);
  }

  const rows = events.data?.events ?? [];

  return (
    <>
      <PageHeader title="Events" description="The raw event stream, newest first" />

      <div className="flex flex-col gap-4 p-6">
        <Card>
          <div className="grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="Event">
              <EventPicker
                ariaLabel="Filter by event name"
                placeholder="any event"
                value={event}
                onChange={(name) => {
                  setEvent(name);
                  resetPaging();
                }}
              />
            </Field>
            <Field label="Distinct id" htmlFor="distinct-id">
              <TextInput
                id="distinct-id"
                placeholder="any user"
                value={distinctId}
                onChange={(input) => {
                  setDistinctId(input.target.value);
                  resetPaging();
                }}
              />
            </Field>
            <Button onClick={() => void events.refetch()} disabled={events.isFetching}>
              {events.isFetching ? "Refreshing…" : "Refresh"}
            </Button>
          </div>
        </Card>

        <Card
          title="Recent events"
          subtitle={rows.length === 0 ? undefined : `${formatNumber(rows.length)} shown`}
        >
          {events.isError ? (
            <ErrorState error={events.error} onRetry={() => void events.refetch()} />
          ) : events.isPending ? (
            <div className="px-4 py-12 text-center text-[12px] text-ink-muted">Loading…</div>
          ) : rows.length === 0 ? (
            <EmptyState
              title="No events match"
              hint="Try clearing the filters, or widen the time your SDK has been running."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-hairline text-left">
                    <th scope="col" className="px-4 py-2 font-medium text-ink-muted">
                      Time
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-ink-muted">
                      Event
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-ink-muted">
                      Distinct id
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-ink-muted">
                      Properties
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.event_id}
                      onClick={() => setSelected(row)}
                      className="cursor-pointer border-b border-hairline last:border-0 hover:bg-raised"
                    >
                      <td className="tabular whitespace-nowrap px-4 py-1.5 text-ink-secondary">
                        <span title={formatTimestamp(row.timestamp)}>
                          {formatRelative(row.timestamp)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-1.5 font-medium text-ink">
                        {row.event}
                      </td>
                      <td className="whitespace-nowrap px-4 py-1.5 font-mono text-ink-secondary">
                        {truncate(row.distinct_id, 28)}
                      </td>
                      <td className="px-4 py-1.5 font-mono text-ink-muted">
                        {propertySummary(row.properties)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-hairline px-4 py-2">
            <Button
              variant="ghost"
              disabled={cursors.length === 0}
              onClick={() => setCursors((previous) => previous.slice(0, -1))}
            >
              ← Newer
            </Button>
            <span className="text-[11px] text-ink-muted">
              {cursors.length === 0 ? "Latest" : `Page ${cursors.length + 1}`}
            </span>
            <Button
              variant="ghost"
              disabled={events.data?.next_before == null}
              onClick={() =>
                setCursors((previous) =>
                  events.data?.next_before == null
                    ? previous
                    : [...previous, events.data.next_before],
                )
              }
            >
              Older →
            </Button>
          </div>
        </Card>

        {selected !== null && (
          <Card
            title={selected.event}
            subtitle={formatTimestamp(selected.timestamp)}
            actions={
              <Button variant="ghost" onClick={() => setSelected(null)}>
                Close
              </Button>
            }
          >
            <div className="grid gap-4 p-4 lg:grid-cols-2">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
                  Properties
                </p>
                <pre className="mt-1 overflow-x-auto rounded-sm bg-raised p-3 font-mono text-[11px] text-ink">
                  {JSON.stringify(selected.properties, null, 2)}
                </pre>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
                  Identity
                </p>
                <div className="mt-2">
                  <PersonPanel distinctId={selected.distinct_id} />
                </div>
              </div>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}

export default function ExplorerPage() {
  return (
    <Suspense fallback={<div className="p-6 text-[12px] text-ink-muted">Loading…</div>}>
      <Explorer />
    </Suspense>
  );
}
