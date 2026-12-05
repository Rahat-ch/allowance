// Hosted multi-agent mode. The server stores nothing:
//   - each agent gets a random token (its MCP credential);
//   - its signing key is keccak256(serverSecret, token), so only this server can sign for it;
//   - the factory maps agent address -> Allowance onchain (allowanceOfAgent), set when the human claims.
import { createPublicClient, http, keccak256, concat, toHex, stringToHex, zeroAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { randomBytes } from "node:crypto";
import { createAllowanceClient, allowanceFactoryAbi, deployments, type AllowanceClient } from "@allowance/core";
import type { ToolContext } from "./server.ts";

const TOKEN_RE = /^alw_[0-9a-f]{48}$/;

export function createHosted(opts: { secret: string; publicUrl: string; rpcUrl?: string }) {
  const rpcUrl = opts.rpcUrl ?? "https://ethereum-sepolia-rpc.publicnode.com";
  const pub = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
  const factory = deployments.allowanceFactory as Address;
  const secret = stringToHex(opts.secret);
  const clients = new Map<string, AllowanceClient>();

  const keyFor = (token: string): Hex => keccak256(concat([secret, stringToHex(token)]));
  const agentOf = (token: string): Address => privateKeyToAccount(keyFor(token)).address;
  const isToken = (t: string) => TOKEN_RE.test(t);

  const urls = (agent: string, allowance?: string) => ({
    claimUrl: `${opts.publicUrl}/claim/${agent}`,
    ownerUrl: allowance ? `${opts.publicUrl}/owner/${allowance}` : undefined,
  });

  function provision() {
    const token = `alw_${randomBytes(24).toString("hex")}`;
    const agent = agentOf(token);
    return {
      token,
      agent,
      mcp_url: `${opts.publicUrl}/mcp`,
      mcp_header: `Authorization: Bearer ${token}`,
      mcp_url_no_header: `${opts.publicUrl}/mcp/a/${token}`,
      http_api: `${opts.publicUrl}/api/tools/<tool_name>`,
      claim_url: urls(agent).claimUrl,
    };
  }

  async function allowanceOf(agent: Address): Promise<Address | undefined> {
    const a = await pub.readContract({ address: factory, abi: allowanceFactoryAbi, functionName: "allowanceOfAgent", args: [agent] });
    return a === zeroAddress ? undefined : a;
  }

  /** Tool context for a token: claimed (has a client) or not yet. */
  async function context(token: string): Promise<ToolContext> {
    const cached = clients.get(token);
    if (cached) return { client: cached, agent: cached.agent, ...urls(cached.agent, cached.address) };
    const agent = agentOf(token);
    const allowance = await allowanceOf(agent);
    if (!allowance) return { agent, ...urls(agent) };
    // Public RPCs are load-balanced: right after a claim, some nodes may not see the new contract yet.
    if (!(await pub.getCode({ address: allowance }))) return { agent, ...urls(agent), confirming: true };
    const client = createAllowanceClient({ address: allowance, agentKey: keyFor(token), rpcUrl });
    clients.set(token, client);
    return { client, agent, ...urls(agent, allowance) };
  }

  return { provision, context, isToken, allowanceOf, factory };
}

export type Hosted = ReturnType<typeof createHosted>;
export { toHex };
