// Bloxchain governance for the web dashboard.
// The human's wallet signs EIP-712 meta-transactions in the browser; this server is the account's broadcaster and
// submits them. Flow: prepare (server builds the unsigned meta-tx and its typed data) -> wallet signs -> submit.
import { randomUUID } from "node:crypto";
import {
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
  roleConfigBatchExecutionParams,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC,
  GUARD_CONTROLLER_OPERATION_TYPES as GOT,
  RUNTIME_RBAC_FUNCTION_SELECTORS as RB,
  RUNTIME_RBAC_OPERATION_TYPES as ROT,
} from "@bloxchain/sdk";
import { allowanceAbi, allowanceFactoryAbi, deployments } from "@allowance/core";

/** Allowance owner functions a governed account may call (owner signs, broadcaster submits). */
export const GOVERNED = ["approve(bytes32)", "reject(bytes32)", "pause()", "unpause()"] as const;
/** Functions the dashboard can *try* through the account to show it refusing them. */
const FORBIDDEN = ["withdraw(address,uint256)"] as const;

const sel = (s: string) => keccak256(toBytes(s)).slice(0, 10) as Hex;
const opName = (s: string) => `ALLOWANCE_${s.split("(")[0].toUpperCase()}`;
const META = [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE];
// eth_estimateGas settles on the gas at which the inner execution fails cheaply, so set it explicitly.
const BATCH_INNER_GAS = 20_000_000n;
const OUTER_GAS = 30_000_000n;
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

  async function build(account: Address, handlerSel: Hex, target: Address, gasLimit: bigint, opType: Hex, execSel: Hex, params: Hex) {
    const owner = await ownerOf(account);
    const { gc, signer } = asOwner(owner, account);
    const mp = await gc.createMetaTxParams(account, handlerSel, TxAction.SIGN_META_REQUEST_AND_APPROVE, 3600n, 0n, owner);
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

  return {
    broadcaster: bcast.address,
    info: () => ({ factory, broadcaster: bcast.address, mintGas: basicFactorySendGasLimit(net).toString(), timelockSec: "86400", governed: GOVERNED }),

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

    /**
     * How far setup got, so the UI can resume: guard = functions registered and the Allowance whitelisted,
     * role = owner may sign and the relay may broadcast. Checked on approve(); the batches set all four together.
     */
    async readiness(account: Address, allowance: Address) {
      const { gc } = asOwner(await ownerOf(account), account);
      const r: any = await flowReadiness(gc as any, {
        selector: sel("approve(bytes32)"),
        targets: [allowance],
        accountAddress: account,
        roles: [
          { role: EngineBlox.OWNER_ROLE, actions: [TxAction.SIGN_META_REQUEST_AND_APPROVE] },
          { role: EngineBlox.BROADCASTER_ROLE, actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE] },
        ],
      } as any);
      const guard = r.schema.holds && r.whitelisted.every((w: any) => w.holds);
      return { guard, role: guard && r.grants.every((g: any) => g.holds), ready: r.open as boolean, missing: r.missing as string[] };
    },

    /** Step 1 of setup: register Allowance's owner functions and whitelist the Allowance as their only target. */
    async prepareGuard(account: Address, allowance: Address) {
      await assertServed(account, allowance, "setup");
      const actions = [
        ...GOVERNED.map((f) => ({ actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(pub, GCD, f, opName(f), META) })),
        ...GOVERNED.map((f) => ({ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(pub, GCD, sel(f), allowance) })),
      ];
      const b = await build(account, GC.GUARD_CONFIG_BATCH_META_SELECTOR as Hex, account, BATCH_INNER_GAS, GOT.CONTROLLER_CONFIG_BATCH as Hex,
        GC.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR as Hex, guardConfigBatchExecutionParams(pub, GCD, actions) as Hex);
      return { id: remember({ account, kind: "guard", unsigned: b.unsigned }), typedData: json(b.typedData), signer: b.owner };
    },

    /** Step 2 of setup: the owner may sign, this server may broadcast, for each governed function. */
    async prepareRole(account: Address, allowance: Address) {
      await assertServed(account, allowance, "setup");
      const actions = GOVERNED.flatMap((f) => [
        { actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pub, RBD, EngineBlox.OWNER_ROLE, { functionSelector: sel(f), grantedActionsBitmap: 1 << TxAction.SIGN_META_REQUEST_AND_APPROVE }) },
        { actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pub, RBD, EngineBlox.BROADCASTER_ROLE, { functionSelector: sel(f), grantedActionsBitmap: 1 << TxAction.EXECUTE_META_REQUEST_AND_APPROVE }) },
      ]);
      const b = await build(account, RB.ROLE_CONFIG_BATCH_META_SELECTOR as Hex, account, BATCH_INNER_GAS, ROT.ROLE_CONFIG_BATCH as Hex,
        RB.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR as Hex, roleConfigBatchExecutionParams(pub, RBD, actions) as Hex);
      return { id: remember({ account, kind: "role", unsigned: b.unsigned }), typedData: json(b.typedData), signer: b.owner };
    },

    /** A call on the Allowance through the account: approve/reject/pause/unpause, or a forbidden one for the demo. */
    async prepareCall(account: Address, allowance: Address, fn: string, requestId?: string) {
      await assertServed(account, allowance, "call");
      const sig = [...GOVERNED, ...FORBIDDEN].find((s) => s.startsWith(`${fn}(`));
      if (!sig) throw new Error(`unknown function ${fn}`);
      const forbidden = (FORBIDDEN as readonly string[]).includes(sig);
      let data: Hex;
      if (fn === "approve" || fn === "reject") {
        if (!requestId) throw new Error("request_id required");
        const id = isHex(requestId) && requestId.length === 66 ? (requestId as Hex) : stringToHex(requestId, { size: 32 });
        data = encodeFunctionData({ abi: allowanceAbi, functionName: fn, args: [id] });
      } else if (fn === "withdraw") {
        // The demo "attack": send funds to the broadcaster. The account refuses it: withdraw was never registered.
        data = encodeFunctionData({ abi: allowanceAbi, functionName: "withdraw", args: [bcast.address, 1_000_000n] });
      } else {
        data = encodeFunctionData({ abi: allowanceAbi, functionName: fn as "pause" | "unpause" });
      }
      const b = await build(account, GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR as Hex, getAddress(allowance), CALL_INNER_GAS,
        keccak256(toBytes(opName(sig))), sel(sig), `0x${data.slice(10)}` as Hex);
      return { id: remember({ account, kind: "call", unsigned: b.unsigned, forbidden }), typedData: json(b.typedData), signer: b.owner };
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
