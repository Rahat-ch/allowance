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
