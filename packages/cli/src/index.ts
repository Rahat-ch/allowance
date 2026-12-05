// allowance: the agent CLI. Every command prints one JSON object so any agent can parse it.
//   allowance budget
//   allowance spend <payee> <amount> [--memo text] [--id request-id]
//   allowance quote <tokenOut> <amountIn>
//   allowance swap <tokenOut> <amountIn> [--slippage-bps 100] [--memo text] [--id request-id]
//   allowance status <request-id>
//   allowance pending
// Config: ALLOWANCE_ADDRESS and ALLOWANCE_AGENT_KEY (or ALLOWANCE_AGENT_KEY_FILE, default ~/.allowance/agent.key).
import { configFromEnv, createAllowanceClient } from "@allowance/core";

const [cmd, ...rest] = process.argv.slice(2);
const flags: Record<string, string> = {};
const pos: string[] = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith("--")) flags[rest[i].slice(2)] = rest[++i] ?? "";
  else pos.push(rest[i]);
}
const out = (v: unknown) => console.log(JSON.stringify(v, null, 2));
const need = (n: number, usage: string) => {
  if (pos.length < n) {
    out({ error: `usage: allowance ${usage}` });
    process.exit(2);
  }
};

const HELP = `allowance <command>
  budget                                   your rules and what's left
  spend <payee> <amount> [--memo m] [--id id]
  quote <tokenOut> <amountIn>
  swap <tokenOut> <amountIn> [--slippage-bps n] [--memo m] [--id id]
  status <request-id>
  pending`;

if (!cmd || cmd === "help" || cmd === "--help") {
  console.log(HELP);
  process.exit(0);
}

try {
  const c = createAllowanceClient(configFromEnv());
  switch (cmd) {
    case "budget":
      out(await c.getBudget());
      break;
    case "spend":
      need(2, "spend <payee> <amount> [--memo m] [--id id]");
      out(await c.spend({ payee: pos[0], amount: pos[1], memo: flags.memo, request_id: flags.id }));
      break;
    case "quote": {
      need(2, "quote <tokenOut> <amountIn>");
      const q = await c.quoteSwap({ token_out: pos[0], amount_in: pos[1] });
      out({ token_out: q.tokenOut, amount_in: pos[1], expected_out: q.display });
      break;
    }
    case "swap":
      need(2, "swap <tokenOut> <amountIn> [--slippage-bps n] [--memo m] [--id id]");
      out(
        await c.swap({
          token_out: pos[0],
          amount_in: pos[1],
          max_slippage_bps: flags["slippage-bps"] ? Number(flags["slippage-bps"]) : undefined,
          memo: flags.memo,
          request_id: flags.id,
        }),
      );
      break;
    case "status":
      need(1, "status <request-id>");
      out(await c.getRequest(pos[0]));
      break;
    case "pending":
      out(await c.listPending());
      break;
    default:
      console.log(HELP);
      process.exit(2);
  }
} catch (e) {
  out({ error: (e as Error).message.split("\n")[0] });
  process.exit(1);
}
