"use client";

import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { ApiError, apiRequest } from "../../api/client.ts";
import { keys } from "../../api/queries.ts";
import type { ProjectListResponse } from "../../api/types.ts";
import { useSession } from "../../auth/SessionProvider.tsx";
import { describeTokenProblem } from "../../auth/session.ts";
import { Button, TextInput } from "../ui/primitives.tsx";
import { Logo } from "./Logo.tsx";

/**
 * The dashboard has no accounts: the operator signs in with the admin token
 * from the server's environment. The token is verified against the API
 * before it is stored, so a typo fails here rather than on every page, and
 * the project list that verification returns seeds the cache.
 */
export function SignInGate() {
  const { signIn } = useSession();
  const queryClient = useQueryClient();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const token = value.trim();
    const problem = describeTokenProblem(token);
    if (problem !== null) {
      setError(problem);
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const projects = await apiRequest<ProjectListResponse>({ token }, "/api/v1/admin/projects");
      queryClient.setQueryData(keys.projects(), projects);
      signIn(token);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.isUnauthorized
          ? "The API rejected that token. Check HIVEIT_ADMIN_TOKEN on the server."
          : cause instanceof Error
            ? cause.message
            : "Could not verify the token.",
      );
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-page px-6">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-lg border border-hairline bg-surface p-6"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-md border border-hairline bg-raised">
            <Logo className="size-4" />
          </span>
          <h1 className="text-[15px] font-medium tracking-tight">hiveit</h1>
        </div>
        <p className="mt-4 text-[13px] text-ink-secondary">
          Sign in with the <span className="font-medium text-ink">admin token</span> of this
          instance. It stays in this browser.
        </p>
        <div className="mt-5">
          <label htmlFor="admin-token" className="eyebrow block">
            Admin token
          </label>
          <TextInput
            id="admin-token"
            type="password"
            className="mt-1.5 font-mono"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="HIVEIT_ADMIN_TOKEN"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : "admin-token-error"}
          />
        </div>
        {error !== null && (
          <p id="admin-token-error" role="alert" className="mt-2 text-[12px] text-danger">
            {error}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          className="mt-4 w-full justify-center"
          disabled={checking}
        >
          {checking ? "Checking…" : "Sign in"}
        </Button>
        <p className="mt-5 border-t border-hairline pt-4 text-[12px] text-ink-muted">
          The token is{" "}
          <code className="font-mono text-[11px] text-ink-secondary">HIVEIT_ADMIN_TOKEN</code> in
          the API&apos;s environment. Only operators should have it: it creates projects and reads
          every one of them.
        </p>
      </form>
    </div>
  );
}
