// SDK multi-hop: checks v4-sdk-integration SKILL.md (L94, L99-100, L220-221) and its eval
// (promptfoo.yaml L66, cases/multi-hop-swap.md L14 and L23) against the latest published @uniswap/v4-sdk@2.4.7.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const v4 = require('@uniswap/v4-sdk');
const { Token, Ether, Percent } = require('@uniswap/sdk-core');
const { TickMath } = require('@uniswap/v3-sdk');

const { Actions, V4Planner, V4PositionManager, Pool, Position } = v4;

const ZERO = '0x0000000000000000000000000000000000000000';
const USDC = new Token(1, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 6, 'USDC');
const UNI = new Token(1, '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984', 18, 'UNI');
const ETH = Ether.onChain(1);

console.log('=== 04 SDK multi-hop: v4-sdk-integration vs @uniswap/v4-sdk@2.4.7 ===\n');

// 1. SKILL.md:94 imports `encodeMultihopExactInPath` from '@uniswap/v4-sdk',
//    and evals/suites/v4-sdk-integration/promptfoo.yaml:66 asserts `contains: encodeMultihopExactInPath`.
//    The Uniswap docs multi-hop guide defines a helper with that name locally; the SDK has never exported it
//    (none of the 83 published versions, 1.0.0 to 2.4.7).
console.log('[1] typeof v4.encodeMultihopExactInPath =', typeof v4.encodeMultihopExactInPath);
assert.equal(typeof v4.encodeMultihopExactInPath, 'undefined', 'Expected encodeMultihopExactInPath not to exist in @uniswap/v4-sdk');
console.log('    encodeMultihopExactInPath is not exported by @uniswap/v4-sdk@2.4.7, so the import in SKILL.md:94 is undefined.\n');

// 2. SKILL.md:100 omits required `currencyIn` in SWAP_EXACT_IN action params.
const path = [
  { intermediateCurrency: ZERO, fee: 500, tickSpacing: 10, hooks: ZERO, hookData: '0x' },
  { intermediateCurrency: UNI.address, fee: 3000, tickSpacing: 60, hooks: ZERO, hookData: '0x' },
];

let swapErr;
try {
  new V4Planner().addAction(Actions.SWAP_EXACT_IN, [{ path, amountIn: '1000000', amountOutMinimum: '1' }]).finalize();
} catch (e) {
  swapErr = e;
}
assert.ok(swapErr, 'Expected SKILL.md:100 SWAP_EXACT_IN call without currencyIn to throw');
assert.match(String(swapErr.message), /currencyIn/, 'Expected the error to be about the missing currencyIn');
console.log('[2] SKILL.md:100 addAction(SWAP_EXACT_IN, [{ path, amountIn, amountOutMinimum }])');
console.log('    Throws:', String(swapErr.message).split('\n')[0]);

const fixedSwap = new V4Planner()
  .addAction(Actions.SWAP_EXACT_IN, [{ currencyIn: USDC.address, path, amountIn: '1000000', amountOutMinimum: '1' }])
  .finalize();
assert.ok(typeof fixedSwap === 'string' && fixedSwap.startsWith('0x'));
console.log('    With currencyIn (as in the docs guide): encodes ->', fixedSwap.slice(0, 42) + '...\n');

// 3. SKILL.md:220-221 documents wrong signatures for collectCallParameters and createCallParameters.
const tick = 200000 - (200000 % 10);
const pool = new Pool(ETH, USDC, 500, 10, ZERO, TickMath.getSqrtRatioAtTick(-tick).toString(), '1000000000000000000', -tick);
const position = new Position({ pool, liquidity: '1000000000000', tickLower: -tick - 100, tickUpper: -tick + 100 });
const opts = {
  slippageTolerance: new Percent(50, 10_000),
  deadline: '9999999999',
  tokenId: '1',
  recipient: '0x1111111111111111111111111111111111111111',
  hookData: '0x',
};

let collectErr;
try {
  V4PositionManager.collectCallParameters(opts);
} catch (e) {
  collectErr = e;
}
assert.ok(collectErr, 'Expected SKILL.md:220 collectCallParameters(options) to throw');
assert.match(String(collectErr.message), /tokenId/, 'Expected the error to come from reading options.tokenId off the wrong argument');
console.log('[3] SKILL.md:220 V4PositionManager.collectCallParameters(options)');
console.log('    Throws:', String(collectErr.message).split('\n')[0]);
const fixedCollect = V4PositionManager.collectCallParameters(position, opts);
assert.ok(fixedCollect.calldata.startsWith('0x'));
console.log('    collectCallParameters(position, options), the SDK signature: encodes ->', fixedCollect.calldata.slice(0, 42) + '...\n');

let createErr;
try {
  V4PositionManager.createCallParameters(position, opts);
} catch (e) {
  createErr = e;
}
assert.ok(createErr, 'Expected SKILL.md:221 createCallParameters(position, options) to throw');
assert.match(String(createErr.message), /currency0/, 'Expected the error to be about a missing poolKey.currency0');
console.log('[4] SKILL.md:221 V4PositionManager.createCallParameters(position, options)');
console.log('    Throws:', String(createErr.message).split('\n')[0]);
// In the SDK, createCallParameters(poolKey, sqrtPriceX96) only initializes a pool. A new position is minted with
// addCallParameters(position, MintOptions), i.e. options with a `recipient` and no `tokenId`.
const mintOpts = {
  slippageTolerance: new Percent(50, 10_000),
  deadline: '9999999999',
  recipient: '0x1111111111111111111111111111111111111111',
  hookData: '0x',
  useNative: ETH,
};
const fixedMint = V4PositionManager.addCallParameters(position, mintOpts);
assert.ok(fixedMint.calldata.startsWith('0x'));
console.log('    addCallParameters(position, MintOptions), the SDK way to create a position: encodes ->', fixedMint.calldata.slice(0, 42) + '...\n');

console.log('ALL CHECKS MATCHED THE EXPECTED RESULTS.');
