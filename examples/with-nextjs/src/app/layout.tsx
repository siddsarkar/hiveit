import { HiveitProvider } from "@hiveit/next/client";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "hiveit with Next.js",
  description: "Example of the hiveit SDK in a Next.js App Router app",
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {/*
          One provider for the whole app: `$pageview` on first render and on
          every App Router navigation, `$autocapture_click` on interactive
          elements, anonymous ids in localStorage, an offline queue, and
          delivery on page hide. The endpoint is this app's own route.
        */}
        <HiveitProvider endpoint="/api/hiveit/e" autocapture>
          <header>
            <nav>
              <Link href="/">Home</Link>
              <Link href="/pricing">Pricing</Link>
            </nav>
          </header>
          <main>{children}</main>
        </HiveitProvider>
      </body>
    </html>
  );
}
