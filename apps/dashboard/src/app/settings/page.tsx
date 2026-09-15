"use client";

import Link from "next/link";
import { ProjectKeys } from "../../components/settings/ProjectKeys.tsx";
import { PageBody, PageHeader } from "../../components/shell/AppShell.tsx";
import { PlusIcon } from "../../components/shell/icons.tsx";
import { Button } from "../../components/ui/primitives.tsx";
import { useProject } from "../../projects/ProjectProvider.tsx";

/** Every project the admin token can see, with its keys. */
export default function SettingsPage() {
  const { projects } = useProject();

  return (
    <>
      <PageHeader
        title="Projects & keys"
        description="Every project on this instance, and the keys that can write to or read from it"
        actions={
          <Link href="/projects/new/">
            <Button>
              <PlusIcon size={15} />
              New project
            </Button>
          </Link>
        }
      />
      <PageBody>
        {projects.map((project) => (
          <ProjectKeys key={project.id} project={project} />
        ))}
      </PageBody>
    </>
  );
}
