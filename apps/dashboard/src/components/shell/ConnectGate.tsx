"use client";

import { type FormEvent, useState } from "react";
import { ApiError, apiRequest } from "../../api/client.ts";
import { useSession } from "../../auth/SessionProvider.tsx";
import { describeKeyProblem } from "../../auth/session.ts";
import { Button, TextInput } from "../ui/primitives.tsx";

/**
 * The dashboard has no accounts: it is authenticated by a project read key,
 * which the operator creates with the admin API. The key is verified against
 * the API before it is stored, so a typo fails here rather than on every page.
 */
export function ConnectGate() {
  const { connect } = useSession();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const key = value.trim();
    const problem = describeKeyProblem(key);
    if (problem !== null) {
      setError(problem);
      return;
    }
    setChecking(true);
    setError(null);
    try {
      await apiRequest(key, "/api/v1/events/names?days=1");
      connect(key);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.isUnauthorized
          ? "The API rejected that key. Check that it belongs to this instance and has not been revoked."
          : cause instanceof Error
            ? cause.message
            : "Could not verify the key.",
      );
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-page px-6">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-md border border-hairline bg-surface p-6"
      >
        <div className="flex items-center gap-2">
          <span aria-hidden className="size-2 rounded-full bg-accent" />
          <h1 className="text-[15px] font-semibold tracking-tight">hiveit</h1>
        </div>
        <p className="mt-3 text-[13px] text-ink-secondary">
          Paste a project <span className="font-medium text-ink">read key</span> to open the
          dashboard. It stays in this browser and can only run queries.
        </p>
        <div className="mt-4">
          <label
            htmlFor="read-key"
            className="block text-[11px] font-medium uppercase tracking-wide text-ink-muted"
          >
            Read key
          </label>
          <TextInput
            id="read-key"
            className="mt-1 font-mono"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="hvr_…"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : "read-key-error"}
          />
        </div>
        {error !== null && (
          <p id="read-key-error" role="alert" className="mt-2 text-[12px] text-danger">
            {error}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          className="mt-4 w-full justify-center"
          disabled={checking}
        >
          {checking ? "Checking…" : "Connect"}
        </Button>
        <p className="mt-4 border-t border-hairline pt-3 text-[12px] text-ink-secondary">
          No key yet? Create one with the admin token:
          <code className="mt-1 block overflow-x-auto rounded-sm bg-raised p-2 font-mono text-[11px] text-ink">
            curl -X POST /api/v1/admin/projects -H &quot;Authorization: Bearer
            $HIVEIT_ADMIN_TOKEN&quot; -d &apos;&#123;&quot;name&quot;:&quot;My app&quot;&#125;&apos;
          </code>
        </p>
      </form>
    </div>
  );
}
