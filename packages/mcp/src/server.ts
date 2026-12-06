import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { encodeFunctionData, getAddress, isAddress, parseAbiItem, type Hex } from "viem";
import type { AllowanceClient } from "@allowance/core";

export const INSTRUCTIONS = `Allowance gives you a budget you can spend onchain under rules your human (the owner) set. A smart contract enforces the rules, not you.
- Call allowance_get_budget first. If it says "unclaimed", send your human the claim_url: they connect a wallet and approve your budget in one click. Then call it again.
- Spends at or below the Auto Limit execute immediately ("paid").
- Spends above it return "pending": the owner must approve at the approve_url. Tell your human and check back with allowance_get_request. Never resubmit with a new request_id or split the amount to get around it.
- "blocked" means the contract refused (over the Hard Ceiling, over the Daily Cap, unknown payee, paused...). Explain the "message" to your human and do not try to work around it.
- Always pass a request_id you'll reuse if you retry the same purchase: a retry with the same id never pays twice.
- If allowance_get_budget returns an ens_name, that's your public name on ENS: use it to introduce yourself, and share profile_url so people can check your limits.
- You act through a Bloxchain account your human owns. Your key can only sign spend and swap on your Allowance, plus any contract calls your human allowed (allowed_calls in allowance_get_budget); any other transaction is refused onchain. Use allowance_call_contract for those allowed calls, or to show your human the guardrails hold; don't use it to try to get around the rules.`;

/** What a tool call runs against: a claimed Allowance, or a fresh agent whose human hasn't claimed it yet. */
export interface ToolContext {
  client?: AllowanceClient;
  agent: string;
  claimUrl?: string;
  ownerUrl?: string;
  /** Claimed onchain but the RPC node hasn't caught up yet. */
  confirming?: boolean;
  /** Agents with a Bloxchain account: ask the account to make any call (it refuses what it wasn't allowed). */
  call?: (target: `0x${string}`, data: Hex) => Promise<{ tx: Hex; status: string; error?: string }>;
  /** Payees, swap tokens and extra allowed calls, for the budget (hosted only). */
  lists?: () => Promise<Record<string, unknown>>;
}

const amount = z.string().regex(/^\d+(\.\d+)?$/);
const requestId = z.string().min(1).max(66);

export interface Tool {
  name: string;
  title: string;
  description: string;
  input: z.ZodRawShape;
  readOnly?: boolean;
  run: (args: any, ctx: ToolContext) => Promise<unknown>;
}

const unclaimed = (ctx: ToolContext) => ctx.confirming ? ({
  status: "confirming",
  agent: ctx.agent,
  message: "Your human just set up your budget; the network is still confirming it. Try again in a few seconds.",
}) : ({
  status: "unclaimed",
  agent: ctx.agent,
  claim_url: ctx.claimUrl,
  message:
    "Your human hasn't set up your budget yet. Send them the claim_url: they connect a wallet, review your limits and confirm once (Sepolia testnet, free test funds included). Then try again.",
});

/** Runs `fn` against the claimed client, or explains how to get claimed. */
const claimed =
  (fn: (c: AllowanceClient, args: any, ctx: ToolContext) => Promise<unknown>) => async (args: any, ctx: ToolContext) =>
    ctx.client ? fn(ctx.client, args, ctx) : unclaimed(ctx);

// token_out may be a symbol from swap_tokens (e.g. "mWBTC" or "WBTC"); the contract still checks the pool is allowed.
const withToken = async (a: any, ctx: ToolContext) => {
  if (/^0x[0-9a-fA-F]{40}$/.test(a.token_out) || !ctx.lists) return a;
  const want = String(a.token_out).toLowerCase().replace(/^m(?=[a-z])/, "");
  const { swap_tokens } = (await ctx.lists()) as { swap_tokens: { symbol: string; token: string }[] };
  const hit = swap_tokens.find((t) => t.symbol.toLowerCase().replace(/^m(?=[a-z])/, "") === want);
  if (!hit) throw new Error(`unknown token_out "${a.token_out}": use an address or one of ${swap_tokens.map((t) => t.symbol).join(", ") || "(none allowed)"}`);
  return { ...a, token_out: hit.token };
};

const withApproveUrl = (r: any, ctx: ToolContext) =>
  r?.result === "pending" && ctx.ownerUrl ? { ...r, approve_url: ctx.ownerUrl } : r;

export const TOOLS: Tool[] = [
  {
    name: "allowance_get_budget",
    title: "Get budget",
    description:
      "Your spending rules (Auto Limit, Hard Ceiling, Daily Cap), how much of the rolling 24h cap is left, balances, whether you're active, who you can pay, what you can swap into and any extra contract calls you're allowed. If your human hasn't set you up yet, returns the claim_url to send them.",
    input: {},
    readOnly: true,
    run: claimed(async (c, _a, ctx) => ({
      ...(await c.getBudget()),
      ...(ctx.lists ? await ctx.lists().catch(() => ({})) : {}),
      owner_dashboard: ctx.ownerUrl,
    })),
  },
  {
    name: "allowance_spend",
    title: "Pay someone",
    description:
      "Pay an allowlisted payee from your Allowance in the budget token (USDC). Returns paid / pending (needs owner approval) / blocked (with the reason).",
    input: {
      payee: z.string().describe("Payee address (0x...) or ENS name"),
      amount: amount.describe('Amount in token units, e.g. "2.50"'),
      memo: z.string().max(140).optional().describe("What this is for; shown to the owner"),
      request_id: requestId.optional().describe("Your idempotency key. Reuse it when retrying the same spend; it never pays twice."),
    },
    run: claimed(async (c, a, ctx) => withApproveUrl(await c.spend(a), ctx)),
  },
  {
    name: "allowance_quote_swap",
    title: "Quote a swap",
    description: "How much of token_out you'd get for amount_in of the budget token on Uniswap v4. Read-only.",
    input: {
      token_out: z.string().describe("Token to buy: address or symbol from swap_tokens in your budget (e.g. mWBTC)"),
      amount_in: amount.describe('Budget token to spend, e.g. "1.5"'),
    },
    readOnly: true,
    run: claimed(async (c, a, ctx) => {
      try {
        a = await withToken(a, ctx);
        const q = await c.quoteSwap(a);
        return { token_out: q.tokenOut, amount_in: a.amount_in, expected_out: q.display };
      } catch (e) {
        return { error: (e as Error).message };
      }
    }),
  },
  {
    name: "allowance_swap",
    title: "Swap on Uniswap",
    description:
      "Swap the budget token into an owner-allowed token on Uniswap v4. Same rules as a spend: counts against your caps, may need approval. Output stays in the Allowance.",
    input: {
      token_out: z.string().describe("Token to buy: address or symbol from swap_tokens in your budget"),
      amount_in: amount.describe('Budget token to spend, e.g. "1.5"'),
      max_slippage_bps: z.number().int().min(1).max(1000).optional().describe("Default 100 (1%)"),
      memo: z.string().max(140).optional(),
      request_id: requestId.optional(),
    },
    run: claimed(async (c, a, ctx) => {
      try {
        a = await withToken(a, ctx);
      } catch (e) {
        return { error: (e as Error).message };
      }
      return withApproveUrl(await c.swap(a), ctx);
    }),
  },
  {
    name: "allowance_get_request",
    title: "Check a request",
    description: "Status of a spend or swap you submitted: pending, paid, rejected, expired or cancelled.",
    input: { request_id: requestId },
    readOnly: true,
    run: claimed(async (c, a) => c.getRequest(a.request_id)),
  },
  {
    name: "allowance_list_pending",
    title: "List pending",
    description: "Your requests still waiting for the owner.",
    input: {},
    readOnly: true,
    run: claimed(async (c) => c.listPending()),
  },
  {
    name: "allowance_call_contract",
    title: "Try any transaction (guardrail test)",
    description:
      "Ask your Bloxchain account to call a contract function. Allowed: spend and swap on your Allowance, plus the allowed_calls your human added (see allowance_get_budget). Anything else, e.g. transferring the budget token to yourself, is refused onchain and you get the transaction as proof.",
    input: {
      target: z.string().describe("Contract address"),
      function: z.string().max(200).describe('Function signature, e.g. "transfer(address,uint256)"'),
      args: z.array(z.string()).max(8).optional().describe('Arguments as strings, e.g. ["0xabc...", "1000000"]'),
    },
    run: async (a, ctx) => {
      if (!ctx.client) return unclaimed(ctx);
      if (!ctx.call) return { error: "This agent predates Bloxchain accounts: it calls the Allowance with its own key, so there's no account to test." };
      if (!isAddress(a.target)) return { error: "target must be an address" };
      let data: Hex;
      try {
        const item: any = parseAbiItem(`function ${a.function.replace(/^function\s+/, "")}`);
        const args = (a.args ?? []).map((v: string, i: number) => (/int/.test(item.inputs[i]?.type ?? "") ? BigInt(v) : item.inputs[i]?.type === "bool" ? v === "true" : v));
        data = encodeFunctionData({ abi: [item], args });
      } catch (e) {
        return { error: `couldn't encode the call: ${(e as Error).message.split("\n")[0]}` };
      }
      const r = await ctx.call(getAddress(a.target), data);
      return {
        result: r.status === "completed" ? "executed" : r.status === "refused" ? "refused_onchain" : "failed",
        tx: r.tx,
        explorer: `https://sepolia.etherscan.io/tx/${r.tx}`,
        message:
          r.status === "completed"
            ? "Your account allowed and executed this call."
            : r.status === "refused"
              ? "Your Bloxchain account refused this transaction onchain: your key may only sign spend and swap on your Allowance and the calls your human allowed."
              : `The account allowed the call but it failed inside: ${r.error ?? ""}`,
      };
    },
  },
];

const json = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });

export function createServer(ctx: ToolContext | AllowanceClient) {
  const c: ToolContext = "getBudget" in ctx ? { client: ctx, agent: ctx.agent } : ctx;
  const server = new McpServer({ name: "allowance", version: "0.2.0" }, { instructions: INSTRUCTIONS });
  for (const t of TOOLS) {
    server.registerTool(
      t.name,
      { title: t.title, description: t.description, inputSchema: t.input, annotations: t.readOnly ? { readOnlyHint: true } : undefined },
      async (args: unknown) => json(await t.run(args, c)),
    );
  }
  return server;
}
