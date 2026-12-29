import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

// Drives the real route against throwaway local TCP servers. Only sign-in and
// Convex are faked.
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: "user_test", getToken: async () => "token" }),
}));
vi.mock("convex/nextjs", () => ({
  fetchQuery: async () => ({ isPro: true }),
  fetchMutation: async () => null,
}));

import { POST } from "@/app/api/import-schema/route";

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function listen(onConnection: (socket: Socket) => void): Promise<number> {
  const server = createServer((socket) => {
    socket.on("error", () => {});
    onConnection(socket);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

function importFrom(engine: "postgresql" | "sqlserver", port: number): Promise<Response> {
  const body = { engine, host: "127.0.0.1", port, user: "u", password: "p", database: "d" };
  return POST(
    new Request("http://localhost/api/import-schema", {
      method: "POST",
      body: JSON.stringify(body),
    }) as NextRequest
  );
}

describe("/api/import-schema connections", () => {
  // `sql.connect()` hands every caller the same process-wide pool, so a second
  // user importing at the same moment was given the first user's database.
  it("connects each concurrent SQL Server import to its own server", async () => {
    const hits = { a: 0, b: 0 };
    const portA = await listen((socket) => { hits.a++; socket.destroy(); });
    const portB = await listen((socket) => { hits.b++; socket.destroy(); });

    await Promise.all([importFrom("sqlserver", portA), importFrom("sqlserver", portB)]);

    expect(hits.a).toBeGreaterThan(0);
    expect(hits.b).toBeGreaterThan(0);
  });

  // pg emits "error" on the client as well as rejecting the query. With no
  // listener that is an uncaught exception, which can take the server down.
  it("answers with an error when a PostgreSQL server drops the connection", async () => {
    const uncaught: unknown[] = [];
    const onUncaught = (err: unknown) => uncaught.push(err);
    const existing = process.listeners("uncaughtException");
    process.removeAllListeners("uncaughtException");
    process.on("uncaughtException", onUncaught);

    try {
      const port = await listen((socket) => {
        socket.once("data", () => {
          // AuthenticationOk, then ReadyForQuery.
          socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]));
          socket.once("data", () => socket.destroy());
        });
      });

      const res = await importFrom("postgresql", port);
      expect(res.status).toBe(500);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(uncaught).toEqual([]);
    } finally {
      process.removeListener("uncaughtException", onUncaught);
      for (const listener of existing) process.on("uncaughtException", listener);
    }
  });
});
