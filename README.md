# Allowance

Guardrails for AI agents transacting onchain (EVM).

Give any agent a permissioned, temporary account and a budget. It transacts autonomously up to a threshold, and anything beyond that waits for a human. The rules live in a smart contract, so they hold whatever the agent (or a prompt injection) tries.

Built for [ETHGlobal Agentic Markets](https://ethglobal.com/events/agenticmarkets).

## How it works

- **Owner** (a human) creates an `Allowance` through the factory, funds it, and sets the policy.
- **Agent** holds a key that can only *ask* the contract to `spend` (pay an allowlisted payee) or `swap` (on Uniswap v4). The funds stay in the contract, and the agent key only holds gas.
- **The contract decides:**
  - At or below the **Auto Limit**, the request executes immediately (`paid`).
  - Above it, up to the **Hard Ceiling**, the request becomes `pending` until the owner approves or rejects it. It expires after 24h.
  - Above the Hard Ceiling, the request is always refused.
  - A rolling **Daily Cap** and an hourly **Velocity** limit apply to everything, including pending requests.
  - Payee allowlist, swap-pool allowlist with an owner price floor, agent expiry, pause and revoke.
  - Request IDs are idempotent, so an agent can retry safely and never pays twice.

## Getting started: hand your agent one line

Go to **[allowance.rahatcodes.com](https://allowance.rahatcodes.com)** and copy the line there to your agent:

```
Set me up with Allowance: https://allowance.rahatcodes.com/agent.md
```

[`agent.md`](https://allowance.rahatcodes.com/agent.md) (also served as `/llms.txt`) walks the agent through the rest:

1. **It provisions itself.** `POST /api/provision` returns an agent address and an MCP token. The server stores nothing: the agent's key is derived from the token and a server secret, and the factory records which Allowance belongs to which agent (`allowanceOfAgent`).
2. **It connects.** Remote MCP with a bearer header, a token-in-path URL for clients that can't set headers, or a plain REST mirror (`POST /api/tools/<name>`).
3. **It sends you a claim link.** You connect a wallet, review the limits and confirm (with Bloxchain governance on by default: two transactions and two free signatures). `AllowanceFactory.createFor` creates the Allowance, makes you its owner, sets up the Uniswap pool, mints test mUSDC and sends the agent its gas, all in one transaction.
4. **It tells you what it can do,** and pending requests come back with a link to your dashboard to approve them.

## Using it from any agent

| Agent | How |
|---|---|
| Any agent that can read instructions | [`skills/allowance/SKILL.md`](skills/allowance/SKILL.md) covers the CLI or raw `cast` calls |
| Claude Code, Codex, any MCP client | `packages/mcp` over stdio |
| Grok (X chat), hosted agents | Hosted MCP: `https://allowance.rahatcodes.com/mcp` with a per-agent bearer token from `/api/provision` |
| Scripts | `packages/core` TypeScript client (viem) |

The owner side lives in the web dashboard (`/owner/<allowance>`) and in `scripts/owner.ts`: list, approve and reject pending requests; add or remove payees; pause, revoke, and extend the agent's expiry.

## Deployments (Ethereum Sepolia)

| Contract | Address |
|---|---|
| AllowanceFactory | [`0x3d1BD7CF27FF3d0Ee2A6B41B7b32777233869E83`](https://sepolia.etherscan.io/address/0x3d1BD7CF27FF3d0Ee2A6B41B7b32777233869E83) |
| UniswapV4Swapper | [`0xF9c868b8EB3926149000CA1aA2A1F53742c9cA70`](https://sepolia.etherscan.io/address/0xF9c868b8EB3926149000CA1aA2A1F53742c9cA70) |
| Example Allowance (agent) | [`0xCEfBD0a153F73731C0013EE82ea36cC968FAb88F`](https://sepolia.etherscan.io/address/0xCEfBD0a153F73731C0013EE82ea36cC968FAb88F) |
| Example Allowance (Grok) | [`0x4e6621b9aB1BE2fE2bE9CEE6a3426649F660EfcA`](https://sepolia.etherscan.io/address/0x4e6621b9aB1BE2fE2bE9CEE6a3426649F660EfcA) |
| Bloxchain-governed Allowance | [`0xD5fE42EeC3fdBd1F0a62E12F115b1E56359bcD0C`](https://sepolia.etherscan.io/address/0xD5fE42EeC3fdBd1F0a62E12F115b1E56359bcD0C), owned by BasicAccount [`0x95Fe874FD1d113cD4D9756841Db28D80A0fEf7Bd`](https://sepolia.etherscan.io/address/0x95Fe874FD1d113cD4D9756841Db28D80A0fEf7Bd) |
| MockUSDC (budget token, 6 dp) | [`0xd9153f0d2086434b9A9EE3A36c556E3fcd761d2e`](https://sepolia.etherscan.io/address/0xd9153f0d2086434b9A9EE3A36c556E3fcd761d2e) |
| MockWETH | [`0x221172aF2b42F3571C443ca3B6f6da39613e174B`](https://sepolia.etherscan.io/address/0x221172aF2b42F3571C443ca3B6f6da39613e174B) |

## Uniswap v4 integration

Agent swaps run on Uniswap v4 under the same guardrails as payments. The `Allowance` contract builds the pool key itself, enforces the owner's price floor, and checks real balance changes. The swapper talks to the v4 `PoolManager` directly.

**Contracts and lines** (permalinks):

- [`UniswapV4Swapper.swapExactIn`](https://github.com/Rahat-ch/allowance/blob/d572a8e2375474960da729eab05b3facf8e167c9/contracts/src/UniswapV4Swapper.sol#L33-L44) calls `PoolManager.unlock`.
- [`UniswapV4Swapper.unlockCallback`](https://github.com/Rahat-ch/allowance/blob/d572a8e2375474960da729eab05b3facf8e167c9/contracts/src/UniswapV4Swapper.sol#L46-L76) calls `PoolManager.swap`, decodes the `BalanceDelta`, enforces min-out, then runs `sync` → transfer → `settle` → `take`.
- [`Allowance.swap`](https://github.com/Rahat-ch/allowance/blob/d572a8e2375474960da729eab05b3facf8e167c9/contracts/src/Allowance.sol#L230-L267) is the agent entry point: the same caps, approvals and idempotency as `spend`.
- [`Allowance._swap`](https://github.com/Rahat-ch/allowance/blob/d572a8e2375474960da729eab05b3facf8e167c9/contracts/src/Allowance.sol#L487-L514) builds the `PoolKey` and applies the owner price floor (`minOutPerInWad`). It does an exact-allowance approve, then checks the balance changes before and after.
- [`Allowance.approve` → `_swap`](https://github.com/Rahat-ch/allowance/blob/d572a8e2375474960da729eab05b3facf8e167c9/contracts/src/Allowance.sol#L305) runs a pending swap once the owner approves it.
- [`Allowance.setSwapPool`](https://github.com/Rahat-ch/allowance/blob/d572a8e2375474960da729eab05b3facf8e167c9/contracts/src/Allowance.sol#L377-L381) is where the owner allowlists a pool (fee, tick spacing, price floor).
- [Vendored v4 interfaces](https://github.com/Rahat-ch/allowance/blob/d572a8e2375474960da729eab05b3facf8e167c9/contracts/src/uniswap/IV4.sol).
- [Pool creation and seeding](https://github.com/Rahat-ch/allowance/blob/d572a8e2375474960da729eab05b3facf8e167c9/contracts/script/V4Pool.sol) uses `PoolManager.initialize` and `PositionManager.modifyLiquidities` through Permit2.
- [Quoter usage](https://github.com/Rahat-ch/allowance/blob/d572a8e2375474960da729eab05b3facf8e167c9/packages/core/src/index.ts#L380-L396): `quoteExactInputSingle` powers the agent's `quote` tool.
- [Fork tests against live Sepolia v4](https://github.com/Rahat-ch/allowance/blob/d572a8e2375474960da729eab05b3facf8e167c9/contracts/test/AllowanceSwap.fork.t.sol): an auto swap, a pending swap approved by the owner, and the slippage guard.

**Uniswap addresses used (Sepolia):**
- PoolManager `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543`
- PositionManager `0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4`
- Quoter `0x61B3f2011A92d183C7dbaDBdA940a7555Ccf9227`
- Permit2 `0x000000000022D473030F116dDEE9F6B43aC78BA3`

**Pool:** MockUSDC/MockWETH, fee 3000, tick spacing 60, no hooks, about 3000 USDC per WETH.

**Onchain evidence:**
- Swapper deploy: [`0x6dcf…8f22`](https://sepolia.etherscan.io/tx/0x6dcfdc2608d9753461f2814e0996c3c4062dbfb3c2795b852bd3fcaacada8f22)
- Pool initialize: [`0x124a…1a35`](https://sepolia.etherscan.io/tx/0x124a42b1907c740c90394c4dcc9cbb173bc7d403920af60b6afe35f608231a35)
- Liquidity seeded: [`0x3a21…e7f3`](https://sepolia.etherscan.io/tx/0x3a211a1d0a55523428ed117c41e8862b4b0b018ce4f4bfbeffe1d41553e4e7f3)
- Agent swap through an Allowance (`SwapExecuted`): [`0xd371…9b9c`](https://sepolia.etherscan.io/tx/0xd37125b9ec930204aa2a1ba8032950a33eccdcd9e82fa9dbda62f1c83fbb2b9c)

Developer feedback: [FEEDBACK.md](FEEDBACK.md).

## Bloxchain governance

An Allowance can be owned by a [Bloxchain](https://github.com/PracticalParticle/Bloxchain-Protocol) `BasicAccount` instead of a wallet. Two layers, no overlap:

- **Bloxchain decides *who may call what*.** The account registers exactly four Allowance functions (`approve`, `reject`, `pause`, `unpause`), whitelists this Allowance as their only target, and grants the owner `SIGN_META_REQUEST_AND_APPROVE` and the relayer `EXECUTE_META_REQUEST_AND_APPROVE`. Anything else is refused onchain.
- **Allowance decides *how much, to whom*.** Caps, ceilings, payees and pools, as above.

The owner approves with a free EIP-712 signature in their wallet; the server, acting as the account's broadcaster, submits it. It's on by default when you claim: the claim page mints your BasicAccount, creates the Allowance with the account as owner (`createFor`), then configures the account with two free signatures. An existing Allowance can be upgraded from the dashboard ("Govern with Bloxchain"), and a setup interrupted halfway can be finished there. The same flow from the command line is [`scripts/blox.ts`](scripts/blox.ts).

| | Result | Tx |
|---|---|---|
| Owner-signed `approve(h-pend-1)` through the account | completed, 9 mUSDC paid | [`0x7497ea…`](https://sepolia.etherscan.io/tx/0x7497ea4562d4b4f6369ffda9b1db14aaf34b559efa4911e7cf8edd2aacbdca33) |
| Owner-signed `withdraw` to a stranger | reverted `ResourceNotFound` (never registered) | [`0x2d975f…`](https://sepolia.etherscan.io/tx/0x2d975f92f7b6ee6df283ca45393d807918539ea0cf534f50788d59d3abbaf88a) |
| Owner-signed `pause` on a different Allowance | reverted `TargetNotWhitelisted` | [`0xc1eafc…`](https://sepolia.etherscan.io/tx/0xc1eafcaea6429780e46cca3ac959cc823f127b3545068f8c59f7663dd7892591) |

Code: [`packages/mcp/src/blox.ts`](packages/mcp/src/blox.ts) (server: prepare, submit) and the dashboard in [`packages/mcp/src/web.ts`](packages/mcp/src/web.ts). Uses `@bloxchain/sdk@2.0.2` and `@bloxchain/contracts@2.0.0` against the official Sepolia deployment.

## Repo layout

```
contracts/          Foundry: Allowance, AllowanceFactory, UniswapV4Swapper, mocks, scripts, tests
packages/core       TypeScript client (viem): budget, spend, quote, swap, status
packages/mcp        MCP server (stdio or hosted HTTP), onboarding pages, owner dashboard, Bloxchain relay
packages/cli        `allowance` CLI (JSON output)
skills/allowance    SKILL.md: instructions any agent can follow
scripts/            setup, claim, owner CLI, Bloxchain setup (blox.ts) and web e2e, MCP smoke test
```

## Develop

```sh
git clone --recursive https://github.com/Rahat-ch/allowance && cd allowance
corepack enable && pnpm install
cd contracts && forge test                     # unit tests
forge test --fork-url https://ethereum-sepolia-rpc.publicnode.com --match-contract AllowanceSwapFork
```

## License

MIT
