// An Allowance's current payees and swap tokens, rebuilt from its PayeeSet / SwapPoolSet events (the contract keeps
// them in mappings, which can't be listed). Read incrementally from the block the factory created it in.
import { getAddress, parseAbiItem, type Address, type PublicClient } from "viem";

const payeeSet = parseAbiItem("event PayeeSet(address indexed payee, bool allowed)");
const poolSet = parseAbiItem("event SwapPoolSet(address indexed tokenOut, uint24 fee, int24 tickSpacing, uint256 minOutPerInWad)");
const SPAN = 45_000n; // public RPCs cap eth_getLogs at 50k blocks

type Pool = { token: Address; fee: number; tickSpacing: number; minOutPerInWad: string };
type State = { to: bigint; payees: Map<Address, boolean>; pools: Map<Address, Pool> };

export function createLists(pub: PublicClient, createdBlock: (allowance: Address) => Promise<bigint | undefined>) {
  const cache = new Map<Address, State>();
  const busy = new Map<Address, Promise<State>>();

  async function update(allowance: Address): Promise<State> {
    let st = cache.get(allowance);
    if (!st) {
      const from = await createdBlock(allowance);
      if (from === undefined) throw new Error("not an Allowance from our factory");
      st = { to: from - 1n, payees: new Map(), pools: new Map() };
      cache.set(allowance, st);
    }
    const latest = await pub.getBlockNumber();
    while (st.to < latest) {
      const to = st.to + SPAN < latest ? st.to + SPAN : latest;
      const [p, q] = await Promise.all([
        pub.getLogs({ address: allowance, event: payeeSet, fromBlock: st.to + 1n, toBlock: to }),
        pub.getLogs({ address: allowance, event: poolSet, fromBlock: st.to + 1n, toBlock: to }),
      ]);
      for (const l of p) st.payees.set(getAddress(l.args.payee!), l.args.allowed!);
      for (const l of q) {
        const token = getAddress(l.args.tokenOut!);
        if (l.args.tickSpacing! > 0) st.pools.set(token, { token, fee: l.args.fee!, tickSpacing: l.args.tickSpacing!, minOutPerInWad: l.args.minOutPerInWad!.toString() });
        else st.pools.delete(token);
      }
      st.to = to;
    }
    return st;
  }

  return {
    async get(allowance: Address) {
      const a = getAddress(allowance);
      const run = busy.get(a) ?? update(a).finally(() => busy.delete(a));
      busy.set(a, run);
      const st = await run;
      return { payees: [...st.payees].filter(([, ok]) => ok).map(([a]) => a), swap_tokens: [...st.pools.values()] };
    },
  };
}

export type Lists = ReturnType<typeof createLists>;
