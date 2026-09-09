"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { clearReadKey, loadReadKey, saveReadKey } from "./session.ts";

interface SessionValue {
  /** null until the key is read from storage on mount; then the key, or "" for signed out. */
  readonly readKey: string | null;
  readonly connect: (key: string) => void;
  readonly disconnect: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { readonly children: ReactNode }) {
  // Starts null on both server and client so the first paint matches the HTML,
  // then resolves from storage in an effect.
  const [readKey, setReadKey] = useState<string | null>(null);

  useEffect(() => {
    setReadKey(loadReadKey() ?? "");
  }, []);

  const connect = useCallback((key: string) => {
    const trimmed = key.trim();
    saveReadKey(trimmed);
    setReadKey(trimmed);
  }, []);

  const disconnect = useCallback(() => {
    clearReadKey();
    setReadKey("");
  }, []);

  const value = useMemo<SessionValue>(
    () => ({ readKey, connect, disconnect }),
    [readKey, connect, disconnect],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (value === null) {
    throw new Error("useSession must be used inside SessionProvider");
  }
  return value;
}

/** For data hooks: the key once connected, or null while loading or signed out. */
export function useReadKey(): string | null {
  const { readKey } = useSession();
  return readKey === null || readKey === "" ? null : readKey;
}
