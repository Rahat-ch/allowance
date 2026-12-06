// Allowance brand: CSS theme, logo mark, wordmark, favicon and "Works with" row.
// Visual language follows the bento app: Nunito, soft off-white (#fbfbfb) / near-black (#191919)
// surfaces, charcoal (#3f3f3f) heavy headings, flat #f5f5f5 cards with hairline borders,
// 12px radii, pill chips, and a small set of bright accent colours used sparingly.
//
// Agent icons are SVG paths from Simple Icons (https://simpleicons.org), licensed CC0-1.0.
// The marks themselves remain trademarks of their owners.
//   claude.svg, x.svg, googlegemini.svg, cursor.svg  -> simple-icons@16.39.0
//   openai.svg                                       -> simple-icons@13.21.0 (removed from later releases)
// Simple Icons has no xAI / Grok icon, so Grok is shown with the X mark.

type Agent = { name: string; color: string; path: string; source: string };

// Each colour is from bento's accent palette, so the agents read as one family.
const AGENTS: Agent[] = [
  {
    name: "Claude",
    color: "#e0794f",
    source: "simple-icons@16.39.0 claude.svg, CC0-1.0",
    path: "m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z",
  },
  {
    name: "Codex",
    color: "#0ea5e9",
    source: "simple-icons@13.21.0 openai.svg, CC0-1.0",
    path: "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z",
  },
  {
    name: "Grok",
    color: "#3f3f3f",
    source: "simple-icons@16.39.0 x.svg, CC0-1.0 (no xAI/Grok icon exists in Simple Icons)",
    path: "M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z",
  },
  {
    name: "Gemini",
    color: "#6366f1",
    source: "simple-icons@16.39.0 googlegemini.svg, CC0-1.0",
    path: "M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81",
  },
  {
    name: "Cursor",
    color: "#0ea5e9",
    source: "simple-icons@16.39.0 cursor.svg, CC0-1.0",
    path: "M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23",
  },
];

const INK = "#3f3f3f"; // bento's heavy-heading charcoal
const COIN = "#10b981"; // bento emerald: the shared budget

// A rounded "A" drawn as strokes, so the mark never depends on a loaded font.
const A_GLYPH = (cx: number, cy: number, s: number, w: number, color: string) =>
  `<path d="M${cx - 7.5 * s} ${cy + 9 * s}L${cx} ${cy - 9.5 * s}L${cx + 7.5 * s} ${cy + 9 * s}M${cx - 4.2 * s} ${cy + 3 * s}H${cx + 4.2 * s}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

// The mark: four agents sit on one shared ring (the limit) around a single coin (the budget).
// viewBox 0 0 120 120. Chips sit on the diagonals so the ring reads as a continuous boundary.
function mark(size: number | string) {
  const C = 60;
  const R = 42; // ring radius
  const chipR = 15.5;
  const order = [AGENTS[0], AGENTS[1], AGENTS[3], AGENTS[2]]; // Claude, Codex, Gemini, Grok (clockwise from top-left)
  const angles = [-135, -45, 45, 135];
  const chips = order
    .map((a, i) => {
      const t = (angles[i] * Math.PI) / 180;
      const x = +(C + R * Math.cos(t)).toFixed(2);
      const y = +(C + R * Math.sin(t)).toFixed(2);
      const k = 0.7; // 24-unit icon -> ~17 units
      return `<g><title>${a.name}</title><circle cx="${x}" cy="${y}" r="${chipR}" fill="${a.color}" style="${a.name === "Grok" ? "fill:var(--logo-grok,#3f3f3f);" : ""}stroke:var(--logo-bg,#fbfbfb)" stroke-width="4"/>` +
        `<path transform="translate(${(x - 12 * k).toFixed(2)} ${(y - 12 * k).toFixed(2)}) scale(${k})" fill="#fff" d="${a.path}"/></g>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="${size}" height="${size}" role="img" aria-label="Allowance">` +
    `<circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${INK}" style="stroke:var(--mute,#7a7a7a)" stroke-width="3" stroke-dasharray="0 6.597" stroke-linecap="round" opacity=".3"/>` +
    `<circle cx="${C}" cy="${C}" r="23" fill="${COIN}"/>` +
    `<circle cx="${C}" cy="${C}" r="17.5" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.6"/>` +
    A_GLYPH(C, C + 0.5, 0.9, 4.4, "#fff") +
    chips +
    `</svg>`;
}

export const LOGO_SVG = mark(120);

export const WORDMARK_SVG =
  `<span class="logo">${mark(52)}<span class="logo-word">Allowance</span></span>`;

// Square favicon: at 32px the agent icons would be mush, so they become four coloured dots on the ring.
export const FAVICON_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">` +
  `<rect width="32" height="32" rx="8" fill="#fbfbfb"/>` +
  `<circle cx="16" cy="16" r="9" fill="${COIN}"/>` +
  A_GLYPH(16, 16.3, 0.42, 2.4, "#fff") +
  [[-135, AGENTS[0].color], [-45, AGENTS[1].color], [45, AGENTS[3].color], [135, AGENTS[2].color]]
    .map(([deg, col]) => {
      const t = ((deg as number) * Math.PI) / 180;
      return `<circle cx="${(16 + 11.2 * Math.cos(t)).toFixed(2)}" cy="${(16 + 11.2 * Math.sin(t)).toFixed(2)}" r="3.6" fill="${col}" stroke="#fbfbfb" stroke-width="1.2"/>`;
    })
    .join("") +
  `</svg>`;

/** For a <link rel="icon">: FAVICON_SVG as a data URL. */
export const FAVICON_HREF = "data:image/svg+xml," + encodeURIComponent(FAVICON_SVG);

// "Works with" row: monochrome icons (currentColor), uniform 22px, each with its name.
export const WORKS_WITH_HTML =
  `<div class="works-with"><span class="works-label">Works with</span><ul>` +
  AGENTS.map(
    (a) =>
      `<!-- ${a.name}: ${a.source} --><li><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="${a.path}"/></svg>${a.name}</li>`,
  ).join("") +
  `<li class="more">anything that reads a URL</li></ul></div>`;

export const BRAND_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Nunito:ital,wght@0,400;0,600;0,700;0,800;0,900;1,600&display=swap');
:root{--bg:#fbfbfb;--panel:#f5f5f5;--field:#ffffff;--line:#e5e5e5;--text:#191919;--ink:#3f3f3f;--mute:#7a7a7a;--accent:#10b981;--accent-ink:#0b8a62;--sky:#0ea5e9;--warn:#f59e0b;--bad:#ef4444;--btn:#191919;--btn-text:#fbfbfb;--logo-bg:#fbfbfb;color-scheme:light}
/* Light by default; dark only on request (add class="dark" to <html>). */
:root.dark{--bg:#191919;--panel:#232323;--field:#2b2b2b;--line:#2f2f2f;--text:#e5e5e5;--ink:#e5e5e5;--mute:#9a9a9a;--accent:#10b981;--accent-ink:#34d399;--btn:#e5e5e5;--btn-text:#191919;--logo-bg:#191919;--logo-grok:#5a5a5a;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.6 Nunito,ui-rounded,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:860px;margin:0 auto;padding:40px 20px 80px}
a{color:var(--sky);text-decoration:none;font-weight:600}a:hover{text-decoration:underline}
.mono,code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
code{background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:1px 6px;font-size:.9em}
h1{font-size:44px;line-height:1.08;margin:12px 0 14px;font-weight:900;letter-spacing:-.015em;color:var(--ink)}
h2{font-size:22px;font-weight:800;margin:40px 0 12px;color:var(--ink)}
.tag{display:inline-block;color:var(--mute);font:700 12px/1 Nunito,system-ui,sans-serif;letter-spacing:.22em;text-transform:uppercase}
.sub{color:var(--mute);font-size:19px;font-weight:600;max-width:640px}
.box{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px}
.copy{display:flex;gap:12px;align-items:center}.copy pre{flex:1;margin:0;white-space:pre-wrap;word-break:break-word;font-size:14px}
button{background:var(--btn);color:var(--btn-text);border:0;border-radius:12px;padding:11px 18px;font:700 15px/1.2 Nunito,system-ui,sans-serif;cursor:pointer;transition:transform .08s,opacity .15s}
button:hover{opacity:.88}button:active{transform:scale(.98)}
button.ghost{background:var(--panel);color:var(--text);border:1px solid var(--line)}
button.bad{background:var(--bad);color:#fff}
button:disabled{opacity:.45;cursor:default;transform:none}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
.step{font-weight:600;color:var(--text)}
.step b{display:grid;width:max-content;place-items:center;min-width:30px;height:30px;padding:0 8px;margin:0 0 10px;border-radius:999px;background:var(--accent);color:#fff;font:800 13px/1 Nunito,system-ui,sans-serif}
.grid .step:nth-child(4n+2) b{background:var(--sky)}.grid .step:nth-child(4n+3) b{background:#6366f1}.grid .step:nth-child(4n+4) b{background:#ec4899}
label{display:block;color:var(--mute);font-size:13px;font-weight:700;margin-bottom:6px}
input,textarea{width:100%;background:var(--field)!important;color:var(--text)!important;border:1px solid var(--line)!important;border-radius:10px!important;padding:10px 12px;font:14px ui-monospace,SFMono-Regular,Menlo,monospace}
input:focus,textarea:focus{outline:2px solid var(--sky);outline-offset:1px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.muted{color:var(--mute)}.ok{color:var(--accent-ink);font-weight:700}.err{color:var(--bad);font-weight:700}.pend{color:var(--warn);font-weight:700}
table{width:100%;border-collapse:collapse}td,th{padding:10px 8px;border-bottom:1px solid var(--line);text-align:left;font-size:14px}th{color:var(--mute);font-weight:700;font-size:12px;letter-spacing:.08em;text-transform:uppercase}
.theme{position:fixed;top:14px;right:14px;z-index:60;width:40px;height:40px;padding:0;border-radius:999px;background:var(--field);color:var(--text);border:1px solid var(--mute);box-shadow:0 2px 10px rgba(0,0,0,.12);font-size:19px;line-height:1}.theme .moon{display:none}:root.dark .theme .sun{display:none}:root.dark .theme .moon{display:inline}
.toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);width:min(560px,calc(100% - 32px));background:var(--panel);border:2px solid var(--sky);border-radius:14px;padding:16px 18px;box-shadow:0 12px 34px rgba(0,0,0,.35);z-index:50;display:none}
.toast .t1{font:800 12px/1 Nunito,system-ui,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:var(--sky);margin-bottom:8px}.toast h3{margin:0 0 6px;font-size:18px}.toast p{margin:0;color:var(--ink);font-size:14px;line-height:1.45}.toast .cost{margin-top:10px;font-size:13px;font-weight:700}
.spin{display:inline-block;width:14px;height:14px;border:2px solid var(--line);border-top-color:var(--sky);border-radius:50%;animation:spin .8s linear infinite;vertical-align:-2px;margin-right:8px}@keyframes spin{to{transform:rotate(360deg)}}
.toast.busy{overflow:hidden}.toast.busy::after{content:'';position:absolute;left:-40%;bottom:0;height:3px;width:40%;background:var(--sky);animation:slide 1.3s ease-in-out infinite}@keyframes slide{to{left:100%}}
ol.steps li.waiting b{background:transparent!important;border:3px solid var(--line);border-top-color:var(--sky);color:transparent!important;animation:spin .8s linear infinite}
@media (prefers-reduced-motion:reduce){.spin,ol.steps li.waiting b{animation-duration:2.4s}.toast.busy::after{animation-duration:3s}}
ol.steps{margin:14px 0;padding:0;list-style:none;display:grid;gap:8px}ol.steps li{display:flex;gap:12px;align-items:flex-start;background:var(--field);border:1px solid var(--line);border-radius:12px;padding:10px 14px;font-size:14px}ol.steps li b{display:grid;place-items:center;flex:0 0 26px;height:26px;border-radius:999px;background:var(--line);color:var(--text);font:800 12px/1 Nunito,system-ui,sans-serif}ol.steps li.active{border-color:var(--sky);box-shadow:0 0 0 1px var(--sky)}ol.steps li.active b{background:var(--sky);color:#fff}ol.steps li.done b{background:var(--accent);color:#fff}ol.steps li span{color:var(--mute)}ol.steps li strong{color:var(--text)}
.kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.kv div{background:var(--field);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.kv span{display:block;color:var(--mute);font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
.kv strong{font:800 20px/1.3 Nunito,system-ui,sans-serif;color:var(--ink);word-break:break-all}
footer{margin-top:64px;padding-top:20px;border-top:1px solid var(--line);color:var(--mute);font-size:13px;font-weight:600}
.logo{display:inline-flex;align-items:center;gap:10px;color:var(--ink)}
.logo svg{flex:none}
.logo-word{font:900 26px/1 Nunito,ui-rounded,system-ui,sans-serif;letter-spacing:-.01em}
.hero-mark{display:block;margin:8px 0 4px}
.works-with{margin:28px 0 8px}
.works-label{display:block;color:var(--mute);font:700 12px/1 Nunito,system-ui,sans-serif;letter-spacing:.22em;text-transform:uppercase;margin-bottom:12px}
.works-with ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.works-with li{display:inline-flex;align-items:center;gap:8px;padding:7px 14px 7px 10px;border-radius:999px;background:var(--panel);border:1px solid var(--line);color:var(--ink);font-weight:700;font-size:14px}
.works-with li svg{width:18px;height:18px;flex:none}
.works-with li.more{color:var(--mute);font-weight:600;padding-left:14px}
`;
