import { once } from "node:events";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";

export interface RunningServer {
  readonly url: string;
  close(): Promise<void>;
}

async function listen(server: Server): Promise<RunningServer> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

export function startExpress(app: Express): Promise<RunningServer> {
  return listen(createServer(app));
}

export interface RecordedRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingMessage["headers"];
  readonly body: string;
}

export interface UpstreamStub extends RunningServer {
  readonly requests: RecordedRequest[];
  respond: { status: number; body: string; headers?: Record<string, string> };
}

/** A stand-in for the hiveit service that records what it receives. */
export async function startUpstreamStub(): Promise<UpstreamStub> {
  const requests: RecordedRequest[] = [];
  const stub: { respond: UpstreamStub["respond"] } = {
    respond: { status: 202, body: JSON.stringify({ accepted: 1 }) },
  };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push({
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.writeHead(stub.respond.status, {
        "content-type": "application/json",
        ...stub.respond.headers,
      });
      res.end(stub.respond.body);
    });
  });
  const running = await listen(server);
  return {
    ...running,
    requests,
    get respond() {
      return stub.respond;
    },
    set respond(value) {
      stub.respond = value;
    },
  };
}
