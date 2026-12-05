#!/usr/bin/env -S npx tsx
// Allowance MCP server.
//   stdio (Claude Code, Codex, the mini agent):  tsx src/index.ts
//   Streamable HTTP (Grok remote MCP):           tsx src/index.ts --http [--port 8787]   (requires ALLOWANCE_MCP_TOKEN)
import { createServer as createHttpServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { configFromEnv, createAllowanceClient } from "@allowance/core";
import { createServer } from "./server.ts";

const client = createAllowanceClient(configFromEnv());
const argv = process.argv.slice(2);

if (!argv.includes("--http")) {
  await createServer(client).connect(new StdioServerTransport());
  console.error(`allowance MCP (stdio) for ${client.address}, agent ${client.agent}`);
} else {
  const token = process.env.ALLOWANCE_MCP_TOKEN;
  if (!token || token.length < 16) throw new Error("ALLOWANCE_MCP_TOKEN (>=16 chars) is required for --http");
  const port = Number(argv[argv.indexOf("--port") + 1]) || Number(process.env.PORT) || 8787;
  const authorized = (h?: string) => {
    const a = Buffer.from(h ?? "");
    const b = Buffer.from(`Bearer ${token}`);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  createHttpServer(async (req, res) => {
    if (req.url === "/health") return void res.writeHead(200).end("ok");
    if (!req.url?.startsWith("/mcp")) return void res.writeHead(404).end();
    if (!authorized(req.headers.authorization)) return void res.writeHead(401).end("unauthorized");
    // Stateless: a fresh server + transport per request.
    const server = createServer(client);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  }).listen(port, () => console.error(`allowance MCP (http) on :${port}/mcp for ${client.address}`));
}

