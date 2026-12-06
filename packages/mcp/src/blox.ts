// Bloxchain guardrails for the agent.
// Each agent acts through its own Bloxchain BasicAccount, which is the Allowance's `agent`. The human owns the account;
// this server is its broadcaster (relay, pays gas). The agent's key sits in one custom role that may only sign
// `spend` and `swap` on its own Allowance. Any other transaction the key signs (another function, another contract)
// is refused onchain by the account before anything is called.
//
// Setup (once, at claim): the human signs two meta-transactions in the browser (register + whitelist, then role).
// Agent calls: the server signs with the agent's key and broadcasts as the relay.
import { randomUUID } from "node:crypto";
import {
  toFunctionSignature,
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  keccak256,
  stringToHex,
  concat,
  toBytes,
  parseAbiItem,
  type Address,
  type Hex,
  type LocalAccount,
} from "viem";
import { privateKeyToAccount, nonceManager } from "viem/accounts";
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
  resolveHandlerForSelectors,
  GuardConfigActionType,
  RoleConfigActionType,
  encodeRegisterFunction,
  encodeAddTargetToWhitelist,
  guardConfigBatchExecutionParams,
  encodeCreateRole,
  encodeAddWallet,
  encodeRevokeWallet,
  encodeAddFunctionToRole,
  encodeRemoveFunctionFromRole,
  encodeRemoveTargetFromWhitelist,
  roleConfigBatchExecutionParams,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC,
  GUARD_CONTROLLER_OPERATION_TYPES as GOT,
  RUNTIME_RBAC_FUNCTION_SELECTORS as RB,
  RUNTIME_RBAC_OPERATION_TYPES as ROT,
} from "@bloxchain/sdk";
import { allowanceAbi, allowanceFactoryAbi, deployments } from "@allowance/core";

const fnSig = (name: string) => toFunctionSignature(allowanceAbi.find((x: any) => x.type === "function" && x.name === name) as any);
/** The only calls the agent's key may make through its account: these, on its own Allowance. */
export const AGENT_FNS = ["spend", "swap"].map(fnSig);
export const AGENT_ROLE_NAME = "ALLOWANCE_AGENT";
export const AGENT_ROLE = keccak256(toBytes(AGENT_ROLE_NAME));
const SIGN = TxAction.SIGN_META_REQUEST_AND_APPROVE;
const EXEC = TxAction.EXECUTE_META_REQUEST_AND_APPROVE;
const HANDLER = GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR as Hex;
const bits = (a: number[]) => a.reduce((m, x) => m | (1 << x), 0);
const sel = (s: string) => keccak256(toBytes(s)).slice(0, 10) as Hex;
const opName = (s: string) => `ALLOWANCE_${s.split("(")[0].toUpperCase()}`;
/** Operation name for extra calls the owner allows (and for calls the account refuses). */
const callOp = (selector: string) => `CALL_${selector}`;
/** "transfer(address to, uint256)" -> "transfer(address,uint256)", or throws. */
export const normalizeSig = (s: string) => toFunctionSignature(parseAbiItem(`function ${s.trim().replace(/^function\s+/, "")}`) as any);

// Rough inner gas per config action (measured on Sepolia), used to size batches.
const GAS = { register: 1_400_000n, whitelist: 400_000n, grant: 650_000n, role: 600_000n, wallet: 400_000n };
const BATCH_INNER_BUDGET = 12_000_000n;
// eth_estimateGas settles on the gas at which the inner execution fails cheaply, so set it explicitly.
// The engine spends a lot before the inner call (more for bigger batches); unused gas is refunded.
const OUTER_GAS = 90_000_000n;
const CALL_INNER_GAS = 1_500_000n;
const CALL_OUTER_GAS = 4_000_000n;
// The Allowance factory's first block on Sepolia; agent accounts are found from its AllowanceCreated events.
const FACTORY_FROM_BLOCK = 12_277_000n;
const LOG_SPAN = 45_000n;

const json = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));
const ownerAbi = [{ type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] }] as const;
const roleAbi = [
  { type: "function", name: "hasRole", stateMutability: "view", inputs: [{ type: "bytes32" }, { type: "address" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "getAuthorizedWallets", stateMutability: "view", inputs: [{ type: "bytes32" }], outputs: [{ type: "address[]" }] },
] as const;
const created = parseAbiItem("event AllowanceCreated(address indexed owner, address indexed agent, address allowance, address token)");

export function createBlox(opts: { secret: string; rpcUrl?: string }) {
  const rpc = opts.rpcUrl ?? "https://ethereum-sepolia-rpc.publicnode.com";
  const transport = http(rpc);
  const pub = createPublicClient({ chain: sepolia, transport });
  const bcast = privateKeyToAccount(keccak256(concat([stringToHex(opts.secret), stringToHex("bloxchain-broadcaster")])), { nonceManager });
  const bcastW = createWalletClient({ chain: sepolia, transport, account: bcast });
  const net = resolveOfficialNetwork(official as any, sepolia.id);
  const GCD = getOfficialAddress(net, "GuardControllerDefinitions") as Address;
  const RBD = getOfficialAddress(net, "RuntimeRBACDefinitions") as Address;
  const factory = getOfficialBasicMint(net).factory as Address;

  type Pending = { account: Address; kind: "guard" | "role"; unsigned: any; expires: number };
  const pending = new Map<string, Pending>();
  const remember = (p: Omit<Pending, "expires">) => {
    const id = randomUUID();
    pending.set(id, { ...p, expires: Date.now() + 15 * 60_000 });
    for (const [k, v] of pending) if (v.expires < Date.now()) pending.delete(k);
    return id;
  };

  /** Permissioned reads (they need a caller holding a role): read as the relay, which is in every served account. */
  const reader = (account: Address) => new GuardController(pub, bcastW, account, sepolia);
  const ownerOf = (account: Address) => pub.readContract({ address: account, abi: ownerAbi, functionName: "owner" });
  const read = <T>(address: Address, fn: string, args: unknown[] = []) =>
    pub.readContract({ address, abi: allowanceAbi, functionName: fn as any, args: args as any }) as Promise<T>;

  async function isAccount(address: Address) {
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
  }

  /**
   * The relay pays gas, so setup is only served for an account that is the agent of an Allowance from our factory,
   * owned by the same wallet that owns the account.
   */
  async function assertServed(account: Address, allowance: Address) {
    if (!(await isAccount(account))) throw new Error("not a Bloxchain account");
    let agent: Address, owner: Address;
    try {
      [agent, owner] = await Promise.all([read<Address>(allowance, "agent"), read<Address>(allowance, "owner")]);
    } catch {
      throw new Error("not an Allowance");
    }
    const registered = await pub.readContract({ address: deployments.allowanceFactory as Address, abi: allowanceFactoryAbi, functionName: "allowanceOfAgent", args: [account] });
    if (getAddress(registered) !== getAddress(allowance)) throw new Error("this relay only serves Allowances created by the Allowance factory");
    if (getAddress(agent) !== getAddress(account)) throw new Error("this account isn't that Allowance's agent");
    if (getAddress(owner) !== getAddress(await ownerOf(account))) throw new Error("the account and the Allowance must have the same owner");
  }

  async function walletsInRole(account: Address): Promise<Address[] | undefined> {
    try {
      return (await pub.readContract({ address: account, abi: roleAbi, functionName: "getAuthorizedWallets", args: [AGENT_ROLE], account: bcast.address })) as Address[];
    } catch {
      return undefined; // role doesn't exist yet
    }
  }

  /** What's configured on the account for this agent key and Allowance. */
  async function status(account: Address, allowance: Address, key: Address) {
    const gc = reader(account);
    const fns = await Promise.all(
      AGENT_FNS.map(async (sig) => {
        const r: any = await flowReadiness(gc as any, {
          selector: sel(sig),
          targets: [allowance],
          accountAddress: account,
          roles: [{ role: AGENT_ROLE, actions: [SIGN] }, { role: EngineBlox.BROADCASTER_ROLE as Hex, actions: [EXEC] }],
        });
        return {
          sig,
          registered: !!r.schema.holds,
          whitelisted: r.whitelisted.every((w: any) => w.holds),
          agent: !!r.grants[0]?.holds,
          relay: !!r.grants[1]?.holds,
          ready: !!r.open,
        };
      }),
    );
    const h: any = await flowReadiness(gc as any, { selector: HANDLER, targets: [account], accountAddress: account, roles: [{ role: AGENT_ROLE, actions: [SIGN] }] });
    const wallets = await walletsInRole(account);
    const keyIn = !!wallets?.some((w) => getAddress(w) === getAddress(key));
    return {
      fns,
      roleExists: wallets !== undefined,
      stale: (wallets ?? []).filter((w) => getAddress(w) !== getAddress(key)),
      keyIn,
      handler: !!h.open,
      ready: fns.every((f) => f.ready) && !!h.open && keyIn && (wallets ?? []).length === 1,
    };
  }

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

  /** Remaining setup batches: guard (register + whitelist) first, then the role (create, key, grants). */
  async function plan(account: Address, allowance: Address, key: Address) {
    const st = await status(account, allowance, key);
    const guard = chunk(
      st.fns.flatMap((f) => [
        ...(f.registered ? [] : [{ item: { actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(pub, GCD, f.sig, opName(f.sig), [SIGN, EXEC]) }, gas: GAS.register }]),
        ...(f.whitelisted ? [] : [{ item: { actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(pub, GCD, sel(f.sig), allowance) }, gas: GAS.whitelist }]),
      ]),
    ).map((actions) => ({ kind: "guard" as const, actions }));
    const grant = (role: Hex, selector: Hex, actions: number[], handlerForSelectors?: Hex[]) => ({
      item: { actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pub, RBD, role, { functionSelector: selector, grantedActionsBitmap: bits(actions), handlerForSelectors }) },
      gas: GAS.grant,
    });
    const roleItems = [
      ...(st.roleExists ? [] : [{ item: { actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(pub, RBD, AGENT_ROLE_NAME, 1n) }, gas: GAS.role }]),
      ...st.stale.map((w) => ({ item: { actionType: RoleConfigActionType.REVOKE_WALLET, data: encodeRevokeWallet(pub, RBD, AGENT_ROLE, w) }, gas: GAS.wallet })),
      ...(st.keyIn ? [] : [{ item: { actionType: RoleConfigActionType.ADD_WALLET, data: encodeAddWallet(pub, RBD, AGENT_ROLE, key) }, gas: GAS.wallet }]),
      ...(st.handler ? [] : [grant(AGENT_ROLE, HANDLER, [SIGN], await resolveHandlerForSelectors(reader(account) as any, HANDLER))]),
      ...st.fns.flatMap((f) => [
        ...(f.agent ? [] : [grant(AGENT_ROLE, sel(f.sig), [SIGN])]),
        ...(f.relay ? [] : [grant(EngineBlox.BROADCASTER_ROLE as Hex, sel(f.sig), [EXEC])]),
      ]),
    ];
    const role = chunk(roleItems).map((actions) => ({ kind: "role" as const, actions }));
    return { st, steps: [...guard, ...role] };
  }

  /** Signer `from` builds and signs a new meta-transaction asking the account to call `target`. */
  async function buildCall(account: Address, from: Address | LocalAccount, handler: Hex, target: Address, gasLimit: bigint, opType: Hex, execSel: Hex, params: Hex) {
    const w = createWalletClient({ chain: sepolia, transport, account: from });
    const addr = typeof from === "string" ? from : from.address;
    const gc = new GuardController(pub, w, account, sepolia);
    const mp = await gc.createMetaTxParams(account, handler, SIGN, 3600n, 0n, addr);
    const unsigned = await gc.generateUnsignedMetaTransactionForNew(addr, target, 0n, gasLimit, opType, execSel, params, mp);
    const typedData = await new MetaTransactionSigner(pub, w, account, sepolia).buildTypedData(unsigned);
    return { unsigned, typedData };
  }

  /** Broadcast as the relay and report whether the account executed it, refused it, or the inner call failed. */
  async function broadcast(account: Address, kind: "guard" | "role" | "call", signed: any, skipSim = false) {
    const gc = new GuardController(pub, bcastW, account, sepolia);
    let res: any;
    if (kind === "guard") res = await gc.guardConfigBatchRequestAndApprove(signed, { from: bcast.address, gas: OUTER_GAS } as any);
    else if (kind === "role") res = await new RuntimeRBAC(pub, bcastW, account, sepolia).roleConfigBatchRequestAndApprove(signed, { from: bcast.address, gas: OUTER_GAS } as any);
    else res = await gc.requestAndApproveExecution(signed, { from: bcast.address, gas: CALL_OUTER_GAS, ...(skipSim ? { simulationMode: "skip" } : {}) } as any);
    const hash: Hex = res.hash;
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") return { tx: hash, status: "refused" as const };
    try {
      await (gc as any).waitForTransactionAndAssertInner(res);
      return { tx: hash, status: "completed" as const };
    } catch (e) {
      return { tx: hash, status: "inner_failed" as const, error: (e as Error).message.split("\n")[0] };
    }
  }

  // One agent call at a time per account: each meta-transaction uses the signer's next nonce.
  const queues = new Map<string, Promise<unknown>>();
  const serial = <T>(account: Address, fn: () => Promise<T>): Promise<T> => {
    const prev = queues.get(account) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    queues.set(account, next);
    return next;
  };

  // Agent key -> its account and Allowance, found from the factory's events (nothing is stored).
  const agentsSeen = new Map<Address, Address>(); // agent (account or legacy key) -> allowance
  const createdAt = new Map<Address, bigint>(); // allowance -> block it was created in
  let scannedTo = FACTORY_FROM_BLOCK - 1n;
  async function scan() {
    const latest = await pub.getBlockNumber();
    while (scannedTo < latest) {
      const to = scannedTo + LOG_SPAN < latest ? scannedTo + LOG_SPAN : latest;
      const logs = await pub.getLogs({ address: deployments.allowanceFactory as Address, event: created, fromBlock: scannedTo + 1n, toBlock: to });
      for (const l of logs) {
        agentsSeen.set(getAddress(l.args.agent!), getAddress(l.args.allowance!));
        createdAt.set(getAddress(l.args.allowance!), l.blockNumber);
      }
      scannedTo = to;
    }
  }
  const accountOfKey = new Map<Address, { account: Address; allowance: Address }>();
  const notAccounts = new Set<Address>();

  async function prepareStep(account: Address, steps: { kind: "guard" | "role"; actions: any[] }[]) {
    if (!steps.length) return { done: true as const };
    const next = steps[0];
    const owner = await ownerOf(account);
    const inner = BATCH_INNER_BUDGET * 2n;
    const b = next.kind === "guard"
      ? await buildCall(account, owner, GC.GUARD_CONFIG_BATCH_META_SELECTOR as Hex, account, inner, GOT.CONTROLLER_CONFIG_BATCH as Hex,
          GC.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR as Hex, guardConfigBatchExecutionParams(pub, GCD, next.actions as any) as Hex)
      : await buildCall(account, owner, RB.ROLE_CONFIG_BATCH_META_SELECTOR as Hex, account, inner, ROT.ROLE_CONFIG_BATCH as Hex,
          RB.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR as Hex, roleConfigBatchExecutionParams(pub, RBD, next.actions as any) as Hex);
    return { done: false as const, step: next.kind, steps_left: steps.length, id: remember({ account, kind: next.kind, unsigned: b.unsigned }), typedData: json(b.typedData), signer: owner };
  }

  async function schemaOf(account: Address, selector: Hex): Promise<any | undefined> {
    try {
      return await reader(account).getFunctionSchema(selector, bcast.address);
    } catch {
      return undefined;
    }
  }
  const targetsOf = (account: Address, selector: Hex) =>
    reader(account).getFunctionWhitelistTargets(selector, bcast.address).catch(() => [] as Address[]) as Promise<Address[]>;

  async function permissions(account: Address) {
    const rb = new RuntimeRBAC(pub, bcastW, account, sepolia);
    const perms: any[] = await rb.getActiveRolePermissions(AGENT_ROLE, bcast.address).catch(() => []);
    const out = [];
    for (const p of perms) {
      const selector = p.functionSelector as Hex;
      if (selector === HANDLER || !(Number(p.grantedActionsBitmap) & (1 << SIGN))) continue;
      const [schema, targets] = await Promise.all([schemaOf(account, selector), targetsOf(account, selector)]);
      const fn = schema?.functionSignature ?? selector;
      if (targets.length) out.push({ fn, selector, targets: targets.map((t) => getAddress(t)), builtin: AGENT_FNS.includes(fn) });
    }
    return out;
  }

  async function permitPlan(account: Address, target: Address, sig: string, remove: boolean) {
    const selector = sel(sig);
    const schema = await schemaOf(account, selector);
    if (schema?.isProtected) throw new Error("that's one of the account's own protected functions");
    const r: any = schema
      ? await flowReadiness(reader(account) as any, {
          selector, targets: [target], accountAddress: account,
          roles: [{ role: AGENT_ROLE, actions: [SIGN] }, { role: EngineBlox.BROADCASTER_ROLE as Hex, actions: [EXEC] }],
        })
      : undefined;
    const whitelisted = !!r?.whitelisted.every((w: any) => w.holds);
    const agentGrant = !!r?.grants[0]?.holds, relayGrant = !!r?.grants[1]?.holds;
    const guard: any[] = [], role: any[] = [];
    if (remove) {
      if (whitelisted) guard.push({ actionType: GuardConfigActionType.REMOVE_TARGET_FROM_WHITELIST, data: encodeRemoveTargetFromWhitelist(pub, GCD, selector, target) });
      const others = (await targetsOf(account, selector)).filter((t) => getAddress(t) !== target);
      if (agentGrant && !others.length) role.push({ actionType: RoleConfigActionType.REMOVE_FUNCTION_FROM_ROLE, data: encodeRemoveFunctionFromRole(pub, RBD, AGENT_ROLE, selector) });
    } else {
      if (!schema) guard.push({ actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(pub, GCD, sig, callOp(selector), [SIGN, EXEC]) });
      if (!whitelisted) guard.push({ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(pub, GCD, selector, target) });
      const grant = (role_: Hex, actions: number[]) => ({ actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pub, RBD, role_, { functionSelector: selector, grantedActionsBitmap: bits(actions) }) });
      if (!agentGrant) role.push(grant(AGENT_ROLE, [SIGN]));
      if (!relayGrant) role.push(grant(EngineBlox.BROADCASTER_ROLE as Hex, [EXEC]));
    }
    return [
      ...(guard.length ? [{ kind: "guard" as const, actions: guard }] : []),
      ...(role.length ? [{ kind: "role" as const, actions: role }] : []),
    ];
  }

  return {
    broadcaster: bcast.address,
    /** The relay's account (shared nonce manager): ENS records are written with it too. */
    relayAccount: bcast,
    isAccount,
    /** Block the factory created this Allowance in (undefined if it isn't one of ours). */
    async createdBlock(allowance: Address) {
      if (!createdAt.has(getAddress(allowance))) await scan();
      return createdAt.get(getAddress(allowance));
    },
    info: () => ({ factory, broadcaster: bcast.address, mintGas: basicFactorySendGasLimit(net).toString(), timelockSec: "86400", agentFunctions: AGENT_FNS, agentRole: AGENT_ROLE_NAME }),

    /** The Bloxchain account (and its Allowance) whose agent role holds this key, newest first. */
    async findByKey(key: Address): Promise<{ account: Address; allowance: Address } | undefined> {
      const hit = accountOfKey.get(key);
      if (hit && (await pub.readContract({ address: hit.account, abi: roleAbi, functionName: "hasRole", args: [AGENT_ROLE, key] }).catch(() => false))) return hit;
      await scan();
      const candidates = [...agentsSeen.entries()].reverse().filter(([a]) => !notAccounts.has(a));
      for (const [agent, allowance] of candidates) {
        if (!(await isAccount(agent))) { notAccounts.add(agent); continue; }
        const has = await pub.readContract({ address: agent, abi: roleAbi, functionName: "hasRole", args: [AGENT_ROLE, key] }).catch(() => false);
        if (has) {
          const found = { account: agent, allowance };
          accountOfKey.set(key, found);
          return found;
        }
      }
      return undefined;
    },

    /** Readiness of the agent's account, for the claim page and dashboard. */
    async readiness(account: Address, allowance: Address, key?: Address) {
      const k = key ?? ((await walletsInRole(account))?.[0] as Address | undefined) ?? bcast.address;
      const { st, steps } = await plan(account, allowance, k);
      return {
        ready: st.ready,
        steps_left: steps.length,
        agent_key: st.keyIn ? k : null,
        functions: st.fns.map((f) => ({ fn: f.sig, ready: f.ready })),
      };
    },

    /** The next setup batch for the account's owner (the human) to sign, or done. */
    async prepareSetup(account: Address, allowance: Address, key: Address) {
      await assertServed(account, allowance);
      const { steps } = await plan(account, allowance, key);
      return prepareStep(account, steps);
    },

    /** What the agent's key may call through its account: spend and swap on the Allowance, plus anything the owner added. */
    permissions,

    /**
     * The next batch for the owner to sign to let the agent call `fn` on `target` through its account (or, with
     * remove, to take that away). Two signatures for a new function: register + whitelist, then the grants.
     */
    async preparePermit(account: Address, allowance: Address, target: Address, fn: string, remove: boolean) {
      await assertServed(account, allowance);
      let sig: string;
      try { sig = normalizeSig(fn); } catch { throw new Error(`not a function signature: ${fn}`); }
      target = getAddress(target);
      if (target === getAddress(account)) throw new Error("the account can't be allowed to configure itself");
      if (target === getAddress(allowance) && AGENT_FNS.includes(sig)) throw new Error("spend and swap on the Allowance are always allowed");
      if (!remove && !(await pub.getCode({ address: target }))) throw new Error("target has no contract code on Sepolia");
      const { ready } = await status(account, allowance, ((await walletsInRole(account))?.[0] as Address) ?? bcast.address);
      if (!ready) throw new Error("finish the agent's account setup first");
      return prepareStep(account, await permitPlan(account, target, sig, remove));
    },
    /** Broadcast a setup batch the owner signed. */
    async submit(id: string, signature: Hex) {
      const p = pending.get(id);
      if (!p || p.expires < Date.now()) throw new Error("unknown or expired request; prepare again");
      pending.delete(id);
      return broadcast(p.account, p.kind, { ...p.unsigned, signature });
    },

    /**
     * The agent asks its account to call `target` with `data`, signed with the agent's key and broadcast by the relay.
     * Calls the account wasn't configured for are still signed and sent, so the refusal happens (and shows) onchain.
     */
    agentCall(account: Address, key: LocalAccount, target: Address, data: Hex) {
      return serial(account, async () => {
        const selector = data.slice(0, 10) as Hex;
        const sig = AGENT_FNS.find((s) => sel(s) === selector);
        const op = ((await schemaOf(account, selector))?.operationType as Hex | undefined) ?? keccak256(toBytes(sig ? opName(sig) : callOp(selector)));
        const b = await buildCall(account, key, HANDLER, getAddress(target), CALL_INNER_GAS, op, selector, `0x${data.slice(10)}` as Hex);
        const { EIP712Domain: _d, ...types } = (b.typedData as any).types;
        const signature = await key.signTypedData({ ...(b.typedData as any), types });
        return broadcast(account, "call", { ...b.unsigned, signature }, true);
      });
    },
  };
}

export type Blox = ReturnType<typeof createBlox>;
