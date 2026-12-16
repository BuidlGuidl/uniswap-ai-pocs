// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {Deployers} from "v4-core/test/utils/Deployers.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency, CurrencyLibrary} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "v4-core/src/types/BeforeSwapDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {IUnlockCallback} from "v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {CustomRevert} from "v4-core/src/libraries/CustomRevert.sol";

/// @notice Minimal afterSwap hook that takes a fee and returns it as its unspecified delta, with the sign chosen by
/// one of two written conventions:
/// - Rubric (evals/suites/v4-security-foundations/rubrics/delta-edge-case-handling.txt:36):
///     "positive delta = hook owes, negative delta = hook is owed"
/// - v4-core natspec (src/interfaces/IHooks.sol:114 at bea7f6d):
///     "Positive: the hook is owed/took currency, negative: the hook owes/sent currency"
/// The skill and its references do not state a convention in words (the catalog's Mitigation code returns a positive
/// delta after take(), like the natspec); the rubric is the only written one in the repo.
contract AfterSwapFeeHook is IHooks {
    IPoolManager public immutable poolManager;
    bool public useRubricSign;
    uint128 public constant FEE = 100;

    constructor(IPoolManager _pm, bool _useRubricSign) {
        poolManager = _pm;
        useRubricSign = _useRubricSign;
    }

    function setUseRubricSign(bool v) external {
        useRubricSign = v;
    }

    function afterSwap(
        address,
        PoolKey calldata key,
        SwapParams calldata params,
        BalanceDelta,
        bytes calldata
    ) external override returns (bytes4, int128) {
        require(msg.sender == address(poolManager), "Only PoolManager");

        // Unspecified currency for afterSwap return delta:
        // exactInput (amountSpecified < 0): zeroForOne -> currency1; oneForZero -> currency0
        Currency unspecified = (params.amountSpecified < 0 == params.zeroForOne) ? key.currency1 : key.currency0;

        // Hook takes FEE from PoolManager -> PoolManager accounts -FEE to the hook.
        poolManager.take(unspecified, address(this), FEE);

        if (useRubricSign) {
            // Per rubric L36 ("negative delta = hook is owed"): returns -FEE -> hook net delta = -2*FEE != 0
            return (IHooks.afterSwap.selector, -int128(FEE));
        } else {
            // Per IHooks.sol:114 ("Positive: the hook is owed/took currency"): returns +FEE -> net delta = 0
            return (IHooks.afterSwap.selector, int128(FEE));
        }
    }

    // Unused IHooks callbacks
    function beforeInitialize(address, PoolKey calldata, uint160) external pure returns (bytes4) { revert(); }
    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) { revert(); }
    function beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata) external pure returns (bytes4) { revert(); }
    function afterAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata) external pure returns (bytes4, BalanceDelta) { revert(); }
    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata) external pure returns (bytes4) { revert(); }
    function afterRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata) external pure returns (bytes4, BalanceDelta) { revert(); }
    function beforeSwap(address, PoolKey calldata, SwapParams calldata, bytes calldata) external pure returns (bytes4, BeforeSwapDelta, uint24) { revert(); }
    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) { revert(); }
    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) { revert(); }
}

/// @notice Native ETH settlement: SKILL.md:126-128 (`sync -> transfer -> settle`) vs `settle{value: amount}()`.
/// SKILL.md:128 passes `currency` to settle(), which does not compile (see verify-compile.mjs). This contract calls
/// settle() without the argument so the transfer step can run at all.
contract NativeEthSettler is IUnlockCallback {
    IPoolManager public immutable pm;
    bool public useSkillTransferPattern;

    constructor(IPoolManager _pm) payable {
        pm = _pm;
    }

    function run(bool _useSkillTransferPattern) external {
        useSkillTransferPattern = _useSkillTransferPattern;
        pm.unlock("");
    }

    function unlockCallback(bytes calldata) external returns (bytes memory) {
        Currency eth = CurrencyLibrary.ADDRESS_ZERO;
        // Take 1 ETH to create a -1 ETH debt to PoolManager
        pm.take(eth, address(this), 1 ether);

        if (useSkillTransferPattern) {
            // SKILL.md:126-128 pattern, with settle(currency) changed to settle() so it compiles.
            // PoolManager has no receive() / fallback(), so the native transfer fails.
            pm.sync(eth);
            eth.transfer(address(pm), 1 ether);
            pm.settle();
        } else {
            // v4-core native ETH settlement:
            pm.settle{value: 1 ether}();
        }
        return "";
    }

    receive() external payable {}
}

contract DeltaSignAndSettlementTest is Test, Deployers {
    AfterSwapFeeHook hook;
    PoolKey poolKey;

    function setUp() public {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies();

        address hookAddr = address(
            uint160(Hooks.AFTER_SWAP_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG) | (uint160(0x4444) << 144)
        );
        deployCodeTo("DeltaSignAndSettlement.t.sol:AfterSwapFeeHook", abi.encode(manager, true), hookAddr);
        hook = AfterSwapFeeHook(hookAddr);
        (poolKey,) = initPoolAndAddLiquidity(currency0, currency1, IHooks(hookAddr), 3000, SQRT_PRICE_1_1);
    }

    /// @notice A hook that follows delta-edge-case-handling.txt:36 literally. Expected: CurrencyNotSettled().
    function test_afterSwapReturnDelta_signPerRubricL36() public {
        hook.setUseRubricSign(true);
        vm.expectRevert(IPoolManager.CurrencyNotSettled.selector);
        swap(poolKey, true, -1e15, ZERO_BYTES);
    }

    /// @notice The same hook following IHooks.sol:114, in both swap directions. Expected: settles, hook keeps FEE.
    function test_afterSwapReturnDelta_signPerIHooksNatspec() public {
        hook.setUseRubricSign(false);

        uint256 c1Before = currency1.balanceOf(address(hook));
        swap(poolKey, true, -1e15, ZERO_BYTES);
        assertEq(currency1.balanceOf(address(hook)) - c1Before, hook.FEE());

        uint256 c0Before = currency0.balanceOf(address(hook));
        swap(poolKey, false, -1e15, ZERO_BYTES);
        assertEq(currency0.balanceOf(address(hook)) - c0Before, hook.FEE());
    }

    /// @notice Native ETH: SKILL.md:126-128 transfer pattern, then settle{value}(). Expected: NativeTransferFailed(), then success.
    function test_nativeEth_syncTransferSettle_vs_settleValue() public {
        vm.deal(address(manager), 10 ether);
        NativeEthSettler settler = new NativeEthSettler{value: 2 ether}(manager);

        vm.expectRevert(
            abi.encodeWithSelector(
                CustomRevert.WrappedError.selector,
                address(manager),
                bytes4(0),
                bytes(""),
                abi.encodeWithSelector(CurrencyLibrary.NativeTransferFailed.selector)
            )
        );
        settler.run(true);

        // settle{value: 1 ether}() settles the same debt
        settler.run(false);
    }
}
