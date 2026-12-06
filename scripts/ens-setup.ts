// One-time ENS setup on Sepolia (ENSv2), sent by the relay (the server's Bloxchain broadcaster key):
//   1. deploy the relay's PermissionedResolver (VerifiableFactory proxy), which serves every agent's records;
//   2. register the parent name (paid in ENS's mock USDC) with that resolver.
// Agents then resolve as <label>.<parent> through ENSIP-10 wildcard on the resolver; the server writes their records.
//   ALLOWANCE_SERVER_SECRET=$(cat ~/.allowance/server.secret) tsx scripts/ens-setup.ts agentallowance
import { readFileSync, writeFileSync } from "node:fs";
import {
  createPublicClient, createWalletClient, http, keccak256, concat, stringToHex, toHex, encodeAbiParameters,
  encodeFunctionData, zeroAddress, zeroHash, type Address, type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { ENS, ensAbi } from "../packages/mcp/src/ens.ts";

const label = process.argv[2] ?? "agentallowance";
const secret = process.env.ALLOWANCE_SERVER_SECRET!;
if (!secret) throw new Error("ALLOWANCE_SERVER_SECRET required");
const rpc = process.env.ALLOWANCE_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const relay = privateKeyToAccount(keccak256(concat([stringToHex(secret), stringToHex("bloxchain-broadcaster")])));
const pub = createPublicClient({ chain: sepolia, transport: http(rpc) });
const w = createWalletClient({ chain: sepolia, transport: http(rpc), account: relay });
const wait = async (hash: Hex, what: string) => {
  const r = await pub.waitForTransactionReceipt({ hash });
  console.log(what, r.status, hash);
  if (r.status !== "success") process.exit(1);
};
const ONE_YEAR = 31_536_000n;

// 1. The resolver: canonical "OwnedResolver" salt, so ENS tooling recognises it as the relay's.
const salt = BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }, { type: "uint256" }], [keccak256(toHex("OwnedResolver")), relay.address, 0n])));
const resolver = (await pub.readContract({ address: ENS.factory, abi: ensAbi.factory, functionName: "predictProxyAddress", args: [relay.address, salt] })) as Address;
if (!(await pub.getCode({ address: resolver }))) {
  const init = encodeFunctionData({ abi: ensAbi.resolver, functionName: "initialize", args: [[{ account: relay.address, roleBitmap: BigInt(`0x${"1".repeat(64)}`) }], []] });
  await wait(await w.writeContract({ address: ENS.factory, abi: ensAbi.factory, functionName: "deployProxy", args: [ENS.resolverImpl, salt, init] }), "resolver deployed");
}
console.log("resolver", resolver);

// 2. The parent name.
if (await pub.readContract({ address: ENS.registrar, abi: ensAbi.registrar, functionName: "isAvailable", args: [label] })) {
  const [base, premium] = (await pub.readContract({ address: ENS.registrar, abi: ensAbi.registrar, functionName: "getRegisterPrice", args: [label, ONE_YEAR, ENS.usdc] })) as [bigint, bigint];
  const price = base + premium;
  console.log("price", price, "mock USDC base units");
  await wait(await w.writeContract({ address: ENS.usdc, abi: ensAbi.erc20, functionName: "mint", args: [relay.address, price + 1_000000n] }), "mint mock USDC");
  await wait(await w.writeContract({ address: ENS.usdc, abi: ensAbi.erc20, functionName: "approve", args: [ENS.registrar, price + 1_000000n] }), "approve registrar");
  const s = keccak256(toHex(`${secret}:ens:${label}:${Date.now()}`));
  const c = await pub.readContract({ address: ENS.registrar, abi: ensAbi.registrar, functionName: "makeCommitment", args: [label, relay.address, s, zeroAddress, resolver, ONE_YEAR, zeroHash] });
  await wait(await w.writeContract({ address: ENS.registrar, abi: ensAbi.registrar, functionName: "commit", args: [c] }), "commit");
  console.log("waiting 75s (minimum commitment age is 60s)…");
  await new Promise((r) => setTimeout(r, 75_000));
  await wait(await w.writeContract({ address: ENS.registrar, abi: ensAbi.registrar, functionName: "register", args: [label, relay.address, s, zeroAddress, resolver, ONE_YEAR, ENS.usdc, zeroHash] }), "register");
} else {
  console.log(`${label}.eth is already registered`);
}

const f = "deployments/sepolia.json";
const d = JSON.parse(readFileSync(f, "utf8"));
d.ens = { parent: `${label}.eth`, resolver, owner: relay.address, universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe", registrar: ENS.registrar };
writeFileSync(f, JSON.stringify(d, null, 2) + "\n");
console.log("saved", f);
