// Human-facing pages and the agent onboarding file, served by the hosted MCP server.
import { BRAND_CSS, LOGO_SVG, WORDMARK_SVG, FAVICON_HREF, WORKS_WITH_HTML } from "./brand.ts";
import { allowanceAbi, allowanceFactoryAbi, mockUSDCAbi, deployments } from "@allowance/core";

const VIEM = "https://esm.sh/viem@2.58.10";
const DEMO_PAYEE = "0xC5c3c0A59BaA85B93469ddB764b1686667E7e2F3";
const EXAMPLE_NAME = `demo.${(deployments as any).ens?.parent ?? "agentallowance.eth"}`;


const page = (title: string, body: string, script = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<link rel="icon" type="image/svg+xml" href="${FAVICON_HREF}">
<link rel="alternate" type="text/markdown" href="/agent.md"><style>${BRAND_CSS}</style>
<script>if (localStorage.getItem('theme') === 'dark') document.documentElement.classList.add('dark');</script></head><body>
<button class="theme" id="theme" aria-label="Switch light or dark mode" title="Light / dark" onclick="const d=document.documentElement.classList.toggle('dark');localStorage.setItem('theme',d?'dark':'light')"><span class="sun">☀</span><span class="moon">☾</span></button><main>${body}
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
<h2>Look up an agent</h2>
<p class="muted">Every agent can have an ENS name. Look one up to see, live from Sepolia, what it is allowed to do.</p>
<form class="box row" id="lk" style="flex-wrap:nowrap"><input id="lkn" placeholder="${EXAMPLE_NAME}" value="${EXAMPLE_NAME}"><button>Look up</button></form>
<h2>How it works</h2>
<div class="grid">
<div class="box step"><b>01</b>Your agent creates a key on this server. You give it a Bloxchain account where that key can only sign spends and swaps.</div>
<div class="box step"><b>02</b>You claim it: pick an auto-approve limit, a hard ceiling, a daily cap. Test funds included.</div>
<div class="box step"><b>03</b>Small spends and Uniswap swaps go through instantly. Bigger ones wait for your tap.</div>
<div class="box step"><b>04</b>Any other transaction the agent signs is refused onchain. Pause or revoke it any time.</div>
</div>`,
    `document.getElementById('lk').onsubmit=e=>{e.preventDefault();const n=document.getElementById('lkn').value.trim();if(n)location.href='/agent/'+encodeURIComponent(n)};document.getElementById('c').onclick=async e=>{await navigator.clipboard.writeText(document.getElementById('p').textContent);e.target.textContent='Copied';setTimeout(()=>e.target.textContent='Copy',1500)}`,
  );
}

export function agentMd(base: string) {
  return `# Allowance: set yourself up with a testnet budget

> Published by ${base}. Your user shared this link because they want to give you a spending budget on the Ethereum Sepolia **testnet** (no real money). A smart contract enforces the limits, and your user approves them with their own wallet.

With it you can pay allowlisted payees and swap tokens on Uniswap v4. Small spends go through on their own, and bigger ones wait for your user. You never hold their funds or keys: setup creates a new key for you on this server, and your user gives you a Bloxchain account in which that key can only sign \`spend\` and \`swap\` on your Allowance. Any other transaction is refused onchain, and the relay pays your gas.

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

Once claimed, check \`ens_name\` in your budget: if your user named you, introduce yourself by that name (e.g. \`grok.agentallowance.eth\`) and share your \`profile_url\`, where anyone can check your limits live. Then summarize your budget in plain words: what you can spend without asking, the hard ceiling, the daily cap, who you can pay, and what you can swap into. Then offer examples, such as:

- "Pay the coffee shop 3 USDC" (paid instantly if it's under the auto limit)
- "Swap 2 USDC into WETH on Uniswap" (get a quote first with \`allowance_quote_swap\`), or "which tokens can you swap into?"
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
| \`allowance_call_contract\` | \`target\`, \`function\`, \`args\` | Ask your account to make a call. Spend and swap on your Allowance, plus the \`allowed_calls\` your user added (in your budget), go through; the rest is refused onchain |

Demo payee: \`${DEMO_PAYEE}\` (a coffee shop). Swappable tokens (Uniswap v4 pools against mUSDC): ${(deployments as any).uniswap.pools.map((p: any) => `${p.symbol} \`${p.token}\``).join(", ")}. \`token_out\` takes the address or the symbol.

## Results and rules

- \`paid\`: done. Share the \`explorer\` link.
- \`pending\`: over the auto limit. Tell your human and give them the \`approve_url\`. Don't resubmit with a new \`request_id\` or split the amount to dodge approval.
- \`blocked\`: the contract refused (over the hard ceiling or daily cap, unknown payee, paused, expired). Explain the \`message\` and stop.
- \`already_submitted\`: you reused a \`request_id\`. It never pays twice.

Use a short, unique \`request_id\` per purchase (e.g. \`coffee-2026-12-05-1\`) and reuse it only when retrying the same purchase.
`;
}

const shared = `
import { createPublicClient, createWalletClient, custom, http, parseUnits, parseEther, formatUnits, formatEther, getAddress, hexToString, stringToHex } from '${VIEM}';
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
/** A wallet prompt is coming: say what it is, what it does, and what it costs. */
function toast(kicker, title, body, cost) {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
  t.classList.remove('busy');
  if (!title) { t.style.display = 'none'; return; }
  t.innerHTML = '<div class="t1">' + kicker + '</div><h3>' + title + '</h3><p>' + body + '</p>' + (cost ? '<div class="cost">' + cost + '</div>' : '');
  t.style.display = 'block';
}
/** Wallet done, chain not yet: spinner toast, spinning step badge and status line until the next step or say(). */
function pending(title, hash) {
  toast('<span class="spin"></span>Confirming on Sepolia', title, 'Usually 10 to 20 seconds. Nothing to do in your wallet.' + (hash ? ' ' + tx(hash) : ''));
  $('toast').classList.add('busy');
  const li = document.querySelector('#steps li.active'); if (li) li.classList.add('waiting');
  say('<span class="spin"></span>' + title + '…' + (hash ? ' ' + tx(hash) : ''));
}
const tx = h => '<a target="_blank" href="https://sepolia.etherscan.io/tx/' + h + '">view tx</a>';
const api = async (path, body) => { const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; };
/** Owner signs a Bloxchain meta-transaction in the wallet (EIP-712); the server, the account's relay, broadcasts it. */
async function signAndSubmit(prep) {
  const w = await wallet();
  if (w.account.address.toLowerCase() !== prep.signer.toLowerCase()) throw new Error('Connect the owner wallet ' + prep.signer);
  const signature = await window.ethereum.request({ method: 'eth_signTypedData_v4', params: [w.account.address, JSON.stringify(prep.typedData)] });
  pending('Our relay is submitting your signature');
  return api('/api/blox/submit', { id: prep.id, signature });
}
/** Mint the agent's Bloxchain BasicAccount: owned (and recoverable) by the wallet, our relay as broadcaster. */
async function mintBlox(w, step) {
  const info = await api('/api/blox/info');
  step('mint');
  const mintAbi = [{ type:'function', name:'cloneBlox', stateMutability:'nonpayable', inputs:[{type:'address'},{type:'address'},{type:'address'},{type:'uint256'}], outputs:[{type:'address'}] }];
  const h = await w.writeContract({ address: info.factory, abi: mintAbi, functionName: 'cloneBlox', args: [w.account.address, info.broadcaster, w.account.address, BigInt(info.timelockSec)], gas: BigInt(info.mintGas) });
  pending('Creating your agent\\'s Bloxchain account', h);
  const r = await pub.waitForTransactionReceipt({ hash: h });
  const ev = r.logs.find(l => l.address.toLowerCase() === info.factory.toLowerCase() && l.topics.length === 4);
  if (r.status !== 'success' || !ev) throw new Error('Account creation failed ' + tx(h));
  const account = getAddress('0x' + ev.topics[2].slice(26));
  for (let i = 0; i < 20 && !(await api('/api/blox/account/' + account)).isAccount; i++) await new Promise(r => setTimeout(r, 2000));
  return account;
}
/** Configure the agent's account: one free signature per batch, resuming wherever it stopped. */
async function configureBlox(account, allowance, key, step) {
  for (let i = 0; i < 20; i++) {
    const p = await api('/api/blox/prepare', { account, allowance, key });
    if (p.done) return;
    step(p.step);
    const s = await signAndSubmit(p);
    if (s.status !== 'completed') throw new Error('Setup step failed ' + tx(s.tx) + '. Press the button again to resume.');
  }
}
/** The Allowance owner signs (free) and our relay publishes <label>.<parent> for the agent's account. */
async function nameAgent(account, allowance, label) {
  const info = await api('/api/ens/info');
  const w = await wallet();
  const issued = Math.floor(Date.now() / 1000);
  const name = label + '.' + info.parent;
  const message = 'Publish the ENS name ' + name + ' for my Allowance agent.\\nAgent account: ' + getAddress(account) + '\\nAllowance: ' + getAddress(allowance) + '\\nIssued: ' + issued;
  const signature = await window.ethereum.request({ method: 'personal_sign', params: [stringToHex(message), w.account.address] });
  pending('Publishing ' + name + ' on ENS');
  return api('/api/ens/publish', { account, allowance, label, issued, signature });
}
async function checkName(raw) {
  const v = raw.trim().toLowerCase();
  if (!v) return { empty: true };
  return api('/api/ens/check/' + encodeURIComponent(v)).catch(e => ({ error: e.message }));
}
const label = id => { try { const s = hexToString(id).replace(/\\0+$/, ''); return /^[\\x20-\\x7e]+$/.test(s) ? s : id.slice(0,10)+'…'; } catch { return id.slice(0,10)+'…'; } };
`;

export function claimPage(agent: string) {
  return page(
    "Claim your agent's Allowance",
    `<div style="margin-bottom:18px"><a href="/" style="text-decoration:none;color:inherit">${WORDMARK_SVG}</a></div><div class="tag">Claim</div><h1>Give your agent a budget</h1>
<p class="sub">Agent <code>${agent}</code> asked for an Allowance. Check the limits, then confirm in your wallet. You stay in control: only you can approve big spends, pause the agent or take the money back, and the agent's key never holds the money.</p>
<div class="box" id="form">
<div class="grid">
<div><label>Auto-approve up to (USDC)</label><input id="auto" value="5"></div>
<div><label>Hard ceiling per spend (USDC)</label><input id="ceil" value="50"></div>
<div><label>Daily cap (USDC)</label><input id="daily" value="100"></div>
<div><label>Max spends per hour</label><input id="vel" value="20"></div>
<div><label>Agent access lasts (days)</label><input id="days" value="7"></div>
<div><label>Test USDC to put in</label><input id="fund" value="200"></div>
</div>
<p><label>Allowed payees (one address per line)</label><textarea id="payees" rows="2" >${DEMO_PAYEE}</textarea></p>
<p><label>Agent name (ENS, optional)</label><span class="row" style="flex-wrap:nowrap"><input id="ename" placeholder="grok" style="max-width:220px"><span class="mono muted" id="eparent">.agentallowance.eth</span></span><span class="muted" id="echeck" style="display:block;margin-top:6px;font-size:13px">A public name for your agent on Sepolia ENS. It resolves to the agent's Allowance (so anyone can pay it by name) and points to its account and MCP endpoint.</span></p>
<p class="muted">The agent can also swap into mWETH, mWBTC and mUNI on Uniswap v4, never below a price floor you control. You need a little Sepolia ETH: <a target="_blank" href="https://cloud.google.com/application/web3/faucet/ethereum/sepolia">faucet</a>.</p>
<div class="box" style="margin:14px 0"><b>Guarded by Bloxchain</b><br><span class="muted">Your agent gets its own Bloxchain smart account, owned by you. Its key can sign exactly two kinds of transaction there: <code>spend</code> and <code>swap</code> on this Allowance. Any other transaction it signs (moving tokens, calling another contract, withdrawing) is refused onchain before anything runs. Our relay pays the agent's gas, so its key holds nothing. Setup: two transactions, then two free signatures (listed below).</span></div>
<p style="margin:16px 0 0"><b>What your wallet will ask for</b> <span class="muted">· 4 prompts in this order, plus 1 if you name your agent</span></p>
<ol class="steps" id="steps">
<li data-s="mint"><b>1</b><div><strong>Transaction: create your agent's Bloxchain account</strong><br><span>A smart account you own. Your agent will act only through it. Small Sepolia gas.</span></div></li>
<li data-s="create"><b>2</b><div><strong>Transaction: create the Allowance</strong><br><span>The budget contract with the limits above, funded with the test USDC. Only that account can spend from it. Small Sepolia gas.</span></div></li>
<li data-s="guard"><b>3</b><div><strong>Signature: lock the account to this Allowance</strong><br><span>Registers <code>spend</code> and <code>swap</code> as the only functions the account may call, and only on this Allowance. Free.</span></div></li>
<li data-s="role"><b>4</b><div><strong>Signature: give your agent's key exactly those two</strong><br><span>Lets the agent's key sign spend and swap, and our relay pay the gas. Nothing else. Free.</span></div></li>
<li data-s="ens"><b>5</b><div><strong>Signature: publish its ENS name (if you picked one)</strong><br><span>A plain message saying which name to give which agent. Our relay writes the ENS records. Free.</span></div></li>
</ol>
<div class="row"><button id="go">Connect wallet &amp; start</button><span id="status" class="muted"></span></div>
</div>`,
    shared +
      `
const key = getAddress('${agent}');
const st = await api('/api/agent/' + key).catch(() => ({}));
if (st.allowance && st.ready) { say('This agent is already set up. <a href="/owner/' + st.allowance + '">Open the owner dashboard</a>.', 'ok'); $('go').disabled = true; }
const store = 'claim:' + key;
api('/api/ens/info').then(i => { if (i.parent) $('eparent').textContent = '.' + i.parent; }).catch(() => {});
let ecT;
$('ename').oninput = () => { clearTimeout(ecT); ecT = setTimeout(async () => {
  const c = await checkName($('ename').value);
  $('echeck').innerHTML = c.empty ? 'A public name for your agent on Sepolia ENS.' : c.error ? '<span class="err">' + c.error + '</span>' : c.available ? '<span class="ok">' + c.name + ' is free</span>' : '<span class="err">' + c.name + ' is taken</span>';
}, 350); };
const CLAIM = {
  mint: ['Create your agent\\'s Bloxchain account', 'Your wallet shows a transaction to the Bloxchain factory (<code>cloneBlox</code>). It creates a smart account owned by you, with our relay allowed to submit transactions for it. You can recover it with your wallet.', 'Transaction · small Sepolia gas'],
  create: ['Create the Allowance', 'Your wallet shows a transaction to the Allowance factory (<code>createFor</code>). It deploys your agent\\'s budget contract with the limits you set, funds it with test USDC, and names the account from step 1 as the only spender. You stay the owner.', 'Transaction · small Sepolia gas'],
  guard: ['Lock the account to this Allowance', 'Your wallet shows a typed-data signature for your Bloxchain account. It registers <code>spend</code> and <code>swap</code> as the only functions the account may call, and whitelists this Allowance as their only target. Our relay submits it.', 'Signature · free, no gas'],
  ens: ['Publish your agent\\'s ENS name', 'Your wallet shows a plain message to sign (personal_sign), naming the agent account and its Allowance. It proves you own the Allowance; our relay then writes the name and its records on ENS. No transaction, nothing to approve.', 'Signature · free, no gas'],
  role: ['Give your agent\\'s key exactly those two', 'Your wallet shows a second typed-data signature. It creates the ALLOWANCE_AGENT role, puts your agent\\'s key in it, and lets that key sign only spend and swap (and our relay pay the gas). Anything else the key signs is refused onchain.', 'Signature · free, no gas'],
};
$('go').onclick = async () => {
  try {
    $('go').disabled = true;
    const w = await wallet();
    const me = w.account.address;
    const u = v => parseUnits(String(v), 6);
    const step = k => {
      const order = ['mint', 'create', 'guard', 'role', 'ens'], i = order.indexOf(k), n = $('ename').value.trim() ? 5 : 4;
      document.querySelectorAll('#steps li').forEach(li => { const j = order.indexOf(li.dataset.s); li.className = j < i ? 'done' : j === i ? 'active' : ''; });
      toast('Step ' + (i + 1) + ' of ' + n + ' · check your wallet', CLAIM[k][0], CLAIM[k][1], CLAIM[k][2]);
      say('Step ' + (i + 1) + ' of ' + n + ': ' + CLAIM[k][0] + '. Confirm in your wallet…');
    };
    // Resume a claim that stopped half way (same wallet), instead of minting a second account.
    let saved = JSON.parse(localStorage.getItem(store) || 'null');
    if (saved && saved.owner !== me) saved = null;
    const save = () => localStorage.setItem(store, JSON.stringify(saved));
    if (!saved) { saved = { owner: me, account: await mintBlox(w, step) }; save(); }
    const account = saved.account;
    let a = await pub.readContract({ address: D.allowanceFactory, abi: ABI.factory, functionName: 'allowanceOfAgent', args: [account] });
    let hash;
    if (a === '0x0000000000000000000000000000000000000000') {
      const payees = $('payees').value.split(/\\s+/).filter(Boolean).map(getAddress);
      const setup = {
        owner: me, agent: account,
        agentExpiry: BigInt(Math.floor(Date.now()/1000) + Number($('days').value) * 86400),
        token: D.mockUSDC,
        policy: { dailyCap: u($('daily').value), autoLimit: u($('auto').value), hardCeiling: u($('ceil').value), velocityLimit: Number($('vel').value) },
        payees, swapper: D.uniswapV4Swapper,
        pools: D.uniswap.pools.map(p => ({ tokenOut: p.token, fee: p.fee, tickSpacing: p.tickSpacing, minOutPerInWad: BigInt(p.minOutPerInWad) })),
      };
      step('create');
      hash = await w.writeContract({ address: D.allowanceFactory, abi: ABI.factory, functionName: 'createFor', args: [setup, 0n, u($('fund').value)] });
      pending('Creating your Allowance', hash);
      const r = await pub.waitForTransactionReceipt({ hash });
      if (r.status !== 'success') throw new Error('Transaction failed');
      a = await pub.readContract({ address: D.allowanceFactory, abi: ABI.factory, functionName: 'allowanceOfAgent', args: [account] });
    }
    await configureBlox(account, a, key, step);
    let named = '';
    if ($('ename').value.trim()) {
      try {
        const c = await checkName($('ename').value);
        if (c.error) throw new Error(c.error);
        step('ens');
        say('Step 5 of 5: sign the message to publish ' + c.name + '…');
        const r = await nameAgent(account, a, c.label);
        named = ' Its ENS name: <a href="/agent/' + r.name + '">' + r.name + '</a>.';
      } catch (e) { named = ' <span class="err">The name was not published (' + (e.shortMessage || e.message) + '). You can name it from the dashboard.</span>'; }
    }
    localStorage.removeItem(store);
    toast();
    document.querySelectorAll('#steps li').forEach(li => li.className = 'done');
    say('Done. Your agent acts through Bloxchain account ' + account.slice(0,10) + '…, which only lets it spend and swap. Tell your agent you\\'re set up. Your dashboard: <a href="/owner/' + a + '">approve requests, pause, withdraw</a>.' + named + (hash ? ' ' + tx(hash) : ''), 'ok');
  } catch (e) { toast(); say(e.shortMessage || e.message, 'err'); $('go').disabled = false; }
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
<div class="box" id="ensBox" style="margin-top:12px"><b>ENS name</b> <span class="muted" id="ensNow">Loading…</span>
<div class="grid" style="margin-top:10px"><div><label>Name your agent</label><span class="row" style="flex-wrap:nowrap"><input id="ensIn" placeholder="grok"><span class="mono muted" id="ensParent"></span></span></div><div><label>&nbsp;</label><button class="ghost" id="ensGo">Publish name</button></div></div></div>
<h2>Waiting for you</h2><div class="box"><table><thead><tr><th>Request</th><th>Type</th><th>Amount</th><th>To</th><th></th></tr></thead><tbody id="pending"><tr><td colspan="5" class="muted">Loading…</td></tr></tbody></table></div>
<h2>Limits</h2><div class="box"><div class="grid">
<div><label>Auto-approve up to (USDC)</label><input id="e_auto"></div>
<div><label>Hard ceiling per spend (USDC)</label><input id="e_ceil"></div>
<div><label>Daily cap (USDC)</label><input id="e_daily"></div>
<div><label>Max spends per hour</label><input id="e_vel"></div>
</div><div class="row" style="margin-top:12px"><button id="e_save">Save limits</button><span class="muted">Applies to the agent's next request.</span></div>
<div class="grid" style="margin-top:14px"><div><label>Agent access: extend to (days from now)</label><input id="e_days" placeholder="7"></div><div><label>&nbsp;</label><button class="ghost" id="e_extend">Set expiry</button></div></div></div>
<h2>Who the agent can pay</h2><div class="box"><table><tbody id="payees"><tr><td class="muted">Loading…</td></tr></tbody></table>
<div class="grid" style="margin-top:12px"><div style="grid-column:span 2"><label>Add a payee (wallet or contract address)</label><input id="p_new" placeholder="0x…"></div><div><label>&nbsp;</label><button id="p_add">Add payee</button></div></div></div>
<h2>What the agent can swap into (Uniswap v4)</h2><div class="box"><table><thead><tr><th>Token</th><th>Price floor</th><th>Pool</th><th></th></tr></thead><tbody id="pools"><tr><td colspan="4" class="muted">Loading…</td></tr></tbody></table>
<div class="grid" style="margin-top:12px"><div style="grid-column:span 2"><label>Token address</label><input id="s_tok" placeholder="0x…"></div><div><label>Min tokens per 1 USDC (floor)</label><input id="s_floor" placeholder="0 = no floor"></div><div><label>Fee (pips)</label><input id="s_fee" value="3000"></div><div><label>Tick spacing</label><input id="s_ts" value="60"></div><div><label>&nbsp;</label><button id="s_add">Allow / update</button></div></div>
<p class="row" id="knownPools" style="gap:8px;flex-wrap:wrap"></p><p class="muted">Needs a Uniswap v4 pool of USDC and that token with this fee and tick spacing. Swaps never pay out below the floor, whatever the agent asks for.</p></div>
<div id="callsBox" style="display:none"><h2>Other contracts the agent can call (Bloxchain)</h2><div class="box"><p class="muted">Its key can always sign <code>spend</code> and <code>swap</code> on this Allowance. Add a contract function here and the agent's Bloxchain account will also allow that call, on that contract only. Everything else stays refused onchain. Each change takes up to two free signatures. These calls don't move the Allowance's money: the account itself holds none.</p>
<table><thead><tr><th>Function</th><th>Contract</th><th></th></tr></thead><tbody id="calls"></tbody></table>
<div class="grid" style="margin-top:12px"><div style="grid-column:span 2"><label>Contract address</label><input id="c_tgt" placeholder="0x…"></div><div style="grid-column:span 2"><label>Function signature</label><input id="c_fn" placeholder="mint(address,uint256)"></div><div><label>&nbsp;</label><button id="c_add">Allow call</button></div></div></div></div>
<h2>Withdraw</h2><div class="box"><div class="grid"><div><label>Amount (mUSDC)</label><input id="wamt" placeholder="amount"></div><div><label>To</label><input id="wto" placeholder="your wallet"></div><div><label>&nbsp;</label><button id="wgo" class="ghost">Withdraw</button></div></div></div>
<h2>Controls</h2><div class="row"><button class="ghost" id="pause">Pause</button><button class="ghost" id="unpause">Unpause</button><button class="bad" id="revoke">Revoke agent forever</button></div>
<p><span id="status" class="muted"></span></p>`,
    shared +
      `
const A = { address: getAddress('${allowance}'), abi: ABI.allowance };
const read = (fn, args=[]) => pub.readContract({ ...A, functionName: fn, args });

async function load() {
  const [policy, used, available, bal, held, paused, revoked, expiry, agent, ids] = await Promise.all([
    read('policy'), read('usedInWindow'), read('available'), pub.readContract({ address: D.mockUSDC, abi: ABI.usdc, functionName: 'balanceOf', args: [A.address] }),
    read('held'), read('paused'), read('revoked'), read('agentExpiry'), read('agent'), read('openRequests')]);
  const f = v => formatUnits(v, 6);
  const p = Array.isArray(policy) ? { dailyCap: policy[0], autoLimit: policy[1], hardCeiling: policy[2], velocityLimit: policy[3] } : policy;
  const status = revoked ? '<b class="err">revoked</b>' : paused ? '<b class="pend">paused</b>' : '<b class="ok">active</b>';
  $('kv').innerHTML = [['Status', status], ['Balance', f(bal) + ' mUSDC'], ['Left today', f(available)], ['Used today', f(used)], ['Auto-approve ≤', f(p.autoLimit)], ['Hard ceiling', f(p.hardCeiling)], ['Daily cap', f(p.dailyCap)], ['Held for pending', f(held)], ['Agent expires', new Date(Number(expiry)*1000).toLocaleDateString()]]
    .map(([k,v]) => '<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('');
  if (!filled) { filled = true; $('e_auto').value = f(p.autoLimit); $('e_ceil').value = f(p.hardCeiling); $('e_daily').value = f(p.dailyCap); $('e_vel').value = String(p.velocityLimit); }
  const link = a => '<a target="_blank" href="https://sepolia.etherscan.io/address/'+a+'">'+a.slice(0,10)+'…</a>';
  loadEns(agent).catch(e => console.log('ens', e));
  if ((await api('/api/blox/account/' + agent)).isAccount) {
    const r = await api('/api/blox/ready/' + agent + '/' + A.address).catch(() => ({ ready: false }));
    account = r.ready ? agent : null;
    $('gov').innerHTML = r.ready
      ? '<b class="ok">Guarded by Bloxchain</b> <span class="muted">· your agent acts through account '+link(agent)+', which you own. Its key '+link(r.agent_key)+' may sign only <code>spend</code> and <code>swap</code> on this Allowance. Any other transaction it signs is refused onchain. Our relay pays its gas.</span>'
      : '<b class="pend">Bloxchain setup unfinished</b> <span class="muted">· account '+link(agent)+' is this Allowance\\'s agent but isn\\'t configured yet, so the agent can\\'t spend. Open the claim link your agent sent you again to finish.</span>';
  } else {
    $('gov').innerHTML = '<b>Agent</b> <span class="mono muted">'+agent+'</span><br><span class="muted">This agent calls the Allowance with its own key (set up before Bloxchain accounts).</span>';
  }
  const rows = [];
  for (const id of ids) {
    const r = await read('getRequest', [id]);
    if (r.status !== 1) continue;
    rows.push('<tr><td class="mono">'+label(id)+'</td><td>'+(r.kind===0?'pay':'swap')+'</td><td>'+f(r.amount)+'</td><td class="mono">'+r.payee.slice(0,8)+'…</td><td class="row"><button data-a="approve" data-id="'+id+'">Approve</button><button class="ghost" data-a="reject" data-id="'+id+'">Reject</button></td></tr>');
  }
  await loadLists().catch(e => console.log('lists', e));
  $('pending').innerHTML = rows.join('') || '<tr><td colspan="5" class="muted">Nothing waiting.</td></tr>';
  document.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a, b.dataset.id ? [b.dataset.id] : []));
}

const erc20 = [{ type:'function', name:'symbol', stateMutability:'view', inputs:[], outputs:[{type:'string'}] }, { type:'function', name:'decimals', stateMutability:'view', inputs:[], outputs:[{type:'uint8'}] }];
const tokInfo = {};
async function tokenInfo(t) {
  if (!tokInfo[t]) {
    const [symbol, decimals] = await Promise.all([pub.readContract({ address: t, abi: erc20, functionName: 'symbol' }).catch(() => t.slice(0,8)+'…'), pub.readContract({ address: t, abi: erc20, functionName: 'decimals' }).catch(() => 18)]);
    tokInfo[t] = { symbol, decimals: Number(decimals) };
  }
  return tokInfo[t];
}
const addr = a => '<a class="mono" target="_blank" href="https://sepolia.etherscan.io/address/'+a+'">'+a.slice(0,10)+'…'+a.slice(-4)+'</a>';
let account = null, filled = false;

let ensLoaded = false;
async function loadEns(agent) {
  if (ensLoaded) return; ensLoaded = true;
  const info = await api('/api/ens/info');
  if (!info.enabled) { $('ensBox').style.display = 'none'; return; }
  $('ensParent').textContent = '.' + info.parent;
  const { name } = await api('/api/ens/name/' + agent);
  $('ensNow').innerHTML = name ? '· <a href="/agent/' + name + '">' + name + '</a> resolves to this Allowance on Sepolia ENS, so anyone can find your agent and pay it by name. Rename below.' : '· none yet. A name makes your agent findable and payable: it resolves to this Allowance and its records point to the agent\\'s account and MCP endpoint.';
  $('ensGo').onclick = async () => {
    try {
      const c = await checkName($('ensIn').value);
      if (c.empty) return say('Type a name.', 'err');
      if (c.error) throw new Error(c.error);
      if (!c.available && ![A.address, agent].map(x => x.toLowerCase()).includes(c.address.toLowerCase())) throw new Error(c.name + ' is taken');
      toast('Check your wallet · free signature', 'Publish ' + c.name, 'Your wallet shows a plain message naming this agent account and its Allowance. It proves you own the Allowance; our relay then writes the ENS records.', 'Signature · free, no gas');
      const r = await nameAgent(agent, A.address, c.label).finally(() => toast());
      say('Published <a href="/agent/' + r.name + '">' + r.name + '</a>. ' + tx(r.tx), 'ok');
      ensLoaded = false; loadEns(agent);
    } catch (e) { toast(); say(e.shortMessage || e.message, 'err'); }
  };
}

async function loadLists() {
  const l = await api('/api/allowance/' + A.address + '/lists');
  $('payees').innerHTML = l.payees.map(p => '<tr><td>'+addr(p)+'</td><td class="row" style="justify-content:flex-end"><button class="ghost" data-payee="'+p+'">Remove</button></td></tr>').join('') || '<tr><td class="muted">No payees: the agent can only swap.</td></tr>';
  const rows = [];
  for (const p of l.swap_tokens) {
    const t = await tokenInfo(p.token);
    const floor = formatUnits(BigInt(p.minOutPerInWad) * 1000000n / 1000000000000000000n, t.decimals);
    rows.push('<tr><td>'+t.symbol+' '+addr(p.token)+'</td><td>'+(p.minOutPerInWad === '0' ? 'none' : floor+' '+t.symbol+' per USDC')+'</td><td class="muted">fee '+p.fee+' · spacing '+p.tickSpacing+'</td><td class="row" style="justify-content:flex-end"><button class="ghost" data-pool="'+p.token+'">Remove</button></td></tr>');
  }
  $('pools').innerHTML = rows.join('') || '<tr><td colspan="4" class="muted">No swap tokens allowed.</td></tr>';
  document.querySelectorAll('[data-payee]').forEach(b => b.onclick = () => act('setPayee', [b.dataset.payee, false]));
  document.querySelectorAll('[data-pool]').forEach(b => b.onclick = () => act('setSwapPool', [b.dataset.pool, 0, 0, 0n]));
  if (account) {
    const { calls } = await api('/api/blox/permissions/' + account);
    $('callsBox').style.display = '';
    $('calls').innerHTML = calls.flatMap(c => c.targets.map(t => '<tr><td class="mono">'+c.fn+'</td><td>'+addr(t)+'</td><td class="row" style="justify-content:flex-end">'+(c.builtin ? '<span class="muted">always</span>' : '<button class="ghost" data-ct="'+t+'" data-cf="'+c.fn+'">Remove</button>')+'</td></tr>')).join('');
    document.querySelectorAll('[data-ct]').forEach(b => b.onclick = () => permit(b.dataset.ct, b.dataset.cf, true));
  }
}

async function permit(target, fn, remove) {
  try {
    if (!account) throw new Error('This agent has no Bloxchain account.');
    for (let i = 0; i < 6; i++) {
      const p = await api('/api/blox/permit', { account, allowance: A.address, target: getAddress(target), fn, remove });
      if (p.done) { toast(); say((remove ? 'Removed. ' : 'Allowed. The agent can now call ') + (remove ? '' : fn + ' on ' + target.slice(0,10) + '… with allowance_call_contract.'), 'ok'); return safeLoad(); }
      toast('Check your wallet · free signature', p.step === 'guard' ? (remove ? 'Remove this contract from the account' : 'Allow this call on the account') : (remove ? 'Take the permission off your agent\\'s key' : 'Let your agent\\'s key sign it'),
        p.step === 'guard' ? (remove ? 'Takes ' + target.slice(0,10) + '… off the whitelist for <code>' + fn + '</code>. The account will refuse that call again.' : 'Registers <code>' + fn + '</code> on your agent\\'s Bloxchain account (if new) and whitelists ' + target.slice(0,10) + '… as a target for it. No other contract.') : (remove ? 'Removes the agent role\\'s permission to sign <code>' + fn + '</code>.' : 'Lets the agent\\'s key sign <code>' + fn + '</code> and our relay submit it. Nothing else changes.'),
        'Signature · free, no gas · ' + p.steps_left + ' left');
      say((p.step === 'guard' ? (remove ? 'Remove the contract from the account\\'s list' : 'Register the function and allow this contract') : (remove ? 'Take the permission off the agent\\'s key' : 'Let the agent\\'s key sign it (and our relay send it)')) + ' · ' + p.steps_left + ' signature' + (p.steps_left > 1 ? 's' : '') + ' left. Sign in your wallet (free)…');
      const s = await signAndSubmit(p).finally(() => toast());
      if (s.status !== 'completed') throw new Error('That step failed ' + tx(s.tx) + '. Try again to resume.');
    }
  } catch (e) { toast(); say(e.shortMessage || e.message, 'err'); }
}

$('e_save').onclick = () => {
  const u = v => parseUnits(String(v).trim() || '0', 6);
  act('setPolicy', [{ dailyCap: u($('e_daily').value), autoLimit: u($('e_auto').value), hardCeiling: u($('e_ceil').value), velocityLimit: Number($('e_vel').value) }]);
};
$('e_extend').onclick = async () => {
  const days = Number($('e_days').value || '7');
  if (!(days > 0)) return say('Enter a number of days.', 'err');
  act('setAgent', [await read('agent'), BigInt(Math.floor(Date.now()/1000) + Math.round(days * 86400))]);
};
$('p_add').onclick = () => { try { act('setPayee', [getAddress($('p_new').value.trim()), true]); } catch { say('Not an address.', 'err'); } };
$('s_add').onclick = async () => {
  try {
    const t = getAddress($('s_tok').value.trim());
    const { decimals } = await tokenInfo(t);
    const floor = $('s_floor').value.trim() || '0';
    // minOutPerInWad: tokenOut base units per USDC base unit, times 1e18.
    const wad = parseUnits(floor, decimals) * 1000000000000000000n / 1000000n;
    act('setSwapPool', [t, Number($('s_fee').value), Number($('s_ts').value), wad]);
  } catch (e) { say(e.shortMessage || e.message, 'err'); }
};
$('knownPools').innerHTML = '<span class="muted">Our Sepolia pools:</span> ' + D.uniswap.pools.map(p => '<button class="ghost" data-known="' + p.token + '">' + p.symbol + '</button>').join(' ');
document.querySelectorAll('[data-known]').forEach(b => b.onclick = async () => {
  const p = D.uniswap.pools.find(x => x.token === b.dataset.known);
  const { decimals } = await tokenInfo(p.token);
  $('s_tok').value = p.token; $('s_fee').value = p.fee; $('s_ts').value = p.tickSpacing;
  $('s_floor').value = formatUnits(BigInt(p.minOutPerInWad) * 1000000n / 1000000000000000000n, decimals);
});
$('c_add').onclick = () => {
  const t = $('c_tgt').value.trim(), fn = $('c_fn').value.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(t) || !/^[A-Za-z_][A-Za-z0-9_]*\\(.*\\)$/.test(fn)) return say('Enter a contract address and a function signature like mint(address,uint256).', 'err');
  permit(t, fn, false);
};

async function act(fn, args = []) {
  try {
    const w = await wallet();
    const what = { approve: 'Approve this request: the Allowance pays it now.', reject: 'Reject this request: nothing is paid and the hold is released.', pause: 'Pause the agent: every spend and swap is blocked until you unpause.', unpause: 'Unpause the agent.', revoke: 'Revoke the agent for good: open requests are cancelled and it can never spend again.', withdraw: 'Withdraw USDC from the Allowance to the address you entered.', setPolicy: 'Save the new limits. They apply to the agent\\'s next request.', setAgent: 'Change how long the agent\\'s access lasts.', setPayee: (args[1] ? 'Add ' : 'Remove ') + String(args[0]).slice(0,10) + '… ' + (args[1] ? 'to' : 'from') + ' the payees the agent can pay.', setSwapPool: 'Update which token the agent can swap into, and its price floor.' }[fn] || fn;
    toast('Check your wallet · transaction', fn, what, 'Transaction on your Allowance · small Sepolia gas');
    say('Confirm in your wallet…');
    const hash = await w.writeContract({ ...A, functionName: fn, args }).finally(() => toast());
    pending(fn + ' sent', hash);
    const r = await pub.waitForTransactionReceipt({ hash });
    toast();
    say(fn + (r.status === 'success' ? ' done. ' : ' failed. ') + tx(hash), r.status === 'success' ? 'ok' : 'err');
    if (fn === 'setPolicy') filled = false;
    safeLoad();
  } catch (e) { say(e.shortMessage || e.message, 'err'); }
}

$('pause').onclick = () => act('pause'); $('unpause').onclick = () => act('unpause');
$('revoke').onclick = () => act('revoke');
$('wgo').onclick = async () => {
  const to = $('wto').value.trim() || (await wallet()).account.address;
  act('withdraw', [getAddress(to), parseUnits($('wamt').value || '0', 6)]);
};
const safeLoad = () => load().catch(e => say('Could not load: ' + (e.shortMessage || e.message), 'err'));
safeLoad(); setInterval(safeLoad, 15000);`,
  );
}

/** Public agent profile: resolves the ENS name live in the browser (Universal Resolver), then reads the chain. */
export function agentPage(name: string) {
  return page(
    name + " · Allowance agent",
    `<div style="margin-bottom:18px"><a href="/" style="text-decoration:none;color:inherit">${WORDMARK_SVG}</a></div><div class="tag">Agent profile · ENS</div><h1 class="mono" style="font-size:30px;word-break:break-all">${name}</h1>
<p class="muted" id="how">Resolving through the ENS Universal Resolver on Sepolia…</p>
<div class="box" id="verify"></div>
<div class="box" id="pay" style="margin-top:12px;display:none"></div>
<div id="details"><div class="kv" id="kv" style="margin-top:16px"></div>
<h2>ENS records</h2><div class="box"><table><tbody id="recs"><tr><td class="muted">Loading…</td></tr></tbody></table></div>
<h2>Who it can pay</h2><div class="box"><table><tbody id="payees"><tr><td class="muted">Loading…</td></tr></tbody></table></div>
<h2>What it can swap into</h2><div class="box"><table><tbody id="pools"><tr><td class="muted">Loading…</td></tr></tbody></table></div>
<h2>What its key may sign (Bloxchain)</h2><div class="box"><table><tbody id="calls"><tr><td class="muted">Loading…</td></tr></tbody></table><p class="muted" style="margin-bottom:0">Anything else the agent's key signs is refused onchain by its account.</p></div></div>
<p><span id="status" class="muted"></span></p>`,
    shared +
      `
import { normalize, namehash } from '${VIEM}/ens';
import { encodeFunctionData, decodeFunctionResult, toHex } from '${VIEM}';
const UR = '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe';
const dns = n => { const parts = []; for (const l of n.split('.')) { const b = new TextEncoder().encode(l); parts.push(b.length, ...b); } parts.push(0); return toHex(new Uint8Array(parts)); };
/** ENSIP-24 data record, read through the Universal Resolver (viem has no helper for it yet). */
async function ensData(n, key) {
  const abi = [{ type:'function', name:'data', stateMutability:'view', inputs:[{type:'bytes32'},{type:'string'}], outputs:[{type:'bytes'}] }];
  const urAbi = [{ type:'function', name:'resolve', stateMutability:'view', inputs:[{type:'bytes'},{type:'bytes'}], outputs:[{type:'bytes'},{type:'address'}] }];
  const [res] = await pub.readContract({ address: UR, abi: urAbi, functionName: 'resolve', args: [dns(n), encodeFunctionData({ abi, functionName: 'data', args: [namehash(n), key] })] });
  return decodeFunctionResult({ abi, functionName: 'data', data: res });
}
/** ENSIP-31 payment-preference: concatenated ERC-7930 addresses -> [{ chainId, token }]. */
function parsePrefs(h) {
  const b = h.slice(2), out = [];
  let i = 0;
  while (i < b.length) {
    if (b.slice(i, i + 8) !== '00010000') return null;
    const rl = parseInt(b.slice(i + 8, i + 10), 16) * 2; const chainId = parseInt(b.slice(i + 10, i + 10 + rl), 16);
    const al = parseInt(b.slice(i + 10 + rl, i + 12 + rl), 16) * 2; const token = al ? getAddress('0x' + b.slice(i + 12 + rl, i + 12 + rl + al)) : null;
    if (Number.isNaN(chainId) || b.length < i + 12 + rl + al) return null;
    out.push({ chainId, token }); i += 12 + rl + al;
  }
  return out;
}
const NAME = '${name}';
const KEYS = ['agent-account', 'agent-context', 'agent-endpoint[mcp]', 'agent-endpoint[web]', 'allowance', 'url', 'description'];
const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const addr = a => '<a class="mono" target="_blank" href="https://sepolia.etherscan.io/address/'+a+'">'+a.slice(0,10)+'…'+a.slice(-4)+'</a>';
const f = v => formatUnits(v, 6);
try {
  const n = normalize(NAME);
  const [resolved, prefHex, ...texts] = await Promise.all([pub.getEnsAddress({ name: n }), ensData(n, 'payment-preference').catch(() => '0x'), ...KEYS.map(k => pub.getEnsText({ name: n, key: k }).catch(() => null))]);
  if (!resolved) { $('how').innerHTML = '<span class="err">' + esc(NAME) + ' does not resolve on Sepolia ENS.</span>'; $('verify').style.display = 'none'; $('details').style.display = 'none'; throw 0; }
  const rec = Object.fromEntries(KEYS.map((k, i) => [k, texts[i]]));
  $('how').innerHTML = 'Resolved live just now through the ENS Universal Resolver on Sepolia · <a target="_blank" href="https://sepolia.app.ens.domains/' + esc(n) + '">open in the ENS app</a>';
  const prefs = prefHex && prefHex !== '0x' ? parsePrefs(prefHex) : null;
  $('recs').innerHTML = '<tr><td class="mono">addr (ETH)</td><td>' + addr(resolved) + ' <span class="muted">its Allowance: paying the name funds its budget</span></td></tr>'
    + (prefs ? '<tr><td class="mono">payment-preference</td><td>' + prefs.map(p => (p.token ? addr(p.token) : 'native') + ' on chain ' + p.chainId).join(', ') + ' <span class="muted">ENSIP-31</span></td></tr>' : '')
    + KEYS.filter(k => rec[k]).map(k => '<tr><td class="mono" style="white-space:nowrap;vertical-align:top">' + k + '</td><td style="white-space:pre-wrap;word-break:break-word">' + (/^https?:/.test(rec[k]) ? '<a target="_blank" href="' + esc(rec[k]) + '">' + esc(rec[k]) + '</a>' : /^0x[0-9a-fA-F]{40}$/.test(rec[k]) ? addr(rec[k]) : esc(rec[k])) + '</td></tr>').join('');
  const al = getAddress(resolved);
  const account = rec['agent-account'] && /^0x[0-9a-fA-F]{40}$/.test(rec['agent-account']) ? getAddress(rec['agent-account']) : null;
  if (!account) { $('verify').innerHTML = '<span class="pend">No agent-account record: this name does not describe an Allowance agent.</span>'; throw 0; }
  const A = { address: al, abi: ABI.allowance };
  const read = (fn, args=[]) => pub.readContract({ ...A, functionName: fn, args });
  const [policy, agent, owner, paused, revoked, expiry, available, bal, registered, open] = await Promise.all([
    read('policy'), read('agent'), read('owner'), read('paused'), read('revoked'), read('agentExpiry'), read('available'),
    pub.readContract({ address: D.mockUSDC, abi: ABI.usdc, functionName: 'balanceOf', args: [al] }),
    pub.readContract({ address: D.allowanceFactory, abi: ABI.factory, functionName: 'allowanceOfAgent', args: [account] }), read('openRequests')]);
  const ok = getAddress(agent) === getAddress(account) && getAddress(registered) === al;
  $('verify').innerHTML = ok
    ? '<b class="ok">Verified onchain</b> <span class="muted">· the name resolves to Allowance ' + addr(al) + ' (created by the Allowance factory), and its only spender is the agent account ' + addr(account) + ' named in the records. Owner: ' + addr(owner) + '.</span>'
    : '<b class="err">Mismatch</b> <span class="muted">· the Allowance this name resolves to does not list the agent-account record as its agent. Do not trust this name.</span>';
  if (ok && prefs && prefs.length) {
    const sym = await pub.readContract({ address: prefs[0].token, abi: [{ type:'function', name:'symbol', stateMutability:'view', inputs:[], outputs:[{type:'string'}] }], functionName: 'symbol' }).catch(() => 'tokens');
    $('pay').style.display = '';
    $('pay').innerHTML = '<b>Pay this agent</b> <span class="muted">· send ' + esc(sym) + ' on ' + (prefs[0].chainId === 11155111 ? 'Sepolia' : 'chain ' + prefs[0].chainId) + ' to <span class="mono">' + esc(n) + '</span>. It lands in the agent\\'s Allowance, so it tops up its budget, still under the same limits. (ENSIP-31 payment preference)</span>';
  }
  const p = Array.isArray(policy) ? { dailyCap: policy[0], autoLimit: policy[1], hardCeiling: policy[2], velocityLimit: policy[3] } : policy;
  const status = revoked ? '<b class="err">revoked</b>' : paused ? '<b class="pend">paused</b>' : Date.now()/1000 > Number(expiry) ? '<b class="pend">expired</b>' : '<b class="ok">active</b>';
  $('kv').innerHTML = [['Status', status], ['Spends alone up to', f(p.autoLimit) + ' USDC'], ['Hard ceiling', f(p.hardCeiling) + ' USDC'], ['Daily cap', f(p.dailyCap) + ' USDC'], ['Left today', f(available)], ['Spends per hour', String(p.velocityLimit)], ['Balance', f(bal) + ' mUSDC'], ['Waiting for owner', String(open.length)], ['Access until', new Date(Number(expiry)*1000).toLocaleDateString()]]
    .map(([k,v]) => '<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('');
  const l = await api('/api/allowance/' + al + '/lists');
  const names = await Promise.all(l.payees.map(a => pub.getEnsName({ address: a }).catch(() => null)));
  $('payees').innerHTML = l.payees.map((a, i) => '<tr><td>' + (names[i] ? '<b>' + esc(names[i]) + '</b> ' : '') + addr(a) + '</td></tr>').join('') || '<tr><td class="muted">Nobody: it can only swap.</td></tr>';
  const erc20 = [{ type:'function', name:'symbol', stateMutability:'view', inputs:[], outputs:[{type:'string'}] }];
  const syms = await Promise.all(l.swap_tokens.map(t => pub.readContract({ address: t.token, abi: erc20, functionName: 'symbol' }).catch(() => '?')));
  $('pools').innerHTML = l.swap_tokens.map((t, i) => '<tr><td>' + esc(syms[i]) + ' ' + addr(t.token) + '</td><td class="muted">Uniswap v4 · price floor enforced by the contract</td></tr>').join('') || '<tr><td class="muted">Nothing.</td></tr>';
  const { calls } = await api('/api/blox/permissions/' + account);
  $('calls').innerHTML = calls.flatMap(c => c.targets.map(t => '<tr><td class="mono">' + esc(c.fn) + '</td><td>' + addr(t) + (c.builtin ? ' <span class="muted">its Allowance</span>' : ' <span class="muted">added by the owner</span>') + '</td></tr>')).join('') || '<tr><td class="muted">This agent calls its Allowance with its own key (set up before Bloxchain accounts).</td></tr>';
} catch (e) { if (e) say(e.shortMessage || e.message, 'err'); }`,
  );
}

export const abiJson = () =>
  JSON.stringify({ allowance: allowanceAbi, factory: allowanceFactoryAbi, usdc: mockUSDCAbi, deployments });
