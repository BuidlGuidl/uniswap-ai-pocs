// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

// Verbatim cast from evals/suites/v4-security-foundations/rubrics/delta-edge-case-handling.txt:16
// and packages/plugins/uniswap-hooks/skills/v4-security-foundations/references/vulnerabilities-catalog.md:99
contract BadCast {
    function checkBounds(uint256 amount) external pure {
        require(amount <= uint256(type(int128).max), "Amount exceeds int128 max");
    }
}
