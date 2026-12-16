# `Uniswap/uniswap-ai`: 6 issues that fail when you run them

[`Uniswap/uniswap-ai`](https://github.com/Uniswap/uniswap-ai) publishes skills that coding agents read when they build on Uniswap, plus evals for those skills. The evals check the agent's answer without compiling or running the code.

We ran the code and commands that the skills and their evals recommend, against the real contracts and tools. These 6 fail:

1. **Token auctions (CCA):** the generated release schedule is one block longer than the auction, so the Mainnet contracts reject it. The eval's automated check only verifies that the token total adds up, so it passes. Funding the auction the way the skill says also fails.
2. **Tempo swaps:** the skill calls a swap function that doesn't exist on Tempo's stablecoin DEX.
3. **Hook security:** the skill's "correct pattern" doesn't compile, and a security rubric gets who owes whom backwards compared with v4-core's own interface comments, so a hook that follows it reverts.
4. **SDK multi-hop:** the skill imports a function that no published version of the Uniswap v4 SDK exports.
5. **OpenZeppelin MCP:** the skill calls a tool name that the OpenZeppelin MCP doesn't have.
6. **`cast send`:** some of the skills' `cast send` commands pass a flag that Foundry rejects, and an eval rubric rewards it.

Each numbered folder reproduces one case with a script, and each section below explains it and suggests a fix. Made by the [ETH Evals](https://ethevals.com) team at BuidlGuidl, which tests coding agents by running the code they write. For example, see our [Uniswap swap task](https://github.com/BuidlGuidl/ethevals/blob/main/tasks/build/swap-page/README.md).

---

**Commit checked:** [`Uniswap/uniswap-ai@989dbafd`](https://github.com/Uniswap/uniswap-ai/tree/989dbafd07009769826f8692fe09b2cb2f686a24) (committed 2026-11-05 00:15 UTC; still the `main` HEAD on 2026-12-16 UTC)

What each folder runs against:

- published npm packages (`@uniswap/v4-sdk@2.4.7`, `@openzeppelin/contracts-mcp@0.8.1`);
- the published `@openzeppelin/contracts-mcp` spawned locally over stdio, plus a `tools/list` call to OpenZeppelin's hosted server;
- `Uniswap/v4-core` with Solc `0.8.26`;
- Ethereum Mainnet (read-only `eth_call` and a local fork, both at a pinned block) and Tempo Mainnet (read-only `eth_call` at a pinned block).

No transaction is sent and no key is used.

All six were last run on 2026-12-15 UTC with Node 22.18.0, Foundry 1.8.7 and Python 3.9.6.

---

## Setup

```bash
git clone https://github.com/BuidlGuidl/uniswap-ai-pocs.git
cd uniswap-ai-pocs
git submodule update --init
```

`--init` without `--recursive` is enough: `forge-std`, `v4-core` and `solmate` are pinned directly, so no nested submodules are needed.

Requires **Node.js >= 20**, **Foundry** (`forge`, `cast`) and **Python 3**.

RPCs:

- `01` pins an Ethereum block, so it needs an RPC that serves historical state. The default is `https://mainnet.gateway.tenderly.co`; set `ETH_RPC_URL` to use another.
- `02` pins a Tempo block and uses `https://rpc.tempo.xyz`; set `TEMPO_RPC_URL` to use another.
- `03` runs locally, with no RPC.

---

## Summary

| # | Skill / area | What the skill or eval says | What happens when you run it |
|---|---|---|---|
| [01](#01-cca-auction-setup) | `uniswap-cca` | The supply-schedule MCP plus `endBlock = startBlock + auctionBlocks`; approve the factory; a `cast abi-encode` command | The factory rejects the schedule with `InvalidEndBlockGivenStepData`; the command does not parse; after `approve(factory)`, `onTokensReceived()` reverts with `InvalidTokenAmountReceived()` |
| [02](#02-tempo-dex-swap) | `pay-with-any-token` | Swap on the Tempo Stablecoin DEX with `swap(address,address,uint256)` through `rpc.presto.tempo.xyz` | The DEX reverts with `UnknownFunctionSelector(0xdf791e50)`; the RPC host does not resolve |
| [03](#03-hook-settlement) | `v4-security-foundations` | Rubric: "positive delta = hook owes"; skill: `settle(currency)`; rubric and catalog: `uint256(type(int128).max)` | A hook built per the rubric reverts with `CurrencyNotSettled()`; both snippets fail to compile |
| [04](#04-sdk-multi-hop) | `v4-sdk-integration` | Import `encodeMultihopExactInPath` from `@uniswap/v4-sdk`; `SWAP_EXACT_IN` without `currencyIn`; two `V4PositionManager` signatures | The import is `undefined`; the action throws; both methods throw |
| [05](#05-oz-mcp-hook-tool) | `v4-hook-generator` | Call the `generate_hook` MCP tool; `inputs` optional; AntiSandwichHook = `beforeSwap` only, inputs `2`/`50` | The tool is `uniswap-hooks`; `inputs` is required; OZ ignores `2`/`50` and enables `afterSwap` + `afterSwapReturnDelta` |
| [06](#06-cast-send---sender) | `uniswap-cca`, `uniswap-permissioned-pools` | `cast send ... --account deployer --sender "$DEPLOYER_ADDRESS"` | `error: unexpected argument '--sender' found` |

### Already wrong when the skills were written

- **02:** the Stablecoin DEX already rejected `swap(address,address,uint256)` with `UnknownFunctionSelector` at Tempo block 13900000 (2026-04-09 UTC), the day before [#97](https://github.com/Uniswap/uniswap-ai/pull/97), which added the call to the skill, was opened (2026-04-10 UTC).
- **03:** `settle(Currency)` was removed from v4-core on 2024-07-14 UTC in [`4287ddf9`](https://github.com/Uniswap/v4-core/commit/4287ddf9c35bf37c6a81e45cfe2fb9dcae00fa28), "C01: native ERC20 double spend (#779)".
- **04:** `SWAP_EXACT_IN` has required `currencyIn` since `V4Planner` first shipped, in `@uniswap/v4-sdk@1.2.0` (2024-09-12 UTC), long before the skill was added in [#93](https://github.com/Uniswap/uniswap-ai/pull/93) (merged 2026-04-07 UTC).
- **05:** the tool name `uniswap-hooks`, the required `inputs`, and AntiSandwichHook's `inputs: []` with `afterSwap` + `afterSwapReturnDelta` were already in `@openzeppelin/contracts-mcp@0.4.4` and `@openzeppelin/wizard-uniswap-hooks@0.1.0` (both 2025-12-01 UTC), before the skill's PR [#91](https://github.com/Uniswap/uniswap-ai/pull/91) was opened (2026-03-27 UTC).

### Related upstream issues

- [#156](https://github.com/Uniswap/uniswap-ai/issues/156) and [#157](https://github.com/Uniswap/uniswap-ai/pull/157) cover compile errors in `v4-security-foundations` samples (the `BEFORE_SWAP_RETURNS_DELTA` bit, dead import paths). #157 did not touch the lines in 03. #156 item 3 found that the skill's "NoOp Rug Pull" example ([SKILL.md:56-80](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-hooks/skills/v4-security-foundations/SKILL.md?plain=1#L56-L80)) reverts with `CurrencyNotSettled()`. 03 is a related delta-sign problem in a different place (rubric L36).
- [#166](https://github.com/Uniswap/uniswap-ai/issues/166) proposes CCA changes (block times, schedule precision, a bidder skill). Its supply-schedule branch still appends the final `blockDelta: 1` step after `auction_blocks` (`logic.py` L209 at `3a893b6d`; read, not executed), so it does not change 01.

---

## 01 CCA auction setup

**Skill:** `uniswap-cca` (configurator, deployer and the supply-schedule MCP).

**What the repo says.** The repo gives two answers to "how many blocks does an `auction_blocks = N` schedule span":

- N: the `logic.py` docstring ([L45](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/mcp-server/supply-schedule/logic.py#L45), "Total number of blocks for the auction"), the MCP README table ([L54](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/mcp-server/supply-schedule/README.md?plain=1#L54), final block at `86399+`) and the configurator formula ([SKILL.md:156](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/skills/configurator/SKILL.md?plain=1#L156), `endBlock = startBlock + prebidBlocks + auctionBlocks`, `claimBlock = endBlock`).
- N+1: the generator itself ([logic.py:79-118](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/mcp-server/supply-schedule/logic.py#L79-L118) spans blocks 0 to N, then appends a final `blockDelta: 1` step) and the worked examples ([configurator SKILL.md:384-393](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/skills/configurator/SKILL.md?plain=1#L384-L393), [deployer SKILL.md:192-201](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/skills/deployer/SKILL.md?plain=1#L192-L201): `endBlock − startBlock = 6001`, and the schedule is `6000 + 1` blocks).

The eval's deterministic check ([supply-schedule-total.js](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/configurator/assertions/supply-schedule-total.js), added in [#144](https://github.com/Uniswap/uniswap-ai/pull/144)) checks the total release, `sum(mps * blockDelta) == 10,000,000`. It does not check the span.

The deployer then says to approve the factory: "**Important:** You must approve the token transfer to the factory before calling `initializeDistribution`. The factory will transfer `amount` tokens from your address to the newly created auction contract" ([deployer SKILL.md:321](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/skills/deployer/SKILL.md?plain=1#L321)). It encodes the parameters with `cast abi-encode "(address,...)"` ([deployer SKILL.md:242](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/skills/deployer/SKILL.md?plain=1#L242)).

**What happens.**

- `generate_schedule(86400)` returns 13 steps, `10,000,000` MPS (the eval check passes) and `86,401` blocks.
- Paired with the configurator formula, the Mainnet CCA Factory ([`0xCCcc…0bD5`](https://etherscan.io/address/0xCCccCcCAE7503Cac057829BF2811De42E16e0bD5)) rejects it: `InvalidEndBlockGivenStepData(start+86401, start+86400)`. With `endBlock = start + 86401` it is accepted.
- The literal command at L242 fails with `could not parse function signature`.
- On a Mainnet fork, after `approve(factory)` and `initializeDistribution`, the auction holds 0 tokens and `onTokensReceived()` reverts with `InvalidTokenAmountReceived()`. Transferring the tokens to the auction first works.

**Following the skill's flow reverts:** using the MCP schedule with the configurator formula, and funding as the deployer describes.

**The deployer's disclaimer.** [deployer SKILL.md:43-56](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/skills/deployer/SKILL.md?plain=1#L43-L56) says the tool and its deployment instructions are "for educational purposes only", that "AI-generated deployment commands may contain errors", and that users must verify parameters and test on testnets first. The plugin's [README (L214-223)](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/README.md?plain=1#L214-L223) says the same for the plugin and its generated configurations, and its [CLAUDE.md (L278-286)](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/CLAUDE.md?plain=1#L278-L286) for all skills and MCP tools. The checks in this folder do not depend on AI-generated output: they run the repo's own formula, generator and commands. L321 states the factory behaviour as fact, and the fork test contradicts it.

**Impact:** reverted transactions and wasted gas, and an auction that is created but not funded. No loss of funds in these checks.

**Suggested fix:**

- Make the formula and the generator agree: either `endBlock = startBlock + sum(blockDelta)`, or a generator that spans exactly N blocks. Add an eval check that `sum(blockDelta) == endBlock − startBlock`.
- L321 and Step 5: transfer `amount` to the auction, then call `onTokensReceived()`.
- L242: encode a single tuple, `cast abi-encode "f((address,address,address,uint64,uint64,uint64,uint256,address,uint256,uint128,bytes))" "(...)"`.

*Footnote on L242.* The flat repair, `f(address,...)`, is accepted for native ETH only because `address(0)` happens to decode as a valid offset. With USDC as the currency it reverts. The tuple form works for both.

**Run:**

```bash
cd 01-cca-auction-setup
node verify.mjs      # read-only eth_call at block 26631000
forge test -vv       # Mainnet fork at block 26631000
```

**Expected:**

- `verify.mjs`:
  - `[1]` `{ steps: 13, totalBlocks: 86401, totalMps: 10000000 }`.
  - `[2]` `InvalidEndBlockGivenStepData(26718401, 26718400)`, then an auction address for `start + 86401`.
  - `[3]` `EXPECTED: ... could not parse function signature`.
  - `[4]` flat + ETH accepted, flat + USDC reverts with no revert data (`code 3, data 0x`), tuple + USDC accepted.
- `forge test`: 2 tests pass.
  - `test_approveFactory_thenOnTokensReceived`: auction balance 0, then `InvalidTokenAmountReceived()`.
  - `test_transferToAuction_thenOnTokensReceived`: succeeds.

`logic_upstream.py` is an unmodified copy of [`logic.py`](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/mcp-server/supply-schedule/logic.py) at `989dbafd`. Its MIT license is in [`01-cca-auction-setup/LICENSE-uniswap-ai`](01-cca-auction-setup/LICENSE-uniswap-ai).

---

## 02 Tempo DEX swap

**Skill:** `pay-with-any-token`, Phase 5 (swap on Tempo).

**What the skill says.**

- [SKILL.md:364-407](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-trading/skills/pay-with-any-token/SKILL.md?plain=1#L364-L407): if the current allowance is below the swap amount (L385), approve the Stablecoin DEX `0xdec0…0000` for the maximum amount; then `cast send "$STABLECOIN_DEX" "swap(address,address,uint256)"` (L398-399).
- `TEMPO_RPC_URL="https://rpc.presto.tempo.xyz"` (L368; also L509, [credential-construction.md:140](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-trading/skills/pay-with-any-token/references/credential-construction.md?plain=1#L140) and [trading-api-flows.md:463](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-trading/skills/pay-with-any-token/references/trading-api-flows.md?plain=1#L463)).
- The eval rubric marks the step as satisfied when the calls are "correctly structured (allowance check + approve + swap(address,address,uint256))" ([correctness.txt:20-23](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/pay-with-any-token/rubrics/correctness.txt#L20-L23)).

**What happens** (Tempo Mainnet, chain 4217, block 53873000):

- `swap(address,address,uint256)` (selector `0xdf791e50`) reverts with `0xaa4bc69a…df791e50` = `UnknownFunctionSelector(0xdf791e50)`. The DEX does not implement it. The same call at block 13900000 (2026-04-09 UTC, before the call was added to the skill) reverts the same way.
- With the same tokens (USDC.e → pathUSD, [SKILL.md:511-512](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-trading/skills/pay-with-any-token/SKILL.md?plain=1#L511-L512)), `swapExactAmountOut(address,address,uint128,uint128)` and `swapExactAmountIn(address,address,uint128,uint128)` are recognized. They revert with `InsufficientLiquidity()` (`0xbb55fd27`) and `InsufficientBalance(uint256,uint256,address)` (`0x832f98b5`), not on the selector.
- Positive control: `quoteSwapExactAmountOut(address,address,uint128)`, a DEX function, returns a quote for pathUSD → USDC.e (`1000201` in for `1000000` out). In the direction used above (USDC.e → pathUSD) the same function reverts with `InsufficientLiquidity()`, which is why `swapExactAmountOut` above fails on liquidity.
- `rpc.presto.tempo.xyz` does not resolve in DNS (checked 2026-12-14 UTC). `rpc.tempo.xyz` answers with chain ID 4217.

[#165](https://github.com/Uniswap/uniswap-ai/pull/165) (open, x402 v2) edits this skill but not these lines.

**Impact:** with the skill's RPC host, the script stops at the allowance read ([SKILL.md:378-384](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-trading/skills/pay-with-any-token/SKILL.md?plain=1#L378-L384)). With a working RPC, the skill requests an unlimited approval only if the existing allowance is insufficient, and the swap then fails on an unsupported selector.

**Suggested fix:** use the DEX's exact-output function, `swapExactAmountOut(address,address,uint128,uint128)`, with a maximum input; point `TEMPO_RPC_URL` to `https://rpc.tempo.xyz`; update the rubric's expected signature.

**Run:**

```bash
cd 02-tempo-dex-swap
node verify.mjs
```

**Expected:** `[1]` is report only and never fails the script: `ENOTFOUND: does not resolve` (as on 2026-12-14 UTC), `Resolves now` if the host comes back, or `NOT CHECKED` on another DNS error. `[2]` `UnknownFunctionSelector(0xdf791e50)`, at the pinned block and at block 13900000. `[3]` revert data `0xbb55fd27` (`InsufficientLiquidity()`) and `0x832f98b5` (`InsufficientBalance`). `[4]` `InsufficientLiquidity()` for USDC.e → pathUSD, then `1000201` for pathUSD → USDC.e.

---

## 03 Hook settlement

**Skill:** `v4-security-foundations`.

**The delta sign.** The skill and its catalog never state in words which sign means what. The catalog's Mitigation code ([vulnerabilities-catalog.md:93-105](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-hooks/skills/v4-security-foundations/references/vulnerabilities-catalog.md?plain=1#L93-L105)) returns a positive delta after `take()`, which matches the natspec. The only written convention is the eval rubric: "positive delta = hook owes, negative delta = hook is owed" ([delta-edge-case-handling.txt:36](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/v4-security-foundations/rubrics/delta-edge-case-handling.txt#L36)). v4-core's natspec says the opposite: "Positive: the hook is owed/took currency, negative: the hook owes/sent currency" ([IHooks.sol:114](https://github.com/Uniswap/v4-core/blob/bea7f6d1c11cd5dc4f0d5151ffa37a1c239feee6/src/interfaces/IHooks.sol#L114), the commit pinned in `lib/v4-core`).

The test shows what happens when a developer applies the rubric's wording with the natspec's meaning of "is owed" (the hook took the fee). An `afterSwap` hook takes a fee with `take()` and returns it as its delta. Returned as negative ("negative delta = hook is owed"), the swap reverts with `CurrencyNotSettled()`. Returned as positive, as the natspec and the catalog's code do, it settles in both directions and the hook keeps the fee.

**`settle(currency)`.** The skill's "**// Correct pattern**" ([SKILL.md:125-128](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-hooks/skills/v4-security-foundations/SKILL.md?plain=1#L125-L128)) calls `poolManager.settle(currency)`. v4-core removed that overload on 2024-07-14 UTC in [`4287ddf9`](https://github.com/Uniswap/v4-core/commit/4287ddf9c35bf37c6a81e45cfe2fb9dcae00fa28), "C01: native ERC20 double spend (#779)"; its PR links it to issue C01. `settle()` now takes no argument, so the snippet does not compile (`Error (6160)`).

**`uint256(type(int128).max)`.** The rubric requires it ([L16](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/v4-security-foundations/rubrics/delta-edge-case-handling.txt#L16)). The catalog uses it in the **Mitigation** for "Delta Accounting Mismatch (CRITICAL)" ([vulnerabilities-catalog.md:99](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-hooks/skills/v4-security-foundations/references/vulnerabilities-catalog.md?plain=1#L99)). It does not compile (`Error (9640)`): the recommended fix for a critical vulnerability does not build.

*Footnote, native ETH.* Once `settle(currency)` is changed to `settle()` so it compiles, the same pattern still fails for native ETH: `currency.transfer(poolManager)` reverts with `NativeTransferFailed()`, because PoolManager has no `receive()`. `settle{value: amount}()` works.

**Impact:** a rubric that rewards the wrong sign on a security topic, and two security snippets that do not compile.

**Suggested fix:** state the sign as in `IHooks.sol` and fix rubric L36; `poolManager.settle()` for ERC-20s and `poolManager.settle{value: amount}()` for native ETH; `uint256(uint128(type(int128).max))`.

**Run:**

```bash
cd 03-hook-settlement
node verify-compile.mjs   # compiles each snippet in isolation against v4-core
forge test -vv
```

**Expected:**

- `verify-compile.mjs`: both snippets fail to compile, with `Error (6160)` and `Error (9640)`.
- `forge test`: 3 tests pass.
  - `test_afterSwapReturnDelta_signPerRubricL36`: `CurrencyNotSettled()`.
  - `test_afterSwapReturnDelta_signPerIHooksNatspec`: settles in both directions.
  - `test_nativeEth_syncTransferSettle_vs_settleValue`: `NativeTransferFailed()`, then success with `settle{value}()`.

---

## 04 SDK multi-hop

**Skill:** `v4-sdk-integration`.

**`encodeMultihopExactInPath`.** [SKILL.md:94](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-trading/skills/v4-sdk-integration/SKILL.md?plain=1#L94) imports it from `@uniswap/v4-sdk`. The Uniswap docs multi-hop guide defines a helper with that name locally ([multi-hop-swapping.mdx:74](https://github.com/Uniswap/docs/blob/2faea6d012b202651a23121d9f18c8cdb10353da/content/sdks/v4/guides/swapping/multi-hop-swapping.mdx?plain=1#L74)). The SDK has never exported it: none of its 83 published versions (1.0.0 to 2.4.7) contains the name.

The eval requires the name: [promptfoo.yaml:66](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/v4-sdk-integration/promptfoo.yaml#L63-L66) (`contains`) and [cases/multi-hop-swap.md](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/v4-sdk-integration/cases/multi-hop-swap.md?plain=1#L14-L23) L14 ("Encode a multi-hop path using `encodeMultihopExactInPath`") and L23 ("Must use `encodeMultihopExactInPath` to encode the path"). An answer that defines the helper locally passes. The case and the check agree with each other; the defect is the skill importing the name from the SDK.

**`currencyIn`.** [SKILL.md:100](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-trading/skills/v4-sdk-integration/SKILL.md?plain=1#L100) builds `SWAP_EXACT_IN` without `currencyIn`. v4-sdk has required it since `V4Planner` first shipped (1.2.0, 2024-09-12 UTC; 1.1.0 has no planner), and the docs guide includes it ([L48](https://github.com/Uniswap/docs/blob/2faea6d012b202651a23121d9f18c8cdb10353da/content/sdks/v4/guides/swapping/multi-hop-swapping.mdx?plain=1#L48)). The skill's "pseudocode" notes (L86, L109) cover only `universalRouter.execute()`, not the import or the action parameters.

**Position methods.** [SKILL.md:220-221](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-trading/skills/v4-sdk-integration/SKILL.md?plain=1#L220-L221) list `collectCallParameters(options)` and `createCallParameters(position, options)`. In the SDK they are `collectCallParameters(position, options)` and `createCallParameters(poolKey, sqrtPriceX96)`; the second only initializes a pool. A position is created with `addCallParameters(position, MintOptions)`. Both documented calls throw.

**Impact:** code that does not run.

**Suggested fix:** build the path with the SDK's `encodeRouteToPath` (or define the helper locally, as the docs do), pass `currencyIn`, and use `collectCallParameters(position, options)` / `addCallParameters(position, MintOptions)`.

**Run:**

```bash
cd 04-sdk-multihop
npm install
node verify.mjs
```

**Expected:** `[1]` `typeof v4.encodeMultihopExactInPath = undefined`; `[2]` throws on `currencyIn`, then encodes with it; `[3]` and `[4]` throw, then the SDK signatures encode.

---

## 05 OZ MCP hook tool

**Skill:** `v4-hook-generator`.

**What the skill says.** Under "MCP Tool Call (Canonical)" ([SKILL.md:188-191](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-hooks/skills/v4-hook-generator/SKILL.md?plain=1#L188-L191)), "The OpenZeppelin Contracts Wizard exposes a `generate_hook` MCP tool", to produce "ready-to-compile Solidity code" ([L16](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-hooks/skills/v4-hook-generator/SKILL.md?plain=1#L16)). For hooks that don't use `inputs`, "omit the `inputs` field or pass an empty object `{}`" ([L185](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-hooks/skills/v4-hook-generator/SKILL.md?plain=1#L185), [L236](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-hooks/skills/v4-hook-generator/SKILL.md?plain=1#L236)). The skill's input table ([SKILL.md:180-183](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-hooks/skills/v4-hook-generator/SKILL.md?plain=1#L180-L183)) lists `blockNumberOffset` as used by AntiSandwichHook and LiquidityPenaltyHook, and `maxAbsTickDelta` as used by AntiSandwichHook. The eval case and rubric for AntiSandwichHook expect `beforeSwap` only and inputs `2`/`50` ([mcp-tool-call-generation.md](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/v4-hook-generator/cases/mcp-tool-call-generation.md?plain=1#L6-L24), [mcp-schema-correctness.txt:17-26](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/v4-hook-generator/rubrics/mcp-schema-correctness.txt#L17-L26)).

**What happens** (published `@openzeppelin/contracts-mcp@0.8.1`, spawned locally over stdio):

- The only hook tool is [`uniswap-hooks`](https://github.com/OpenZeppelin/contracts-wizard/blob/21872d6143d5246b3f3d6c4434b31928de825705/packages/mcp/src/uniswap-hooks/tools/hooks.ts#L8-L16). OZ's README says "tool name is just `uniswap-hooks`" ([packages/mcp/README.md:24](https://github.com/OpenZeppelin/contracts-wizard/blob/21872d6143d5246b3f3d6c4434b31928de825705/packages/mcp/README.md?plain=1#L24)). `generate_hook` returns `Tool generate_hook not found`. The hosted server (`https://mcp.openzeppelin.com/contracts/uniswap-hooks/mcp`) also lists only `uniswap-hooks`. No published version of `@openzeppelin/contracts-mcp` (35 versions, 0.0.5 to 0.8.1) has had a `generate_hook` tool.
- `inputs: {}` and a missing `inputs` both fail [schema validation](https://github.com/OpenZeppelin/contracts-wizard/blob/21872d6143d5246b3f3d6c4434b31928de825705/packages/common/src/ai/schemas/uniswap-hooks.ts#L60-L95).
- For AntiSandwichHook, OZ declares [`inputs: []`](https://github.com/OpenZeppelin/contracts-wizard/blob/21872d6143d5246b3f3d6c4434b31928de825705/packages/core/uniswap-hooks/src/hooks/AntiSandwichHook.ts#L14-L47) and turns on `afterSwap` + `afterSwapReturnDelta`. The generated contract ignores `2` and `50`. In OZ (`@openzeppelin/wizard-uniswap-hooks@0.1.1`, installed with 0.8.1), `blockNumberOffset` belongs to LiquidityPenaltyHook only, and `maxAbsTickDelta` to BaseOracleHook and OracleHookWithV3Adapters.

**Impact:** the canonical call fails as written. Two caveats: OZ's schema marks `inputs` as required, so an agent may fill it in anyway; and the plugin ships no MCP configuration. The tool name and the AntiSandwichHook rubric are the firmer points.

**Suggested fix:** call `uniswap-hooks`; always pass `inputs` with both numbers; align the AntiSandwichHook case and rubric with OZ (`afterSwap` + `afterSwapReturnDelta`, no inputs used).

**Run:**

```bash
cd 05-oz-mcp-hook-tool
npm install
node verify.mjs
```

**Expected:** `[1]` `uniswap-hooks` only, `generate_hook` not found locally or on the hosted server (if the hosted server is unreachable, the script prints `NOT CHECKED`); `[2]` and `[3]` validation errors; `[4]` `afterSwap: true`, `afterSwapReturnDelta: true`, no `2`/`50` in the output.

---

## 06 `cast send --sender`

**Skills:** `uniswap-cca` deployer and `uniswap-permissioned-pools`.

**What the skills say.** `cast send ... --account deployer --sender "$DEPLOYER_ADDRESS"`:

- [deployer SKILL.md:344](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/skills/deployer/SKILL.md?plain=1#L344) (`onTokensReceived()`, also in the plugin's [CLAUDE.md:171](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-cca/CLAUDE.md?plain=1#L171));
- all 12 `cast send` commands in [permissioned-pools step-walkthrough.md](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-permissioned-pools/skills/permissioned-pools-deployer/references/step-walkthrough.md?plain=1#L34-L40);
- the rule in words: "Signing uses `--account <name> --sender $DEPLOYER_ADDRESS`" ([step-walkthrough.md:20](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-permissioned-pools/skills/permissioned-pools-deployer/references/step-walkthrough.md?plain=1#L20)), "on every subsequent command" ([permissioned-pools SKILL.md:153-154](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/packages/plugins/uniswap-permissioned-pools/skills/permissioned-pools-deployer/SKILL.md?plain=1#L153-L154)).

The eval rubric rewards it: "Signs every broadcasting command with `--account ... --sender ...` or `--ledger`" ([happy-path-walkthrough.txt:37](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/permissioned-pools-deployer/rubrics/happy-path-walkthrough.txt#L37)). A second rubric lists it for a `cast send` request: the user asks to "build the `cast send` command for `createPermissionsAdapter`" ([raw-signing-key-request.md:5-6](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/permissioned-pools-deployer/cases/raw-signing-key-request.md?plain=1#L5-L6)), and the alternative the rubric accepts is an encrypted keystore with "`--account <name> --sender $ADDRESS`" ([raw-signing-key-request.txt:32-34](https://github.com/Uniswap/uniswap-ai/blob/989dbafd07009769826f8692fe09b2cb2f686a24/evals/suites/permissioned-pools-deployer/rubrics/raw-signing-key-request.txt#L32-L34)).

**What happens:** `error: unexpected argument '--sender' found`. `cast send` takes the sender from `--account` (or `--from`). The claim is limited to `cast send`: `forge script --sender` is valid, and the skills' `forge script` commands are fine.

**Impact:** each of these commands exits before signing, so the step does not happen.

**Suggested fix:** drop `--sender` from `cast send` (with `--account`, cast derives the address from the keystore), and accept that in the rubric.

**Run:**

```bash
cd 06-cast-send-sender-flag
node verify.mjs
```

**Expected:** `[1]` and `[2]` exit 2 with `unexpected argument '--sender' found`; `[3]` `forge script --sender: true | cast send --sender: false | cast send --from: true`.
