# Uniswap Developer Feedback

Notes from integrating Uniswap v4 into Allowance during ETHGlobal Agentic Markets. Allowance is a smart contract that lets an AI agent spend and swap from a budget under onchain limits. Swaps go straight through the v4 `PoolManager` on Ethereum Sepolia. See the [README](README.md#uniswap-v4-integration) for the exact contracts and lines.

## What we built on

- **v4 `PoolManager`** (Sepolia `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543`), through `unlock` → `unlockCallback` → `swap` / `sync` / `settle` / `take`.
- **v4 `PositionManager`** (`0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4`) with Permit2, to seed our own pool.
- **v4 Quoter** `quoteExactInputSingle`, which the agent tools use to show expected output before swapping.

## What worked well

- **The flash-accounting model fits a guardrail contract well.** The swapper is stateless, and our `Allowance` contract still checks the real token balance changes before and after, so it doesn't have to trust the swapper's return value.
- **Fork tests against live Sepolia v4** (`forge test --fork-url ...`) let us test real swaps, including slippage reverts, without deploying anything.
- **Creating a pool is permissionless and cheap.** With no liquid testnet pool for our budget token, we created and seeded one in a single Foundry script.

## Friction

1. **Testnet liquidity.** We couldn't find a usable Sepolia pool for the USDC we wanted to budget in, so we deployed mock USDC and mock WETH and seeded our own pool. A small set of official, maintained testnet pools listed next to the deployment addresses would save hackathon teams this step.
2. **Picking the Quoter address.** Two different Quoter addresses for Sepolia turned up in the sources we read, and both answered our calls. It wasn't obvious which one is canonical. A single authoritative per-chain table, covering the Quoter, StateView and Universal Router, would help.
3. **Writing a minimal swap is a lot of ceremony.** A direct `PoolManager` swap means:
   - unlocking,
   - decoding the packed `BalanceDelta` by hand,
   - choosing `sqrtPriceLimitX96` (`MIN_SQRT_PRICE + 1` / `MAX_SQRT_PRICE - 1`),
   - then the order `sync` → transfer → `settle` → `take`.

   Each piece is documented, but there's no single end-to-end "exact-input swap from your own contract" example to copy. We pieced one together from several pages.
4. **Pulling in v4 libraries.** Adding `v4-core` and `v4-periphery` as dependencies brings in a large tree with its own remappings and compiler expectations. For a contract that only needs a handful of types and two interfaces, we vendored minimal interfaces instead (`contracts/src/uniswap/IV4.sol`). A small, versioned "interfaces only" package would make this easier.
5. **Swap protection for agents.** Agents shouldn't choose their own slippage, so we added an owner-set per-pool price floor (`minOutPerInWad`) that the contract enforces whatever the agent asks for. A documented pattern or hook for "policy-bounded swaps", where a third party sets a minimum price, would be useful for agent builders.

## Suggestions

- An "agent swap" quickstart: a contract that swaps from a vault with an enforced price floor, plus the matching fork test.
- Testnet faucets or pools for the canonical stablecoins on Sepolia.
- An interfaces-only npm/forge package for v4.

---

# Bloxchain Developer Feedback

Each Allowance agent acts through a Bloxchain `BasicAccount` whose custom role lets the agent's key sign only `spend` and `swap` (see the README's Bloxchain section). An earlier version put the account on the owner's side instead; items 1-7 come from both. We used `@bloxchain/sdk@2.0.2` and `@bloxchain/contracts@2.0.0` against the official Sepolia deployment.

## What worked well

- The split between signer and broadcaster maps cleanly onto "the agent signs, a relayer pays gas", so the agent's key never needs ETH.
- Custom roles with per-function grants and per-function target whitelists are exactly the "this key may sign only these calls on this contract" primitive an agent guardrail needs.
- `buildTypedData` returns the exact EIP-712 payload, so a browser wallet can sign with plain `eth_signTypedData_v4` and the server never touches the owner's key.
- Rejections are precise and onchain: an unregistered selector reverts with `ResourceNotFound(selector)`, an off-whitelist target with `TargetNotWhitelisted(target, selector)`.
- `waitForTransactionAndAssertInner` saved us: without it, a failed setup looked like success.

## Friction

1. **Gas estimation silently starves configuration batches.** A guard batch (register 4 functions, whitelist 4 targets) needs about 3.5M gas inside. With `GAS_ENVELOPE.guardConfigBatch` (1M) as the meta-tx gas limit, the inner execution runs out of gas; raising it alone isn't enough, because `eth_estimateGas` on the outer call finds the cheapest gas at which the *outer* call succeeds, which is the point where the inner call fails and is caught. The receipt says success; the record says FAILED with revert data `0x`. We lost three transactions before tracing it with `cast run`. Fix on our side: set the inner limit to 20M and the outer `gas` explicitly (30M). Suggestion: size `GAS_ENVELOPE` from the action count, and have the SDK pass an explicit outer gas for batches rather than relying on estimation.
2. **Mint simulation fails on public RPCs.** `cloneBlox` needs around 77M gas in simulation; the SDK's pre-flight simulation used less and reverted with `OperationFailed`. `cast call --gas-limit 100000000` succeeds. We used `simulationMode: "skip"` with `basicFactorySendGasLimit(net)`.
3. **Strict simulation blocks demonstrating a rejection.** To put a refused action onchain (for an audit trail or a demo) you need `simulationMode: "skip"`; this was hard to find.
4. **Docs inconsistencies.** The getting-started example registers functions with only the `[6]` action, which doesn't let the owner sign; we needed `[3, 6]`. The signing section mixes the raw-digest path (`signMetaTransaction`) and the typed-data path without saying they must produce the same digest.
5. **Timelock minimum.** `cloneBlox` rejects a timelock under 86400 seconds. That's sensible, but it wasn't in the docs we read, and the revert didn't name the parameter.

6. **Engine overhead grows with batch size and starves the inner call.** A role batch of 16 grants spent ~12M gas in the engine before the inner call, which then got under 1M and ran out of gas (caught as FAILED). The inner `gasLimit` in the signed meta-tx doesn't help if the outer transaction can't leave that much after the engine's own work. We now send 90M outer gas; it'd help if the SDK computed the outer gas from the inner limit plus the engine's overhead.
7. **Meta-approve skips the time lock.** Correct by design, but easy to miss: granting `SIGN_META_APPROVE` on a time-locked function silently defeats the lock. We grant only the `EXECUTE_TIME_DELAY_*` actions on those. A warning in the docs (or in `flowReadiness`) would prevent this mistake.

8. **A custom role also needs a grant on the handler.** `_validateMetaTx` checks the signer's permission on both the execution selector and the handler (`requestAndApproveExecution`). The owner has the handler built in, so owner-only examples never show it; a custom role signing through it fails `SignerNotAuthorized` until you add the handler grant (with `handlerForSelectors` from `resolveHandlerForSelectors`).
9. **No reverse lookup from a wallet to its accounts.** We needed "which account's role holds this agent key". `getWalletRoles` is per account and gated, so we scan our own factory's events and call `hasRole` on each candidate. An indexed event on `ADD_WALLET` (role, wallet) would make this a single log query.

## Suggestions

- A worked example of "a custom role may sign exactly these functions on this one contract, and a relayer submits": it's the natural shape for AI agents, and it took us the longest.
- A `prepare / sign in browser / submit` helper for wallet-signed, server-broadcast flows.

---

# ENS Developer Feedback

Every Allowance agent gets a name under `agentallowance.eth` on Sepolia (ENSv2). The relay owns the parent name and a `PermissionedResolver` that serves every `<label>.agentallowance.eth` through ENSIP-10 wildcard resolution, so no subname token is minted per agent. The name's address is the agent's Allowance contract, so paying the name funds its budget. See `packages/mcp/src/ens.ts`.

## What worked well

- ENSv2 on Sepolia let us give every agent a real name, served by a resolver we own.
- Wildcard subnames with records only made a name cheap to issue from a relay: one multicall per agent.
- The ENSIP-26 agent records (`agent-context`, `agent-endpoint[...]`) and the ENSIP-31 `payment-preference` record (ERC-7930 token address) fit agents naturally.
- Reading through the Universal Resolver with viem (`getEnsAddress`, `getEnsText`) just worked, so the public profile page resolves everything live.

## Friction

1. **Stale default branch.** The default branch of contracts-v2 is out of date: old Sepolia addresses and a `PermissionedResolver` with a different ABI (`setText(bytes32, ...)`). We had to find tag v1.0.1 to get the right ones.
2. **Resolver setters take DNS-wire-encoded names**, not a namehash. Easy to get wrong, and the failure isn't obvious.
3. **Registering a name:** `register` takes no ETH `value`. You pay in the registrar's token, and you have to wait at least 60 s between commit and register.
4. **`deployProxy` must be sent from the same address passed to `predictProxyAddress`**, or the predicted resolver address is wrong.
5. **Footguns worth a docs warning:**
   - Records written to the root name `0x00` on a resolver become the default for every unknown subname.
   - Any root role holder on the resolver can edit every subname's records.

## Suggestions

- One up-to-date Sepolia deployments table for ENSv2.
- An end-to-end example of issuing subnames from your own app with a wildcard resolver.
