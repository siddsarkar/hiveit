"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useEvents, usePerson } from "../../api/queries.ts";
import type { EventListItem } from "../../api/types.ts";
import { EventPicker } from "../../components/query/EventPicker.tsx";
import { PageBody, PageHeader } from "../../components/shell/AppShell.tsx";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CloseIcon,
  RefreshIcon,
} from "../../components/shell/icons.tsx";
import {
  Badge,
  Button,
  Card,
  cx,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  TextInput,
} from "../../components/ui/primitives.tsx";
import { formatRelative, formatTimestamp } from "../../lib/dates.ts";
import { formatNumber, truncate } from "../../lib/format.ts";
import { useScope } from "../../projects/ProjectProvider.tsx";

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
  const scope = useScope();
  const person = usePerson(scope, distinctId);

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
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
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

const HEAD = "eyebrow bg-raised px-3 py-2 text-left first:rounded-l-md last:rounded-r-md";
const CELL = "px-3 py-2";

function Explorer() {
  const scope = useScope();
  const params = useSearchParams();
  const [event, setEvent] = useState(() => params.get("event") ?? "");
  const [distinctId, setDistinctId] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<EventListItem | null>(null);

  const before = cursors.at(-1);
  const events = useEvents(scope, {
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
      <PageHeader
        title="Events"
        description="The raw event stream, newest first"
        actions={
          <Button onClick={() => void events.refetch()} disabled={events.isFetching}>
            <RefreshIcon size={15} className={cx(events.isFetching && "animate-spin")} />
            {events.isFetching ? "Refreshing…" : "Refresh"}
          </Button>
        }
      />

      <PageBody>
        <Card>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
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
          </div>
        </Card>

        <div
          className={cx("grid gap-4", selected !== null && "xl:grid-cols-[minmax(0,1fr)_380px]")}
        >
          <Card
            title="Recent events"
            subtitle={rows.length === 0 ? undefined : `${formatNumber(rows.length)} shown`}
          >
            {events.isError ? (
              <ErrorState error={events.error} onRetry={() => void events.refetch()} />
            ) : events.isPending ? (
              <div className="px-5 py-16 text-center text-[12px] text-ink-muted">Loading…</div>
            ) : rows.length === 0 ? (
              <EmptyState
                title="No events match"
                hint="Try clearing the filters, or widen the time your SDK has been running."
              />
            ) : (
              <div className="overflow-x-auto px-3">
                <table className="w-full border-collapse text-[12.5px]">
                  <thead>
                    <tr>
                      <th scope="col" className={HEAD}>
                        Time
                      </th>
                      <th scope="col" className={HEAD}>
                        Event
                      </th>
                      <th scope="col" className={HEAD}>
                        Distinct id
                      </th>
                      <th scope="col" className={HEAD}>
                        Properties
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.event_id}
                        onClick={() => setSelected(row)}
                        className={cx(
                          "cursor-pointer transition-colors hover:bg-raised",
                          selected?.event_id === row.event_id && "bg-accent-soft",
                        )}
                      >
                        <td className={`tabular whitespace-nowrap ${CELL} text-ink-secondary`}>
                          <span title={formatTimestamp(row.timestamp)}>
                            {formatRelative(row.timestamp)}
                          </span>
                        </td>
                        <td className={`whitespace-nowrap ${CELL} font-medium text-ink`}>
                          {row.event}
                        </td>
                        <td
                          className={`whitespace-nowrap ${CELL} font-mono text-[12px] text-ink-secondary`}
                        >
                          {truncate(row.distinct_id, 28)}
                        </td>
                        <td className={`${CELL} font-mono text-[12px] text-ink-muted`}>
                          {propertySummary(row.properties)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex items-center justify-between px-3 py-3">
              <Button
                variant="ghost"
                disabled={cursors.length === 0}
                onClick={() => setCursors((previous) => previous.slice(0, -1))}
              >
                <ArrowLeftIcon size={15} />
                Newer
              </Button>
              <span className="text-[11.5px] text-ink-muted">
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
                Older
                <ArrowRightIcon size={15} />
              </Button>
            </div>
          </Card>

          {selected !== null && (
            <Card
              title={selected.event}
              subtitle={formatTimestamp(selected.timestamp)}
              actions={
                <IconButton label="Close" onClick={() => setSelected(null)}>
                  <CloseIcon size={16} />
                </IconButton>
              }
              className="self-start"
            >
              <div className="flex flex-col gap-5 px-5 pb-5">
                <div>
                  <p className="eyebrow">Properties</p>
                  <pre className="mt-2 overflow-x-auto rounded-md bg-raised p-3 font-mono text-[11.5px] leading-relaxed text-ink">
                    {JSON.stringify(selected.properties, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="eyebrow">Identity</p>
                  <div className="mt-2">
                    <PersonPanel distinctId={selected.distinct_id} />
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>
      </PageBody>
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
