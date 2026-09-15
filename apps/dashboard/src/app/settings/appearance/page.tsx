"use client";

import { PageBody, PageHeader } from "../../../components/shell/AppShell.tsx";
import { ThemeToggle } from "../../../components/shell/ThemeToggle.tsx";
import { Card } from "../../../components/ui/primitives.tsx";

export default function AppearancePage() {
  return (
    <>
      <PageHeader title="Appearance" description="How the dashboard looks in this browser" />
      <PageBody>
        <Card title="Color theme" subtitle="Remembered on this device only">
          <div className="px-5 pb-5">
            <ThemeToggle />
          </div>
        </Card>
      </PageBody>
    </>
  );
}
