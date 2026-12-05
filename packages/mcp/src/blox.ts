// Bloxchain governance for the web dashboard.
// The human's wallet signs EIP-712 meta-transactions in the browser; this server is the account's broadcaster and
// submits them. Flow: prepare (server builds the unsigned meta-tx and its typed data) -> wallet signs -> submit.
import { randomUUID } from "node:crypto";
import {
  toFunctionSignature,
  decodeFunctionData,
  formatUnits,
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  getAddress,
  http,
  isHex,
  keccak256,
  stringToHex,
  concat,
  toBytes,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import official from "@bloxchain/contracts/official-deployed-addresses.json" with { type: "json" };
import {
  GuardController,
  RuntimeRBAC,
  MetaTransactionSigner,
  EngineBlox,
  TxAction,
  resolveOfficialNetwork,
  getOfficialBasicMint,
  getOfficialAddress,
  basicFactorySendGasLimit,
  flowReadiness,
  GuardConfigActionType,
  RoleConfigActionType,
  encodeRegisterFunction,
  encodeAddTargetToWhitelist,
  guardConfigBatchExecutionParams,
  encodeAddFunctionToRole,
  encodeRemoveFunctionFromRole,
  roleConfigBatchExecutionParams,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC,
  GUARD_CONTROLLER_OPERATION_TYPES as GOT,
  RUNTIME_RBAC_FUNCTION_SELECTORS as RB,
  RUNTIME_RBAC_OPERATION_TYPES as ROT,
} from "@bloxchain/sdk";
import { allowanceAbi, allowanceFactoryAbi, deployments } from "@allowance/core";

const fnSig = (name: string) => toFunctionSignature(allowanceAbi.find((x: any) => x.type === "function" && x.name === name) as any);
/** Allowance owner functions that only ever reduce what the agent can do: instant, with a free signature. */
export const INSTANT = ["approve", "reject", "pause", "unpause", "revoke"].map(fnSig);
/**
 * Functions that move money or widen the agent's power: only through Bloxchain's time lock. The owner requests with a
 * wallet transaction, can approve only after the delay (24h), and can cancel any time before. No meta-approve is granted
 * for these, because a signed meta-approve would skip the delay.
 */
export const TIMELOCKED = ["withdraw", "withdrawToken", "setPayee", "setPolicy", "setAgent", "transferOwnership"].map(fnSig);
/** Everything else on the Allowance (setSwapper, setSwapPool, ...) is not callable through the account at all. */
const ALL = [...INSTANT, ...TIMELOCKED];
const isInstant = (sig: string) => INSTANT.includes(sig);
const TL = [TxAction.EXECUTE_TIME_DELAY_REQUEST, TxAction.EXECUTE_TIME_DELAY_APPROVE, TxAction.EXECUTE_TIME_DELAY_CANCEL];
const bits = (a: number[]) => a.reduce((m, x) => m | (1 << x), 0);

const sel = (s: string) => keccak256(toBytes(s)).slice(0, 10) as Hex;
const opName = (s: string) => `ALLOWANCE_${s.split("(")[0].toUpperCase()}`;
const META = [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE];
const schemaActions = (sig: string) => (isInstant(sig) ? META : TL);
// Rough inner gas per config action (measured on Sepolia), used to size batches under the per-transaction gas cap.
const GAS = { register: 1_400_000n, whitelist: 400_000n, grant: 650_000n };
const BATCH_INNER_BUDGET = 12_000_000n;
// eth_estimateGas settles on the gas at which the inner execution fails cheaply, so set it explicitly.
// The engine spends a lot before the inner call (it grows with the batch's size), and the inner call only gets what's
// left, so the outer limit must be generous. Unused gas is refunded.
const OUTER_GAS = 90_000_000n;
const CALL_INNER_GAS = 1_000_000n;
const CALL_OUTER_GAS = 3_000_000n;

const json = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));

export function createBlox(opts: { secret: string; rpcUrl?: string }) {
  const rpc = opts.rpcUrl ?? "https://ethereum-sepolia-rpc.publicnode.com";
  const transport = http(rpc);
  const pub = createPublicClient({ chain: sepolia, transport });
  const bcast = privateKeyToAccount(keccak256(concat([stringToHex(opts.secret), stringToHex("bloxchain-broadcaster")])));
  const bcastW = createWalletClient({ chain: sepolia, transport, account: bcast });
  const net = resolveOfficialNetwork(official as any, sepolia.id);
  const GCD = getOfficialAddress(net, "GuardControllerDefinitions") as Address;
  const RBD = getOfficialAddress(net, "RuntimeRBACDefinitions") as Address;
  const factory = getOfficialBasicMint(net).factory as Address;

  type Pending = { account: Address; kind: "guard" | "role" | "call"; unsigned: any; forbidden?: boolean; expires: number };
  const pending = new Map<string, Pending>();

  /** Reads and builds as the owner (eth_call `from` only; no key needed). */
  const asOwner = (owner: Address, account: Address) => {
    const w = createWalletClient({ chain: sepolia, transport, account: owner });
    return { gc: new GuardController(pub, w, account, sepolia), signer: new MetaTransactionSigner(pub, w, account, sepolia) };
  };

  async function ownerOf(account: Address): Promise<Address> {
    return pub.readContract({
      address: account,
      abi: [{ type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] }],
      functionName: "owner",
    });
  }

  async function build(account: Address, handlerSel: Hex, target: Address, gasLimit: bigint, opType: Hex, execSel: Hex, params: Hex, action: TxAction = TxAction.SIGN_META_REQUEST_AND_APPROVE) {
    const owner = await ownerOf(account);
    const { gc, signer } = asOwner(owner, account);
    const mp = await gc.createMetaTxParams(account, handlerSel, action, 3600n, 0n, owner);
    const unsigned = await gc.generateUnsignedMetaTransactionForNew(owner, target, 0n, gasLimit, opType, execSel, params, mp);
    const typedData = await signer.buildTypedData(unsigned);
    return { owner, unsigned, typedData };
  }

  /**
   * The relay pays gas, so it only serves Allowances created by our factory, and only for the account that owns
   * (or is about to own) them. Anything else is refused before a transaction is built.
   */
  async function assertServed(account: Address, allowance: Address, phase: "setup" | "call") {
    const read = <T>(fn: string) => pub.readContract({ address: allowance, abi: allowanceAbi, functionName: fn as any }) as Promise<T>;
    let agent: Address, current: Address;
    try {
      [agent, current] = await Promise.all([read<Address>("agent"), read<Address>("owner")]);
    } catch {
      throw new Error("not an Allowance");
    }
    const registered = await pub.readContract({
      address: deployments.allowanceFactory as Address,
      abi: allowanceFactoryAbi,
      functionName: "allowanceOfAgent",
      args: [agent],
    });
    if (getAddress(registered) !== getAddress(allowance)) throw new Error("this relay only serves Allowances created by the Allowance factory");
    const ok = phase === "call"
      ? getAddress(current) === getAddress(account)
      : getAddress(current) === getAddress(account) || getAddress(current) === getAddress(await ownerOf(account));
    if (!ok) throw new Error(phase === "call" ? "this account doesn't own that Allowance" : "the Allowance's owner must be this account's owner");
  }

  function remember(p: Omit<Pending, "expires">) {
    const id = randomUUID();
    pending.set(id, { ...p, expires: Date.now() + 15 * 60_000 });
    for (const [k, v] of pending) if (v.expires < Date.now()) pending.delete(k);
    return id;
  }

  const accountAbi = [
    { type: "function", name: "executeWithTimeLock", stateMutability: "nonpayable", inputs: [{ name: "target", type: "address" }, { name: "value", type: "uint256" }, { name: "functionSelector", type: "bytes4" }, { name: "params", type: "bytes" }, { name: "gasLimit", type: "uint256" }, { name: "operationType", type: "bytes32" }], outputs: [{ type: "uint256" }] },
    { type: "function", name: "approveTimeLockExecution", stateMutability: "nonpayable", inputs: [{ name: "txId", type: "uint256" }], outputs: [{ type: "uint256" }] },
    { type: "function", name: "cancelTimeLockExecution", stateMutability: "nonpayable", inputs: [{ name: "txId", type: "uint256" }], outputs: [{ type: "uint256" }] },
  ] as const;

  /** Per-function setup state of an account for an Allowance. */
  async function status(account: Address, allowance: Address) {
    const { gc } = asOwner(await ownerOf(account), account);
    return Promise.all(
      ALL.map(async (sig) => {
        const instant = isInstant(sig);
        const r: any = await flowReadiness(gc as any, {
          selector: sel(sig),
          targets: [allowance],
          accountAddress: account,
          roles: [
            { role: EngineBlox.OWNER_ROLE, actions: instant ? [TxAction.SIGN_META_REQUEST_AND_APPROVE] : TL },
            ...(instant ? [{ role: EngineBlox.BROADCASTER_ROLE, actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE] }] : []),
          ],
        } as any);
        return {
          sig,
          instant,
          registered: !!r.schema.holds,
          whitelisted: r.whitelisted.every((w: any) => w.holds),
          owner: !!r.grants[0]?.holds,
          // A grant row that exists but lacks actions means a grant from an older setup; it has to be replaced.
          ownerStale: !r.grants[0]?.holds && (r.grants[0]?.grantedActions?.length ?? 0) > 0,
          relay: instant ? !!r.grants[1]?.holds : true,
          ready: !!r.open,
        };
      }),
    );
  }

  /** Group actions into batches whose inner gas stays within budget. */
  function chunk<T>(items: { item: T; gas: bigint }[]) {
    const out: T[][] = [];
    let cur: T[] = [], g = 0n;
    for (const { item, gas } of items) {
      if (cur.length && g + gas > BATCH_INNER_BUDGET) { out.push(cur); cur = []; g = 0n; }
      cur.push(item); g += gas;
    }
    if (cur.length) out.push(cur);
    return out;
  }

  return {
    broadcaster: bcast.address,
    info: () => ({ factory, broadcaster: bcast.address, mintGas: basicFactorySendGasLimit(net).toString(), timelockSec: "86400", instant: INSTANT, timelocked: TIMELOCKED }),

    async isAccount(address: Address) {
      try {
        return await pub.readContract({
          address: factory,
          abi: [{ type: "function", name: "isClone", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "bool" }] }],
          functionName: "isClone",
          args: [address],
        });
      } catch {
        return false;
      }
    },

    /** How far setup got; `steps_left` is how many more signatures the owner will be asked for. */
    async readiness(account: Address, allowance: Address) {
      const st = await status(account, allowance);
      const plan = this.plan(st, account, allowance);
      return {
        ready: st.every((f) => f.ready),
        role: st.every((f) => f.ready), // kept for older clients
        guard: st.every((f) => f.registered && f.whitelisted),
        steps_left: plan.length,
        functions: st.map((f) => ({ fn: f.sig, mode: f.instant ? "instant" : "timelock", ready: f.ready })),
      };
    },

    /** Remaining setup batches: guard batches (register + whitelist) first, then role batches (grants). */
    plan(st: Awaited<ReturnType<typeof status>>, account: Address, allowance: Address) {
      const guard = chunk(
        st.flatMap((f) => [
          ...(f.registered ? [] : [{ item: { actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(pub, GCD, f.sig, opName(f.sig), schemaActions(f.sig)) }, gas: GAS.register }]),
          ...(f.whitelisted ? [] : [{ item: { actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(pub, GCD, sel(f.sig), allowance) }, gas: GAS.whitelist }]),
        ]),
      ).map((actions) => ({ kind: "guard" as const, actions }));
      const grant = (role: Hex, sig: string, actions: number[]) => ({
        item: { actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pub, RBD, role, { functionSelector: sel(sig), grantedActionsBitmap: bits(actions) }) },
        gas: GAS.grant,
      });
      const revoke = (role: Hex, sig: string) => ({
        item: { actionType: RoleConfigActionType.REMOVE_FUNCTION_FROM_ROLE, data: encodeRemoveFunctionFromRole(pub, RBD, role, sel(sig)) },
        gas: GAS.grant,
      });
      const role = chunk(
        st.flatMap((f) => [
          ...(f.owner ? [] : [...(f.ownerStale ? [revoke(EngineBlox.OWNER_ROLE, f.sig)] : []), grant(EngineBlox.OWNER_ROLE, f.sig, f.instant ? [TxAction.SIGN_META_REQUEST_AND_APPROVE] : TL)]),
          ...(f.relay ? [] : [grant(EngineBlox.BROADCASTER_ROLE, f.sig, [TxAction.EXECUTE_META_REQUEST_AND_APPROVE])]),
        ]),
      ).map((actions) => ({ kind: "role" as const, actions }));
      // Role grants need the functions registered, so only plan them once no guard batch is left.
      return guard.length ? [...guard, ...role.map((r) => ({ ...r, blocked: true }))] : role;
    },

    /** The next setup batch for the owner to sign, or done. */
    async prepareSetup(account: Address, allowance: Address) {
      await assertServed(account, allowance, "setup");
      const st = await status(account, allowance);
      const plan = this.plan(st, account, allowance);
      if (!plan.length) return { done: true };
      const next = plan[0];
      const inner = BATCH_INNER_BUDGET * 2n; // headroom; unused gas is refunded
      const b = next.kind === "guard"
        ? await build(account, GC.GUARD_CONFIG_BATCH_META_SELECTOR as Hex, account, inner, GOT.CONTROLLER_CONFIG_BATCH as Hex,
            GC.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR as Hex, guardConfigBatchExecutionParams(pub, GCD, next.actions as any) as Hex)
        : await build(account, RB.ROLE_CONFIG_BATCH_META_SELECTOR as Hex, account, inner, ROT.ROLE_CONFIG_BATCH as Hex,
            RB.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR as Hex, roleConfigBatchExecutionParams(pub, RBD, next.actions as any) as Hex);
      return {
        done: false,
        step: next.kind,
        steps_left: plan.length,
        id: remember({ account, kind: next.kind, unsigned: b.unsigned }),
        typedData: json(b.typedData),
        signer: b.owner,
      };
    },

    /** An instant call (approve/reject/pause/unpause/revoke) as a free signature, or `withdraw` to show it refused. */
    async prepareCall(account: Address, allowance: Address, fn: string, requestId?: string) {
      await assertServed(account, allowance, "call");
      const sig = ALL.find((s) => s.startsWith(`${fn}(`));
      if (!sig) throw new Error(`unknown function ${fn}`);
      // Time-locked functions have no signature path; trying one is the demo of the account refusing it.
      const forbidden = !isInstant(sig);
      let data: Hex;
      if (fn === "approve" || fn === "reject") {
        if (!requestId) throw new Error("request_id required");
        const id = isHex(requestId) && requestId.length === 66 ? (requestId as Hex) : stringToHex(requestId, { size: 32 });
        data = encodeFunctionData({ abi: allowanceAbi, functionName: fn, args: [id] });
      } else if (fn === "withdraw") {
        data = encodeFunctionData({ abi: allowanceAbi, functionName: "withdraw", args: [bcast.address, 1_000_000n] });
      } else if (["pause", "unpause", "revoke"].includes(fn)) {
        data = encodeFunctionData({ abi: allowanceAbi, functionName: fn as "pause" });
      } else throw new Error(`${fn} is time-locked: request it with /api/blox/timelock`);
      const b = await build(account, GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR as Hex, getAddress(allowance), CALL_INNER_GAS,
        keccak256(toBytes(opName(sig))), sel(sig), `0x${data.slice(10)}` as Hex);
      return { id: remember({ account, kind: "call", unsigned: b.unsigned, forbidden }), typedData: json(b.typedData), signer: b.owner };
    },

    /**
     * Calldata for the owner's wallet to send to the account: start a time-locked call, approve one after its
     * release time, or cancel one. These are direct transactions from the owner (no relay), by design.
     */
    async timelockTx(account: Address, allowance: Address, op: "request" | "approve" | "cancel", args: { fn?: string; args?: unknown[]; txId?: string }) {
      await assertServed(account, allowance, "call");
      if (op === "approve" || op === "cancel") {
        if (!args.txId) throw new Error("txId required");
        const fn = op === "approve" ? "approveTimeLockExecution" : "cancelTimeLockExecution";
        return { to: account, data: encodeFunctionData({ abi: accountAbi, functionName: fn, args: [BigInt(args.txId)] }), gas: "1500000" };
      }
      const sig = TIMELOCKED.find((s) => s.startsWith(`${args.fn}(`));
      if (!sig) throw new Error(`${args.fn} isn't a time-locked function`);
      // JSON can't carry bigints: turn numeric strings into bigints wherever the ABI wants an integer.
      const coerce = (p: any, v: any): any =>
        p.type.startsWith("tuple") ? (Array.isArray(v) ? p.components.map((c: any, i: number) => coerce(c, v[i])) : Object.fromEntries(p.components.map((c: any) => [c.name, coerce(c, v[c.name])])))
        : /^u?int(64|128|256)$/.test(p.type) ? BigInt(v)
        : /^u?int/.test(p.type) ? Number(v)
        : v;
      const abiFn: any = allowanceAbi.find((x: any) => x.type === "function" && x.name === args.fn);
      const call = encodeFunctionData({ abi: allowanceAbi, functionName: args.fn as any, args: abiFn.inputs.map((p: any, i: number) => coerce(p, (args.args ?? [])[i])) as any });
      return {
        to: account,
        data: encodeFunctionData({
          abi: accountAbi,
          functionName: "executeWithTimeLock",
          args: [getAddress(allowance), 0n, sel(sig), `0x${call.slice(10)}` as Hex, CALL_INNER_GAS, keccak256(toBytes(opName(sig)))],
        }),
        gas: "2500000",
      };
    },

    /** Time-locked calls on the account that are still pending, decoded for display. */
    async pendingTimelocks(account: Address) {
      const gc = new GuardController(pub, undefined as any, account, sepolia, await ownerOf(account));
      const ids: bigint[] = await (gc as any).getPendingTransactions();
      const out = [];
      for (const id of ids) {
        const r: any = await (gc as any).getTransaction(id);
        const p = r.params;
        const sig = ALL.find((s) => sel(s) === p.executionSelector);
        let call = "";
        try {
          const d = decodeFunctionData({ abi: allowanceAbi, data: `${p.executionSelector}${(p.executionParams as string).slice(2)}` as Hex });
          call = `${d.functionName}(${(d.args ?? []).map((a: any) => (typeof a === "bigint" ? (d.functionName.startsWith("withdraw") ? formatUnits(a, 6) : a.toString()) : typeof a === "object" ? JSON.stringify(a, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) : String(a))).join(", ")})`;
        } catch {
          call = sig ?? p.executionSelector;
        }
        out.push({ txId: id.toString(), call, target: p.target, releaseTime: Number(r.releaseTime), status: Number(r.status) });
      }
      return out;
    },

    /** Broadcast a signed meta-transaction. Returns the tx and whether the inner execution completed. */
    async submit(id: string, signature: Hex) {
      const p = pending.get(id);
      if (!p || p.expires < Date.now()) throw new Error("unknown or expired request; prepare again");
      pending.delete(id);
      const signed = { ...p.unsigned, signature };
      const gc = new GuardController(pub, bcastW, p.account, sepolia);
      let res: any;
      if (p.kind === "guard") res = await gc.guardConfigBatchRequestAndApprove(signed, { from: bcast.address, gas: OUTER_GAS } as any);
      else if (p.kind === "role") res = await new RuntimeRBAC(pub, bcastW, p.account, sepolia).roleConfigBatchRequestAndApprove(signed, { from: bcast.address, gas: OUTER_GAS } as any);
      else res = await gc.requestAndApproveExecution(signed, { from: bcast.address, gas: CALL_OUTER_GAS, ...(p.forbidden ? { simulationMode: "skip" } : {}) } as any);
      const hash: Hex = res.hash;
      const receipt = await pub.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") return { tx: hash, status: "reverted", refused_onchain: true };
      try {
        await (gc as any).waitForTransactionAndAssertInner(res);
        return { tx: hash, status: "completed" };
      } catch (e) {
        return { tx: hash, status: "inner_failed", error: (e as Error).message.split("\n")[0] };
      }
    },
  };
}

export type Blox = ReturnType<typeof createBlox>;
