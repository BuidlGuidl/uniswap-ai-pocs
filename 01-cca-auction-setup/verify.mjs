// CCA auction setup: checks the uniswap-cca configurator / deployer flow against the Ethereum Mainnet
// CCA Factory with read-only eth_call at a pinned block. No transaction is sent.
//   1. The supply-schedule MCP (logic.py generate_schedule(86400)) returns blockDeltas summing to 86,401,
//      while its total release is exactly 10,000,000 MPS.
//   2. configurator/SKILL.md:156 sets endBlock = startBlock + auctionBlocks (86,400) and claimBlock = endBlock.
//      The Factory rejects that pairing with InvalidEndBlockGivenStepData; endBlock = startBlock + 86,401 is accepted.
//   3. The literal `cast abi-encode "(address,...)"` command in deployer/SKILL.md:242 does not parse.
//   4. Footnote: of the two natural repairs of that command, the flat `f(address,...)` form reverts with an
//      ERC-20 currency (USDC); the single-tuple `f((address,...))` form is accepted.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Pinned so block numbers and returned addresses are identical on every run.
// Block 26631000 = 2026-12-14 20:46:23 UTC. A pinned block needs an RPC that serves historical state.
const RPC = process.env.ETH_RPC_URL || 'https://mainnet.gateway.tenderly.co';
const BLOCK = Number(process.env.ETH_BLOCK || 26631000);
const BLOCK_TAG = '0x' + BLOCK.toString(16);
const FACTORY = '0xCCccCcCAE7503Cac057829BF2811De42E16e0bD5';
const UNI_TOKEN = '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const ZERO = '0x0000000000000000000000000000000000000000';
const RECIPIENT = '0x1111111111111111111111111111111111111111';
const SALT = '0x' + '00'.repeat(32);

const castBin = process.platform === 'win32' ? 'cast.exe' : 'cast';
const pythonBin = process.platform === 'win32' ? 'python' : 'python3';

function cast(args) {
  return execFileSync(castBin, args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}

// Returns the JSON-RPC response. Throws on HTTP errors and on JSON-RPC errors that are not an execution revert
// (code 3), so rate limits or missing historical state can never be mistaken for a revert.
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

console.log('=== 01 CCA auction setup: uniswap-cca vs Ethereum Mainnet CCA Factory ===\n');
console.log('RPC:', RPC);
console.log('Block:', BLOCK, '(pinned)');
console.log('Factory:', FACTORY, '\n');

// 1. Upstream logic.py generate_schedule(86400) (copied verbatim from 989dbafd, see logic_upstream.py)
const pyOut = execFileSync(
  pythonBin,
  [
    '-I',
    '-c',
    'import json, sys; sys.path.insert(0, sys.argv[1]); import logic_upstream as L; s = L.generate_schedule(86400); print(json.dumps({"steps": len(s), "totalBlocks": sum(x["blockDelta"] for x in s), "totalMps": sum(x["mps"]*x["blockDelta"] for x in s), "encoded": L.encode_supply_schedule(s)}))',
    __dirname,
  ],
  { encoding: 'utf8' }
).trim();
const sched = JSON.parse(pyOut);
console.log('[1] logic.py generate_schedule(86400):', {
  steps: sched.steps,
  totalBlocks: sched.totalBlocks,
  totalMps: sched.totalMps,
});
assert.equal(sched.totalMps, 10_000_000, 'Total release should be exactly 10,000,000 MPS');
assert.equal(sched.totalBlocks, 86401, 'Expected the blockDeltas to sum to 86,401');
console.log('    Total release is 10,000,000 MPS (what the suite\'s JS assertion checks).');
console.log('    The blockDeltas sum to 86,401 for a requested 86,400 blocks.\n');

const startBlock = BLOCK + 1000;
const endBlockSkill = startBlock + 86400; // configurator/SKILL.md:156 (no prebid)
const endBlockSchedule = startBlock + 86401; // what the schedule spans
const floorPrice = (1n << 96n).toString();
const tickSpacing = (1n << 96n).toString();
const tokenAmount = (1000n * 10n ** 18n).toString();

function tupleArgs(currency, endBlock) {
  // configurator/SKILL.md:156: claimBlock = endBlock
  const claimBlock = endBlock;
  return [currency, RECIPIENT, RECIPIENT, String(startBlock), String(endBlock), String(claimBlock), tickSpacing, ZERO, floorPrice, '0', sched.encoded];
}

function encodeTupleParams(currency, endBlock) {
  // Single tuple, matching abi.decode(configData, (AuctionParameters))
  return cast([
    'abi-encode',
    'f((address,address,address,uint64,uint64,uint64,uint256,address,uint256,uint128,bytes))',
    `(${tupleArgs(currency, endBlock).join(',')})`,
  ]);
}

function encodeFlatParams(currency, endBlock) {
  // Flat (non-tuple) list of the same 11 fields
  return cast([
    'abi-encode',
    'f(address,address,address,uint64,uint64,uint64,uint256,address,uint256,uint128,bytes)',
    ...tupleArgs(currency, endBlock),
  ]);
}

function callInitDist(configData) {
  const calldata = cast([
    'calldata',
    'initializeDistribution(address,uint256,bytes,bytes32)',
    UNI_TOKEN,
    tokenAmount,
    configData,
    SALT,
  ]);
  return rpc('eth_call', [{ to: FACTORY, data: calldata }, BLOCK_TAG]);
}

// 2. endBlock = startBlock + 86400 (SKILL.md:156) vs startBlock + 86401
const skillEndRes = await callInitDist(encodeTupleParams(ZERO, endBlockSkill));
const errData = skillEndRes.error?.data || '';
const expectedSel = cast(['sig', 'InvalidEndBlockGivenStepData(uint64,uint64)']);
console.log('[2] eth_call with endBlock = startBlock + 86400 and claimBlock = endBlock (configurator/SKILL.md:156):');
console.log('    Revert data:', errData);
assert.ok(errData.startsWith(expectedSel), `Expected InvalidEndBlockGivenStepData (${expectedSel}), got ${JSON.stringify(skillEndRes)}`);
const stepEndBlock = Number(BigInt('0x' + errData.slice(10, 74)));
const configuredEndBlock = Number(BigInt('0x' + errData.slice(74, 138)));
console.log(`    Decoded InvalidEndBlockGivenStepData(${stepEndBlock}, ${configuredEndBlock})`);
assert.equal(stepEndBlock, endBlockSchedule, 'Expected the step data to end at startBlock + 86401');
assert.equal(configuredEndBlock, endBlockSkill, 'Expected the configured endBlock to be startBlock + 86400');

const scheduleEndRes = await callInitDist(encodeTupleParams(ZERO, endBlockSchedule));
assert.ok(
  scheduleEndRes.result && scheduleEndRes.result.startsWith('0x') && scheduleEndRes.result.length === 66,
  `Expected an auction address, got ${JSON.stringify(scheduleEndRes)}`
);
console.log('    With endBlock = startBlock + 86401: accepted, returns auction 0x' + scheduleEndRes.result.slice(26) + '\n');

// 3. Literal `cast abi-encode "(address,...)"` from deployer/SKILL.md:242
let cliErr = '';
try {
  cast([
    'abi-encode',
    '(address,address,address,uint64,uint64,uint64,uint256,address,uint256,uint128,bytes)',
    ...tupleArgs(ZERO, endBlockSchedule),
  ]);
} catch (e) {
  cliErr = (e.stderr || e.message || '').trim();
}
assert.match(cliErr, /could not parse/i, 'Expected the literal deployer/SKILL.md:242 command to fail with "could not parse"');
console.log('[3] EXPECTED: the literal command in deployer/SKILL.md:242 fails to parse:');
console.log('   ', cliErr.split('\n')[0] + '\n');

// 4. Footnote: the two natural repairs of that command
const flatEthRes = await callInitDist(encodeFlatParams(ZERO, endBlockSchedule));
const flatUsdcRes = await callInitDist(encodeFlatParams(USDC, endBlockSchedule));
const tupleUsdcRes = await callInitDist(encodeTupleParams(USDC, endBlockSchedule));
console.log('[4] Footnote, repairs of the SKILL.md:242 command:');
console.log(
  '    Flat f(address,...) + native ETH (address(0)): ' +
    (flatEthRes.result ? 'accepted (the zero address happens to decode as a valid offset) -> 0x' + flatEthRes.result.slice(26) : JSON.stringify(flatEthRes.error))
);
console.log('    Flat f(address,...) + USDC: ' + (flatUsdcRes.error ? `reverts (code ${flatUsdcRes.error.code}, data ${flatUsdcRes.error.data})` : 'accepted'));
console.log('    Tuple f((address,...)) + USDC: ' + (tupleUsdcRes.result ? 'accepted -> 0x' + tupleUsdcRes.result.slice(26) : JSON.stringify(tupleUsdcRes.error)));
assert.ok(flatEthRes.result && flatEthRes.result.length === 66, 'Expected flat encoding with address(0) to be accepted');
assert.ok(
  flatUsdcRes.error && flatUsdcRes.error.code === 3 && flatUsdcRes.error.data === '0x',
  `Expected flat encoding with USDC to revert without data (code 3, data 0x), got ${JSON.stringify(flatUsdcRes)}`
);
assert.ok(tupleUsdcRes.result && tupleUsdcRes.result.length === 66, 'Expected tuple encoding with USDC to be accepted');

console.log('\nALL CHECKS MATCHED THE EXPECTED RESULTS.');
