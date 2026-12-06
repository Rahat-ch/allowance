#!/usr/bin/env -S npx tsx
// Allowance MCP server.
//   stdio (Claude Code, Codex, the mini agent):  tsx src/index.ts          (one agent, from env)
//   hosted (any agent, self-provisioning):       tsx src/index.ts --http  (see hosted.ts)
//
// Hosted env: ALLOWANCE_SERVER_SECRET (or ALLOWANCE_MCP_TOKEN) derives agent keys; PUBLIC_URL; PORT.
// Optional legacy single agent: ALLOWANCE_ADDRESS + ALLOWANCE_AGENT_KEY, reachable with Bearer ALLOWANCE_MCP_TOKEN.
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { configFromEnv, createAllowanceClient, type AllowanceClient } from "@allowance/core";
import { createServer, TOOLS, type ToolContext } from "./server.ts";
import { createHosted } from "./hosted.ts";
import { createBlox } from "./blox.ts";
import { createLists } from "./lists.ts";
import { createEns } from "./ens.ts";
import { allowanceAbi, allowanceFactoryAbi, deployments } from "@allowance/core";
import { verifyMessage, getAddress as toAddr } from "viem";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { landing, agentMd, claimPage, ownerPage, agentPage, abiJson } from "./web.ts";

const argv = process.argv.slice(2);

if (!argv.includes("--http")) {
  const client = createAllowanceClient(configFromEnv());
  await createServer(client).connect(new StdioServerTransport());
  console.error(`allowance MCP (stdio) for ${client.address}, agent ${client.agent}`);
} else {
  const secret = process.env.ALLOWANCE_SERVER_SECRET ?? process.env.ALLOWANCE_MCP_TOKEN;
  if (!secret || secret.length < 16) throw new Error("ALLOWANCE_SERVER_SECRET (>=16 chars) is required for --http");
  const port = Number(argv[argv.indexOf("--port") + 1]) || Number(process.env.PORT) || 8787;
  const base = (process.env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/$/, "");
  const blox = createBlox({ secret, rpcUrl: process.env.ALLOWANCE_RPC_URL });
  const lists = createLists(
    createPublicClient({ chain: sepolia, transport: http(process.env.ALLOWANCE_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com") }) as any,
    (a) => blox.createdBlock(a),
  );
  const rpcUrl = process.env.ALLOWANCE_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
  const pubc = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
  const ens = createEns({ pub: pubc as any, relay: blox.relayAccount, rpcUrl, publicUrl: base });
  const hosted = createHosted({ secret, publicUrl: base, rpcUrl: process.env.ALLOWANCE_RPC_URL, blox, lists, ens });

  // Optional legacy single-agent mode (the first Grok demo).
  const legacyToken = process.env.ALLOWANCE_MCP_TOKEN;
  let legacy: AllowanceClient | undefined;
  if (legacyToken && process.env.ALLOWANCE_ADDRESS) legacy = createAllowanceClient(configFromEnv());
  const isLegacy = (t: string) => {
    if (!legacy || !legacyToken) return false;
    const a = Buffer.from(t), b = Buffer.from(legacyToken);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  async function contextFor(req: IncomingMessage): Promise<ToolContext | undefined> {
    const t = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "").trim();
    if (isLegacy(t)) return { client: legacy, agent: legacy!.agent };
    if (hosted.isToken(t)) return hosted.context(t);
    return undefined;
  }

  // Provisioning is unauthenticated: rate-limit per IP.
  const hits = new Map<string, number[]>();
  const limited = (ip: string, max = 20, windowMs = 3600_000) => {
    const now = Date.now();
    const h = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
    h.push(now);
    hits.set(ip, h);
    return h.length > max;
  };
  const ipOf = (req: IncomingMessage) =>
    String(req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0].trim();

  const send = (res: ServerResponse, status: number, body: string, type = "text/plain; charset=utf-8") =>
    void res.writeHead(status, { "content-type": type, "access-control-allow-origin": "*" }).end(body);
  const sendJson = (res: ServerResponse, status: number, v: unknown) => send(res, status, JSON.stringify(v, null, 2), "application/json");
  const readBody = (req: IncomingMessage) =>
    new Promise<string>((ok, bad) => {
      let d = "";
      req.on("data", (c) => {
        d += c;
        if (d.length > 64_000) bad(new Error("body too large"));
      });
      req.on("end", () => ok(d));
      req.on("error", bad);
    });
  const ADDR = /^0x[0-9a-fA-F]{40}$/;

  createHttpServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", base);
      const path = url.pathname;
      if (req.method === "OPTIONS") {
        return void res
          .writeHead(204, {
            "access-control-allow-origin": "*",
            "access-control-allow-headers": "authorization, content-type, mcp-session-id, mcp-protocol-version",
            "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
          })
          .end();
      }
      if (path === "/health") return send(res, 200, "ok");
      if (path === "/" && req.method === "GET") return send(res, 200, landing(base), "text/html; charset=utf-8");
      if (["/agent.md", "/llms.txt", "/skill/SKILL.md", "/AGENTS.md"].includes(path))
        return send(res, 200, agentMd(base), "text/markdown; charset=utf-8");
      if (path === "/abi.json") return send(res, 200, abiJson(), "application/json");
      const claim = path.match(/^\/claim\/(0x[0-9a-fA-F]{40})$/);
      if (claim) return send(res, 200, claimPage(claim[1]), "text/html; charset=utf-8");
      const owner = path.match(/^\/owner\/(0x[0-9a-fA-F]{40})$/);
      if (owner && ADDR.test(owner[1])) return send(res, 200, ownerPage(owner[1]), "text/html; charset=utf-8");
      const agentName = path.match(/^\/agent\/([a-zA-Z0-9-]{1,63}(?:\.[a-zA-Z0-9-]{1,63}){1,4})$/);
      if (agentName && agentName[1].toLowerCase().endsWith(".eth")) return send(res, 200, agentPage(agentName[1].toLowerCase()), "text/html; charset=utf-8");

      // Bloxchain: the agent's account. The human signs its setup in the browser; this server (its relay) submits.
      if (path === "/api/blox/info") return sendJson(res, 200, blox.info());
      const bacct = path.match(/^\/api\/blox\/account\/(0x[0-9a-fA-F]{40})$/);
      if (bacct) return sendJson(res, 200, { isAccount: await blox.isAccount(bacct[1] as `0x${string}`) });
      const bagent = path.match(/^\/api\/agent\/(0x[0-9a-fA-F]{40})$/);
      if (bagent) {
        const key = bagent[1] as `0x${string}`;
        const direct = await hosted.allowanceOf(key);
        if (direct) return sendJson(res, 200, { allowance: direct, account: null, ready: true });
        const found = await blox.findByKey(key);
        return sendJson(res, 200, found ? { ...found, ready: (await blox.readiness(found.account, found.allowance, key)).ready } : { allowance: null });
      }
      const bready = path.match(/^\/api\/blox\/ready\/(0x[0-9a-fA-F]{40})\/(0x[0-9a-fA-F]{40})$/);
      if (bready) {
        try {
          const key = url.searchParams.get("key");
          return sendJson(res, 200, await blox.readiness(bready[1] as `0x${string}`, bready[2] as `0x${string}`, key && ADDR.test(key) ? (key as `0x${string}`) : undefined));
        } catch (e) {
          return sendJson(res, 400, { error: (e as Error).message.split("\n")[0] });
        }
      }
      // ENS: <label>.<parent> for an agent, published by the relay once the Allowance's owner signs for it.
      if (path === "/api/ens/info") return sendJson(res, 200, { enabled: ens.enabled, parent: ens.parent, resolver: ens.resolver });
      const ensName = path.match(/^\/api\/ens\/name\/(0x[0-9a-fA-F]{40})$/);
      if (ensName) return sendJson(res, 200, { name: (await ens.nameOf(ensName[1] as `0x${string}`).catch(() => undefined)) ?? null });
      const ensCheck = path.match(/^\/api\/ens\/check\/([^/]{1,64})$/);
      if (ensCheck) {
        try {
          const label = ens.normalizeLabel(decodeURIComponent(ensCheck[1]));
          const at = await ens.addressOf(label);
          return sendJson(res, 200, { label, name: `${label}.${ens.parent}`, available: !at, address: at ?? null });
        } catch (e) {
          return sendJson(res, 400, { error: (e as Error).message });
        }
      }
      if (path === "/api/ens/publish") {
        if (req.method !== "POST") return sendJson(res, 405, { error: "POST" });
        if (limited(`ens:${ipOf(req)}`, 30)) return sendJson(res, 429, { error: "slow down" });
        const b = JSON.parse((await readBody(req)) || "{}");
        try {
          if (!ADDR.test(b.account ?? "") || !ADDR.test(b.allowance ?? "") || typeof b.label !== "string" || typeof b.signature !== "string" || typeof b.issued !== "number")
            return sendJson(res, 400, { error: "account, allowance, label, issued and signature required" });
          const label = ens.normalizeLabel(b.label);
          const account = toAddr(b.account), allowance = toAddr(b.allowance);
          if (Math.abs(Date.now() / 1000 - b.issued) > 900) return sendJson(res, 400, { error: "signature too old; sign again" });
          const registered = await pubc.readContract({ address: deployments.allowanceFactory as `0x${string}`, abi: allowanceFactoryAbi, functionName: "allowanceOfAgent", args: [account] });
          if (toAddr(registered) !== allowance) return sendJson(res, 400, { error: "that account isn't the agent of that Allowance" });
          const owner = (await pubc.readContract({ address: allowance, abi: allowanceAbi, functionName: "owner" })) as `0x${string}`;
          const message = ensMessage(`${label}.${ens.parent}`, account, allowance, b.issued);
          if (!(await verifyMessage({ address: owner, message, signature: b.signature })))
            return sendJson(res, 403, { error: "the signature must come from the Allowance's owner " + owner });
          const at = await ens.addressOf(label);
          if (at && toAddr(at) !== allowance && toAddr(at) !== account) return sendJson(res, 409, { error: `${label}.${ens.parent} is taken` });
          return sendJson(res, 200, await ens.publish({ label, account, allowance, owner }));
        } catch (e) {
          return sendJson(res, 400, { error: (e as Error).message.split("\n")[0] });
        }
      }

      // The owner dashboard: current payees and swap tokens (from events), and the agent's extra allowed calls.
      const alists = path.match(/^\/api\/allowance\/(0x[0-9a-fA-F]{40})\/lists$/);
      if (alists) {
        try {
          return sendJson(res, 200, await lists.get(alists[1] as `0x${string}`));
        } catch (e) {
          return sendJson(res, 400, { error: (e as Error).message.split("\n")[0] });
        }
      }
      const bperms = path.match(/^\/api\/blox\/permissions\/(0x[0-9a-fA-F]{40})$/);
      if (bperms) return sendJson(res, 200, { calls: await blox.permissions(bperms[1] as `0x${string}`).catch(() => []) });
      if (path === "/api/blox/permit") {
        if (req.method !== "POST") return sendJson(res, 405, { error: "POST" });
        if (limited(`blox:${ipOf(req)}`, 120)) return sendJson(res, 429, { error: "slow down" });
        const b = JSON.parse((await readBody(req)) || "{}");
        if (!ADDR.test(b.account ?? "") || !ADDR.test(b.allowance ?? "") || !ADDR.test(b.target ?? "") || typeof b.fn !== "string" || b.fn.length > 200)
          return sendJson(res, 400, { error: "account, allowance, target and fn required" });
        if (limited(`blox-acct:${String(b.account).toLowerCase()}`, 30)) return sendJson(res, 429, { error: "too many requests for this account" });
        try {
          return sendJson(res, 200, await blox.preparePermit(b.account, b.allowance, b.target, b.fn, !!b.remove));
        } catch (e) {
          return sendJson(res, 400, { error: (e as Error).message.split("\n")[0] });
        }
      }
      if (path === "/api/blox/prepare" || path === "/api/blox/submit") {
        if (req.method !== "POST") return sendJson(res, 405, { error: "POST" });
        if (limited(`blox:${ipOf(req)}`, 120)) return sendJson(res, 429, { error: "slow down" });
        const b = JSON.parse((await readBody(req)) || "{}");
        try {
          if (path === "/api/blox/submit") return sendJson(res, 200, await blox.submit(String(b.id), b.signature));
          if (!ADDR.test(b.account ?? "") || !ADDR.test(b.allowance ?? "") || !ADDR.test(b.key ?? "")) return sendJson(res, 400, { error: "account, allowance and key required" });
          if (limited(`blox-acct:${String(b.account).toLowerCase()}`, 30)) return sendJson(res, 429, { error: "too many requests for this account" });
          return sendJson(res, 200, await blox.prepareSetup(b.account, b.allowance, b.key));
        } catch (e) {
          return sendJson(res, 400, { error: (e as Error).message.split("\n")[0] });
        }
      }

      if (path === "/api/provision") {
        if (req.method !== "POST") return sendJson(res, 405, { error: "POST to provision a new agent" });
        if (limited(ipOf(req))) return sendJson(res, 429, { error: "too many agents from this address; try later" });
        return sendJson(res, 201, hosted.provision());
      }

      const tool = path.match(/^\/api\/tools\/([a-z_]+)$/);
      if (tool) {
        const ctx = await contextFor(req);
        if (!ctx) return sendJson(res, 403, { error: "missing or invalid bearer token; POST /api/provision to get one" });
        const t = TOOLS.find((x) => x.name === tool[1]);
        if (!t) return sendJson(res, 404, { error: `unknown tool; one of ${TOOLS.map((x) => x.name).join(", ")}` });
        const raw = req.method === "POST" ? await readBody(req) : "";
        const parsed = z.object(t.input).safeParse(raw ? JSON.parse(raw) : {});
        if (!parsed.success) return sendJson(res, 400, { error: "invalid arguments", issues: parsed.error.issues });
        return sendJson(res, 200, await t.run(parsed.data, ctx));
      }

      const pathToken = path.match(/^\/mcp\/a\/(alw_[0-9a-f]{48})$/)?.[1];
      if (path === "/mcp" || pathToken) {
        const ctx = pathToken ? await hosted.context(pathToken) : await contextFor(req);
        // 403 rather than 401: a 401 without OAuth metadata sends some clients into a failed OAuth flow.
        if (!ctx) return sendJson(res, 403, { error: "missing or invalid bearer token; POST /api/provision to get one" });
        // Stateless: a fresh server + transport per request.
        const server = createServer(ctx);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on("close", () => {
          transport.close();
          server.close();
        });
        await server.connect(transport);
        return void (await transport.handleRequest(req, res));
      }
      send(res, 404, "not found");
    } catch (e) {
      console.error(String((e as Error)?.message ?? e).replace(/alw_[0-9a-f]{48}/g, "alw_…"));
      if (!res.headersSent) sendJson(res, 500, { error: (e as Error).message });
    }
  }).listen(port, () =>
    console.error(`allowance hosted on :${port} (${base}), bloxchain broadcaster ${blox.broadcaster}${legacy ? `, legacy agent ${legacy.agent}` : ""}`),
  );
}

/** What the owner signs (personal_sign) to name their agent. The page builds the same text. */
export const ensMessage = (name: string, account: string, allowance: string, issued: number) =>
  `Publish the ENS name ${name} for my Allowance agent.\nAgent account: ${account}\nAllowance: ${allowance}\nIssued: ${issued}`;
