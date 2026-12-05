// Full Bloxchain flow against a running server, signing as the browser wallet would.
// Meant for an anvil fork of Sepolia (it fast-forwards time past the 24h lock):
//   anvil --fork-url https://ethereum-sepolia-rpc.publicnode.com --port 8545
//   ALLOWANCE_RPC_URL=http://127.0.0.1:8545 <start server on :8799>
//   ALLOWANCE_RPC_URL=http://127.0.0.1:8545 tsx scripts/blox-timelock-e2e.ts http://localhost:8799
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { createPublicClient, createWalletClient, erc20Abi, formatUnits, getAddress, http, parseUnits, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { deployments as D } from "../packages/core/src/index.ts";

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
const sign = async (prep: any) => {
  const { EIP712Domain: _, ...types } = prep.typedData.types;
  return api("/api/blox/submit", { id: prep.id, signature: await owner.signTypedData({ ...prep.typedData, types }) });
};
const gasOf = async (h: Hex) => (await pub.getTransactionReceipt({ hash: h })).gasUsed;
const send = async (t: { to: Hex; data: Hex; gas: string }) => {
  const h = await w.sendTransaction({ to: t.to, data: t.data, gas: BigInt(t.gas) });
  return pub.waitForTransactionReceipt({ hash: h });
};
const usdc = (a: Hex) => pub.readContract({ address: D.mockUSDC as Hex, abi: erc20Abi, functionName: "balanceOf", args: [a] });

// Agent provisions itself.
const prov = await api("/api/provision", {});
const tool = (name: string, args: unknown) =>
  fetch(`${base}/api/tools/${name}`, { method: "POST", headers: { authorization: `Bearer ${prov.token}`, "content-type": "application/json" }, body: JSON.stringify(args) }).then((r) => r.json() as any);
console.log("agent", prov.agent);

// 1. Mint the account.
const info = await api("/api/blox/info");
const mintAbi = [{ type: "function", name: "cloneBlox", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "address" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "address" }] }] as const;
const h1 = await w.writeContract({ address: info.factory, abi: mintAbi, functionName: "cloneBlox", args: [owner.address, info.broadcaster, owner.address, BigInt(info.timelockSec)], gas: BigInt(info.mintGas) });
const r1 = await pub.waitForTransactionReceipt({ hash: h1 });
const ev = r1.logs.find((l) => l.address.toLowerCase() === info.factory.toLowerCase() && l.topics.length === 4)!;
const account = getAddress(`0x${ev.topics[2]!.slice(26)}`);
console.log("1 mint", r1.status, account, "gas", r1.gasUsed);

// 2. Create the Allowance owned by the account.
const out = execFileSync("pnpm", ["-s", "tsx", "scripts/claim.ts", prov.agent], { env: { ...process.env, CLAIM_OWNER: account }, encoding: "utf8" });
const allowance = out.match(/allowance: (0x[0-9a-fA-F]{40})/)![1] as Hex;
console.log("2 createFor", allowance);

// 3. Setup batches until done.
for (let i = 0; ; i++) {
  const p = await api("/api/blox/prepare", { kind: "setup", account, allowance });
  if (p.done) break;
  const r = await sign(p);
  console.log(`3.${i} ${p.step} (${p.steps_left} left)`, r.status, "gas", await gasOf(r.tx), r.tx);
  if (r.status !== "completed") { console.log("FAILED_TX", r.tx); process.exit(1); }
}
const ready = await api(`/api/blox/ready/${account}/${allowance}`);
console.log("  ready", ready.ready, ready.functions.map((f: any) => `${f.fn.split("(")[0]}:${f.mode}:${f.ready ? "ok" : "NO"}`).join(" "));

// 4. Agent spends; owner approves the pending one with a free signature.
console.log("4 agent spend 2:", (await tool("allowance_spend", { payee: "0xC5c3c0A59BaA85B93469ddB764b1686667E7e2F3", amount: "2", request_id: "t-small" })).result);
console.log("  agent spend 12:", (await tool("allowance_spend", { payee: "0xC5c3c0A59BaA85B93469ddB764b1686667E7e2F3", amount: "12", request_id: "t-big" })).result);
const ap = await sign(await api("/api/blox/prepare", { kind: "call", account, allowance, fn: "approve", request_id: "t-big" }));
console.log("  approve via signature:", ap.status, ap.tx);

// 5. Instant withdraw is refused: withdraw has no signature path.
const iw = await sign(await api("/api/blox/prepare", { kind: "call", account, allowance, fn: "withdraw" }));
console.log("5 instant withdraw:", iw.status, iw.tx);

// 6. Time-locked withdraw: request, early approve refused, approve after 24h.
const before = await usdc(owner.address);
const req = await send(await api("/api/blox/prepare", { kind: "timelock", account, allowance, op: "request", fn: "withdraw", args: [owner.address, parseUnits("5", 6).toString()] }));
console.log("6 request withdraw 5:", req.status, req.transactionHash);
const pend = await api(`/api/blox/timelocks/${account}`);
console.log("  pending:", pend.map((p: any) => `${p.txId} ${p.call} releases ${new Date(p.releaseTime * 1000).toISOString()}`));
const txId = pend.at(-1).txId;
try {
  const r = await send(await api("/api/blox/prepare", { kind: "timelock", account, allowance, op: "approve", txId }));
  console.log("  early approve:", r.status, r.transactionHash);
} catch (e) {
  console.log("  early approve: refused", (e as Error).message.match(/BeforeReleaseTime|reverted[^.]*/)?.[0] ?? (e as Error).message.split("\n")[0]);
}
if (process.env.REAL) {
  console.log("  (real network: leaving it pending; approve it from the dashboard after", new Date(pend.at(-1).releaseTime * 1000).toISOString() + ")");
} else {
  await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "evm_increaseTime", params: [86401] }) });
  await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "evm_mine", params: [] }) });
  const ok = await send(await api("/api/blox/prepare", { kind: "timelock", account, allowance, op: "approve", txId }));
  console.log("  approve after 24h:", ok.status, "owner mUSDC +", formatUnits((await usdc(owner.address)) - before, 6));
}

// 7. Time-locked setPayee, cancelled.
await send(await api("/api/blox/prepare", { kind: "timelock", account, allowance, op: "request", fn: "setPayee", args: ["0x000000000000000000000000000000000000dEaD", true] }));
const p2 = (await api(`/api/blox/timelocks/${account}`)).at(-1);
console.log("7 request", p2.call);
const c = await send(await api("/api/blox/prepare", { kind: "timelock", account, allowance, op: "cancel", txId: p2.txId }));
console.log("  cancel:", c.status, c.transactionHash, "pending now:", (await api(`/api/blox/timelocks/${account}`)).length);
