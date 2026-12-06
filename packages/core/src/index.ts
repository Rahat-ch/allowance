// @allowance/core: the agent-side client for an Allowance contract.
// Every front-end (MCP server, CLI, Grok function calling, the mini agent) goes through this.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  formatUnits,
  getAddress,
  http,
  isAddress,
  isHex,
  keccak256,
  parseUnits,
  stringToHex,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { nonceManager, privateKeyToAccount } from "viem/accounts";
import { normalize } from "viem/ens";
import { sepolia, foundry } from "viem/chains";
import { allowanceAbi, mockUSDCAbi } from "./abi.ts";
import deployments from "../../../deployments/sepolia.json" with { type: "json" };

export { allowanceAbi, allowanceFactoryAbi, mockUSDCAbi } from "./abi.ts";
export { deployments };

export const STATUS = ["none", "pending", "paid", "rejected", "expired", "cancelled"] as const;
export type RequestStatus = (typeof STATUS)[number];
export const KIND = ["pay", "swap"] as const;

const QUOTER: Address = "0x61B3f2011A92d183C7dbaDBdA940a7555Ccf9227";
const quoterAbi = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          {
            name: "poolKey",
            type: "tuple",
            components: [
              { name: "currency0", type: "address" },
              { name: "currency1", type: "address" },
              { name: "fee", type: "uint24" },
              { name: "tickSpacing", type: "int24" },
              { name: "hooks", type: "address" },
            ],
          },
          { name: "zeroForOne", type: "bool" },
          { name: "exactAmount", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

const erc20Abi = [
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ type: "address" }],
    outputs: [{ type: "uint256" }],
  },
] as const;

export interface AllowanceConfig {
  /** The Allowance contract the agent spends from. */
  address: Address;
  /** The agent's private key. Holds only gas; the funds stay in the contract. */
  agentKey: Hex;
  rpcUrl?: string;
  /** "sepolia" (default) or "anvil" for local testing. */
  chain?: "sepolia" | "anvil";
  /** RPC used for ENS resolution (Sepolia ENS). Defaults to rpcUrl when on Sepolia. */
  ensRpcUrl?: string;
  /**
   * When the agent acts through a Bloxchain account: the account (the Allowance's `agent`), and how to send a call
   * through it. Calls are simulated as the account, then handed to `execute` instead of sent from the key.
   */
  via?: { account: Address; execute: (data: Hex) => Promise<{ tx: Hex; status: string; error?: string }> };
}

/** Reads config from env: ALLOWANCE_ADDRESS, ALLOWANCE_AGENT_KEY or ALLOWANCE_AGENT_KEY_FILE, ALLOWANCE_RPC_URL, ALLOWANCE_CHAIN. */
export function configFromEnv(env = process.env): AllowanceConfig {
  const address = env.ALLOWANCE_ADDRESS;
  if (!address || !isAddress(address)) throw new Error("ALLOWANCE_ADDRESS must be set to the Allowance contract address");
  let agentKey = env.ALLOWANCE_AGENT_KEY as Hex | undefined;
  if (!agentKey) {
    const file = (env.ALLOWANCE_AGENT_KEY_FILE ?? "~/.allowance/agent.key").replace(/^~/, homedir());
    agentKey = readFileSync(file, "utf8").trim() as Hex;
  }
  return {
    address: getAddress(address),
    agentKey,
    rpcUrl: env.ALLOWANCE_RPC_URL,
    chain: (env.ALLOWANCE_CHAIN as AllowanceConfig["chain"]) ?? "sepolia",
    ensRpcUrl: env.ALLOWANCE_ENS_RPC_URL,
  };
}

/** Machine-readable result for an agent. Never throws for policy outcomes; only for misconfiguration. */
export type SpendResult =
  | { result: "paid"; request_id: string; tx: Hex; explorer?: string; amount: string; to: string; amount_out?: string }
  | { result: "pending"; request_id: string; tx: Hex; explorer?: string; expires_at: string; message: string }
  | { result: "blocked"; request_id: string; reason: string; detail: Record<string, string>; message: string }
  | { result: "already_submitted"; request_id: string; status: RequestStatus; message: string };

export function createAllowanceClient(cfg: AllowanceConfig) {
  const chain = cfg.chain === "anvil" ? foundry : sepolia;
  const rpcUrl = cfg.rpcUrl ?? (cfg.chain === "anvil" ? "http://127.0.0.1:8545" : "https://ethereum-sepolia-rpc.publicnode.com");
  // nonceManager: parallel tool calls (e.g. from a remote agent) must not reuse a nonce.
  const account = privateKeyToAccount(cfg.agentKey, { nonceManager });
  const pub = createPublicClient({ chain, transport: http(rpcUrl) });
  const wallet = createWalletClient({ chain, transport: http(rpcUrl), account });
  const ens =
    cfg.chain === "anvil" && !cfg.ensRpcUrl
      ? undefined
      : createPublicClient({ chain: sepolia, transport: http(cfg.ensRpcUrl ?? rpcUrl) });
  const explorer = (tx: Hex) => (chain.id === sepolia.id ? `https://sepolia.etherscan.io/tx/${tx}` : undefined);
  const contract = { address: cfg.address, abi: allowanceAbi } as const;

  let tokenInfo: { address: Address; decimals: number; symbol: string } | undefined;
  async function token() {
    if (!tokenInfo) {
      const address = await pub.readContract({ ...contract, functionName: "token" });
      const [decimals, symbol] = await Promise.all([
        pub.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
        pub.readContract({ address, abi: erc20Abi, functionName: "symbol" }),
      ]);
      tokenInfo = { address, decimals, symbol };
    }
    return tokenInfo;
  }

  const fmt = async (v: bigint) => formatUnits(v, (await token()).decimals);
  const iso = (secs: bigint) => (secs === 0n ? "never" : new Date(Number(secs) * 1000).toISOString());

  /** Accepts a 0x address or an ENS name (resolved on Sepolia ENS). */
  async function resolve(nameOrAddress: string): Promise<{ address: Address; name?: string }> {
    if (isAddress(nameOrAddress)) return { address: getAddress(nameOrAddress) };
    if (!ens) throw new Error(`cannot resolve ENS name ${nameOrAddress} without ALLOWANCE_ENS_RPC_URL`);
    const address = await ens.getEnsAddress({ name: normalize(nameOrAddress) });
    if (!address || address === zeroAddress) throw new Error(`ENS name ${nameOrAddress} does not resolve`);
    return { address, name: nameOrAddress };
  }

  async function nameOf(address: Address): Promise<string | undefined> {
    if (!ens) return undefined;
    try {
      return (await ens.getEnsName({ address })) ?? undefined;
    } catch {
      return undefined;
    }
  }

  /** Request IDs: any string up to 31 bytes is stored as-is; longer ones are hashed. 0x+64 hex is used verbatim. */
  function toRequestId(id: string): Hex {
    if (isHex(id) && id.length === 66) return id;
    return new TextEncoder().encode(id).length <= 31 ? stringToHex(id, { size: 32 }) : keccak256(stringToHex(id));
  }
  const newRequestId = () => `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  /** Turns a revert into a Blocked result the agent can act on. */
  async function blocked(e: unknown, request_id: string): Promise<SpendResult> {
    const revert =
      e instanceof BaseError ? (e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null) : null;
    const name = revert?.data?.errorName ?? "Unknown";
    const args = (revert?.data?.args ?? []) as readonly unknown[];
    const d: Record<string, string> = {};
    let message: string;
    switch (name) {
      case "DailyCapExceeded":
        d.used = await fmt(args[0] as bigint);
        d.cap = await fmt(args[1] as bigint);
        d.retry_after = iso(args[2] as bigint);
        message = `Over the rolling 24h Daily Cap (${d.used} of ${d.cap} used). ${d.retry_after === "never" ? "This amount can never fit." : `Retry after ${d.retry_after}.`}`;
        break;
      case "VelocityExceeded":
        d.used = String(args[0]);
        d.limit = String(args[1]);
        d.retry_after = iso(args[2] as bigint);
        message = `Too many spends this hour (${d.used}/${d.limit}). Retry after ${d.retry_after}.`;
        break;
      case "OverHardCeiling":
        d.amount = await fmt(args[0] as bigint);
        d.hard_ceiling = await fmt(args[1] as bigint);
        message = `Above the Hard Ceiling of ${d.hard_ceiling}; this can never be paid, even with owner approval.`;
        break;
      case "UnknownPayee":
        d.payee = String(args[0]);
        message = `Payee ${d.payee} is not on the owner's allowlist. Only the owner can add payees.`;
        break;
      case "UnknownSwapPool":
        d.token_out = String(args[0]);
        message = `Swapping into ${d.token_out} is not allowed by the owner.`;
        break;
      case "InsufficientFree":
        d.requested = await fmt(args[0] as bigint);
        d.free = await fmt(args[1] as bigint);
        message = `The Allowance only has ${d.free} available (the rest is held for pending requests).`;
        break;
      case "AgentExpired":
        d.expired_at = iso(args[0] as bigint);
        message = `This agent's access expired at ${d.expired_at}. Ask the owner to extend it.`;
        break;
      case "IsPaused":
        message = "The owner has paused this Allowance.";
        break;
      case "IsRevoked":
        message = "The owner has revoked this agent permanently.";
        break;
      case "IdempotencyConflict":
        message = "This request_id was already used for a different request. Use a new request_id.";
        break;
      case "NotAgent":
        message = "This key is not the Allowance's agent.";
        break;
      case "TooLittleReceived":
      case "SwapSlippage":
        message = "The swap would return less than the minimum output (price moved). Re-quote and retry.";
        break;
      default:
        message = e instanceof Error ? e.message.split("\n")[0] : String(e);
    }
    if (!revert?.data) {
      // No decodable revert: an RPC hiccup or a node that hasn't caught up (e.g. seconds after the Allowance was
      // created). Nothing was sent, so retrying with the same request_id is safe.
      return {
        result: "blocked",
        request_id,
        reason: "RetryLater",
        detail: { error: message },
        message: "Couldn't get a clear answer from the network; nothing was sent. Retry the same request_id in a few seconds.",
      };
    }
    return { result: "blocked", request_id, reason: name, detail: d, message };
  }

  interface Expect {
    kind: 0 | 1;
    target: Address;
    amount: bigint;
    memo: string;
  }

  async function existing(rid: Hex, request_id: string, x: Expect): Promise<SpendResult | undefined> {
    const r = await pub.readContract({ ...contract, functionName: "getRequest", args: [rid] });
    if (r.status === 0) return undefined;
    const same =
      r.kind === x.kind && r.payee.toLowerCase() === x.target.toLowerCase() && r.amount === x.amount && r.memoHash === keccak256(stringToHex(x.memo));
    if (!same) {
      return {
        result: "blocked",
        request_id,
        reason: "IdempotencyConflict",
        detail: {},
        message: "This request_id was already used for a different request. Use a new request_id for a new purchase.",
      };
    }
    return {
      result: "already_submitted",
      request_id,
      status: STATUS[r.status],
      message: `Request already exists with status ${STATUS[r.status]}. Retrying never pays twice.`,
    };
  }

  async function send(
    request_id: string,
    functionName: "spend" | "swap",
    args: readonly unknown[],
    expect: Expect,
  ): Promise<SpendResult> {
    const rid = toRequestId(request_id);
    const prior = await existing(rid, request_id, expect);
    if (prior) return prior;
    let status: number;
    let request;
    try {
      const sim = await pub.simulateContract({
        ...contract,
        functionName,
        args: [rid, ...args] as never,
        account: cfg.via?.account ?? account,
      });
      status = sim.result as number;
      request = sim.request;
    } catch (e) {
      return blocked(e, request_id);
    }
    let tx: Hex;
    if (cfg.via) {
      const r = await cfg.via.execute(encodeFunctionData({ abi: allowanceAbi, functionName, args: [rid, ...args] as never }));
      tx = r.tx;
      if (r.status !== "completed") {
        // State moved between the simulation and the send: re-simulate for the reason.
        try {
          await pub.simulateContract({ ...contract, functionName, args: [rid, ...args] as never, account: cfg.via.account });
        } catch (e) {
          return blocked(e, request_id);
        }
        return blocked(new Error(`${r.status} ${tx}`), request_id);
      }
    } else {
      tx = await wallet.writeContract(request);
      const receipt = await pub.waitForTransactionReceipt({ hash: tx });
      if (receipt.status !== "success") return blocked(new Error(`transaction ${tx} reverted`), request_id);
    }
    if (STATUS[status] === "pending") {
      const r = await pub.readContract({ ...contract, functionName: "getRequest", args: [rid] });
      return {
        result: "pending",
        request_id,
        tx,
        explorer: explorer(tx),
        expires_at: iso(r.requestedAt + 86400n),
        message: "Above the Auto Limit: waiting for the owner to approve. Poll allowance_get_request; do not resubmit with a new id.",
      };
    }
    return { result: "paid", request_id, tx, explorer: explorer(tx), amount: "", to: "" };
  }

  return {
    agent: cfg.via?.account ?? account.address,
    agentKey: account.address,
    address: cfg.address,
    chainId: chain.id,
    resolve,

    /** Policy, what's left, balances and status. */
    async getBudget() {
      const t = await token();
      const [policy, available, used, velocityUsed, free, held, paused, revoked, agentExpiry, balance, gas] = await Promise.all([
        pub.readContract({ ...contract, functionName: "policy" }),
        pub.readContract({ ...contract, functionName: "available" }),
        pub.readContract({ ...contract, functionName: "usedInWindow" }),
        pub.readContract({ ...contract, functionName: "velocityUsed" }),
        pub.readContract({ ...contract, functionName: "free" }),
        pub.readContract({ ...contract, functionName: "held" }),
        pub.readContract({ ...contract, functionName: "paused" }),
        pub.readContract({ ...contract, functionName: "revoked" }),
        pub.readContract({ ...contract, functionName: "agentExpiry" }),
        pub.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [cfg.address] }),
        cfg.via ? Promise.resolve(0n) : pub.getBalance({ address: account.address }),
      ]);
      const [dailyCap, autoLimit, hardCeiling, velocityLimit] = policy;
      return {
        allowance: cfg.address,
        agent: cfg.via?.account ?? account.address,
        ...(cfg.via ? { agent_key: account.address, guardrail: "Bloxchain account: your key can only sign spend and swap on this Allowance; anything else is refused onchain. Gas is paid by the relay." } : {}),
        token: t.symbol,
        status: revoked ? "revoked" : paused ? "paused" : Date.now() / 1000 >= Number(agentExpiry) ? "expired" : "active",
        agent_expires_at: iso(agentExpiry),
        policy: {
          auto_limit: await fmt(autoLimit),
          hard_ceiling: await fmt(hardCeiling),
          daily_cap: await fmt(dailyCap),
          velocity_limit_per_hour: Number(velocityLimit),
        },
        daily_cap_used: await fmt(used),
        daily_cap_available: await fmt(available),
        spends_this_hour: Number(velocityUsed),
        balance: await fmt(balance),
        held_for_pending: await fmt(held),
        free_to_spend: await fmt(free),
        ...(cfg.via ? {} : { agent_gas_eth: formatUnits(gas, 18) }),
        rules:
          `Spends up to ${await fmt(autoLimit)} ${t.symbol} execute immediately. Up to ${await fmt(hardCeiling)} wait for owner approval. ` +
          `Above that is always blocked. Only allowlisted payees.`,
      };
    },

    /** Pay `amount` (human units, e.g. "2.50") of the budget token to an allowlisted payee (address or ENS). */
    async spend(p: { payee: string; amount: string; memo?: string; request_id?: string }): Promise<SpendResult> {
      const request_id = p.request_id ?? newRequestId();
      const t = await token();
      let payee;
      try {
        payee = await resolve(p.payee);
      } catch (e) {
        return { result: "blocked", request_id, reason: "UnresolvedName", detail: { payee: p.payee }, message: (e as Error).message };
      }
      const amount = parseUnits(p.amount, t.decimals);
      const r = await send(request_id, "spend", [payee.address, amount, p.memo ?? ""], {
        kind: 0,
        target: payee.address,
        amount,
        memo: p.memo ?? "",
      });
      if (r.result === "paid") Object.assign(r, { amount: `${p.amount} ${t.symbol}`, to: payee.name ?? payee.address });
      return r;
    },

    /** Quote how much `tokenOut` you get for `amountIn` of the budget token. */
    async quoteSwap(p: { token_out: string; amount_in: string }) {
      const t = await token();
      const tokenOut = (await resolve(p.token_out)).address;
      const [fee, tickSpacing] = await pub.readContract({ ...contract, functionName: "swapPools", args: [tokenOut] });
      if (tickSpacing === 0) throw Object.assign(new Error(`swapping into ${tokenOut} is not allowed by the owner`), { notAllowed: true });
      const amountIn = parseUnits(p.amount_in, t.decimals);
      const zeroForOne = t.address.toLowerCase() < tokenOut.toLowerCase();
      const [c0, c1] = zeroForOne ? [t.address, tokenOut] : [tokenOut, t.address];
      const { result } = await pub.simulateContract({
        address: QUOTER,
        abi: quoterAbi,
        functionName: "quoteExactInputSingle",
        args: [{ poolKey: { currency0: c0, currency1: c1, fee, tickSpacing, hooks: zeroAddress }, zeroForOne, exactAmount: amountIn, hookData: "0x" }],
      });
      const [outDecimals, outSymbol] = await Promise.all([
        pub.readContract({ address: tokenOut, abi: erc20Abi, functionName: "decimals" }),
        pub.readContract({ address: tokenOut, abi: erc20Abi, functionName: "symbol" }),
      ]);
      return { tokenOut, amountIn, amountOut: result[0], outDecimals, outSymbol, display: `${formatUnits(result[0], outDecimals)} ${outSymbol}` };
    },

    /** Swap `amount_in` of the budget token into an owner-allowed token via Uniswap v4. Output stays in the Allowance. */
    async swap(p: { token_out: string; amount_in: string; max_slippage_bps?: number; memo?: string; request_id?: string }): Promise<SpendResult> {
      const request_id = p.request_id ?? newRequestId();
      let q;
      try {
        q = await this.quoteSwap(p);
      } catch (e) {
        const notAllowed = (e as { notAllowed?: boolean }).notAllowed;
        return {
          result: "blocked",
          request_id,
          reason: notAllowed ? "UnknownSwapPool" : "QuoteFailed",
          detail: { token_out: p.token_out },
          message: notAllowed ? (e as Error).message : `Could not get a Uniswap quote: ${(e as Error).message.split("\n")[0]}`,
        };
      }
      // Agent-side slippage is clamped to 1-10%; the owner's onchain price floor applies regardless.
      const slip = BigInt(Math.min(Math.max(Math.trunc(p.max_slippage_bps ?? 100), 1), 1000));
      const minOut = (q.amountOut * (10_000n - slip)) / 10_000n;
      const r = await send(request_id, "swap", [q.tokenOut, q.amountIn, minOut, p.memo ?? ""], {
        kind: 1,
        target: q.tokenOut,
        amount: q.amountIn,
        memo: p.memo ?? "",
      });
      if (r.result === "paid") {
        const t = await token();
        Object.assign(r, { amount: `${p.amount_in} ${t.symbol}`, to: q.outSymbol, amount_out: `~${q.display}` });
      }
      return r;
    },

    /** Current state of a request. */
    async getRequest(request_id: string) {
      const r = await pub.readContract({ ...contract, functionName: "getRequest", args: [toRequestId(request_id)] });
      if (r.status === 0) return { request_id, status: "not_found" as const };
      const name = r.kind === 0 ? await nameOf(r.payee) : undefined;
      return {
        request_id,
        kind: KIND[r.kind],
        status: STATUS[r.status],
        [r.kind === 0 ? "payee" : "token_out"]: name ?? r.payee,
        amount: await fmt(r.amount),
        requested_at: iso(r.requestedAt),
        expires_at: r.status === 1 ? iso(r.requestedAt + 86400n) : undefined,
      };
    },

    /** Request IDs still waiting for the owner. */
    async listPending() {
      const ids = await pub.readContract({ ...contract, functionName: "openRequests" });
      const all = await Promise.all(
        ids.map(async (id) => {
          const r = await pub.readContract({ ...contract, functionName: "getRequest", args: [id] });
          const label = Buffer.from(id.slice(2), "hex").toString("utf8").replace(/\0+$/, "");
          return {
            status: STATUS[r.status],
            request_id: /^[\x20-\x7e]+$/.test(label) ? label : id,
            kind: KIND[r.kind],
            target: r.payee,
            amount: await fmt(r.amount),
            expires_at: iso(r.requestedAt + 86400n),
          };
        }),
      );
      // getRequest reports expired-but-unswept requests as expired; only show ones still waiting.
      return all.filter((r) => r.status === "pending").map(({ status: _s, ...r }) => r);
    },
  };
}

export type AllowanceClient = ReturnType<typeof createAllowanceClient>;
export { toHex };
