// Owner-side CLI (never give this to an agent).
//   tsx scripts/owner.ts [--agent name] pending
//   tsx scripts/owner.ts [--agent name] approve <request-id>
//   tsx scripts/owner.ts [--agent name] reject <request-id>
//   tsx scripts/owner.ts [--agent name] add-payee <address> | remove-payee <address>
//   tsx scripts/owner.ts [--agent name] pause | unpause | revoke
//   tsx scripts/owner.ts [--agent name] extend <days>
// Reads ~/.allowance/owner.key and ~/.allowance/<agent.>allowance.json.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { createPublicClient, createWalletClient, formatUnits, getAddress, http, isHex, stringToHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { allowanceAbi } from "../packages/core/src/abi.ts";

const args = process.argv.slice(2);
let agentName = "agent";
const ai = args.indexOf("--agent");
if (ai >= 0) [agentName] = args.splice(ai, 2).slice(1);
const [cmd, arg] = args;

const dir = `${homedir()}/.allowance`;
const cfg = JSON.parse(readFileSync(`${dir}/${agentName === "agent" ? "" : agentName + "."}allowance.json`, "utf8"));
const owner = privateKeyToAccount(readFileSync(`${dir}/owner.key`, "utf8").trim() as Hex);
const rpc = process.env.ALLOWANCE_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const pub = createPublicClient({ chain: sepolia, transport: http(rpc) });
const w = createWalletClient({ chain: sepolia, transport: http(rpc), account: owner });
const c = { address: cfg.allowance as Address, abi: allowanceAbi } as const;
const rid = (id: string): Hex => (isHex(id) && id.length === 66 ? id : stringToHex(id, { size: 32 }));

async function send(functionName: string, a: readonly unknown[] = []) {
  const { request } = await pub.simulateContract({ ...c, functionName: functionName as never, args: a as never, account: owner });
  const hash = await w.writeContract(request);
  const r = await pub.waitForTransactionReceipt({ hash });
  console.log(`${functionName}: ${r.status} https://sepolia.etherscan.io/tx/${hash}`);
}

switch (cmd) {
  case "pending": {
    const ids = await pub.readContract({ ...c, functionName: "openRequests" });
    for (const id of ids) {
      const r = await pub.readContract({ ...c, functionName: "getRequest", args: [id] });
      const label = Buffer.from(id.slice(2), "hex").toString("utf8").replace(/\0+$/, "");
      console.log(`${label || id}  ${r.kind === 0 ? "pay" : "swap"} ${formatUnits(r.amount, 6)} -> ${r.payee}`);
    }
    if (!ids.length) console.log("nothing pending");
    break;
  }
  case "approve":
  case "reject":
    await send(cmd, [rid(arg)]);
    break;
  case "add-payee":
  case "remove-payee":
    await send("setPayee", [getAddress(arg), cmd === "add-payee"]);
    break;
  case "pause":
  case "unpause":
  case "revoke":
    await send(cmd);
    break;
  case "extend": {
    const agent = await pub.readContract({ ...c, functionName: "agent" });
    await send("setAgent", [agent, BigInt(Math.floor(Date.now() / 1000) + Number(arg) * 86400)]);
    break;
  }
  default:
    console.log("usage: owner.ts [--agent name] pending|approve <id>|reject <id>|add-payee <addr>|remove-payee <addr>|pause|unpause|revoke|extend <days>");
}
