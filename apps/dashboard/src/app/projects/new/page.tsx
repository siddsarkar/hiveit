"use client";

import { useRouter } from "next/navigation";
import { CreateProjectForm } from "../../../components/projects/CreateProjectForm.tsx";
import { PageBody, PageHeader } from "../../../components/shell/AppShell.tsx";
import { Card } from "../../../components/ui/primitives.tsx";
import { useProject } from "../../../projects/ProjectProvider.tsx";

export default function NewProjectPage() {
  const router = useRouter();
  const { adopt } = useProject();

  return (
    <>
      <PageHeader
        title="New project"
        description="One app or site, with its own keys, events, persons and reports"
      />
      <PageBody>
        <Card className="max-w-md">
          <div className="p-5">
            <CreateProjectForm
              onOpen={(project) => {
                adopt(project);
                router.push("/");
              }}
            />
          </div>
        </Card>
      </PageBody>
    </>
  );
}
