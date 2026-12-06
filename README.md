# Allowance

Guardrails for AI agents transacting onchain (EVM).

Give any agent a permissioned, temporary account and a budget. It transacts autonomously up to a threshold, and anything beyond that waits for a human. The rules live in a smart contract, so they hold whatever the agent (or a prompt injection) tries.

Built for [ETHGlobal Agentic Markets](https://ethglobal.com/events/agenticmarkets).

## How it works

- **Owner** (a human) creates an `Allowance` through the factory, funds it, and sets the policy.
- **Agent** acts through its own [Bloxchain](https://github.com/PracticalParticle/Bloxchain-Protocol) account, owned by the human. Its key can sign exactly two transactions there, `spend` (pay an allowlisted payee) and `swap` (on Uniswap v4) on its own Allowance; anything else it signs is refused onchain. The funds stay in the Allowance, and a relay pays gas, so the key holds nothing.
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

1. **It provisions itself.** `POST /api/provision` returns an agent address and an MCP token. The server stores nothing: the agent's key is derived from the token and a server secret, and the agent's account and Allowance are found onchain (the account's agent role holds the key; the factory maps account to Allowance).
2. **It connects.** Remote MCP with a bearer header, a token-in-path URL for clients that can't set headers, or a plain REST mirror (`POST /api/tools/<name>`).
3. **It sends you a claim link.** You connect a wallet, review the limits and confirm: two transactions and two free signatures. The first transaction mints the agent's Bloxchain account (you own it). The second, `AllowanceFactory.createFor`, creates the Allowance with you as owner and the account as its only agent, sets up the Uniswap pool and mints test mUSDC. The two signatures configure the account so the agent's key may sign only `spend` and `swap` on that Allowance.
4. **It tells you what it can do,** and pending requests come back with a link to your dashboard to approve them.

## Using it from any agent

| Agent | How |
|---|---|
| Any agent that can read instructions | [`skills/allowance/SKILL.md`](skills/allowance/SKILL.md) covers the CLI or raw `cast` calls |
| Claude Code, Codex, any MCP client | `packages/mcp` over stdio |
| Grok (X chat), hosted agents | Hosted MCP: `https://allowance.rahatcodes.com/mcp` with a per-agent bearer token from `/api/provision` |
| Scripts | `packages/core` TypeScript client (viem) |

The owner side lives in the web dashboard (`/owner/<allowance>`) and in `scripts/owner.ts`: list, approve and reject pending requests; edit the limits (auto limit, ceiling, daily cap, spends per hour); add or remove payees and swap tokens (with a price floor); allow or remove extra contract calls for the agent's Bloxchain account; pause, revoke, withdraw, and extend the agent's expiry. The current payees and swap tokens are rebuilt from the Allowance's `PayeeSet` / `SwapPoolSet` events.

## Deployments (Ethereum Sepolia)

| Contract | Address |
|---|---|
| AllowanceFactory | [`0x3d1BD7CF27FF3d0Ee2A6B41B7b32777233869E83`](https://sepolia.etherscan.io/address/0x3d1BD7CF27FF3d0Ee2A6B41B7b32777233869E83) |
| UniswapV4Swapper | [`0xF9c868b8EB3926149000CA1aA2A1F53742c9cA70`](https://sepolia.etherscan.io/address/0xF9c868b8EB3926149000CA1aA2A1F53742c9cA70) |
| Example Allowance (agent) | [`0xCEfBD0a153F73731C0013EE82ea36cC968FAb88F`](https://sepolia.etherscan.io/address/0xCEfBD0a153F73731C0013EE82ea36cC968FAb88F) |
| Example Allowance (Grok) | [`0x4e6621b9aB1BE2fE2bE9CEE6a3426649F660EfcA`](https://sepolia.etherscan.io/address/0x4e6621b9aB1BE2fE2bE9CEE6a3426649F660EfcA) |
| Allowance with a Bloxchain agent | [`0xFad85F582d84EFfE0256cbee47eB4734E5EC4ABC`](https://sepolia.etherscan.io/address/0xFad85F582d84EFfE0256cbee47eB4734E5EC4ABC), agent = BasicAccount [`0x914236ee1AD32Ef06f2E32aa30fef6375689D1BA`](https://sepolia.etherscan.io/address/0x914236ee1AD32Ef06f2E32aa30fef6375689D1BA) |
| ENS parent name | [`agentallowance.eth`](https://sepolia.app.ens.domains/agentallowance.eth) (ENSv2), resolver (PermissionedResolver) [`0x74f21d2C18185168711259c84ac69e95E9f3413F`](https://sepolia.etherscan.io/address/0x74f21d2C18185168711259c84ac69e95E9f3413F) |
| Example agent name | [`demo.agentallowance.eth`](https://allowance.rahatcodes.com/agent/demo.agentallowance.eth) → the Allowance above (`agent-account` = its Bloxchain account) |
| MockUSDC (budget token, 6 dp) | [`0xd9153f0d2086434b9A9EE3A36c556E3fcd761d2e`](https://sepolia.etherscan.io/address/0xd9153f0d2086434b9A9EE3A36c556E3fcd761d2e) |
| MockWETH | [`0x221172aF2b42F3571C443ca3B6f6da39613e174B`](https://sepolia.etherscan.io/address/0x221172aF2b42F3571C443ca3B6f6da39613e174B) |
| MockWBTC | [`0x2CeE74Bec38B569362AC1443744bcA1F3C87ed99`](https://sepolia.etherscan.io/address/0x2CeE74Bec38B569362AC1443744bcA1F3C87ed99) |
| MockUNI | [`0x9650967bb9c166D1575254Eeb78725DAE6285353`](https://sepolia.etherscan.io/address/0x9650967bb9c166D1575254Eeb78725DAE6285353) |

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

**Pools:** three hookless v4 pools against the budget token (MockUSDC), each fee 3000, tick spacing 60, seeded with full-range liquidity by [`CreatePool.s.sol`](contracts/script/CreatePool.s.sol). A new claim allows all three, each with an owner price floor about 25% below the seeded price. The agent sees them as `swap_tokens` in its budget and can name them by symbol (`"token_out": "WBTC"`).

| Pool | Seeded price | Owner floor | Initialize | Agent swap |
|---|---|---|---|---|
| mUSDC/mWETH | 3,000 USDC | 4,000 USDC | [`0x124a…1a35`](https://sepolia.etherscan.io/tx/0x124a42b1907c740c90394c4dcc9cbb173bc7d403920af60b6afe35f608231a35) | [`0xd371…9b9c`](https://sepolia.etherscan.io/tx/0xd37125b9ec930204aa2a1ba8032950a33eccdcd9e82fa9dbda62f1c83fbb2b9c) |
| mUSDC/mWBTC | 90,000 USDC | 120,000 USDC | [`0xb963…31c1`](https://sepolia.etherscan.io/tx/0xb963f6bef18a14de316072396060e497e606c3310ba652921ed7acbd043331c1) | [`0xd9cc…315b`](https://sepolia.etherscan.io/tx/0xd9cc5ac5f5cfaceb905bd386a970f3f0c5418a2000db794c7f902681751d315b) |
| mUSDC/mUNI | 10 USDC | 13.33 USDC | [`0xb1f7…f385`](https://sepolia.etherscan.io/tx/0xb1f76ddcf92ead146a01255e83c6464d6d345946329934bdef95cffee947f385) | [`0xf826…3587`](https://sepolia.etherscan.io/tx/0xf82622c783fe3517504e3beb4f733ae9134d3faf5f254dccb59b90aa1b203587) |

**Onchain evidence:**
- Swapper deploy: [`0x6dcf…8f22`](https://sepolia.etherscan.io/tx/0x6dcfdc2608d9753461f2814e0996c3c4062dbfb3c2795b852bd3fcaacada8f22)
- Liquidity seeded: [`0x3a21…e7f3`](https://sepolia.etherscan.io/tx/0x3a211a1d0a55523428ed117c41e8862b4b0b018ce4f4bfbeffe1d41553e4e7f3)
- Agent swap through an Allowance (`SwapExecuted`): [`0xd371…9b9c`](https://sepolia.etherscan.io/tx/0xd37125b9ec930204aa2a1ba8032950a33eccdcd9e82fa9dbda62f1c83fbb2b9c)

Developer feedback: [FEEDBACK.md](FEEDBACK.md).

## Bloxchain: what the agent may sign

The agent doesn't transact from its own key. Each agent gets a [Bloxchain](https://github.com/PracticalParticle/Bloxchain-Protocol) `BasicAccount`, and that account is the Allowance's `agent`, so it's the only address the Allowance accepts spends from. The human owns the account (owner and recovery); our relay is its broadcaster and pays gas. Two layers, no overlap:

- **Bloxchain decides *which transactions the agent can make at all*.** The agent's key sits in a custom role, `ALLOWANCE_AGENT` (one wallet). The role may sign exactly two functions, and the account will call them only on this Allowance:

  | What the agent's key signs | Result |
  |---|---|
  | `spend`, `swap` on its Allowance | Relay broadcasts, account calls the Allowance |
  | anything else: `transfer` or `approve` on a token, `withdraw` on the Allowance, any other contract | **refused onchain** by the account before anything runs |

- **Allowance decides *how much, to whom*:** auto limit, ceiling, daily cap, velocity, payees and pools, as above.

So a prompt-injected agent can't move tokens, approve a drainer, or call some other contract: its key can't sign anything the account will run except a spend or swap, and those hit the Allowance's limits. The key holds no ETH and no tokens. The human keeps their own wallet as the Allowance's owner, so approving, pausing and withdrawing are ordinary transactions.

The MCP server exposes `allowance_call_contract` so an agent (or a judge) can try any call through its account and get the refusal back with its transaction hash.

**Extra calls, chosen by the owner.** From the dashboard the human can allow one more function on one contract (say `mint(address,uint256)` on a token). That's two owner signatures: a guard batch (register the function, whitelist that contract) and a role batch (grant the agent role signing, the relay execution). The agent then sees it under `allowed_calls` in its budget and makes it with `allowance_call_contract`; the same function on any other contract is still refused. Removing it whitelists the contract out and, once no contract is left, takes the grant off the role. The account holds no money, so these calls never touch the budget. Tested on a Sepolia fork in `scripts/blox-agent-e2e.ts` (step 8): refused before, executed after, refused on another contract, refused again after removal.

**Flow.** Claiming mints the account (`cloneBlox(human, relay, human, 24h)`), creates the Allowance with the account as agent (`createFor`), then the human signs two meta-transactions: a guard batch (register `spend` and `swap`, whitelist the Allowance as their only target) and a role batch (create `ALLOWANCE_AGENT`, add the agent's key, grant it signing on those two functions and on the execution handler, grant the relay execution). At runtime the server signs each spend or swap with the agent's key (EIP-712) and the relay submits it. The server first simulates the call as the account, so the agent still gets precise results (`paid`, `pending`, `blocked: DailyCapExceeded`, ...).

**Evidence (Sepolia):** agent key [`0x4Bf7A32F…`](https://sepolia.etherscan.io/address/0x4Bf7A32Ff48E86b230597624e2E61FDFfCb05722), account [`0x914236ee…`](https://sepolia.etherscan.io/address/0x914236ee1AD32Ef06f2E32aa30fef6375689D1BA), Allowance [`0xFad85F58…`](https://sepolia.etherscan.io/address/0xFad85F582d84EFfE0256cbee47eB4734E5EC4ABC).

| Action | Result | Tx |
|---|---|---|
| Mint the account; create the Allowance with it as agent | success | [`0xeb4523…`](https://sepolia.etherscan.io/tx/0xeb452389676cc67d9345e0e6441d036d500efad33101ab58cdbb51d4e34614de), [`0x00ec6a…`](https://sepolia.etherscan.io/tx/0x00ec6a9b1fd62f14598663dc83a2bee51c74120a4c7f9b8a19c9bd40b28dd63b) |
| Setup: guard batch, role batch (human-signed, relay-submitted) | completed | [`0x38206d…`](https://sepolia.etherscan.io/tx/0x38206d279ab7ca0c7cc24d59fa98dc5ece6cb11e0615d8053e851c95f1aec889), [`0xe5904e…`](https://sepolia.etherscan.io/tx/0xe5904e86bc8a8591962dd131a30cba8051ad6e52807f3e9837b1e97f3f5c2199) |
| Agent `spend` 2 mUSDC | allowed, paid | [`0x7f47bd…`](https://sepolia.etherscan.io/tx/0x7f47bd8a267dbc24d1fa0a986504e2d801682869547c0a992ea7bfd84a34c753) |
| Agent `spend` 12 mUSDC | allowed, pending owner approval | [`0xaa9f6e…`](https://sepolia.etherscan.io/tx/0xaa9f6e2820299495ee474525ccf873e404b0f7ceab9e83af33a17243f7ab0212) |
| Agent `swap` 1 mUSDC into WETH on Uniswap v4 | allowed, paid | [`0x81a577…`](https://sepolia.etherscan.io/tx/0x81a57732ed282680624244c03f53f6ef1fc2ab61250f86f9dfa33f055bd81705) |
| Agent signs mUSDC `transfer` to itself | **refused** `NoPermission` | [`0xe93d2f…`](https://sepolia.etherscan.io/tx/0xe93d2f1b5be55b3632e611b115b2e1e0181d12875281aaef943060e0807f94e4) |
| Agent signs `Allowance.withdraw` to itself | **refused** `ResourceNotFound` | [`0x526595…`](https://sepolia.etherscan.io/tx/0x526595ae1cdd2324158d3546960ed395a6aaf17b069545dad14a15725e894154) |
| Agent signs mUSDC `approve` for itself | **refused** | [`0x4406d2…`](https://sepolia.etherscan.io/tx/0x4406d27b5ec0bf33f32b90239b3745ee64b6db3103a1eaeb4558433547d17e3d) |

Reproduce with [`scripts/blox-agent-e2e.ts`](scripts/blox-agent-e2e.ts) (anvil fork or Sepolia). Code: [`packages/mcp/src/blox.ts`](packages/mcp/src/blox.ts) (setup plan, agent calls, key-to-account lookup), [`packages/core/src/index.ts`](packages/core/src/index.ts) (`via`: simulate as the account, send through it) and [`packages/mcp/src/web.ts`](packages/mcp/src/web.ts) (claim page). Uses `@bloxchain/sdk@2.0.2` and `@bloxchain/contracts@2.0.0` against the official Sepolia deployment. The relay only configures accounts that are the agent of an Allowance from our factory with the same owner.

## ENS: every agent gets a name you can find, verify and pay

An agent's address says nothing about it. Its ENS name does. `grok.agentallowance.eth` resolves to the agent's **Allowance** (its budget), so anyone can pay the agent by name. Its records say who spends from that budget, where to reach the agent and what bounds it. All of it lives on Sepolia ENS (ENSv2).

| Record | Value |
|---|---|
| `addr` (ETH) | the agent's Allowance: paying the name funds its budget |
| `payment-preference` ([ENSIP-31](https://docs.ens.domains/ensip/31), data record) | the budget token on Sepolia as an ERC-7930 address: how to pay this agent |
| `agent-account` | the agent's Bloxchain account, the only address that may spend from that Allowance |
| `agent-context` ([ENSIP-26](https://docs.ens.domains/ensip/26)) | what the agent is and what bounds it: its Allowance, its account's rule, how to pay it, its owner |
| `agent-endpoint[mcp]` (ENSIP-26) | the hosted MCP endpoint (no token in it) |
| `agent-endpoint[web]` (ENSIP-26), `url` | its public profile page |
| `allowance`, `description` | the Allowance address; a one-line summary |

**Naming.** On the claim page the human types a name. After the account setup they sign one plain message (free) naming the agent account and its Allowance. The server checks three things:
- the signature comes from the Allowance's `owner()`;
- the factory lists that account as the Allowance's agent;
- the name isn't taken.

The relay then writes every record in one `multicall` on our resolver. Existing agents can be named or renamed from the owner dashboard; renaming clears the old name.

**Checking an agent.** [`/agent/<name>`](https://allowance.rahatcodes.com/agent/demo.agentallowance.eth) does everything in the browser, with nothing hard-coded and no server in between:
1. Resolves the name through the ENS Universal Resolver: viem `getEnsAddress` / `getEnsText`, plus the ENSIP-24 data record for `payment-preference`.
2. Verifies onchain that the factory created the Allowance it resolves to, and that the Allowance's `agent()` is the `agent-account` in the records.
3. Shows the live limits, payees (with their ENS names), swap tokens and what the agent's key may sign, plus a "pay this agent" line built from `payment-preference`.

Anyone, human or agent, can check what an agent is allowed to do before trusting it, and pay it by name. The agent also gets its own name and profile link in `allowance_get_budget`, so it can introduce itself by name.

**Evidence (Sepolia):**
- `agentallowance.eth`: [register](https://sepolia.etherscan.io/tx/0xd36dffd7cc67eba993bd59628bb23ea496878f1cdf43d368db6dfaee36fe33a1).
- `demo.agentallowance.eth`: [records](https://sepolia.etherscan.io/tx/0xac578afc6fa6ec26974d9cecd1211474909c6e8220f1b7abcaa5482797e062ad).
- Paying the name: 5 mUSDC sent to `demo.agentallowance.eth` landed in its Allowance ([tx](https://sepolia.etherscan.io/tx/0x672651459b44444a19a6c6e2e69ba0cc0f06724db10e5e464bf45a3ece153234)).

**How it's built.** `scripts/ens-setup.ts` (run once by the relay):
- deploys a `PermissionedResolver` through ENS's `VerifiableFactory`;
- registers `agentallowance.eth` with the ENSv2 `ETHRegistrar` (commit, wait, register).

Agents' names are records on that resolver, served by ENSIP-10 wildcard resolution. Naming an agent is one transaction and needs no subname token. The relay owns the parent name and the resolver, so it can edit records. Spending rules don't depend on those records: the Allowance and the Bloxchain account enforce them. Code: `packages/mcp/src/ens.ts`.

## Repo layout

```
contracts/          Foundry: Allowance, AllowanceFactory, UniswapV4Swapper, mocks, scripts, tests
packages/core       TypeScript client (viem): budget, spend, quote, swap, status
packages/mcp        MCP server (stdio or hosted HTTP), onboarding pages, owner dashboard, Bloxchain relay
packages/cli        `allowance` CLI (JSON output)
skills/allowance    SKILL.md: instructions any agent can follow
scripts/            setup, claim, owner CLI, Bloxchain agent e2e, MCP smoke test
```

## Develop

```sh
git clone --recursive https://github.com/Rahat-ch/allowance && cd allowance
corepack enable && pnpm install
cd contracts && forge test                     # unit tests
forge test --fork-url https://ethereum-sepolia-rpc.publicnode.com --match-contract AllowanceSwapFork
cd .. && pnpm typecheck

# Run the hosted server (pages, MCP, Bloxchain relay, ENS) locally
ALLOWANCE_SERVER_SECRET=<any 16+ chars> PUBLIC_URL=http://localhost:8799 pnpm tsx packages/mcp/src/index.ts --http --port 8799

# End-to-end on an anvil fork of Sepolia (agent account, spends, swap, refusals, dashboard edits)
anvil --fork-url https://ethereum-sepolia-rpc.publicnode.com --port 8545
ALLOWANCE_RPC_URL=http://127.0.0.1:8545 tsx scripts/blox-agent-e2e.ts http://localhost:8799   # fund the relay and owner on the fork first
```

The relay's address comes from `ALLOWANCE_SERVER_SECRET`; it needs a little Sepolia ETH to pay agents' gas. `scripts/ens-setup.ts` registers the ENS parent name once.

## License

MIT
