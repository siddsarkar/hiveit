"use client";

import { type FormEvent, useState } from "react";
import { useSaveReport } from "../../api/queries.ts";
import { useReadKey } from "../../auth/SessionProvider.tsx";
import type { ReportKind } from "../../lib/specs.ts";
import { Button, TextInput } from "../ui/primitives.tsx";

/**
 * Saves the current query under a name. An existing `reportId` updates that
 * report in place; without one a new report is created.
 */
export function SaveReportButton({
  kind,
  spec,
  disabled,
  reportId,
  defaultName,
  onSaved,
}: {
  readonly kind: ReportKind;
  readonly spec: Record<string, unknown>;
  readonly disabled: boolean;
  readonly reportId?: string;
  readonly defaultName?: string;
  readonly onSaved?: (id: string) => void;
}) {
  const readKey = useReadKey();
  const save = useSaveReport(readKey);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(defaultName ?? "");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (name.trim().length === 0) {
      return;
    }
    const report = await save.mutateAsync({ id: reportId, kind, name: name.trim(), spec });
    setOpen(false);
    setSaved(true);
    onSaved?.(report.id);
    window.setTimeout(() => setSaved(false), 2500);
  }

  if (!open) {
    return (
      <Button disabled={disabled} onClick={() => setOpen(true)}>
        {saved ? "Saved" : reportId === undefined ? "Save report" : "Update report"}
      </Button>
    );
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-1.5">
      <TextInput
        autoFocus
        aria-label="Report name"
        placeholder="Report name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        className="w-44"
      />
      <Button type="submit" variant="primary" disabled={save.isPending || name.trim().length === 0}>
        {save.isPending ? "Saving…" : "Save"}
      </Button>
      <Button variant="ghost" onClick={() => setOpen(false)}>
        Cancel
      </Button>
      {save.error !== null && (
        <span role="alert" className="text-[12px] text-danger">
          {save.error.message}
        </span>
      )}
    </form>
  );
}
