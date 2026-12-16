// OZ MCP hook tool: spawns the published @openzeppelin/contracts-mcp@0.8.1 locally over stdio and checks
// v4-hook-generator SKILL.md and its eval against it. It also lists the tools of OpenZeppelin's hosted server.
//   [1] The only hook tool is `uniswap-hooks`; `generate_hook` (SKILL.md:190) is not found. The hosted server's
//       tools/list is also exactly ['uniswap-hooks'] (reported as NOT CHECKED if the server is unreachable).
//   [2] `inputs: {}` (SKILL.md:185, 236) fails schema validation.
//   [3] Omitting `inputs` (SKILL.md:185, 236) fails schema validation.
//   [4] AntiSandwichHook ignores `blockNumberOffset: 2` and `maxAbsTickDelta: 50` and enables
//       `afterSwap: true` + `afterSwapReturnDelta: true` (the eval rubric expects `beforeSwap` only).
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const HOSTED_URL = 'https://mcp.openzeppelin.com/contracts/uniswap-hooks/mcp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliPath = path.join(__dirname, 'node_modules', '@openzeppelin', 'contracts-mcp', 'dist', 'cli.js');

const transport = new StdioClientTransport({ command: process.execPath, args: [cliPath] });
const client = new Client({ name: 'oz-mcp-hook-tool-poc', version: '1.0.0' });
await client.connect(transport);

try {
  console.log('=== 05 OZ MCP hook tool: v4-hook-generator vs @openzeppelin/contracts-mcp@0.8.1 (local stdio) ===\n');

  // 1. Tool name check
  const tools = (await client.listTools()).tools.map((t) => t.name);
  const hookTools = tools.filter((n) => /hook/i.test(n));
  console.log('[1] Exposed hook tools:', hookTools, '| generate_hook present:', tools.includes('generate_hook'));
  assert.deepEqual(hookTools, ['uniswap-hooks'], 'Expected uniswap-hooks to be the only hook tool');
  assert.equal(tools.includes('generate_hook'), false, 'Expected generate_hook NOT to exist');

  const onlyBeforeSwap = Object.fromEntries(
    [
      'beforeInitialize',
      'afterInitialize',
      'beforeAddLiquidity',
      'beforeRemoveLiquidity',
      'afterAddLiquidity',
      'afterRemoveLiquidity',
      'beforeSwap',
      'afterSwap',
      'beforeDonate',
      'afterDonate',
      'beforeSwapReturnDelta',
      'afterSwapReturnDelta',
      'afterAddLiquidityReturnDelta',
      'afterRemoveLiquidityReturnDelta',
    ].map((k) => [k, k === 'beforeSwap'])
  );

  const baseArgs = {
    hook: 'BaseHook',
    name: 'MyHook',
    pausable: false,
    currencySettler: true,
    safeCast: true,
    transientStorage: false,
    shares: { options: false },
    permissions: onlyBeforeSwap,
    access: 'ownable',
    info: { license: 'MIT' },
  };

  async function tryCall(name, args) {
    try {
      const res = await client.callTool({ name, arguments: args });
      const text = res.content.map((c) => c.text || '').join('\n');
      return { thrown: false, isError: Boolean(res.isError), text };
    } catch (e) {
      return { thrown: true, isError: true, text: String(e.message || e) };
    }
  }

  // Call non-existent `generate_hook`
  const r1 = await tryCall('generate_hook', { ...baseArgs, inputs: { blockNumberOffset: 1, maxAbsTickDelta: 100 } });
  console.log('    Calling generate_hook -> error:', r1.text.split('\n')[0]);
  assert.ok(r1.isError && /not found/i.test(r1.text), 'Expected Tool generate_hook not found');
  console.log('    generate_hook fails with tool-not-found.');

  // 1b. Hosted server (network; reported as not checked if unreachable)
  try {
    const hosted = new Client({ name: 'oz-mcp-hook-tool-poc', version: '1.0.0' });
    await hosted.connect(new StreamableHTTPClientTransport(new URL(HOSTED_URL)));
    const hostedTools = (await hosted.listTools()).tools.map((t) => t.name);
    await hosted.close();
    console.log('    Hosted server', HOSTED_URL, 'tools/list:', hostedTools);
    assert.deepEqual(hostedTools, ['uniswap-hooks'], 'Expected the hosted server to list only uniswap-hooks');
    assert.equal(hostedTools.includes('generate_hook'), false, 'Expected generate_hook NOT on the hosted server');
  } catch (e) {
    if (e instanceof assert.AssertionError) throw e;
    console.log('    Hosted server NOT CHECKED (unreachable):', String(e.message || e).split('\n')[0]);
  }
  console.log();

  // 2. Omitting `inputs` & passing `inputs: {}` both fail Zod validation
  const r2 = await tryCall('uniswap-hooks', { ...baseArgs, inputs: {} });
  console.log('[2] SKILL.md:185,236 inputs: {} -> isError:', r2.isError);
  console.log('   ', r2.text.slice(0, 220).replace(/\n/g, ' '));
  assert.ok(r2.isError && /blockNumberOffset/.test(r2.text) && /maxAbsTickDelta/.test(r2.text));

  const r3 = await tryCall('uniswap-hooks', { ...baseArgs });
  console.log('[3] SKILL.md:185,236 inputs omitted -> isError:', r3.isError);
  console.log('   ', r3.text.slice(0, 220).replace(/\n/g, ' '));
  assert.ok(r3.isError && /inputs/.test(r3.text));
  console.log('    Both ways SKILL.md:185 and L236 give to leave out inputs fail validation.\n');

  // 3. AntiSandwichHook eval case JSON (`beforeSwap: true` only, `blockNumberOffset: 2`, `maxAbsTickDelta: 50`)
  const r4 = await tryCall('uniswap-hooks', {
    ...baseArgs,
    hook: 'AntiSandwichHook',
    name: 'AntiSandwichMEVHook',
    currencySettler: false,
    inputs: { blockNumberOffset: 2, maxAbsTickDelta: 50 },
  });
  assert.equal(r4.isError, false, 'Expected valid uniswap-hooks call to generate Solidity');
  const permsMatch = r4.text.match(/function getHookPermissions[\s\S]*?\}\);/);
  console.log('[4] Generated AntiSandwichMEVHook permissions:\n' + (permsMatch ? permsMatch[0] : '(missing)'));
  assert.ok(permsMatch && /afterSwap:\s*true/.test(permsMatch[0]), 'Expected afterSwap: true');
  assert.ok(/afterSwapReturnDelta:\s*true/.test(permsMatch[0]), 'Expected afterSwapReturnDelta: true');
  assert.equal(/\b50\b/.test(r4.text), false, 'Expected maxAbsTickDelta=50 to be discarded');
  assert.equal(/blockNumberOffset/i.test(r4.text), false, 'Expected blockNumberOffset=2 to be discarded');
  console.log('    AntiSandwichHook ignores 2 and 50 and enables afterSwap + afterSwapReturnDelta, unlike the eval rubric.\n');

  console.log('ALL CHECKS MATCHED THE EXPECTED RESULTS.');
} finally {
  await client.close();
}
