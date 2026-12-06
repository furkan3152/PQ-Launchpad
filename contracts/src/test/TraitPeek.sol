// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IPeekCollection {
    function totalMinted() external view returns (uint256);
    function mint(uint256 quantity, uint256 toAccountId) external payable;
    function traitsOf(uint256 tokenId) external view returns (uint256[] memory);
}

/// Test-only contract used by test/SecurityRegressions.ts. It mints and then tries to read
/// the new token's traits in the same transaction, the way a contract would that mints only
/// when it likes the draw. With commit and reveal the read must revert.
contract TraitPeek {
    function mintAndPeek(IPeekCollection col, uint256 toAccountId) external returns (uint256[] memory) {
        col.mint(1, toAccountId);
        return col.traitsOf(col.totalMinted());
    }
}
