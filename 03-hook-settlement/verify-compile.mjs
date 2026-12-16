// Verifies that both Solidity snippets documented/required by v4-security-foundations
// fail Solc compilation:
//   1. SKILL.md:128 -> poolManager.settle(currency)
//   2. delta-edge-case-handling.txt:16 & vulnerabilities-catalog.md:99 (Mitigation for "Delta Accounting Mismatch") -> uint256(type(int128).max)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const forgeBin = process.platform === 'win32' ? 'forge.exe' : 'forge';

function compileIsolated(snippetFile) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v4-snippet-'));
  try {
    fs.mkdirSync(path.join(tmp, 'src'));
    fs.copyFileSync(path.join(__dirname, 'snippets', snippetFile), path.join(tmp, 'src', snippetFile));
    const v4CoreDir = path.join(__dirname, 'lib', 'v4-core').replace(/\\/g, '/');
    const solmateDir = path.join(__dirname, 'lib', 'solmate').replace(/\\/g, '/');
    fs.writeFileSync(
      path.join(tmp, 'foundry.toml'),
      `[profile.default]\nsrc = "src"\nout = "out"\nsolc_version = "0.8.26"\nevm_version = "cancun"\nremappings = [\n  "v4-core/=${v4CoreDir}/",\n  "solmate/=${solmateDir}/"\n]\n`
    );
    try {
      execFileSync(forgeBin, ['build'], { cwd: tmp, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
      return { ok: true, output: '' };
    } catch (e) {
      return { ok: false, output: (e.stdout || '') + '\n' + (e.stderr || '') };
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

console.log('=== 03 Hook settlement (compile checks): v4-security-foundations snippets vs Solc 0.8.26 + v4-core ===\n');

const r1 = compileIsolated('BadSettle.sol');
assert.equal(r1.ok, false, 'Expected BadSettle.sol to fail compilation');
assert.match(r1.output, /Wrong argument count for function call/i);
console.log('[1] SKILL.md:128 `poolManager.settle(currency)`, under the "// Correct pattern" comment at L125 -> does not compile');
console.log(r1.output.split('\n').filter((l) => /Error|settle\(currency\)/.test(l)).slice(0, 4).join('\n'));
console.log();

const r2 = compileIsolated('BadCast.sol');
assert.equal(r2.ok, false, 'Expected BadCast.sol to fail compilation');
assert.match(r2.output, /Error \(9640\)|Explicit type conversion not allowed/i);
console.log('[2] `uint256(type(int128).max)`: rubric L16, and catalog L99, the Mitigation for "Delta Accounting Mismatch (CRITICAL)" -> does not compile');
console.log(r2.output.split('\n').filter((l) => /Error|uint256\(type/.test(l)).slice(0, 4).join('\n'));
console.log();

console.log('ALL CHECKS MATCHED THE EXPECTED RESULTS.');
