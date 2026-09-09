import type { InjectOptions } from "fastify";
import { type App, buildApp } from "../../src/app.ts";
import type { Config } from "../../src/config.ts";
import {
  createInMemoryDependencies,
  createTestConfig,
  type InMemoryComposition,
} from "../../src/testing/in-memory.ts";

export type Payload = InjectOptions["payload"];

export interface TestContext extends InMemoryComposition {
  readonly app: App;
  readonly config: Config;
  readonly adminToken: string;
}

interface TestAppOptions {
  readonly env?: Readonly<Record<string, string>>;
  readonly now?: () => Date;
}

export async function buildTestApp(options: TestAppOptions = {}): Promise<TestContext> {
  const config = createTestConfig(options.env);
  const composition = createInMemoryDependencies(config, { now: options.now });
  const app = await buildApp({ config, deps: composition.deps });
  return {
    ...composition,
    app,
    config,
    adminToken: config.admin.token,
    async close() {
      await app.close();
      await composition.close();
    },
  };
}

export interface ProjectFixture {
  readonly projectId: string;
  readonly writeKey: string;
  readonly readKey: string;
}

export async function createProject(
  context: TestContext,
  name = "Test project",
): Promise<ProjectFixture> {
  const created = await context.deps.projectService.createProject({ name });
  const secretOf = (kind: "write" | "read"): string => {
    const key = created.apiKeys.find((candidate) => candidate.kind === kind);
    if (key === undefined) {
      throw new Error(`project was created without a ${kind} key`);
    }
    return key.secret;
  };
  return { projectId: created.project.id, writeKey: secretOf("write"), readKey: secretOf("read") };
}

export function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}
