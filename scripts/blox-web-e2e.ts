// End-to-end check of the dashboard's Bloxchain flow against a running server, signing as the browser wallet would.
// tsx scripts/blox-web-e2e.ts <baseUrl> <allowance>
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { createPublicClient, createWalletClient, getAddress, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { allowanceAbi } from "../packages/core/src/index.ts";

// tsx scripts/blox-web-e2e.ts <baseUrl> <allowance> [request_id]   upgrade an existing Allowance (dashboard flow)
// tsx scripts/blox-web-e2e.ts <baseUrl> claim <agent>               claim with "Govern with Bloxchain" (claim-page flow)
const [base, allowanceArg, agentArg] = process.argv.slice(2) as [string, Hex, Hex];
const claimMode = (allowanceArg as string) === "claim";
let allowance = allowanceArg;
const owner = privateKeyToAccount(readFileSync(`${homedir()}/.allowance/owner.key`, "utf8").trim() as Hex);
const transport = http("https://ethereum-sepolia-rpc.publicnode.com");
const pub = createPublicClient({ chain: sepolia, transport });
const w = createWalletClient({ chain: sepolia, transport, account: owner });
const api = async (p: string, body?: unknown) => {
  const r = await fetch(base + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const j: any = await r.json();
  if (!r.ok) throw new Error(`${p}: ${j.error}`);
  return j;
};
const signSubmit = async (prep: any) => {
  const { EIP712Domain: _, ...types } = prep.typedData.types;
  const signature = await owner.signTypedData({ ...prep.typedData, types });
  return api("/api/blox/submit", { id: prep.id, signature });
};

const info = await api("/api/blox/info");
console.log("broadcaster", info.broadcaster);
const mintAbi = [{ type: "function", name: "cloneBlox", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "address" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "address" }] }] as const;
const h1 = await w.writeContract({ address: info.factory, abi: mintAbi, functionName: "cloneBlox", args: [owner.address, info.broadcaster, owner.address, BigInt(info.timelockSec)], gas: BigInt(info.mintGas) });
const r1 = await pub.waitForTransactionReceipt({ hash: h1 });
const ev = r1.logs.find((l) => l.address.toLowerCase() === info.factory.toLowerCase() && l.topics.length === 4)!;
const account = getAddress(`0x${ev.topics[2]!.slice(26)}`);
console.log("1 mint", r1.status, account);
for (;;) { if ((await api(`/api/blox/account/${account}`)).isAccount) break; await new Promise((r) => setTimeout(r, 2000)); }
if (claimMode) {
  const { execFileSync } = await import("node:child_process");
  const out = execFileSync("pnpm", ["-s", "tsx", "scripts/claim.ts", agentArg], { env: { ...process.env, CLAIM_OWNER: account }, encoding: "utf8" });
  console.log("2 createFor (owner = account)", out.trim().split("\n").join(" | "));
  allowance = out.match(/allowance: (0x[0-9a-fA-F]{40})/)![1] as Hex;
  await new Promise((r) => setTimeout(r, 4000));
  console.log("  readiness before", await api(`/api/blox/ready/${account}/${allowance}`).then((r) => ({ guard: r.guard, role: r.role })));
  console.log("3 guard", await signSubmit(await api("/api/blox/prepare", { kind: "guard", account, allowance })));
  console.log("4 role", await signSubmit(await api("/api/blox/prepare", { kind: "role", account, allowance })));
  console.log("  readiness after", await api(`/api/blox/ready/${account}/${allowance}`).then((r) => ({ guard: r.guard, role: r.role, ready: r.ready })));
  console.log(JSON.stringify({ allowance, account }));
  process.exit(0);
}
console.log("2 guard", await signSubmit(await api("/api/blox/prepare", { kind: "guard", account, allowance })));
console.log("3 role", await signSubmit(await api("/api/blox/prepare", { kind: "role", account, allowance })));
const h4 = await w.writeContract({ address: allowance, abi: allowanceAbi, functionName: "transferOwnership", args: [account] });
console.log("4 transfer", (await pub.waitForTransactionReceipt({ hash: h4 })).status);
await new Promise((r) => setTimeout(r, 4000));
const call = (fn: string, request_id?: string) => api("/api/blox/prepare", { kind: "call", account, allowance, fn, request_id }).then(signSubmit);
console.log("approve", await call("approve", process.argv[4] ?? "live2-pend"));
console.log("withdraw (forbidden)", await call("withdraw"));
