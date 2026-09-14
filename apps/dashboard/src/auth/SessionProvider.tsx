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
import { clearAdminToken, clearProjectId, loadAdminToken, saveAdminToken } from "./session.ts";

interface SessionValue {
  /** null until storage is read on mount; then the admin token, or "" for signed out. */
  readonly token: string | null;
  readonly signIn: (token: string) => void;
  readonly signOut: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { readonly children: ReactNode }) {
  const queryClient = useQueryClient();
  // Starts null on both server and client so the first paint matches the HTML,
  // then resolves from storage in an effect.
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    setToken(loadAdminToken() ?? "");
  }, []);

  const signIn = useCallback((value: string) => {
    const trimmed = value.trim();
    saveAdminToken(trimmed);
    setToken(trimmed);
  }, []);

  const signOut = useCallback(() => {
    clearAdminToken();
    clearProjectId();
    // Nothing fetched under this token may outlive it.
    queryClient.clear();
    setToken("");
  }, [queryClient]);

  const value = useMemo<SessionValue>(() => ({ token, signIn, signOut }), [token, signIn, signOut]);
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (value === null) {
    throw new Error("useSession must be used inside SessionProvider");
  }
  return value;
}

/** The admin token once signed in, or null while loading or signed out. */
export function useAdminToken(): string | null {
  const { token } = useSession();
  return token === null || token === "" ? null : token;
}
