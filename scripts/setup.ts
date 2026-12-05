// Owner-side setup on Sepolia: create an Allowance for the agent, fund it, allow the Uniswap pool, give the agent gas.
// Usage: [AGENT=name] tsx scripts/setup.ts   (reads ~/.allowance/owner.key and ~/.allowance/<name>.key, default "agent";
//        writes ~/.allowance/<name>.allowance.json)
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { createPublicClient, createWalletClient, http, parseEther, parseUnits, parseEventLogs, type Hex, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { allowanceAbi, allowanceFactoryAbi, mockUSDCAbi } from "../packages/core/src/abi.ts";
import d from "../deployments/sepolia.json" with { type: "json" };

const dir = `${homedir()}/.allowance`;
const key = (n: string) => readFileSync(`${dir}/${n}.key`, "utf8").trim() as Hex;
const owner = privateKeyToAccount(key("owner"));
const agentName = process.env.AGENT ?? "agent";
const agent = privateKeyToAccount(key(agentName));
const rpc = process.env.ALLOWANCE_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const pub = createPublicClient({ chain: sepolia, transport: http(rpc) });
const w = createWalletClient({ chain: sepolia, transport: http(rpc), account: owner });
const u = (n: string) => parseUnits(n, 6);

// Demo payees: comma-separated addresses in ALLOWANCE_PAYEES, plus a generated "coffee shop".
const payees = (process.env.ALLOWANCE_PAYEES?.split(",").filter(Boolean) ?? []) as Address[];
const shop = privateKeyToAccount(("0x" + "c0ffee".padEnd(64, "0")) as Hex).address;
payees.push(shop);

async function tx(p: Promise<Hex>, label: string) {
  const hash = await p;
  const r = await pub.waitForTransactionReceipt({ hash });
  console.log(`${label}: ${r.status} https://sepolia.etherscan.io/tx/${hash}`);
  if (r.status !== "success") process.exit(1);
  return r;
}

// Owner's onchain price floor for mUSDC -> mWETH: never accept worse than 4000 mUSDC per mWETH
// (pool is ~3000). Per base unit: 1e18 / 4000 / 1e6 = 2.5e8 => wad 2.5e26.
const PRICE_FLOOR_WAD = 250_000_000n * 10n ** 18n;
const policy = { dailyCap: u("100"), autoLimit: u("5"), hardCeiling: u("50"), velocityLimit: 20 };
const funding = u("200");
const expiry = BigInt(Math.floor(Date.now() / 1000) + 7 * 86400);

await tx(w.writeContract({ address: d.mockUSDC as Address, abi: mockUSDCAbi, functionName: "mint", args: [owner.address, funding] }), "mint mUSDC");
await tx(w.writeContract({ address: d.mockUSDC as Address, abi: mockUSDCAbi, functionName: "approve", args: [d.allowanceFactory as Address, funding] }), "approve factory");
const rc = await tx(
  w.writeContract({
    address: d.allowanceFactory as Address,
    abi: allowanceFactoryAbi,
    functionName: "create",
    args: [agent.address, expiry, d.mockUSDC as Address, policy, payees, funding],
  }),
  "create allowance",
);
const [ev] = parseEventLogs({ abi: allowanceFactoryAbi, logs: rc.logs, eventName: "AllowanceCreated" });
const allowance = ev.args.allowance;
console.log("Allowance", allowance);

await tx(w.writeContract({ address: allowance, abi: allowanceAbi, functionName: "setSwapper", args: [d.uniswapV4Swapper as Address] }), "set swapper");
await tx(
  w.writeContract({ address: allowance, abi: allowanceAbi, functionName: "setSwapPool", args: [d.mockWETH as Address, d.uniswap.pool.fee, d.uniswap.pool.tickSpacing, PRICE_FLOOR_WAD] }),
  "allow mUSDC->mWETH pool",
);
const gas = await pub.getBalance({ address: agent.address });
if (gas < parseEther("0.002")) await tx(w.sendTransaction({ to: agent.address, value: parseEther("0.005") }), "agent gas");

const out = { chainId: sepolia.id, allowance, owner: owner.address, agent: agent.address, payees, coffeeShop: shop, token: d.mockUSDC, mockWETH: d.mockWETH };
writeFileSync(`${dir}/${agentName === "agent" ? "" : agentName + "."}allowance.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
