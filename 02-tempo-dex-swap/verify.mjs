// Tempo DEX swap: checks the on-Tempo swap step of the pay-with-any-token skill (SKILL.md:364-407)
// against Tempo Mainnet (chain 4217) with read-only eth_call at a pinned block. No transaction is sent.
//   1. Report only: whether the skill's TEMPO_RPC_URL host (rpc.presto.tempo.xyz, SKILL.md:368) resolves in DNS.
//      It did not on 2026-12-14 UTC. This step never fails the script.
//   2. The skill's swap call, swap(address,address,uint256) (SKILL.md:398-399), sent to the Stablecoin DEX
//      0xdec0...0000, reverts with UnknownFunctionSelector(0xdf791e50): the DEX has no such function.
//      The same call at block 13900000 (2026-04-09 UTC, the day before the PR that added the call to the skill,
//      Uniswap/uniswap-ai#97, was opened) reverts the same way.
//   3. For contrast, swapExactAmountOut / swapExactAmountIn(address,address,uint128,uint128) with the same
//      tokens are recognized by the DEX: at the pinned block they revert with InsufficientLiquidity() and
//      InsufficientBalance(uint256,uint256,address), not with UnknownFunctionSelector.
//   4. Positive control: quoteSwapExactAmountOut(address,address,uint128), a DEX function, returns a quote at
//      the pinned block for pathUSD -> USDC.e. In the direction used in 2 and 3 (USDC.e -> pathUSD) it reverts
//      with InsufficientLiquidity(), which is why swapExactAmountOut in 3 fails on liquidity.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import dns from 'node:dns/promises';

const SKILL_RPC_HOST = 'rpc.presto.tempo.xyz';
const RPC = process.env.TEMPO_RPC_URL || 'https://rpc.tempo.xyz';
// Block 53873000 = 2026-12-14 22:40:34 UTC. Pinned so results are identical on every run.
const BLOCK = Number(process.env.TEMPO_BLOCK || 53873000);
const BLOCK_TAG = '0x' + BLOCK.toString(16);
// Block 13900000 = 2026-04-09 18:56:53 UTC. Uniswap/uniswap-ai#97, which added the swap call to the skill,
// was opened on 2026-04-10 UTC and merged on 2026-04-27 UTC.
const HISTORY_BLOCK = 13900000;
const DEX = '0xdec0000000000000000000000000000000000000'; // SKILL.md:369
const USDC_E = '0x20C000000000000000000000b9537d11c60E8b50'; // USDC.e on Tempo (SKILL.md:512)
const PATH_USD = '0x20c0000000000000000000000000000000000000'; // pathUSD on Tempo (SKILL.md:511)
const FROM = '0x1111111111111111111111111111111111111111';
const AMOUNT = '1000000'; // 1 unit of a 6-decimal stablecoin

const castBin = process.platform === 'win32' ? 'cast.exe' : 'cast';
function cast(args) {
  return execFileSync(castBin, args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}

// Returns the JSON-RPC response. Throws on HTTP errors and on JSON-RPC errors that are not an execution revert
// (code 3), so rate limits or missing state can never be mistaken for a revert.
async function rpc(method, params) {
  const r = await fetch(RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!r.ok) throw new Error(`RPC HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  if (j.error && j.error.code !== 3) throw new Error(`RPC error (not a revert): ${JSON.stringify(j.error)}`);
  return j;
}

function ethCall(data, blockTag = BLOCK_TAG) {
  return rpc('eth_call', [{ from: FROM, to: DEX, data }, blockTag]);
}

console.log('=== 02 Tempo DEX swap: pay-with-any-token vs Tempo Mainnet ===\n');

// 1. DNS for the skill's RPC host (report only, checked at run time)
console.log(`[1] DNS lookup of ${SKILL_RPC_HOST} (SKILL.md:368):`);
try {
  const addrs = await dns.lookup(SKILL_RPC_HOST, { all: true });
  console.log('    Resolves now (it did not on 2026-12-14 UTC):', addrs.map((a) => a.address).join(', '));
} catch (e) {
  if (e.code === 'ENOTFOUND') console.log('    ENOTFOUND: does not resolve.');
  else console.log(`    NOT CHECKED (DNS error ${e.code}).`);
}
console.log('    The rest of this script uses', RPC, '\n');

const chainId = Number(BigInt((await rpc('eth_chainId', [])).result));
console.log('Chain ID:', chainId, '| Block:', BLOCK, '(pinned)\n');
assert.equal(chainId, 4217, 'Expected Tempo Mainnet (4217)');

// 2. The skill's call
const skillSig = 'swap(address,address,uint256)';
const skillSel = cast(['sig', skillSig]);
const unknownSel = cast(['sig', 'UnknownFunctionSelector(bytes4)']);
const skillCalldata = cast(['calldata', skillSig, USDC_E, PATH_USD, AMOUNT]);
const skillRes = await ethCall(skillCalldata);
const skillData = skillRes.error?.data || '';
console.log(`[2] eth_call ${skillSig} (selector ${skillSel}) on ${DEX}:`);
console.log('    Revert data:', skillData);
assert.ok(skillData.startsWith(unknownSel), `Expected UnknownFunctionSelector (${unknownSel}), got ${JSON.stringify(skillRes)}`);
assert.equal(skillData.slice(10, 18), skillSel.slice(2), 'Expected the rejected selector to be the skill\'s swap selector');
console.log(`    = UnknownFunctionSelector(${skillSel}): the DEX does not implement the skill's swap function.`);

// Same call before the swap line was added to the skill
const historyRes = await ethCall(skillCalldata, '0x' + HISTORY_BLOCK.toString(16));
assert.equal(
  historyRes.error?.data,
  skillData,
  `Expected the same UnknownFunctionSelector revert at block ${HISTORY_BLOCK}, got ${JSON.stringify(historyRes)}`
);
console.log(`    Same call at block ${HISTORY_BLOCK} (2026-04-09 UTC, before the call was added to the skill): same revert.\n`);

// 3. Contrast: the DEX's own swap functions are recognized
console.log('[3] Same tokens, DEX swap functions with (address,address,uint128,uint128):');
const contrast = [
  { sig: 'swapExactAmountOut(address,address,uint128,uint128)', last: '2000000', err: 'InsufficientLiquidity()' },
  { sig: 'swapExactAmountIn(address,address,uint128,uint128)', last: '1', err: 'InsufficientBalance(uint256,uint256,address)' },
];
for (const c of contrast) {
  const res = await ethCall(cast(['calldata', c.sig, USDC_E, PATH_USD, AMOUNT, c.last]));
  const data = res.error?.data || '';
  const errSel = cast(['sig', c.err]);
  console.log(`    ${c.sig}: ${res.error ? res.error.message : 'no revert'}`);
  assert.ok(data.startsWith(errSel), `Expected ${c.err} (${errSel}), got ${JSON.stringify(res)}`);
  console.log(`      revert data starts with ${errSel} = ${c.err}`);
}
console.log('    Both are recognized: they fail on liquidity or balance, not on the selector.\n');

// 4. Positive control: a DEX function that returns a result at the pinned block
const quoteSig = 'quoteSwapExactAmountOut(address,address,uint128)';
console.log(`[4] Positive control, ${quoteSig} for ${AMOUNT} out:`);
const quoteSameDirRes = await ethCall(cast(['calldata', quoteSig, USDC_E, PATH_USD, AMOUNT]));
const liquiditySel = cast(['sig', 'InsufficientLiquidity()']);
assert.ok(
  (quoteSameDirRes.error?.data || '').startsWith(liquiditySel),
  `Expected InsufficientLiquidity() (${liquiditySel}) for USDC.e -> pathUSD, got ${JSON.stringify(quoteSameDirRes)}`
);
console.log('    USDC.e -> pathUSD (the direction in [2] and [3]): reverts with InsufficientLiquidity().');
const quoteRes = await ethCall(cast(['calldata', quoteSig, PATH_USD, USDC_E, AMOUNT]));
assert.ok(
  quoteRes.result && BigInt(quoteRes.result) > 0n,
  `Expected a quote for pathUSD -> USDC.e, got ${JSON.stringify(quoteRes)}`
);
console.log(`    pathUSD -> USDC.e: returns ${BigInt(quoteRes.result)} (the input quoted for ${AMOUNT} out).`);
console.log('    The DEX answers its own functions. Only the skill\'s selector is unknown.\n');

console.log('ALL CHECKS MATCHED THE EXPECTED RESULTS.');
