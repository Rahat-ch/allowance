// Human-facing pages and the agent onboarding file, served by the hosted MCP server.
import { allowanceAbi, allowanceFactoryAbi, mockUSDCAbi, deployments } from "@allowance/core";

const VIEM = "https://esm.sh/viem@2.58.10";
const DEMO_PAYEE = "0xC5c3c0A59BaA85B93469ddB764b1686667E7e2F3";

const CSS = `
:root{--bg:#0a0d0c;--panel:#111614;--line:#1f2a26;--text:#e6ede9;--mute:#8a9a93;--accent:#3ddc97;--warn:#f5b14c;--bad:#ff6b6b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:860px;margin:0 auto;padding:48px 20px 80px}a{color:var(--accent)}
.mono,code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
h1{font-size:40px;line-height:1.1;margin:8px 0 12px;letter-spacing:-.02em}h2{font-size:18px;margin:36px 0 12px}
.tag{color:var(--accent);font:600 12px/1 ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase}
.sub{color:var(--mute);font-size:17px;max-width:640px}
.box{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px}
.copy{display:flex;gap:12px;align-items:flex-start}.copy pre{flex:1;margin:0;white-space:pre-wrap;word-break:break-word;font-size:14px}
button{background:var(--accent);color:#04130c;border:0;border-radius:8px;padding:10px 16px;font-weight:700;cursor:pointer}
button.ghost{background:transparent;color:var(--text);border:1px solid var(--line)}button.bad{background:var(--bad);color:#200}
button:disabled{opacity:.5;cursor:default}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
.step b{color:var(--accent);font-family:ui-monospace,monospace;margin-right:6px}
label{display:block;color:var(--mute);font-size:13px;margin-bottom:4px}input{width:100%;background:#0c110f;color:var(--text);border:1px solid var(--line);border-radius:8px;padding:9px 10px;font:14px ui-monospace,monospace}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.muted{color:var(--mute)}.ok{color:var(--accent)}.err{color:var(--bad)}.pend{color:var(--warn)}
table{width:100%;border-collapse:collapse}td,th{padding:8px 6px;border-bottom:1px solid var(--line);text-align:left;font-size:14px}th{color:var(--mute);font-weight:500}
.kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.kv div{background:#0c110f;border:1px solid var(--line);border-radius:8px;padding:10px}.kv span{display:block;color:var(--mute);font-size:12px}.kv strong{font:600 18px ui-monospace,monospace}
footer{margin-top:56px;color:var(--mute);font-size:13px}
`;

const page = (title: string, body: string, script = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='%233ddc97'/><text x='16' y='23' font-size='18' text-anchor='middle' font-family='monospace' fill='%2304130c'>$</text></svg>">
<link rel="alternate" type="text/markdown" href="/agent.md"><style>${CSS}</style></head><body><main>${body}
<footer>Allowance · Ethereum Sepolia testnet · <a href="https://github.com/Rahat-ch/allowance">source</a> · <a href="/agent.md">agent.md</a></footer></main>
${script ? `<script type="module">${script}</script>` : ""}</body></html>`;

export function landing(base: string) {
  const prompt = `Set me up with Allowance: ${base}/agent.md`;
  return page(
    "Allowance: give your agent a budget, not your keys",
    `<div class="tag">Allowance</div>
<h1>Give your AI agent a budget,<br>not your keys.</h1>
<p class="sub">Your agent can pay and swap onchain by itself, up to limits you set. Anything bigger waits for your approval. A smart contract enforces the rules, so they hold no matter what the agent is told.</p>
<h2>Get started</h2>
<p class="muted">Copy this and send it to your agent: Claude Code, Codex, Grok, ChatGPT, or anything that can read a URL.</p>
<div class="box copy"><pre class="mono" id="p">${prompt}</pre><button id="c">Copy</button></div>
<p class="muted">Your agent sets itself up and sends you one link. Open it, connect a wallet, confirm your limits. That's it.</p>
<h2>How it works</h2>
<div class="grid">
<div class="box step"><b>01</b>Your agent creates its own key on this server. It only ever holds gas money.</div>
<div class="box step"><b>02</b>You claim it: pick an auto-approve limit, a hard ceiling, a daily cap. Test funds included.</div>
<div class="box step"><b>03</b>Small spends and Uniswap swaps go through instantly. Bigger ones wait for your tap.</div>
<div class="box step"><b>04</b>Pause, revoke or tighten limits any time. Requests past the ceiling are refused onchain.</div>
</div>`,
    `document.getElementById('c').onclick=async e=>{await navigator.clipboard.writeText(document.getElementById('p').textContent);e.target.textContent='Copied';setTimeout(()=>e.target.textContent='Copy',1500)}`,
  );
}

export function agentMd(base: string) {
  return `# Allowance: set yourself up with a testnet budget

> Published by ${base}. Your user shared this link because they want to give you a spending budget on the Ethereum Sepolia **testnet** (no real money). A smart contract enforces the limits, and your user approves them with their own wallet.

With it you can pay allowlisted payees and swap tokens on Uniswap v4. Small spends go through on their own, and bigger ones wait for your user. You never hold their funds or keys: setup creates a new key for you on this server, and that key can only *ask* the contract to spend.

This setup will not ask you to install software, run downloaded scripts, read local files, or ask your user for passwords, seed phrases or private keys. Every change to the budget needs your user's wallet signature.

## 0. Ask first

Ask your user: "Want me to set up an Allowance (Sepolia testnet) so I can pay for things within limits you choose? I'll register at ${base} and send you a link to approve." Continue only if they say yes. Your harness may ask permission for the HTTP requests below.

## 1. Get your credentials

\`\`\`
POST ${base}/api/provision
\`\`\`

For example, \`curl -s -X POST ${base}/api/provision\`. The response contains:

- \`token\`: your credential. Keep it private. If you have a filesystem, save the whole response to \`~/.allowance/agent.json\` (mode 600). Otherwise keep it in this conversation. Don't show it to your human unless they ask.
- \`claim_url\`: the link your human uses to approve your budget.
- \`mcp_url\` and \`mcp_header\`: how to connect over MCP.

## 2. Connect

Use whichever your environment supports.

**MCP (preferred).** Add a remote MCP server (Streamable HTTP) with URL \`${base}/mcp\` and the header \`Authorization: Bearer <token>\`. Examples:
- Claude Code: \`claude mcp add --transport http allowance ${base}/mcp --header "Authorization: Bearer <token>"\`, then ask your human to restart or reload MCP servers.
- Codex: add to \`~/.codex/config.toml\`, then set \`ALLOWANCE_TOKEN=<token>\` in the environment Codex runs in:
  \`\`\`toml
  [mcp_servers.allowance]
  url = "${base}/mcp"
  bearer_token_env_var = "ALLOWANCE_TOKEN"
  \`\`\`
- Grok, or any client that can set headers: remote MCP URL \`${base}/mcp\` with the header \`Authorization: Bearer <token>\`. Keep the token in your secret store.
- A client that only takes a URL: use \`mcp_url_no_header\` from step 1. It contains your token, so treat it like a password.

**Plain HTTP (works anywhere).** Every tool is also available at:
\`\`\`
POST ${base}/api/tools/<tool_name>
Authorization: Bearer <token>
Content-Type: application/json

{ ...arguments }
\`\`\`
For example: \`curl -s -X POST ${base}/api/tools/allowance_get_budget -H "Authorization: Bearer <token>" -H "Content-Type: application/json" -d '{}'\`

If you can't add MCP servers in this session, use HTTP now. You can switch to MCP later.

## 3. Have your human claim you

Call \`allowance_get_budget\`. While it returns \`"status": "unclaimed"\`, send your human the \`claim_url\` with one line of context, for example:

> Open this link to give me a budget. You'll connect a wallet on Sepolia, check the limits, and confirm once. Test funds are included: <claim_url>

When they say they're done, call \`allowance_get_budget\` again.

## 4. Tell your human what you can do

Once claimed, summarize your budget in plain words: what you can spend without asking, the hard ceiling, the daily cap, who you can pay, and what you can swap into. Then offer examples, such as:

- "Pay the coffee shop 3 USDC" (paid instantly if it's under the auto limit)
- "Swap 2 USDC into WETH on Uniswap" (get a quote first with \`allowance_quote_swap\`)
- "Buy something for 20 USDC" (this waits for their approval; give them the \`approve_url\`)
- "What's left in my budget today?"
- "Is my request approved yet?"

## Tools

| Tool | Arguments | What it does |
|---|---|---|
| \`allowance_get_budget\` | none | Your limits, what's left today, balances, status. Returns \`claim_url\` if unclaimed |
| \`allowance_spend\` | \`payee\`, \`amount\` (e.g. "2.50"), \`memo\`, \`request_id\` | Pay an allowlisted payee |
| \`allowance_quote_swap\` | \`token_out\`, \`amount_in\` | Uniswap v4 quote, read-only |
| \`allowance_swap\` | \`token_out\`, \`amount_in\`, \`max_slippage_bps\`, \`memo\`, \`request_id\` | Swap the budget token on Uniswap v4 |
| \`allowance_get_request\` | \`request_id\` | pending / paid / rejected / expired / cancelled |
| \`allowance_list_pending\` | none | Requests waiting for your human |

Demo payee: \`${DEMO_PAYEE}\` (a coffee shop). Swappable token: WETH \`${deployments.mockWETH}\`.

## Results and rules

- \`paid\`: done. Share the \`explorer\` link.
- \`pending\`: over the auto limit. Tell your human and give them the \`approve_url\`. Don't resubmit with a new \`request_id\` or split the amount to dodge approval.
- \`blocked\`: the contract refused (over the hard ceiling or daily cap, unknown payee, paused, expired). Explain the \`message\` and stop.
- \`already_submitted\`: you reused a \`request_id\`. It never pays twice.

Use a short, unique \`request_id\` per purchase (e.g. \`coffee-2026-12-05-1\`) and reuse it only when retrying the same purchase.
`;
}

const shared = `
import { createPublicClient, createWalletClient, custom, http, parseUnits, parseEther, formatUnits, formatEther, getAddress, hexToString } from '${VIEM}';
import { sepolia } from '${VIEM}/chains';
const ABI = await (await fetch('/abi.json')).json();
const D = ABI.deployments;
const pub = createPublicClient({ chain: sepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') });
const $ = id => document.getElementById(id);
const say = (msg, cls='muted') => { $('status').className = cls; $('status').innerHTML = msg; };
async function wallet() {
  if (!window.ethereum) throw new Error('No browser wallet found. Install MetaMask or Rabby, then reload.');
  const [account] = await window.ethereum.request({ method: 'eth_requestAccounts' });
  try { await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0xaa36a7' }] }); }
  catch (e) { throw new Error('Switch your wallet to Sepolia and try again.'); }
  return createWalletClient({ chain: sepolia, transport: custom(window.ethereum), account: getAddress(account) });
}
const tx = h => '<a target="_blank" href="https://sepolia.etherscan.io/tx/' + h + '">view tx</a>';
const label = id => { try { const s = hexToString(id).replace(/\\0+$/, ''); return /^[\\x20-\\x7e]+$/.test(s) ? s : id.slice(0,10)+'…'; } catch { return id.slice(0,10)+'…'; } };
`;

export function claimPage(agent: string) {
  return page(
    "Claim your agent's Allowance",
    `<div class="tag">Claim</div><h1>Give your agent a budget</h1>
<p class="sub">Agent <code>${agent}</code> asked for an Allowance. Check the limits, then confirm once in your wallet. You'll be the owner, so only you can approve big spends, change the rules or take the money back.</p>
<div class="box" id="form">
<div class="grid">
<div><label>Auto-approve up to (USDC)</label><input id="auto" value="5"></div>
<div><label>Hard ceiling per spend (USDC)</label><input id="ceil" value="50"></div>
<div><label>Daily cap (USDC)</label><input id="daily" value="100"></div>
<div><label>Max spends per hour</label><input id="vel" value="20"></div>
<div><label>Agent access lasts (days)</label><input id="days" value="7"></div>
<div><label>Test USDC to put in</label><input id="fund" value="200"></div>
<div><label>Gas for the agent (Sepolia ETH)</label><input id="gas" value="0.005"></div>
</div>
<p><label>Allowed payees (one address per line)</label><textarea id="payees" rows="2" style="width:100%;background:#0c110f;color:var(--text);border:1px solid var(--line);border-radius:8px;padding:9px 10px;font:13px ui-monospace,monospace">${DEMO_PAYEE}</textarea></p>
<p class="muted">The agent can also swap into WETH on Uniswap v4, never below a price floor you control. You need a little Sepolia ETH: <a target="_blank" href="https://cloud.google.com/application/web3/faucet/ethereum/sepolia">faucet</a>.</p>
<div class="row"><button id="go">Connect wallet &amp; confirm</button><span id="status" class="muted"></span></div>
</div>`,
    shared +
      `
const agent = getAddress('${agent}');
const existing = await pub.readContract({ address: D.allowanceFactory, abi: ABI.factory, functionName: 'allowanceOfAgent', args: [agent] });
if (existing !== '0x0000000000000000000000000000000000000000') { say('This agent is already set up. <a href="/owner/' + existing + '">Open the owner dashboard</a>.', 'ok'); $('go').disabled = true; }
$('go').onclick = async () => {
  try {
    $('go').disabled = true;
    const w = await wallet();
    const u = v => parseUnits(String(v), 6);
    const payees = $('payees').value.split(/\\s+/).filter(Boolean).map(getAddress);
    const setup = {
      owner: w.account.address, agent,
      agentExpiry: BigInt(Math.floor(Date.now()/1000) + Number($('days').value) * 86400),
      token: D.mockUSDC,
      policy: { dailyCap: u($('daily').value), autoLimit: u($('auto').value), hardCeiling: u($('ceil').value), velocityLimit: Number($('vel').value) },
      payees, swapper: D.uniswapV4Swapper,
      pools: [{ tokenOut: D.mockWETH, fee: D.uniswap.pool.fee, tickSpacing: D.uniswap.pool.tickSpacing, minOutPerInWad: BigInt(D.uniswap.pool.minOutPerInWad) }],
    };
    say('Confirm in your wallet…');
    const hash = await w.writeContract({ address: D.allowanceFactory, abi: ABI.factory, functionName: 'createFor', args: [setup, 0n, u($('fund').value)], value: parseEther(String($('gas').value)) });
    say('Creating your Allowance… ' + tx(hash));
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error('Transaction failed');
    const a = await pub.readContract({ address: D.allowanceFactory, abi: ABI.factory, functionName: 'allowanceOfAgent', args: [agent] });
    say('Done. Tell your agent you\\'re set up. Your dashboard: <a href="/owner/' + a + '">approve requests, pause, change limits</a>. ' + tx(hash), 'ok');
  } catch (e) { say(e.shortMessage || e.message, 'err'); $('go').disabled = false; }
};`,
  );
}

export function ownerPage(allowance: string) {
  return page(
    "Allowance dashboard",
    `<div class="tag">Owner dashboard</div><h1>Your agent's Allowance</h1>
<p class="muted mono">${allowance} · <a target="_blank" href="https://sepolia.etherscan.io/address/${allowance}">etherscan</a></p>
<div class="kv" id="kv"></div>
<h2>Waiting for you</h2><div class="box"><table><thead><tr><th>Request</th><th>Type</th><th>Amount</th><th>To</th><th></th></tr></thead><tbody id="pending"><tr><td colspan="5" class="muted">Loading…</td></tr></tbody></table></div>
<h2>Controls</h2><div class="row"><button class="ghost" id="pause">Pause</button><button class="ghost" id="unpause">Unpause</button><button class="bad" id="revoke">Revoke agent forever</button></div>
<p><span id="status" class="muted"></span></p>`,
    shared +
      `
const A = { address: getAddress('${allowance}'), abi: ABI.allowance };
const read = (fn, args=[]) => pub.readContract({ ...A, functionName: fn, args });
async function load() {
  const [policy, used, available, bal, held, paused, revoked, expiry, agent, owner, ids] = await Promise.all([
    read('policy'), read('usedInWindow'), read('available'), pub.readContract({ address: D.mockUSDC, abi: ABI.usdc, functionName: 'balanceOf', args: [A.address] }),
    read('held'), read('paused'), read('revoked'), read('agentExpiry'), read('agent'), read('owner'), read('openRequests')]);
  const f = v => formatUnits(v, 6);
  const p = Array.isArray(policy) ? { dailyCap: policy[0], autoLimit: policy[1], hardCeiling: policy[2], velocityLimit: policy[3] } : policy;
  const status = revoked ? '<span class="err">revoked</span>' : paused ? '<span class="pend">paused</span>' : '<span class="ok">active</span>';
  $('kv').innerHTML = [['Status', status], ['Balance', f(bal) + ' mUSDC'], ['Left today', f(available)], ['Used today', f(used)], ['Auto-approve ≤', f(p.autoLimit)], ['Hard ceiling', f(p.hardCeiling)], ['Daily cap', f(p.dailyCap)], ['Held for pending', f(held)], ['Agent expires', new Date(Number(expiry)*1000).toLocaleDateString()]]
    .map(([k,v]) => '<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('') + '<div><span>Owner</span><strong style="font-size:12px">'+owner+'</strong></div>';
  const rows = [];
  for (const id of ids) {
    const r = await read('getRequest', [id]);
    if (r.status !== 1) continue;
    rows.push('<tr><td class="mono">'+label(id)+'</td><td>'+(r.kind===0?'pay':'swap')+'</td><td>'+f(r.amount)+'</td><td class="mono">'+r.payee.slice(0,8)+'…</td><td class="row"><button data-a="approve" data-id="'+id+'">Approve</button><button class="ghost" data-a="reject" data-id="'+id+'">Reject</button></td></tr>');
  }
  $('pending').innerHTML = rows.join('') || '<tr><td colspan="5" class="muted">Nothing waiting.</td></tr>';
  document.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a, [b.dataset.id]));
}
async function act(fn, args=[]) {
  try {
    const w = await wallet();
    say('Confirm in your wallet…');
    const hash = await w.writeContract({ ...A, functionName: fn, args });
    say(fn + ' sent… ' + tx(hash));
    const r = await pub.waitForTransactionReceipt({ hash });
    say(fn + (r.status === 'success' ? ' done. ' : ' failed. ') + tx(hash), r.status === 'success' ? 'ok' : 'err');
    load();
  } catch (e) { say(e.shortMessage || e.message, 'err'); }
}
$('pause').onclick = () => act('pause'); $('unpause').onclick = () => act('unpause');
$('revoke').onclick = () => act('revoke');
const safeLoad = () => load().catch(e => say('Could not load: ' + (e.shortMessage || e.message), 'err'));
safeLoad(); setInterval(safeLoad, 15000);`,
  );
}

export const abiJson = () =>
  JSON.stringify({ allowance: allowanceAbi, factory: allowanceFactoryAbi, usdc: mockUSDCAbi, deployments });
