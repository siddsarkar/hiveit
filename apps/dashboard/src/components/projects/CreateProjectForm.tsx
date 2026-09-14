"use client";

import { type FormEvent, useEffect, useState } from "react";
import { useCreateProject } from "../../api/queries.ts";
import type { CreatedProjectResponse, IssuedApiKey, Project } from "../../api/types.ts";
import { useAdminToken } from "../../auth/SessionProvider.tsx";
import { Button, Field, TextInput } from "../ui/primitives.tsx";

const KEY_COPY: Readonly<Record<IssuedApiKey["kind"], { title: string; hint: string }>> = {
  write: {
    title: "Write key",
    hint: "Goes in your SDK or proxy route. It can only send events, so it may ship to browsers.",
  },
  read: {
    title: "Read key",
    hint: "For scripts that query the API directly. The dashboard does not need it. Keep it secret.",
  },
};

/**
 * Creates a project and then shows its keys, which the API reveals exactly
 * once. The parent decides what "done" means (open the project, go home),
 * and is only told once the user has had the chance to copy the secrets.
 */
export function CreateProjectForm({
  onOpen,
  first = false,
}: {
  readonly onOpen: (project: Project) => void;
  /** First-run copy: there is nothing to go back to. */
  readonly first?: boolean;
}) {
  const token = useAdminToken();
  const create = useCreateProject(token);
  const [name, setName] = useState("");
  const [created, setCreated] = useState<CreatedProjectResponse | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return;
    }
    try {
      setCreated(await create.mutateAsync({ name: trimmed }));
    } catch {
      // Rendered from create.error below.
    }
  }

  if (created !== null) {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight text-ink">
            {created.project.name} is ready
          </h2>
          <p className="mt-1 text-[12px] text-ink-secondary">
            These secrets are shown <span className="font-medium text-ink">once</span>. Copy them
            somewhere safe before you continue.
          </p>
        </div>
        <ul className="flex flex-col gap-3">
          {created.api_keys.map((key) => (
            <li key={key.id} className="rounded-sm border border-hairline bg-raised p-3">
              <p className="text-[12px] font-medium text-ink">{KEY_COPY[key.kind].title}</p>
              <p className="mt-0.5 text-[11px] text-ink-secondary">{KEY_COPY[key.kind].hint}</p>
              <div className="mt-2 flex items-center gap-2">
                <code
                  data-key-kind={key.kind}
                  className="min-w-0 flex-1 select-all overflow-x-auto whitespace-nowrap rounded-sm bg-surface px-2 py-1 font-mono text-[11px] text-ink"
                >
                  {key.secret}
                </code>
                <CopyButton value={key.secret} label={KEY_COPY[key.kind].title} />
              </div>
            </li>
          ))}
        </ul>
        <Button
          variant="primary"
          className="w-full justify-center"
          onClick={() => onOpen(created.project)}
        >
          Open project
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Project name" htmlFor="project-name">
        <TextInput
          id="project-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={first ? "My app" : "Another app"}
          maxLength={100}
          autoComplete="off"
          autoFocus
          aria-invalid={create.isError}
          aria-describedby={create.isError ? "project-name-error" : undefined}
        />
      </Field>
      {create.isError && (
        <p id="project-name-error" role="alert" className="text-[12px] text-danger">
          {create.error.message}
        </p>
      )}
      <Button
        type="submit"
        variant="primary"
        className="w-full justify-center"
        disabled={create.isPending || name.trim().length === 0}
      >
        {create.isPending ? "Creating…" : "Create project"}
      </Button>
    </form>
  );
}

function CopyButton({ value, label }: { readonly value: string; readonly label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") {
      return;
    }
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      // No clipboard (insecure context): the code element is select-all, so a manual copy works.
      setState("failed");
    }
  }

  return (
    <Button
      className="shrink-0"
      onClick={() => void copy()}
      aria-label={`Copy ${label.toLowerCase()}`}
      aria-live="polite"
    >
      {state === "copied" ? "Copied" : state === "failed" ? "Select and copy" : "Copy"}
    </Button>
  );
}
