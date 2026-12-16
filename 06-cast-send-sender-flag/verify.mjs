// `cast send --sender`: checks the signing flags the skills put on `cast send` commands against Foundry's CLI.
// Nothing is signed or sent: cast rejects the argument while parsing, before it reads a keystore or opens the RPC.
//   1. The exact command in uniswap-cca deployer/SKILL.md:344 (`cast send ... --account deployer --sender ...`)
//      fails with "unexpected argument '--sender'".
//   2. The first command of the permissioned-pools walkthrough (references/step-walkthrough.md:34-40) fails the
//      same way. 12 `cast send` commands in that file carry `--account deployer --sender`.
//   3. Scope: `forge script` does accept `--sender` (used at deployer/SKILL.md:114, 138, 330, 336), and
//      `cast send` takes the sender from `--account` or `--from`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const castBin = process.platform === 'win32' ? 'cast.exe' : 'cast';
const forgeBin = process.platform === 'win32' ? 'forge.exe' : 'forge';
// Placeholder values. 127.0.0.1:1 is never reached, because argument parsing fails first.
const env = {
  RPC_URL: 'http://127.0.0.1:1',
  AUCTION_ADDRESS: '0x0000000000000000000000000000000000000001',
  FACTORY_ADDRESS: '0x0000000000000000000000000000000000000002',
  DEPLOYER_ADDRESS: '0x000000000000000000000000000000000000dEaD',
  PERMISSIONED_TOKEN: '0x0000000000000000000000000000000000000003',
  ADAPTER_OWNER: '0x0000000000000000000000000000000000000004',
  ALLOWLIST_CHECKER: '0x0000000000000000000000000000000000000005',
};

function run(bin, args) {
  const r = spawnSync(bin, args, { encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}

console.log('=== 06 `cast send --sender` vs', run(castBin, ['--version']).out.split('\n')[0], '===\n');

// 1. deployer/SKILL.md:344, verbatim apart from the placeholder values
const cca = run(castBin, [
  'send', env.AUCTION_ADDRESS, 'onTokensReceived()',
  '--rpc-url', env.RPC_URL, '--account', 'deployer', '--sender', env.DEPLOYER_ADDRESS,
]);
console.log('[1] uniswap-cca deployer/SKILL.md:344');
console.log('    cast send "$AUCTION_ADDRESS" "onTokensReceived()" --rpc-url "$RPC_URL" --account deployer --sender "$DEPLOYER_ADDRESS"');
console.log('    exit', cca.status, '->', cca.out.split('\n')[0]);
assert.notEqual(cca.status, 0);
assert.match(cca.out, /unexpected argument '--sender'/);

// 2. permissioned-pools references/step-walkthrough.md:34-40, verbatim apart from the placeholder values
const pp = run(castBin, [
  'send', env.FACTORY_ADDRESS, 'createPermissionsAdapter(address,address,address)',
  env.PERMISSIONED_TOKEN, env.ADAPTER_OWNER, env.ALLOWLIST_CHECKER,
  '--rpc-url', env.RPC_URL, '--account', 'deployer', '--sender', env.DEPLOYER_ADDRESS,
]);
console.log('\n[2] uniswap-permissioned-pools references/step-walkthrough.md:34-40 (createPermissionsAdapter)');
console.log('    exit', pp.status, '->', pp.out.split('\n')[0]);
assert.notEqual(pp.status, 0);
assert.match(pp.out, /unexpected argument '--sender'/);

// 3. Scope of the claim
const forgeHelp = run(forgeBin, ['script', '--help']).out;
const castHelp = run(castBin, ['send', '--help']).out;
const forgeHasSender = /^\s+--sender <ADDRESS>/m.test(forgeHelp);
const castHasSender = /^\s+--sender </m.test(castHelp);
const castHasFrom = /--from <ADDRESS>/.test(castHelp);
console.log('\n[3] Scope: forge script --sender:', forgeHasSender, '| cast send --sender:', castHasSender, '| cast send --from:', castHasFrom);
assert.equal(forgeHasSender, true);
assert.equal(castHasSender, false);
assert.equal(castHasFrom, true);
console.log('    Only `cast send` is affected. With --account, cast derives the sender from the keystore.\n');

console.log('ALL CHECKS MATCHED THE EXPECTED RESULTS.');
