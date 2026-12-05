// End-to-end check through the MCP protocol: spawns the stdio server and calls each tool.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

const cfg = JSON.parse(readFileSync(`${homedir()}/.allowance/allowance.json`, "utf8"));
const transport = new StdioClientTransport({
  command: "pnpm",
  args: ["--silent", "--dir", "packages/mcp", "start"],
  env: { ...process.env, ALLOWANCE_ADDRESS: cfg.allowance } as Record<string, string>,
});
const c = new Client({ name: "smoke", version: "0" });
await c.connect(transport);
console.log("tools:", (await c.listTools()).tools.map((t) => t.name).join(", "));
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await c.callTool({ name, arguments: args });
  console.log(`\n> ${name} ${JSON.stringify(args)}\n${(r.content as { text: string }[])[0].text}`);
};
const run = Date.now().toString(36);
await call("allowance_get_budget");
await call("allowance_spend", { payee: cfg.coffeeShop, amount: "2.50", memo: "coffee", request_id: `small-${run}` });
await call("allowance_spend", { payee: cfg.coffeeShop, amount: "2.50", memo: "coffee", request_id: `small-${run}` });
await call("allowance_spend", { payee: cfg.coffeeShop, amount: "20", memo: "team lunch", request_id: `big-${run}` });
await call("allowance_spend", { payee: cfg.coffeeShop, amount: "60", request_id: `huge-${run}` });
await call("allowance_spend", { payee: "0x000000000000000000000000000000000000dEaD", amount: "1", request_id: `evil-${run}` });
await call("allowance_quote_swap", { token_out: cfg.mockWETH, amount_in: "3" });
await call("allowance_swap", { token_out: cfg.mockWETH, amount_in: "3", request_id: `swap-${run}` });
await call("allowance_spend", { payee: cfg.coffeeShop, amount: "4", memo: "different", request_id: `small-${run}` });
await call("allowance_list_pending");
await c.close();
