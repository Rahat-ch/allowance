// Claim a provisioned agent from the command line (what the /claim page does in the browser).
//   tsx scripts/claim.ts <agent-address> [testMint=200] [gasEth=0.003]
// Uses ~/.allowance/owner.key as the owner.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { createPublicClient, createWalletClient, getAddress, http, parseEther, parseUnits, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { allowanceFactoryAbi, deployments as D } from "../packages/core/src/index.ts";

const [agentArg, mint = "200", gas = "0.003"] = process.argv.slice(2);
const agent = getAddress(agentArg);
const owner = privateKeyToAccount(readFileSync(`${homedir()}/.allowance/owner.key`, "utf8").trim() as Hex);
const rpc = process.env.ALLOWANCE_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const pub = createPublicClient({ chain: sepolia, transport: http(rpc) });
const w = createWalletClient({ chain: sepolia, transport: http(rpc), account: owner });
const u = (v: string) => parseUnits(v, 6);
const setup = {
  owner: (process.env.CLAIM_OWNER as Address | undefined) ?? owner.address, // CLAIM_OWNER: e.g. a Bloxchain account
  agent,
  agentExpiry: BigInt(Math.floor(Date.now() / 1000) + 7 * 86400),
  token: D.mockUSDC as Address,
  policy: { dailyCap: u("100"), autoLimit: u("5"), hardCeiling: u("50"), velocityLimit: 20 },
  payees: ["0xC5c3c0A59BaA85B93469ddB764b1686667E7e2F3" as Address],
  swapper: D.uniswapV4Swapper as Address,
  pools: [{ tokenOut: D.mockWETH as Address, fee: D.uniswap.pool.fee, tickSpacing: D.uniswap.pool.tickSpacing, minOutPerInWad: BigInt(D.uniswap.pool.minOutPerInWad) }],
};
const { request } = await pub.simulateContract({
  address: D.allowanceFactory as Address, abi: allowanceFactoryAbi, functionName: "createFor",
  args: [setup, 0n, u(mint)], value: parseEther(gas), account: owner,
});
const hash = await w.writeContract(request);
const r = await pub.waitForTransactionReceipt({ hash });
const a = await pub.readContract({ address: D.allowanceFactory as Address, abi: allowanceFactoryAbi, functionName: "allowanceOfAgent", args: [agent] });
console.log(`createFor: ${r.status} https://sepolia.etherscan.io/tx/${hash}\nallowance: ${a}`);
