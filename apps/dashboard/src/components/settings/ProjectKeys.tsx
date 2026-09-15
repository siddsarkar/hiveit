"use client";

import { type FormEvent, useState } from "react";
import { useIssueKey, useProjectKeys, useRevokeKey } from "../../api/queries.ts";
import type { ApiKey, ApiKeyKind, IssuedApiKey, Project } from "../../api/types.ts";
import { useAdminToken } from "../../auth/SessionProvider.tsx";
import { formatRelative, formatTimestamp } from "../../lib/dates.ts";
import { useProject } from "../../projects/ProjectProvider.tsx";
import { CheckIcon, CopyIcon, KeyIcon, TrashIcon } from "../shell/icons.tsx";
import { Select } from "../ui/Dropdown.tsx";
import { Badge, Button, cx, Field, IconButton, TextInput } from "../ui/primitives.tsx";

const KIND_LABELS: Readonly<Record<ApiKeyKind, string>> = { write: "Write", read: "Read" };
const KIND_OPTIONS = [
  { value: "write" as const, label: "Write key", hint: "Sends events; safe to ship to browsers" },
  { value: "read" as const, label: "Read key", hint: "Queries the API; keep it secret" },
];

/**
 * One project's keys: what has been issued, what is revoked, a way to issue
 * more, and a way to revoke. A freshly issued secret is shown once, inline,
 * until the panel is dismissed.
 */
export function ProjectKeys({ project }: { readonly project: Project }) {
  const token = useAdminToken();
  const { current, select } = useProject();
  const keys = useProjectKeys(token, project.id);
  const issue = useIssueKey(token);
  const revoke = useRevokeKey(token);
  const [issuing, setIssuing] = useState(false);
  const [kind, setKind] = useState<ApiKeyKind>("write");
  const [name, setName] = useState("");
  const [issued, setIssued] = useState<IssuedApiKey | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const isOpen = current?.id === project.id;
  const list = keys.data?.api_keys ?? [];
  const active = list.filter((key) => key.revoked_at === null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (name.trim().length === 0) {
      return;
    }
    const key = await issue.mutateAsync({ projectId: project.id, kind, name: name.trim() });
    setIssued(key);
    setIssuing(false);
    setName("");
  }

  return (
    <section className="rounded-lg bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pt-4 pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
            <KeyIcon size={18} />
          </span>
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[14px] font-medium text-ink">
              <span className="truncate">{project.name}</span>
              {isOpen && <Badge tone="accent">Open</Badge>}
            </h2>
            <p className="text-[11.5px] text-ink-muted">
              Created {formatRelative(project.created_at)}
              {keys.data !== undefined && (
                <>
                  {" · "}
                  {active.length} active {active.length === 1 ? "key" : "keys"}
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isOpen && (
            <Button variant="ghost" onClick={() => select(project.id)}>
              Open
            </Button>
          )}
          <Button onClick={() => setIssuing((value) => !value)} aria-expanded={issuing}>
            New key
          </Button>
        </div>
      </header>

      {issuing && (
        <form
          onSubmit={submit}
          className="mx-5 mb-3 grid gap-3 rounded-md bg-raised p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        >
          <Field label="Kind">
            <Select
              label={`Kind of key for ${project.name}`}
              options={KIND_OPTIONS}
              value={kind}
              onChange={setKind}
            />
          </Field>
          <Field label="Name" htmlFor={`key-name-${project.id}`}>
            <TextInput
              id={`key-name-${project.id}`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={kind === "write" ? "Marketing site" : "Nightly export"}
              maxLength={100}
              autoFocus
            />
          </Field>
          <div className="flex gap-2">
            <Button
              type="submit"
              variant="primary"
              disabled={issue.isPending || name.trim().length === 0}
            >
              {issue.isPending ? "Issuing…" : "Issue key"}
            </Button>
            <Button variant="ghost" onClick={() => setIssuing(false)}>
              Cancel
            </Button>
          </div>
          {issue.error !== null && (
            <p role="alert" className="text-[12px] text-danger sm:col-span-3">
              {issue.error.message}
            </p>
          )}
        </form>
      )}

      {issued !== null && (
        <div className="mx-5 mb-3 rounded-md bg-accent-soft p-4">
          <p className="text-[13px] font-medium text-ink">
            {KIND_LABELS[issued.kind]} key “{issued.name}” is ready
          </p>
          <p className="mt-0.5 text-[12px] text-ink-secondary">
            This secret is shown once. Copy it somewhere safe before you dismiss this.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <code className="min-w-0 flex-1 select-all overflow-x-auto whitespace-nowrap rounded-md bg-surface px-3 py-2 font-mono text-[12px] text-ink">
              {issued.secret}
            </code>
            <CopyButton value={issued.secret} />
            <Button variant="ghost" onClick={() => setIssued(null)}>
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {keys.isError ? (
        <p role="alert" className="px-5 pb-4 text-[12px] text-danger">
          {keys.error.message}
        </p>
      ) : keys.isPending ? (
        <p className="px-5 pb-4 text-[12px] text-ink-muted">Loading keys…</p>
      ) : list.length === 0 ? (
        <p className="px-5 pb-4 text-[12px] text-ink-muted">No keys yet.</p>
      ) : (
        <ul className="px-2 pb-2">
          {list.map((key) => (
            <KeyRow
              key={key.id}
              apiKey={key}
              confirming={confirming === key.id}
              onConfirm={() => setConfirming(key.id)}
              onCancel={() => setConfirming(null)}
              onRevoke={() => {
                revoke.mutate({ projectId: project.id, keyId: key.id });
                setConfirming(null);
              }}
              busy={revoke.isPending}
            />
          ))}
        </ul>
      )}
      {revoke.error !== null && (
        <p role="alert" className="px-5 pb-4 text-[12px] text-danger">
          {revoke.error.message}
        </p>
      )}
    </section>
  );
}

function KeyRow({
  apiKey,
  confirming,
  onConfirm,
  onCancel,
  onRevoke,
  busy,
}: {
  readonly apiKey: ApiKey;
  readonly confirming: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly onRevoke: () => void;
  readonly busy: boolean;
}) {
  const revoked = apiKey.revoked_at !== null;
  return (
    <li
      className={cx(
        "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md px-3 py-2.5 transition-colors hover:bg-raised",
        revoked && "opacity-60",
      )}
    >
      <Badge tone={revoked ? "muted" : apiKey.kind === "write" ? "accent" : "success"}>
        {KIND_LABELS[apiKey.kind]}
      </Badge>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-ink">{apiKey.name}</p>
        <p className="flex flex-wrap gap-x-2 text-[11.5px] text-ink-muted">
          <code className="font-mono">{apiKey.key_prefix}…</code>
          <span title={formatTimestamp(apiKey.created_at)}>
            issued {formatRelative(apiKey.created_at)}
          </span>
          {revoked && (
            <span title={formatTimestamp(apiKey.revoked_at ?? "")}>
              revoked {formatRelative(apiKey.revoked_at ?? "")}
            </span>
          )}
        </p>
      </div>
      {!revoked &&
        (confirming ? (
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-ink-secondary">Revoke this key?</span>
            <Button variant="danger" onClick={onRevoke} disabled={busy}>
              Revoke
            </Button>
            <Button variant="ghost" onClick={onCancel}>
              Keep
            </Button>
          </div>
        ) : (
          <IconButton label={`Revoke ${apiKey.name}`} onClick={onConfirm}>
            <TrashIcon size={17} />
          </IconButton>
        ))}
    </li>
  );
}

function CopyButton({ value }: { readonly value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (insecure context): the code element is select-all, so a manual copy works.
    }
  }
  return (
    <Button onClick={() => void copy()} aria-live="polite">
      {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}
