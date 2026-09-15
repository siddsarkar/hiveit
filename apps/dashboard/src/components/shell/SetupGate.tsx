"use client";

import { useSession } from "../../auth/SessionProvider.tsx";
import { useProject } from "../../projects/ProjectProvider.tsx";
import { CreateProjectForm } from "../projects/CreateProjectForm.tsx";

/**
 * First run: the token is good but the instance has no projects yet, so
 * there is nothing to show. Creating the first project is the only way on.
 */
export function SetupGate() {
  const { adopt } = useProject();
  const { signOut } = useSession();

  return (
    <div className="flex min-h-screen items-center justify-center bg-page px-6">
      <div className="w-full max-w-sm rounded-lg border border-hairline bg-surface p-6">
        <div className="flex items-center gap-2">
          <span aria-hidden className="size-1.5 rounded-full bg-accent" />
          <h1 className="text-[15px] font-medium tracking-tight">Create your first project</h1>
        </div>
        <p className="mt-3 mb-5 text-[13px] text-ink-secondary">
          A project is one app or site. It gets its own keys, events, persons and reports, and you
          can add more from the toolbar later.
        </p>
        <CreateProjectForm first onOpen={adopt} />
        <p className="mt-5 border-t border-hairline pt-4 text-right text-[11.5px]">
          <button
            type="button"
            onClick={signOut}
            className="text-ink-muted underline-offset-2 hover:text-ink hover:underline"
          >
            Sign out
          </button>
        </p>
      </div>
    </div>
  );
}
