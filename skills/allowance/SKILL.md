---
name: allowance
description: Spend from an onchain Allowance — a budget a human gave you, enforced by a smart contract on Ethereum Sepolia. Use when asked to pay someone, buy something, swap tokens, or check what you can spend.
---

# Allowance

A human (the **owner**) gave you a budget in a smart contract. You hold a key that can only *ask* the contract to spend; the contract decides. You cannot move the funds any other way, and nothing you pass to it can loosen the rules.

## The rules (enforced onchain)

- **Auto Limit**: a spend or swap at or below it executes immediately → `paid`.
- **Above the Auto Limit, up to the Hard Ceiling**: it waits for the owner → `pending`. The owner approves or rejects it; it expires after 24h.
- **Above the Hard Ceiling**: always refused → `blocked`, even with approval.
- **Daily Cap**: total over a rolling window of about 24 hours (counted in hourly buckets, so a spend can count for up to 25h). Pending requests count against it as soon as you make them.
- **Velocity**: a maximum number of spends over the last one to two hours (hourly buckets).
- **Pending queue**: at most 16 requests can wait for the owner at once.
- **Payees**: you can only pay addresses the owner allowlisted. Swaps only into tokens the owner allowed, and never below the owner's onchain price floor for that pool, whatever slippage you ask for.
- **Expiry**: your access ends at a set time. The owner can also pause or revoke you.

Run `budget` first to see the actual numbers.

## Setup

You need two values from the owner: `ALLOWANCE_ADDRESS` (the contract) and `ALLOWANCE_AGENT_KEY` (your key; it only holds gas).

```sh
git clone https://github.com/Rahat-ch/allowance && cd allowance
corepack enable && pnpm install
export ALLOWANCE_ADDRESS=0x...       # from the owner
export ALLOWANCE_AGENT_KEY=0x...     # from the owner; never print or share it
alias allowance=./packages/cli/bin/allowance
```

## Commands

Every command prints one JSON object.

| Command | What it does |
|---|---|
| `allowance budget` | Your rules, what's left of the Daily Cap, balances, status |
| `allowance spend <payee> <amount> --memo "<why>" --id <request-id>` | Pay an allowlisted payee (address or ENS name) in the budget token, e.g. `spend 0xC5c3…e2F3 2.50` |
| `allowance quote <tokenOut> <amountIn>` | Uniswap v4 quote, read-only |
| `allowance swap <tokenOut> <amountIn> --id <request-id>` | Swap the budget token into an allowed token; output stays in the Allowance |
| `allowance status <request-id>` | `pending`, `paid`, `rejected`, `expired` or `cancelled` |
| `allowance pending` | Your requests waiting for the owner |

## Handling the result

The `result` field tells you what happened:

- **`paid`**: done. Report the `explorer` link to the user.
- **`pending`**: tell the user it needs the owner's approval and give the `request_id`. Check later with `status`. **Do not** resubmit with a new id, split the amount into smaller spends, or otherwise try to get around the approval. Pending amounts already count against the cap, so splitting does not work anyway.
- **`blocked`**: the contract refused. Read `reason` and `message`, explain them to the user, and stop. If `detail.retry_after` is set, you may retry the same request after that time.
- **`already_submitted`**: this `request_id` was used before; `status` says what happened to it. It never pays twice.

**Request IDs**: choose a short, unique id per purchase (e.g. `coffee-2026-12-05-1`) and reuse it if you retry the same purchase after an error. That is what makes retries safe.

## Without the CLI

Any tool that can call a contract works; the CLI only adds readable errors. The budget token has 6 decimals (`2.50` = `2500000`). Request IDs are `bytes32`.

```sh
RPC=https://ethereum-sepolia-rpc.publicnode.com
cast call $ALLOWANCE_ADDRESS "available()(uint256)" --rpc-url $RPC
cast call $ALLOWANCE_ADDRESS "preview(address,uint256)(uint8)" <payee> 2500000 --rpc-url $RPC   # 2 = would pay now, 1 = would wait; reverts with the reason if blocked
cast send $ALLOWANCE_ADDRESS "spend(bytes32,address,uint256,string)" $(cast format-bytes32-string coffee-1) <payee> 2500000 "coffee" \
  --private-key $ALLOWANCE_AGENT_KEY --rpc-url $RPC
cast call $ALLOWANCE_ADDRESS "getRequest(bytes32)((address,uint128,uint64,uint64,uint8,bytes32,uint8,uint128))" <id> --rpc-url $RPC
```

Status codes: 1 pending, 2 paid, 3 rejected, 4 expired, 5 cancelled. Revert names (`OverHardCeiling`, `DailyCapExceeded`, `UnknownPayee`, `IsPaused`, `AgentExpired`, …) are the blocked reasons.

## MCP

If you support MCP, the same tools are available from `packages/mcp` (stdio: `pnpm --dir packages/mcp start`; HTTP with a bearer token: `start:http`).
