// Human-facing pages and the agent onboarding file, served by the hosted MCP server.
import { BRAND_CSS, LOGO_SVG, WORDMARK_SVG, FAVICON_HREF, WORKS_WITH_HTML } from "./brand.ts";
import { allowanceAbi, allowanceFactoryAbi, mockUSDCAbi, deployments } from "@allowance/core";

const VIEM = "https://esm.sh/viem@2.58.10";
const DEMO_PAYEE = "0xC5c3c0A59BaA85B93469ddB764b1686667E7e2F3";


const page = (title: string, body: string, script = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<link rel="icon" type="image/svg+xml" href="${FAVICON_HREF}">
<link rel="alternate" type="text/markdown" href="/agent.md"><style>${BRAND_CSS}</style></head><body><main>${body}
<footer>Allowance · Ethereum Sepolia testnet · <a href="https://github.com/Rahat-ch/allowance">source</a> · <a href="/agent.md">agent.md</a></footer></main>
${script ? `<script type="module">${script}</script>` : ""}</body></html>`;

export function landing(base: string) {
  const prompt = `Set me up with Allowance: ${base}/agent.md`;
  return page(
    "Allowance: give your agent a budget, not your keys",
    `<div class="hero-mark">${LOGO_SVG.replace('width="120" height="120"','width="180" height="180"')}</div>
<div class="tag">Allowance</div>
<h1>Give your AI agent a budget,<br>not your keys.</h1>
<p class="sub">Your agent can pay and swap onchain by itself, up to limits you set. Anything bigger waits for your approval. A smart contract enforces the rules, so they hold no matter what the agent is told.</p>
${WORKS_WITH_HTML}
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
const api = async (path, body) => { const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; };
/** Owner signs a Bloxchain meta-transaction in the wallet (EIP-712); the server, the account's relay, broadcasts it. */
async function signAndSubmit(prep) {
  const w = await wallet();
  if (w.account.address.toLowerCase() !== prep.signer.toLowerCase()) throw new Error('Connect the owner wallet ' + prep.signer);
  const signature = await window.ethereum.request({ method: 'eth_signTypedData_v4', params: [w.account.address, JSON.stringify(prep.typedData)] });
  return api('/api/blox/submit', { id: prep.id, signature });
}
/** Mint a Bloxchain BasicAccount owned (and recoverable) by the wallet, with our relay as broadcaster. */
async function mintBlox(w, step) {
  const info = await api('/api/blox/info');
  step('Create your Bloxchain account: confirm in your wallet…');
  const mintAbi = [{ type:'function', name:'cloneBlox', stateMutability:'nonpayable', inputs:[{type:'address'},{type:'address'},{type:'address'},{type:'uint256'}], outputs:[{type:'address'}] }];
  const h = await w.writeContract({ address: info.factory, abi: mintAbi, functionName: 'cloneBlox', args: [w.account.address, info.broadcaster, w.account.address, BigInt(info.timelockSec)], gas: BigInt(info.mintGas) });
  const r = await pub.waitForTransactionReceipt({ hash: h });
  const ev = r.logs.find(l => l.address.toLowerCase() === info.factory.toLowerCase() && l.topics.length === 4);
  if (r.status !== 'success' || !ev) throw new Error('Account creation failed ' + tx(h));
  const account = getAddress('0x' + ev.topics[2].slice(26));
  for (let i = 0; i < 20 && !(await api('/api/blox/account/' + account)).isAccount; i++) await new Promise(r => setTimeout(r, 2000));
  return account;
}
/** Configure the account for this Allowance: one free signature per batch, resuming wherever it stopped. */
async function configureBlox(account, allowance, step) {
  for (let i = 0; i < 20; i++) {
    const p = await api('/api/blox/prepare', { kind: 'setup', account, allowance });
    if (p.done) return;
    step((p.step === 'guard' ? 'Tell the account which Allowance functions it may call' : 'Give you (and our relay) permission to use them') + ' · ' + p.steps_left + ' signature' + (p.steps_left > 1 ? 's' : '') + ' left. Sign in your wallet (free)…');
    const s = await signAndSubmit(p);
    if (s.status !== 'completed') throw new Error('Setup step failed ' + tx(s.tx) + '. Reload the dashboard and press Finish setup.');
  }
}
/** Send a direct transaction from the owner wallet to the account (time-locked request / approve / cancel). */
async function sendAccountTx(t) {
  const w = await wallet();
  const hash = await w.sendTransaction({ to: t.to, data: t.data, gas: BigInt(t.gas) });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error('Refused onchain ' + tx(hash));
  return hash;
}
const label = id => { try { const s = hexToString(id).replace(/\\0+$/, ''); return /^[\\x20-\\x7e]+$/.test(s) ? s : id.slice(0,10)+'…'; } catch { return id.slice(0,10)+'…'; } };
`;

export function claimPage(agent: string) {
  return page(
    "Claim your agent's Allowance",
    `<div style="margin-bottom:18px"><a href="/" style="text-decoration:none;color:inherit">${WORDMARK_SVG}</a></div><div class="tag">Claim</div><h1>Give your agent a budget</h1>
<p class="sub">Agent <code>${agent}</code> asked for an Allowance. Check the limits, then confirm in your wallet. You stay in control: only you can approve big spends or pause the agent, and the agent's key never holds the money.</p>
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
<div class="box" style="margin:14px 0"><b>Protected by Bloxchain</b><br><span class="muted">Your Allowance is owned by a Bloxchain smart account that only you control. Approving, rejecting, pausing and revoking are free signatures. Anything that moves money or loosens the rules (withdrawals, new payees, new limits) waits 24 hours, and you can cancel it in that window, so even a signature or transaction tricked out of you can't drain the budget. Setup: two transactions, then a few free signatures.</span></div>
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
    const governed = true;
    const step = m => say(m);
    const owner = governed ? await mintBlox(w, step) : w.account.address;
    const setup = {
      owner, agent,
      agentExpiry: BigInt(Math.floor(Date.now()/1000) + Number($('days').value) * 86400),
      token: D.mockUSDC,
      policy: { dailyCap: u($('daily').value), autoLimit: u($('auto').value), hardCeiling: u($('ceil').value), velocityLimit: Number($('vel').value) },
      payees, swapper: D.uniswapV4Swapper,
      pools: [{ tokenOut: D.mockWETH, fee: D.uniswap.pool.fee, tickSpacing: D.uniswap.pool.tickSpacing, minOutPerInWad: BigInt(D.uniswap.pool.minOutPerInWad) }],
    };
    step('Create the Allowance' + (governed ? ', owned by your Bloxchain account' : '') + ': confirm in your wallet…');
    const hash = await w.writeContract({ address: D.allowanceFactory, abi: ABI.factory, functionName: 'createFor', args: [setup, 0n, u($('fund').value)], value: parseEther(String($('gas').value)) });
    say('Creating your Allowance… ' + tx(hash));
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error('Transaction failed');
    const a = await pub.readContract({ address: D.allowanceFactory, abi: ABI.factory, functionName: 'allowanceOfAgent', args: [agent] });
    if (governed) await configureBlox(owner, a, step);
    say('Done' + (governed ? ', governed by Bloxchain account ' + owner.slice(0,10) + '…' : '') + '. Tell your agent you\\'re set up. Your dashboard: <a href="/owner/' + a + '">approve requests, pause, change limits</a>. ' + tx(hash), 'ok');
  } catch (e) { say(e.shortMessage || e.message, 'err'); $('go').disabled = false; }
};`,
  );
}

export function ownerPage(allowance: string) {
  return page(
    "Allowance dashboard",
    `<div style="margin-bottom:18px"><a href="/" style="text-decoration:none;color:inherit">${WORDMARK_SVG}</a></div><div class="tag">Owner dashboard</div><h1>Your agent's Allowance</h1>
<p class="muted mono">${allowance} · <a target="_blank" href="https://sepolia.etherscan.io/address/${allowance}">etherscan</a></p>
<div class="kv" id="kv"></div>
<div class="box" id="gov" style="margin-top:16px"></div>
<h2>Waiting for you</h2><div class="box"><table><thead><tr><th>Request</th><th>Type</th><th>Amount</th><th>To</th><th></th></tr></thead><tbody id="pending"><tr><td colspan="5" class="muted">Loading…</td></tr></tbody></table></div>
<div id="tl" style="display:none"><h2>Withdraw or change rules <span class="muted" style="font-size:14px;font-weight:600">· 24h time lock</span></h2>
<div class="box"><div class="grid"><div><label>Withdraw mUSDC</label><input id="wamt" placeholder="amount"></div><div><label>to</label><input id="wto" placeholder="your wallet"></div><div><label>&nbsp;</label><button id="wgo" class="ghost">Request withdrawal</button></div></div>
<div class="grid" style="margin-top:10px"><div><label>Allow a new payee</label><input id="padd" placeholder="0x…"></div><div><label>&nbsp;</label><button id="pgo" class="ghost">Request</button></div></div>
<p class="muted" style="margin-top:10px">Requests are a wallet transaction to your Bloxchain account. They can be approved only after 24 hours, and cancelled any time before.</p>
<table><thead><tr><th>Request</th><th>Unlocks</th><th></th></tr></thead><tbody id="tlrows"><tr><td colspan="3" class="muted">Nothing time-locked.</td></tr></tbody></table></div></div>
<h2>Controls</h2><div class="row"><button class="ghost" id="pause">Pause</button><button class="ghost" id="unpause">Unpause</button><button class="bad" id="revoke">Revoke agent forever</button><button class="ghost" id="rogue" style="display:none">Try an instant withdraw (refused)</button></div>
<p><span id="status" class="muted"></span></p>`,
    shared +
      `
const A = { address: getAddress('${allowance}'), abi: ABI.allowance };
const read = (fn, args=[]) => pub.readContract({ ...A, functionName: fn, args });
let owner, governed = false, ready = true;

async function load() {
  const [policy, used, available, bal, held, paused, revoked, expiry, ow, ids] = await Promise.all([
    read('policy'), read('usedInWindow'), read('available'), pub.readContract({ address: D.mockUSDC, abi: ABI.usdc, functionName: 'balanceOf', args: [A.address] }),
    read('held'), read('paused'), read('revoked'), read('agentExpiry'), read('owner'), read('openRequests')]);
  owner = ow;
  governed = (await api('/api/blox/account/' + owner)).isAccount;
  ready = !governed || (await api('/api/blox/ready/' + owner + '/' + A.address).catch(() => ({ role: true }))).role;
  const f = v => formatUnits(v, 6);
  const p = Array.isArray(policy) ? { dailyCap: policy[0], autoLimit: policy[1], hardCeiling: policy[2], velocityLimit: policy[3] } : policy;
  const status = revoked ? '<b class="err">revoked</b>' : paused ? '<b class="pend">paused</b>' : '<b class="ok">active</b>';
  $('kv').innerHTML = [['Status', status], ['Balance', f(bal) + ' mUSDC'], ['Left today', f(available)], ['Used today', f(used)], ['Auto-approve ≤', f(p.autoLimit)], ['Hard ceiling', f(p.hardCeiling)], ['Daily cap', f(p.dailyCap)], ['Held for pending', f(held)], ['Agent expires', new Date(Number(expiry)*1000).toLocaleDateString()]]
    .map(([k,v]) => '<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('');
  $('gov').innerHTML = governed && !ready
    ? '<b class="pend">Bloxchain setup unfinished</b> <span class="muted">· account '+owner.slice(0,10)+'… owns this Allowance but isn\'t configured yet, so approvals can\'t go through.</span><div class="row" style="margin-top:10px"><button id="finish">Finish setup (free signatures)</button></div>'
    : governed
    ? '<b class="ok">Protected by Bloxchain</b> <span class="muted">· account <a target="_blank" href="https://sepolia.etherscan.io/address/'+owner+'">'+owner.slice(0,10)+'…</a>. Approve, reject, pause and revoke are free signatures. Withdrawals and rule changes wait 24 hours and can be cancelled. Nothing else can be called.</span>'
    : '<b>Owner</b> <span class="mono muted">'+owner+'</span><br><span class="muted">Upgrade to a Bloxchain governed account: approvals become gasless signatures, and the account refuses any call it wasn\\'t configured for (no withdrawals, no other contracts).</span><div class="row" style="margin-top:10px"><button id="upgrade">Govern with Bloxchain</button></div>';
  $('rogue').style.display = governed ? '' : 'none';
  $('tl').style.display = governed && ready ? '' : 'none';
  if (governed && ready) loadTimelocks();
  if ($('upgrade')) $('upgrade').onclick = upgrade;
  if ($('finish')) $('finish').onclick = () => configureBlox(owner, A.address, m => say(m)).then(() => { say('Bloxchain setup finished.', 'ok'); safeLoad(); }).catch(e => say(e.shortMessage || e.message, 'err'));
  const rows = [];
  for (const id of ids) {
    const r = await read('getRequest', [id]);
    if (r.status !== 1) continue;
    rows.push('<tr><td class="mono">'+label(id)+'</td><td>'+(r.kind===0?'pay':'swap')+'</td><td>'+f(r.amount)+'</td><td class="mono">'+r.payee.slice(0,8)+'…</td><td class="row"><button data-a="approve" data-id="'+id+'">Approve</button><button class="ghost" data-a="reject" data-id="'+id+'">Reject</button></td></tr>');
  }
  $('pending').innerHTML = rows.join('') || '<tr><td colspan="5" class="muted">Nothing waiting.</td></tr>';
  document.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a, b.dataset.id));
}

async function act(fn, requestId) {
  try {
    if (governed) {
      if (!ready) throw new Error('Finish the Bloxchain setup first (button above).');
      say('Sign in your wallet (free, no gas)… then our relay broadcasts it.');
      const r = await signAndSubmit(await api('/api/blox/prepare', { kind: 'call', account: owner, allowance: A.address, fn, request_id: requestId }));
      say(fn + (r.status === 'completed' ? ' done via Bloxchain. ' : r.status === 'reverted' ? ' refused onchain by the Bloxchain account. ' : ' failed inside: ' + (r.error || '') + ' ') + tx(r.tx), r.status === 'completed' ? 'ok' : 'err');
    } else {
      const w = await wallet();
      say('Confirm in your wallet…');
      const hash = await w.writeContract({ ...A, functionName: fn, args: requestId ? [requestId] : [] });
      say(fn + ' sent… ' + tx(hash));
      const r = await pub.waitForTransactionReceipt({ hash });
      say(fn + (r.status === 'success' ? ' done. ' : ' failed. ') + tx(hash), r.status === 'success' ? 'ok' : 'err');
    }
    safeLoad();
  } catch (e) { say(e.shortMessage || e.message, 'err'); }
}

async function upgrade() {
  try {
    const w = await wallet();
    if (w.account.address.toLowerCase() !== owner.toLowerCase()) throw new Error('Connect the owner wallet ' + owner);
    let k = 0; const step = m => say((++k) + '/4 · ' + m);
    const account = await mintBlox(w, step);
    await configureBlox(account, A.address, step);
    step('Hand this Allowance to the account: confirm in your wallet…');
    const h4 = await w.writeContract({ ...A, functionName: 'transferOwnership', args: [account] });
    await pub.waitForTransactionReceipt({ hash: h4 });
    say('Governed by Bloxchain account ' + account + '. ' + tx(h4), 'ok');
    safeLoad();
  } catch (e) { say(e.shortMessage || e.message, 'err'); }
}

$('pause').onclick = () => act('pause'); $('unpause').onclick = () => act('unpause');
$('revoke').onclick = () => act('revoke');
async function loadTimelocks() {
  const rows = await api('/api/blox/timelocks/' + owner).catch(() => []);
  const now = Date.now() / 1000;
  $('tlrows').innerHTML = rows.map(r => {
    const left = r.releaseTime - now;
    const when = left > 0 ? Math.floor(left / 3600) + 'h ' + Math.floor(left % 3600 / 60) + 'm' : '<span class="ok">ready</span>';
    return '<tr><td class="mono">'+r.call+'</td><td>'+when+'</td><td class="row"><button data-tl="approve" data-id="'+r.txId+'"'+(left > 0 ? ' disabled title="Unlocks after 24 hours"' : '')+'>Approve</button><button class="ghost" data-tl="cancel" data-id="'+r.txId+'">Cancel</button></td></tr>';
  }).join('') || '<tr><td colspan="3" class="muted">Nothing time-locked.</td></tr>';
  document.querySelectorAll('[data-tl]').forEach(b => b.onclick = () => timelock(b.dataset.tl, { txId: b.dataset.id }));
}
async function timelock(op, extra) {
  try {
    say((op === 'request' ? 'Request' : op === 'approve' ? 'Approve' : 'Cancel') + ': confirm the transaction in your wallet…');
    const t = await api('/api/blox/prepare', { kind: 'timelock', account: owner, allowance: A.address, op, ...extra });
    const h = await sendAccountTx(t);
    say(op === 'request' ? 'Requested. It unlocks in 24 hours; cancel it any time before. ' + tx(h) : (op === 'approve' ? 'Done. ' : 'Cancelled. ') + tx(h), 'ok');
    safeLoad();
  } catch (e) { say(e.shortMessage || e.message, 'err'); }
}
$('wgo').onclick = async () => {
  const to = $('wto').value.trim() || (await wallet()).account.address;
  timelock('request', { fn: 'withdraw', args: [getAddress(to), parseUnits($('wamt').value || '0', 6).toString()] });
};
$('pgo').onclick = () => timelock('request', { fn: 'setPayee', args: [getAddress($('padd').value.trim()), true] });
$('rogue').onclick = () => act('withdraw');
const safeLoad = () => load().catch(e => say('Could not load: ' + (e.shortMessage || e.message), 'err'));
safeLoad(); setInterval(safeLoad, 15000);`,
  );
}

export const abiJson = () =>
  JSON.stringify({ allowance: allowanceAbi, factory: allowanceFactoryAbi, usdc: mockUSDCAbi, deployments });
