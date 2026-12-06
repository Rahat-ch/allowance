// ENS names for agents (Sepolia, ENSv2). The relay owns the parent name (e.g. agentallowance.eth) and a
// PermissionedResolver that serves every <label>.<parent> through ENSIP-10 wildcard: no subname token per agent,
// just records written in one multicall. Records:
//   addr(60)              the agent's Allowance: paying the name funds its budget
//   agent-account         the agent's Bloxchain account (the only address that may spend from that Allowance)
//   payment-preference    ENSIP-31 data record: the budget token on Sepolia (ERC-7930), i.e. how to pay this agent
//   agent-context         ENSIP-26: what the agent is and what bounds it
//   agent-endpoint[mcp]   ENSIP-26: the hosted MCP endpoint (no token)
//   agent-endpoint[web]   ENSIP-26: its public profile page
//   allowance             the Allowance contract holding its budget and rules
// Reads go through the Universal Resolver (viem getEnsAddress / getEnsText), never through our own records.
import {
  decodeFunctionData, encodeFunctionData, getAddress, parseAbi, toHex, stringToBytes, type Address, type Hex,
  type LocalAccount, type PublicClient, createWalletClient, http,
} from "viem";
import { normalize } from "viem/ens";
import { sepolia } from "viem/chains";
import { deployments } from "@allowance/core";

export const ENS = {
  factory: "0xda70306c98e97ece36f997a21368e53298572991" as Address,
  resolverImpl: "0x115eb53f0c60696633855f90b138178fb40b2b2c" as Address,
  registrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3" as Address,
  usdc: "0x240b0316df57887dbbe58b586508b19e633a14aa" as Address,
};

export const ensAbi = {
  factory: parseAbi([
    "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
    "function predictProxyAddress(address deployer, uint256 salt) view returns (address)",
  ]),
  resolver: parseAbi([
    "struct Grant { address account; uint256 roleBitmap; }",
    "function initialize(Grant[] grants, bytes[] calls)",
    "function multicall(bytes[] calls) returns (bytes[])",
    "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
    "function setText(bytes name, string key, string value)",
    "function setData(bytes name, string key, bytes value)",
    "event AddressUpdated(uint256 indexed recordId, uint256 indexed coinType, bytes addressBytes)",
  ]),
  registrar: parseAbi([
    "function isAvailable(string label) view returns (bool)",
    "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)",
    "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
    "function commit(bytes32 commitment)",
    "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)",
  ]),
  erc20: parseAbi(["function mint(address to, uint256 amount)", "function approve(address spender, uint256 amount) returns (bool)"]),
};

/** DNS wire format: each label as length byte + bytes, then 0x00. */
export function dnsEncode(name: string): Hex {
  const out: number[] = [];
  for (const l of name.split(".")) {
    const b = stringToBytes(l);
    if (b.length > 63) throw new Error("label too long");
    out.push(b.length, ...b);
  }
  out.push(0);
  return toHex(new Uint8Array(out));
}

/** ERC-7930 v1 interoperable address for an EVM token: version, chain type (eip155), chain ref, address. */
export function erc7930(chainId: number, token: Address): Hex {
  let ref = chainId.toString(16);
  if (ref.length % 2) ref = "0" + ref;
  const refLen = (ref.length / 2).toString(16).padStart(2, "0");
  return `0x00010000${refLen}${ref}14${token.slice(2).toLowerCase()}` as Hex;
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
export const KEYS = ["agent-account", "agent-context", "agent-endpoint[mcp]", "agent-endpoint[web]", "allowance", "url", "description"] as const;

export function createEns(opts: { pub: PublicClient; relay: LocalAccount; rpcUrl: string; publicUrl: string }) {
  const cfg = (deployments as any).ens as { parent: string; resolver: Address; resolverBlock: number } | undefined;
  const pub = opts.pub;
  const w = createWalletClient({ chain: sepolia, transport: http(opts.rpcUrl), account: opts.relay });
  const full = (label: string) => `${label}.${cfg!.parent}`;

  // account -> name, rebuilt from the relay's own multicalls on the resolver (nothing stored).
  const names = new Map<Address, string>();
  let scannedTo = 0n;
  async function scan() {
    if (!cfg) return;
    const latest = await pub.getBlockNumber();
    if (scannedTo === 0n) scannedTo = BigInt(cfg.resolverBlock) - 1n;
    while (scannedTo < latest) {
      const to = scannedTo + 45_000n < latest ? scannedTo + 45_000n : latest;
      const logs = await pub.getLogs({ address: cfg.resolver, event: ensAbi.resolver.find((x: any) => x.type === "event" && x.name === "AddressUpdated") as any, fromBlock: scannedTo + 1n, toBlock: to });
      const txs = [...new Set(logs.map((l) => l.transactionHash))];
      for (const h of txs) {
        const tx = await pub.getTransaction({ hash: h });
        try {
          const { args } = decodeFunctionData({ abi: ensAbi.resolver, data: tx.input });
          for (const c of (args?.[0] as Hex[]) ?? []) {
            const d = decodeFunctionData({ abi: ensAbi.resolver, data: c });
            if (d.functionName !== "setText" || d.args[1] !== "agent-account") continue;
            const [dns, , value] = d.args as [Hex, string, string];
            const name = decodeDns(dns);
            for (const [a, n] of names) if (n === name) names.delete(a);
            if (/^0x[0-9a-fA-F]{40}$/.test(value)) names.set(getAddress(value), name);
          }
        } catch {
          /* not a multicall we wrote */
        }
      }
      scannedTo = to;
    }
  }

  return {
    enabled: !!cfg,
    parent: cfg?.parent,
    resolver: cfg?.resolver,

    normalizeLabel(raw: string) {
      const l = normalize(raw.trim().toLowerCase());
      if (!LABEL.test(l)) throw new Error("name must be 1-32 characters: a-z, 0-9 and dashes");
      return l;
    },

    /** The agent account's name under our parent, if it has one. */
    async nameOf(account: Address) {
      await scan();
      return names.get(getAddress(account));
    },

    /** What a label resolves to now (via the Universal Resolver): the agent's Allowance, if anyone. */
    async addressOf(label: string) {
      if (!cfg) return undefined;
      const a = await pub.getEnsAddress({ name: full(label) }).catch(() => null);
      return a ?? undefined;
    },

    /** Publish (or move) an agent's name: one relay transaction. Clears its previous name, if any. */
    async publish(p: { label: string; account: Address; allowance: Address; owner: Address }) {
      if (!cfg) throw new Error("ENS isn't set up on this server");
      const name = full(p.label);
      const dns = dnsEncode(name);
      const web = `${opts.publicUrl}/agent/${name}`;
      const context = [
        `# ${name}`,
        `AI agent with an onchain budget on Ethereum Sepolia, run through Allowance (${opts.publicUrl}).`,
        `- Spends from Allowance ${p.allowance}: auto limit, hard ceiling, daily cap and payee list are enforced by that contract; read them there.`,
        `- Acts through Bloxchain account ${p.account}: its key may sign only spend and swap on that Allowance (plus calls its owner allows). Anything else is refused onchain.`,
        `- To pay it: send mUSDC (${deployments.mockUSDC}) on Sepolia to this name; it lands in its Allowance, i.e. its budget (see payment-preference).`,
        `- Owner: ${p.owner}. Profile: ${web}`,
      ].join("\n");
      const records: Record<(typeof KEYS)[number], string> = {
        "agent-account": p.account,
        "agent-context": context,
        "agent-endpoint[mcp]": `${opts.publicUrl}/mcp`,
        "agent-endpoint[web]": web,
        allowance: p.allowance,
        url: web,
        description: `AI agent with an onchain budget (Allowance ${p.allowance.slice(0, 10)}…)`,
      };
      const calls: Hex[] = [];
      const old = await this.nameOf(p.account);
      if (old && old !== name) {
        const od = dnsEncode(old);
        calls.push(encodeFunctionData({ abi: ensAbi.resolver, functionName: "setAddress", args: [od, 60n, "0x"] }));
        calls.push(encodeFunctionData({ abi: ensAbi.resolver, functionName: "setData", args: [od, "payment-preference", "0x"] }));
        for (const k of KEYS) calls.push(encodeFunctionData({ abi: ensAbi.resolver, functionName: "setText", args: [od, k, ""] }));
      }
      calls.push(encodeFunctionData({ abi: ensAbi.resolver, functionName: "setAddress", args: [dns, 60n, p.allowance] }));
      calls.push(encodeFunctionData({ abi: ensAbi.resolver, functionName: "setData", args: [dns, "payment-preference", erc7930(sepolia.id, deployments.mockUSDC as Address)] }));
      for (const k of KEYS) calls.push(encodeFunctionData({ abi: ensAbi.resolver, functionName: "setText", args: [dns, k, records[k]] }));
      const hash = await w.writeContract({ address: cfg.resolver, abi: ensAbi.resolver, functionName: "multicall", args: [calls], chain: sepolia });
      const r = await pub.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(`publishing the name failed: ${hash}`);
      if (old && old !== name) names.delete(getAddress(p.account));
      names.set(getAddress(p.account), name);
      return { name, tx: hash, profile: web };
    },
  };
}

function decodeDns(h: Hex): string {
  const b = Buffer.from(h.slice(2), "hex");
  const parts: string[] = [];
  for (let i = 0; i < b.length && b[i] !== 0; i += b[i] + 1) parts.push(b.subarray(i + 1, i + 1 + b[i]).toString("utf8"));
  return parts.join(".");
}

export type Ens = ReturnType<typeof createEns>;
