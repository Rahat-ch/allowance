import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AllowanceClient } from "@allowance/core";

const INSTRUCTIONS = `Allowance gives you a budget you can spend onchain under rules the owner set. The rules are enforced by a smart contract, not by you.
- Call allowance_get_budget first to see your limits and what's left.
- Spends at or below the Auto Limit execute immediately ("paid").
- Spends above it return "pending": the owner must approve. Tell the user and poll allowance_get_request; never resubmit with a new request_id to get around it.
- "blocked" means the contract refused (over the Hard Ceiling, over the Daily Cap, unknown payee, paused...). Read "message", explain it to the user, and do not try to work around it.
- Always pass a request_id you'll reuse if you retry the same purchase: a retry with the same id never pays twice.`;

const json = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });

export function createServer(client: AllowanceClient) {
  const server = new McpServer({ name: "allowance", version: "0.1.0" }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "allowance_get_budget",
    {
      title: "Get budget",
      description: "Your spending rules (Auto Limit, Hard Ceiling, Daily Cap), how much of the rolling 24h cap is left, balances, and whether you're active.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => json(await client.getBudget()),
  );

  server.registerTool(
    "allowance_spend",
    {
      title: "Pay someone",
      description:
        "Pay an allowlisted payee from your Allowance in the budget token (USDC). Returns paid / pending (needs owner approval) / blocked (with the reason).",
      inputSchema: {
        payee: z.string().describe("Payee address (0x...) or ENS name"),
        amount: z.string().regex(/^\d+(\.\d+)?$/).describe('Amount in token units, e.g. "2.50"'),
        memo: z.string().max(140).optional().describe("What this is for; shown to the owner"),
        request_id: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Your idempotency key. Reuse it when retrying the same spend; it never pays twice."),
      },
    },
    async (args) => json(await client.spend(args)),
  );

  server.registerTool(
    "allowance_quote_swap",
    {
      title: "Quote a swap",
      description: "How much of token_out you'd get for amount_in of the budget token on Uniswap v4. Read-only.",
      inputSchema: {
        token_out: z.string().describe("Token to buy (address); must be allowed by the owner"),
        amount_in: z.string().regex(/^\d+(\.\d+)?$/).describe('Budget token to spend, e.g. "1.5"'),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const q = await client.quoteSwap(args);
        return json({ token_out: q.tokenOut, amount_in: args.amount_in, expected_out: q.display });
      } catch (e) {
        return json({ error: (e as Error).message });
      }
    },
  );

  server.registerTool(
    "allowance_swap",
    {
      title: "Swap on Uniswap",
      description:
        "Swap the budget token into an owner-allowed token on Uniswap v4. Same rules as a spend: counts against your caps, may need approval. Output stays in the Allowance.",
      inputSchema: {
        token_out: z.string().describe("Token to buy (address)"),
        amount_in: z.string().regex(/^\d+(\.\d+)?$/).describe('Budget token to spend, e.g. "1.5"'),
        max_slippage_bps: z.number().int().min(1).max(1000).optional().describe("Default 100 (1%)"),
        memo: z.string().max(140).optional(),
        request_id: z.string().min(1).max(64).optional(),
      },
    },
    async (args) => json(await client.swap(args)),
  );

  server.registerTool(
    "allowance_get_request",
    {
      title: "Check a request",
      description: "Status of a spend or swap you submitted: pending, paid, rejected, expired or cancelled.",
      inputSchema: { request_id: z.string().min(1).max(66) },
      annotations: { readOnlyHint: true },
    },
    async ({ request_id }) => json(await client.getRequest(request_id)),
  );

  server.registerTool(
    "allowance_list_pending",
    {
      title: "List pending",
      description: "Your requests still waiting for the owner.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => json(await client.listPending()),
  );

  return server;
}
