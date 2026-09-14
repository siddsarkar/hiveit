"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { Scope } from "../api/client.ts";
import { keys, useProjects } from "../api/queries.ts";
import type { Project, ProjectListResponse } from "../api/types.ts";
import { useAdminToken } from "../auth/SessionProvider.tsx";
import { loadProjectId, saveProjectId } from "../auth/session.ts";

interface ProjectValue {
  readonly status: "loading" | "error" | "ready";
  readonly error: Error | null;
  readonly refetch: () => void;
  readonly projects: readonly Project[];
  /** The project every page reads; null while loading or when there are none yet. */
  readonly current: Project | null;
  readonly select: (id: string) => void;
  /** A project created in this session: goes into the list and becomes current. */
  readonly adopt: (project: Project) => void;
}

const ProjectContext = createContext<ProjectValue | null>(null);

/**
 * Lives inside the signed-in shell: lists the projects the admin token can
 * see and remembers which one is open. The stored choice is only a hint; if
 * it names a project that no longer exists, the first project is opened and
 * storage is left alone until the user picks one.
 */
export function ProjectProvider({ children }: { readonly children: ReactNode }) {
  const token = useAdminToken();
  const queryClient = useQueryClient();
  const list = useProjects(token);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedId(loadProjectId());
  }, []);

  const projects = useMemo(() => list.data?.projects ?? [], [list.data]);
  const current = useMemo(
    () => projects.find((project) => project.id === selectedId) ?? projects[0] ?? null,
    [projects, selectedId],
  );

  const select = useCallback((id: string) => {
    saveProjectId(id);
    setSelectedId(id);
  }, []);

  const adopt = useCallback(
    (project: Project) => {
      queryClient.setQueryData<ProjectListResponse>(keys.projects(), (previous) => {
        const existing = previous?.projects ?? [];
        return existing.some((candidate) => candidate.id === project.id)
          ? previous
          : { projects: [...existing, project] };
      });
      void queryClient.invalidateQueries({ queryKey: keys.projects() });
      select(project.id);
    },
    [queryClient, select],
  );

  const value = useMemo<ProjectValue>(
    () => ({
      status: list.isPending ? "loading" : list.isError ? "error" : "ready",
      error: list.error,
      refetch: () => void list.refetch(),
      projects,
      current,
      select,
      adopt,
    }),
    [list.isPending, list.isError, list.error, list.refetch, projects, current, select, adopt],
  );
  return <ProjectContext value={value}>{children}</ProjectContext>;
}

export function useProject(): ProjectValue {
  const value = useContext(ProjectContext);
  if (value === null) {
    throw new Error("useProject must be used inside ProjectProvider");
  }
  return value;
}

/** For data hooks: the token and the open project, or null until both are known. */
export function useScope(): Scope | null {
  const token = useAdminToken();
  const { current } = useProject();
  const projectId = current?.id ?? null;
  return useMemo(
    () => (token === null || projectId === null ? null : { token, projectId }),
    [token, projectId],
  );
}
