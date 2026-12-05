// Govern an Allowance with a Bloxchain BasicAccount (Sepolia).
//
//   tsx scripts/blox.ts setup <allowance>     mint the account, whitelist Allowance's owner functions, hand over ownership
//   tsx scripts/blox.ts approve <request-id>  owner signs a meta-tx (EIP-712), broadcaster submits it: allowed
//   tsx scripts/blox.ts reject <request-id> | pause | unpause
//   tsx scripts/blox.ts rogue-withdraw        withdraw() was never registered       -> reverts ResourceNotFound
//   tsx scripts/blox.ts rogue-target <addr>   pause() on a non-whitelisted contract -> reverts TargetNotWhitelisted
//
// Keys: ~/.allowance/owner.key (human owner, signs), ~/.allowance/blox-broadcaster.key (relayer, created and funded
// on first setup). State: ~/.allowance/blox.json.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  getAddress,
  http,
  isHex,
  keccak256,
  parseEther,
  stringToHex,
  toBytes,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import official from "@bloxchain/contracts/official-deployed-addresses.json" with { type: "json" };
import {
  BasicFactory,
  GuardController,
  RuntimeRBAC,
  MetaTransactionSigner,
  EngineBlox,
  TxAction,
  resolveOfficialNetwork,
  assertNetworkIsOfficial,
  getOfficialBasicMint,
  getOfficialAddress,
  basicFactorySendGasLimit,
  assertOwnedAccount,
  flowReadiness,
  formatFlowReadiness,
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
import { allowanceAbi } from "../packages/core/src/abi.ts";

const dir = `${homedir()}/.allowance`;
const stateFile = `${dir}/blox.json`;
const bcastFile = `${dir}/blox-broadcaster.key`;
const rpc = process.env.ALLOWANCE_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const tx = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;

const owner = privateKeyToAccount(readFileSync(`${dir}/owner.key`, "utf8").trim() as Hex);
if (!existsSync(bcastFile)) writeFileSync(bcastFile, generatePrivateKey(), { mode: 0o600 });
const bcast = privateKeyToAccount(readFileSync(bcastFile, "utf8").trim() as Hex);

const pub = createPublicClient({ chain: sepolia, transport: http(rpc) });
const ownerW = createWalletClient({ account: owner, chain: sepolia, transport: http(rpc) });
const bcastW = createWalletClient({ account: bcast, chain: sepolia, transport: http(rpc) });

const net = resolveOfficialNetwork(official as any, sepolia.id);
assertNetworkIsOfficial(net);
const GCD = getOfficialAddress(net, "GuardControllerDefinitions") as Address;
const RBD = getOfficialAddress(net, "RuntimeRBACDefinitions") as Address;

/** Allowance owner functions the account may call, all through owner-signed meta-transactions. */
const FNS = ["approve(bytes32)", "reject(bytes32)", "pause()", "unpause()"] as const;
const sel = (s: string) => keccak256(toBytes(s)).slice(0, 10) as Hex;
const opName = (s: string) => `ALLOWANCE_${s.split("(")[0].toUpperCase()}`;
const META = [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE];

// Explicit outer gas: eth_estimateGas finds the cheapest gas at which the OUTER call succeeds, which is when the
// inner execution runs out of gas and is caught as FAILED. So estimates are always too low for these batches.
const OUTER_GAS = 30_000_000n;

type State = { account: Address; allowance: Address; broadcaster: Address };
const load = (): State => JSON.parse(readFileSync(stateFile, "utf8"));

function clients(account: Address) {
  return {
    gcOwner: new GuardController(pub, ownerW, account, sepolia),
    gcBcast: new GuardController(pub, bcastW, account, sepolia),
    rbBcast: new RuntimeRBAC(pub, bcastW, account, sepolia),
    signer: new MetaTransactionSigner(pub, ownerW, account, sepolia),
  };
}

/** Owner signs (EIP-712) a request-and-approve meta-transaction for the account. */
async function signNew(account: Address, handlerSel: Hex, target: Address, gasLimit: bigint, opType: Hex, execSel: Hex, params: Hex) {
  const { gcOwner, signer } = clients(account);
  const mp = await gcOwner.createMetaTxParams(account, handlerSel, TxAction.SIGN_META_REQUEST_AND_APPROVE, 3600n, 0n, owner.address);
  const unsigned = await gcOwner.generateUnsignedMetaTransactionForNew(owner.address, target, 0n, gasLimit, opType, execSel, params, mp);
  return signer.signMetaTransactionWithWallet(unsigned);
}

/** Calls `target.sig(...)` through the account. `calldata` includes the selector. */
async function governed(account: Address, target: Address, sig: string, calldata: Hex, opts: Record<string, unknown> = {}) {
  const { gcBcast } = clients(account);
  const signed = await signNew(
    account,
    GC.REQUEST_AND_APPROVE_EXECUTION_SELECTOR as Hex,
    target,
    1_000_000n,
    keccak256(toBytes(opName(sig))),
    sel(sig),
    `0x${calldata.slice(10)}` as Hex,
  );
  return gcBcast.requestAndApproveExecution(signed, { from: bcast.address, gas: 3_000_000n, ...opts } as any);
}

async function report(label: string, res: any, expectRevert = false) {
  const hash: Hex = res.hash ?? res.transactionHash ?? res;
  const r = await pub.waitForTransactionReceipt({ hash });
  console.log(`${label}: ${r.status} ${tx(hash)}`);
  if (!expectRevert && r.status === "success") {
    const { gcBcast } = clients(load().account);
    try {
      await (gcBcast as any).waitForTransactionAndAssertInner(res);
      console.log("  inner execution: COMPLETED");
    } catch (e) {
      console.log(`  inner execution FAILED: ${(e as Error).message}`);
    }
  }
}

const rid = (id: string): Hex => (isHex(id) && id.length === 66 ? id : stringToHex(id, { size: 32 }));
const [cmd, arg] = process.argv.slice(2);

switch (cmd) {
  case "setup": {
    const allowance = getAddress(arg);
    const current = await pub.readContract({ address: allowance, abi: allowanceAbi, functionName: "owner" });
    if (current !== owner.address) throw new Error(`Allowance owner is ${current}, not ${owner.address}`);

    const bal = await pub.getBalance({ address: bcast.address });
    if (bal < parseEther("0.003")) {
      const h = await ownerW.sendTransaction({ to: bcast.address, value: parseEther("0.01") });
      await pub.waitForTransactionReceipt({ hash: h });
      console.log(`funded broadcaster ${bcast.address}: ${tx(h)}`);
    }

    // 1. Mint a BasicAccount. The owner must send this itself.
    // 1. Mint a BasicAccount (the owner must send this itself), or resume with the one already minted.
    let account: Address;
    const prev = existsSync(stateFile) ? load() : undefined;
    if (prev && prev.allowance === allowance) {
      account = prev.account;
      console.log(`resuming with BasicAccount ${account}`);
    } else {
      const { factory: FACTORY } = getOfficialBasicMint(net);
      const factory = new BasicFactory(pub, ownerW, FACTORY as Address, sepolia, basicFactorySendGasLimit(net));
      const recovery = privateKeyToAccount(generatePrivateKey()).address; // demo: an unused recovery address
      const mint = await factory.cloneBlox(
        { initialOwner: owner.address, broadcaster: bcast.address, recovery, timeLockPeriodSec: 86_400n },
        // The SDK's pre-send eth_call runs without the ~77M gas this mint needs and fails; the 100M send limit is fine.
        { from: owner.address, simulationMode: "skip", gas: basicFactorySendGasLimit(net) } as any,
      );
      const mintReceipt = await (mint as any).wait();
      account = factory.cloneAddressFromReceipt(mintReceipt) as Address;
      console.log(`minted BasicAccount ${account}: ${tx(mintReceipt.transactionHash)}`);
      writeFileSync(stateFile, JSON.stringify({ account, allowance, broadcaster: bcast.address }, null, 2), { mode: 0o600 });
    }
    await assertOwnedAccount(pub, account, owner.address);
    const { gcOwner, gcBcast, rbBcast } = clients(account);

    // 2. Guard batch: register each function, then whitelist the Allowance as its only target.
    const guardActions = [
      ...FNS.map((f) => ({ actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(pub, GCD, f, opName(f), META) })),
      ...FNS.map((f) => ({ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(pub, GCD, sel(f), allowance) })),
    ];
    const g = await signNew(
      account,
      GC.GUARD_CONFIG_BATCH_META_SELECTOR as Hex,
      account,
      20_000_000n, // GAS_ENVELOPE.guardConfigBatch (1M) runs out: each register+whitelist costs ~1M+
      GOT.CONTROLLER_CONFIG_BATCH as Hex,
      GC.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR as Hex,
      guardConfigBatchExecutionParams(pub, GCD, guardActions) as Hex,
    );
    const gRes = await gcBcast.guardConfigBatchRequestAndApprove(g, { from: bcast.address, gas: OUTER_GAS } as any);
    await (gcBcast as any).waitForTransactionAndAssertInner(gRes);
    console.log(`guard batch (register + whitelist ${FNS.length} functions): ${tx((gRes as any).hash)}`);

    // 3. Role batch: owner may SIGN, broadcaster may EXECUTE, per function.
    const roleActions = FNS.flatMap((f) => [
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(pub, RBD, EngineBlox.OWNER_ROLE, { functionSelector: sel(f), grantedActionsBitmap: 1 << TxAction.SIGN_META_REQUEST_AND_APPROVE }),
      },
      {
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(pub, RBD, EngineBlox.BROADCASTER_ROLE, { functionSelector: sel(f), grantedActionsBitmap: 1 << TxAction.EXECUTE_META_REQUEST_AND_APPROVE }),
      },
    ]);
    const r = await signNew(
      account,
      RB.ROLE_CONFIG_BATCH_META_SELECTOR as Hex,
      account,
      20_000_000n, // GAS_ENVELOPE.roleConfigBatch (2M) runs out for 8 grants
      ROT.ROLE_CONFIG_BATCH as Hex,
      RB.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR as Hex,
      roleConfigBatchExecutionParams(pub, RBD, roleActions) as Hex,
    );
    const rRes = await rbBcast.roleConfigBatchRequestAndApprove(r, { from: bcast.address, gas: OUTER_GAS } as any);
    await (gcBcast as any).waitForTransactionAndAssertInner(rRes);
    console.log(`role batch (owner SIGN / broadcaster EXECUTE): ${tx((rRes as any).hash)}`);

    const ready = await flowReadiness(gcOwner as any, {
      selector: sel("approve(bytes32)"),
      targets: [allowance],
      accountAddress: account,
      roles: [
        { role: EngineBlox.OWNER_ROLE, actions: [TxAction.SIGN_META_REQUEST_AND_APPROVE] },
        { role: EngineBlox.BROADCASTER_ROLE, actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE] },
      ],
    } as any);
    console.log(formatFlowReadiness(ready as any));

    // 4. Hand the Allowance to the account.
    const h = await ownerW.writeContract({ address: allowance, abi: allowanceAbi, functionName: "transferOwnership", args: [account] });
    await pub.waitForTransactionReceipt({ hash: h });
    console.log(`Allowance ${allowance} now owned by the BasicAccount: ${tx(h)}`);
    break;
  }
  case "approve":
  case "reject": {
    const s = load();
    const data = encodeFunctionData({ abi: allowanceAbi, functionName: cmd, args: [rid(arg)] });
    await report(`${cmd} ${arg} via Bloxchain`, await governed(s.account, s.allowance, `${cmd}(bytes32)`, data));
    break;
  }
  case "pause":
  case "unpause": {
    const s = load();
    const data = encodeFunctionData({ abi: allowanceAbi, functionName: cmd });
    await report(`${cmd} via Bloxchain`, await governed(s.account, s.allowance, `${cmd}()`, data));
    break;
  }
  case "rogue-withdraw": {
    // Never registered on the account, so the account refuses it onchain.
    const s = load();
    const data = encodeFunctionData({ abi: allowanceAbi, functionName: "withdraw", args: [bcast.address, 1_000_000n] });
    await report(
      "withdraw to a stranger via Bloxchain (expect revert: ResourceNotFound)",
      await governed(s.account, s.allowance, "withdraw(address,uint256)", data, { simulationMode: "skip", gas: 600_000n }),
      true,
    );
    break;
  }
  case "rogue-target": {
    // pause() is registered, but only for our Allowance; any other target is refused onchain.
    const s = load();
    await report(
      `pause() on non-whitelisted ${arg} via Bloxchain (expect revert: TargetNotWhitelisted)`,
      await governed(s.account, getAddress(arg), "pause()", "0x8456cb59", { simulationMode: "skip", gas: 600_000n }),
      true,
    );
    break;
  }
  default:
    console.log("usage: blox.ts setup <allowance> | approve <id> | reject <id> | pause | unpause | rogue-withdraw | rogue-target <addr>");
}
