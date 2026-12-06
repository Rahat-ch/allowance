// Hosted multi-agent mode. The server stores nothing:
//   - each agent gets a random token (its MCP credential);
//   - its signing key is keccak256(serverSecret, token), so only this server can sign for it;
//   - the agent acts through a Bloxchain account the human owns; the account's agent role holds this key, and the
//     factory maps account -> Allowance onchain. Older agents (before Bloxchain) are the Allowance's agent directly.
import { createPublicClient, http, keccak256, concat, toHex, stringToHex, zeroAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { randomBytes } from "node:crypto";
import { createAllowanceClient, allowanceFactoryAbi, deployments, type AllowanceClient } from "@allowance/core";
import type { ToolContext } from "./server.ts";
import type { Blox } from "./blox.ts";
import type { Lists } from "./lists.ts";
import type { Ens } from "./ens.ts";

const TOKEN_RE = /^alw_[0-9a-f]{48}$/;

export function createHosted(opts: { secret: string; publicUrl: string; rpcUrl?: string; blox: Blox; lists: Lists; ens: Ens }) {
  const rpcUrl = opts.rpcUrl ?? "https://ethereum-sepolia-rpc.publicnode.com";
  const pub = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
  const factory = deployments.allowanceFactory as Address;
  const secret = stringToHex(opts.secret);
  const clients = new Map<string, AllowanceClient>();

  const keyFor = (token: string): Hex => keccak256(concat([secret, stringToHex(token)]));
  const agentOf = (token: string): Address => privateKeyToAccount(keyFor(token)).address;
  const isToken = (t: string) => TOKEN_RE.test(t);

  const symbols = new Map<string, string>(((deployments as any).uniswap.pools as { token: string; symbol: string }[]).map((p) => [p.token.toLowerCase(), p.symbol]));
  const symbolOf = async (t: Address) =>
    symbols.get(t.toLowerCase()) ??
    (await pub.readContract({ address: t, abi: [{ type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] }], functionName: "symbol" }).catch(() => "?"));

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
    if (cached) return ctxFor(token, cached);
    const key = privateKeyToAccount(keyFor(token));
    const agent = key.address;
    // Before Bloxchain, the key itself was the Allowance's agent.
    const direct = await allowanceOf(agent);
    let client: AllowanceClient;
    if (direct) {
      if (!(await pub.getCode({ address: direct }))) return { agent, ...urls(agent), confirming: true };
      client = createAllowanceClient({ address: direct, agentKey: keyFor(token), rpcUrl });
    } else {
      const found = await opts.blox.findByKey(agent);
      if (!found) return { agent, ...urls(agent) };
      // Public RPCs are load-balanced: right after a claim, some nodes may not see the new contract yet.
      if (!(await pub.getCode({ address: found.allowance }))) return { agent, ...urls(agent), confirming: true };
      const { account, allowance } = found;
      client = createAllowanceClient({
        address: allowance,
        agentKey: keyFor(token),
        rpcUrl,
        via: { account, execute: (data) => opts.blox.agentCall(account, key, allowance, data) },
      });
    }
    clients.set(token, client);
    return ctxFor(token, client);
  }

  const ctxFor = (token: string, client: AllowanceClient): ToolContext => {
    const governed = client.agent !== client.agentKey;
    const key = privateKeyToAccount(keyFor(token));
    return {
      client,
      agent: client.agent,
      ...urls(key.address, client.address),
      call: governed ? (target, data) => opts.blox.agentCall(client.agent as Address, key, target, data) : undefined,
      lists: async () => {
        const [l, calls, name] = await Promise.all([
          opts.lists.get(client.address),
          governed ? opts.blox.permissions(client.agent as Address) : undefined,
          opts.ens.nameOf(client.agent as Address).catch(() => undefined),
        ]);
        return {
          ens_name: name ?? null,
          ...(name ? { profile_url: `${opts.publicUrl}/agent/${name}` } : { ens_hint: "No ENS name yet: your human can name you from the owner dashboard." }),
          payees: l.payees,
          swap_tokens: await Promise.all(l.swap_tokens.map(async (p) => ({ symbol: await symbolOf(p.token), token: p.token, pool: `Uniswap v4, fee ${p.fee / 10000}%` }))),
          ...(calls ? { allowed_calls: calls.filter((c) => !c.builtin).map((c) => ({ function: c.fn, targets: c.targets })) } : {}),
        };
      },
    };
  };

  return { provision, context, isToken, allowanceOf, factory };
}

export type Hosted = ReturnType<typeof createHosted>;
export { toHex };
