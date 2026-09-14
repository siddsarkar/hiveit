"use client";

import { type Properties, useAnalytics } from "@hiveit/next/client";
import type { ReactNode } from "react";

export function TrackButton({
  event,
  properties,
  secondary = false,
  children,
}: {
  readonly event: string;
  readonly properties?: Properties;
  readonly secondary?: boolean;
  readonly children: ReactNode;
}) {
  const analytics = useAnalytics();
  return (
    <button
      type="button"
      className={secondary ? "secondary" : undefined}
      onClick={() => analytics.track(event, properties)}
    >
      {children}
    </button>
  );
}
