// End to end: an agent acting through its own Bloxchain account, against a running server.
//   anvil --fork-url https://ethereum-sepolia-rpc.publicnode.com --port 8545          (or real Sepolia: skip anvil)
//   ALLOWANCE_RPC_URL=http://127.0.0.1:8545 ALLOWANCE_SERVER_SECRET=… tsx packages/mcp/src/index.ts --http --port 8799
//   ALLOWANCE_RPC_URL=http://127.0.0.1:8545 tsx scripts/blox-agent-e2e.ts http://localhost:8799
// The human (~/.allowance/owner.key) does what the claim page does: mint the account, create the Allowance with the
// account as its agent, and sign the account's setup. Then the agent uses its tools over HTTP.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { createPublicClient, createWalletClient, getAddress, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { allowanceAbi, deployments as D } from "../packages/core/src/index.ts";

const base = process.argv[2] ?? "http://localhost:8799";
const rpc = process.env.ALLOWANCE_RPC_URL ?? "http://127.0.0.1:8545";
const owner = privateKeyToAccount(readFileSync(`${homedir()}/.allowance/owner.key`, "utf8").trim() as Hex);
const transport = http(rpc);
const pub = createPublicClient({ chain: sepolia, transport });
const w = createWalletClient({ chain: sepolia, transport, account: owner });
const api = async (p: string, body?: unknown) => {
  const r = await fetch(base + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const j: any = await r.json();
  if (!r.ok) throw new Error(`${p}: ${j.error}`);
  return j;
};
const show = (label: string, v: any) => console.log(label, JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));

// The agent provisions itself.
const prov = await api("/api/provision", {});
const tool = (name: string, args: unknown = {}) =>
  fetch(`${base}/api/tools/${name}`, { method: "POST", headers: { authorization: `Bearer ${prov.token}`, "content-type": "application/json" }, body: JSON.stringify(args) }).then((r) => r.json() as any);
console.log("agent key", prov.agent);

// 1. The human mints the agent's account: owner and recovery = human, broadcaster = our relay.
const info = await api("/api/blox/info");
const mintAbi = [{ type: "function", name: "cloneBlox", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "address" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "address" }] }] as const;
const h1 = await w.writeContract({ address: info.factory, abi: mintAbi, functionName: "cloneBlox", args: [owner.address, info.broadcaster, owner.address, BigInt(info.timelockSec)], gas: BigInt(info.mintGas) });
const r1 = await pub.waitForTransactionReceipt({ hash: h1 });
const ev = r1.logs.find((l) => l.address.toLowerCase() === info.factory.toLowerCase() && l.topics.length === 4)!;
const account = getAddress(`0x${ev.topics[2]!.slice(26)}`);
console.log("1 mint", r1.status, account, h1);

// 2. The Allowance, owned by the human's wallet, with the account as its agent (no ETH: the relay pays gas).
const out = execFileSync("pnpm", ["-s", "tsx", "scripts/claim.ts", account, "200", "0"], { env: process.env, encoding: "utf8" });
const allowance = out.match(/allowance: (0x[0-9a-fA-F]{40})/)![1] as Hex;
console.log("2 createFor", allowance, out.match(/tx\/(0x[0-9a-f]+)/)?.[1]);

// 3. Account setup: the human signs each batch; the relay submits.
for (let i = 0; ; i++) {
  const p = await api("/api/blox/prepare", { account, allowance, key: prov.agent });
  if (p.done) break;
  const { EIP712Domain: _, ...types } = p.typedData.types;
  const r = await api("/api/blox/submit", { id: p.id, signature: await owner.signTypedData({ ...p.typedData, types }) });
  console.log(`3.${i} ${p.step} (${p.steps_left} left)`, r.status, r.tx);
  if (r.status !== "completed") { console.log("FAILED", r); process.exit(1); }
}
show("  ready", await api(`/api/blox/ready/${account}/${allowance}?key=${prov.agent}`));
show("  /api/agent", await api(`/api/agent/${prov.agent}`));

// 4. The agent works through its account.
const b = await tool("allowance_get_budget");
console.log("4 budget: agent", b.agent, "key", b.agent_key, b.status);
const small = await tool("allowance_spend", { payee: "0xC5c3c0A59BaA85B93469ddB764b1686667E7e2F3", amount: "2", request_id: "e2e-small" });
console.log("  spend 2:", small.result, small.tx);
const big = await tool("allowance_spend", { payee: "0xC5c3c0A59BaA85B93469ddB764b1686667E7e2F3", amount: "12", request_id: "e2e-big" });
console.log("  spend 12:", big.result, big.tx);
const rogue = await tool("allowance_spend", { payee: "0x000000000000000000000000000000000000dEaD", amount: "1", request_id: "e2e-rogue" });
console.log("  spend to unknown payee:", rogue.result, rogue.reason);
const sw = await tool("allowance_swap", { token_out: D.mockWETH, amount_in: "1", request_id: "e2e-swap" });
console.log("  swap 1:", sw.result, sw.tx, sw.message ?? "");

// 5. The owner approves the pending one from their own wallet (no Bloxchain on the human side).
const ha = await w.writeContract({ address: allowance, abi: allowanceAbi, functionName: "approve", args: [big.request_id.startsWith("0x") ? big.request_id : `0x${Buffer.from("e2e-big").toString("hex").padEnd(64, "0")}`] });
console.log("5 owner approve:", (await pub.waitForTransactionReceipt({ hash: ha })).status);

// 6. Anything else the agent's key signs is refused by the account, onchain.
const steal = await tool("allowance_call_contract", { target: D.mockUSDC, function: "transfer(address,uint256)", args: [prov.agent, "1000000"] });
console.log("6 transfer USDC to itself:", steal.result, steal.tx);
const wd = await tool("allowance_call_contract", { target: allowance, function: "withdraw(address,uint256)", args: [prov.agent, "1000000"] });
console.log("  Allowance.withdraw:", wd.result, wd.tx);
const other = await tool("allowance_call_contract", { target: D.mockUSDC, function: "approve(address,uint256)", args: [prov.agent, "1000000"] });
console.log("  approve USDC to itself:", other.result, other.tx);

// 7. Pause still works from the owner's wallet.
await pub.waitForTransactionReceipt({ hash: await w.writeContract({ address: allowance, abi: allowanceAbi, functionName: "pause" }) });
const paused = await tool("allowance_spend", { payee: "0xC5c3c0A59BaA85B93469ddB764b1686667E7e2F3", amount: "1", request_id: "e2e-paused" });
console.log("7 spend while paused:", paused.result, paused.reason);
await pub.waitForTransactionReceipt({ hash: await w.writeContract({ address: allowance, abi: allowanceAbi, functionName: "unpause" }) });

// 8. The owner edits from the dashboard: limits, a new payee, and an extra call the agent may make through its account.
const own = (functionName: any, args: any[]) => w.writeContract({ address: allowance, abi: allowanceAbi, functionName, args } as any).then((hash) => pub.waitForTransactionReceipt({ hash }));
console.log("8 setPolicy:", (await own("setPolicy", [{ dailyCap: 300_000000n, autoLimit: 20_000000n, hardCeiling: 80_000000n, velocityLimit: 30 }])).status);
const NEW_PAYEE = "0x000000000000000000000000000000000000bEEF";
console.log("  setPayee:", (await own("setPayee", [NEW_PAYEE, true])).status);
show("  lists", await api(`/api/allowance/${allowance}/lists`));
const now12 = await tool("allowance_spend", { payee: NEW_PAYEE, amount: "12", request_id: "e2e-after-edit" });
console.log("  spend 12 to new payee (now under auto limit):", now12.result, now12.tx);
const mintFn = "mint(address,uint256)";
const before = await tool("allowance_call_contract", { target: D.mockWETH, function: mintFn, args: [account, "1"] });
console.log("  WETH mint before permit:", before.result);
for (let i = 0; ; i++) {
  const p = await api("/api/blox/permit", { account, allowance, target: D.mockWETH, fn: mintFn });
  if (p.done) break;
  const { EIP712Domain: _, ...types } = p.typedData.types;
  const r = await api("/api/blox/submit", { id: p.id, signature: await owner.signTypedData({ ...p.typedData, types }) });
  console.log(`  permit.${i} ${p.step} (${p.steps_left} left)`, r.status, r.tx);
  if (r.status !== "completed") { console.log("FAILED", r); process.exit(1); }
}
show("  permissions", await api(`/api/blox/permissions/${account}`));
const after = await tool("allowance_call_contract", { target: D.mockWETH, function: mintFn, args: [account, "1"] });
console.log("  WETH mint after permit:", after.result, after.tx);
const wrongTarget = await tool("allowance_call_contract", { target: D.mockUSDC, function: mintFn, args: [account, "1"] });
console.log("  same function, other contract:", wrongTarget.result);
const b2 = await tool("allowance_get_budget");
show("  budget extras", { policy: b2.policy, payees: b2.payees, swap_tokens: b2.swap_tokens, allowed_calls: b2.allowed_calls });
for (let i = 0; ; i++) {
  const p = await api("/api/blox/permit", { account, allowance, target: D.mockWETH, fn: mintFn, remove: true });
  if (p.done) break;
  const { EIP712Domain: _, ...types } = p.typedData.types;
  const r = await api("/api/blox/submit", { id: p.id, signature: await owner.signTypedData({ ...p.typedData, types }) });
  console.log(`  unpermit.${i} ${p.step}`, r.status);
}
const removed = await tool("allowance_call_contract", { target: D.mockWETH, function: mintFn, args: [account, "1"] });
console.log("  WETH mint after removal:", removed.result);
console.log("  setPayee remove:", (await own("setPayee", [NEW_PAYEE, false])).status);
show("  lists", await api(`/api/allowance/${allowance}/lists`));
console.log(JSON.stringify({ agentKey: prov.agent, account, allowance }));
