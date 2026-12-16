// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {Currency} from "v4-core/src/types/Currency.sol";

// Verbatim pattern from packages/plugins/uniswap-hooks/skills/v4-security-foundations/SKILL.md:126-128
// Real v4-core IPoolManager.settle() takes 0 arguments; passing `currency` fails compilation.
contract BadSettle {
    function settleFromSkill(IPoolManager poolManager, Currency currency) external {
        poolManager.sync(currency);
        poolManager.settle(currency); // SKILL.md:128 -> does not compile
    }
}
