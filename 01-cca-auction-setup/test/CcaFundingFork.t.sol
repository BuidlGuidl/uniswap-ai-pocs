// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "forge-std/interfaces/IERC20.sol";

interface ICCAFactory {
    function initializeDistribution(address token, uint256 amount, bytes calldata configData, bytes32 salt)
        external
        returns (address distributionContract);
}

interface ICCAAuction {
    error InvalidTokenAmountReceived();
    function onTokensReceived() external;
}

struct AuctionParameters {
    address currency;
    address tokensRecipient;
    address fundsRecipient;
    uint64 startBlock;
    uint64 endBlock;
    uint64 claimBlock;
    uint256 tickSpacing;
    address validationHook;
    uint256 floorPrice;
    uint128 requiredCurrencyRaised;
    bytes auctionStepsData;
}

/// @notice Mainnet-fork check of the funding flow in deployer/SKILL.md:299-344.
///   The skill (L321) says: approve the factory, then "The factory will transfer `amount` tokens from your
///   address to the newly created auction contract", then call onTokensReceived().
///   The two tests run that flow and the alternative (transfer to the auction) on the same pinned fork.
contract CcaFundingForkTest is Test {
    ICCAFactory constant FACTORY = ICCAFactory(0xCCccCcCAE7503Cac057829BF2811De42E16e0bD5);
    IERC20 constant UNI = IERC20(0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984);
    uint256 constant AMOUNT = 1_000e18;

    // Block 26631000 = 2026-12-14 20:46:23 UTC. Pinned so results are identical on every run.
    uint256 constant FORK_BLOCK = 26_631_000;

    function setUp() public {
        // A pinned fork needs an RPC that serves historical state. Override with ETH_RPC_URL.
        string memory rpc = vm.envOr("ETH_RPC_URL", string("https://mainnet.gateway.tenderly.co"));
        vm.createSelectFork(rpc, FORK_BLOCK);
    }

    function _validConfig() internal view returns (bytes memory) {
        uint64 startBlock = uint64(block.number + 100);
        uint64 endBlock = startBlock + 10;
        uint64 claimBlock = endBlock; // configurator/SKILL.md:156: claimBlock = endBlock
        // 1 step: mps = 1,000,000 (uint24), blockDelta = 10 (uint40) -> 10 * 1,000,000 = 10,000,000 MPS
        bytes memory stepsData = abi.encodePacked(uint24(1_000_000), uint40(10));
        AuctionParameters memory p = AuctionParameters({
            currency: address(0),
            tokensRecipient: address(this),
            fundsRecipient: address(this),
            startBlock: startBlock,
            endBlock: endBlock,
            claimBlock: claimBlock,
            tickSpacing: uint256(1) << 96,
            validationHook: address(0),
            floorPrice: uint256(1) << 96,
            requiredCurrencyRaised: 0,
            auctionStepsData: stepsData
        });
        return abi.encode(p);
    }

    /// @notice The flow as written in deployer/SKILL.md:299-344: approve the factory, initializeDistribution,
    ///   then onTokensReceived().
    function test_approveFactory_thenOnTokensReceived() public {
        deal(address(UNI), address(this), AMOUNT);

        UNI.approve(address(FACTORY), AMOUNT);
        address auction = FACTORY.initializeDistribution(address(UNI), AMOUNT, _validConfig(), bytes32(uint256(1)));

        // The factory did not pull the tokens: the auction holds 0 and the approval is unused.
        assertEq(UNI.balanceOf(auction), 0);
        assertEq(UNI.allowance(address(this), address(FACTORY)), AMOUNT);

        vm.expectRevert(ICCAAuction.InvalidTokenAmountReceived.selector);
        ICCAAuction(auction).onTokensReceived();
    }

    /// @notice Same setup, but the tokens are transferred to the auction before onTokensReceived().
    function test_transferToAuction_thenOnTokensReceived() public {
        deal(address(UNI), address(this), AMOUNT);

        address auction = FACTORY.initializeDistribution(address(UNI), AMOUNT, _validConfig(), bytes32(uint256(2)));
        UNI.transfer(auction, AMOUNT);
        assertEq(UNI.balanceOf(auction), AMOUNT);

        ICCAAuction(auction).onTokensReceived();
    }
}
