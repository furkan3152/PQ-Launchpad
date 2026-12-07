// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IQwaddleVault {
    function cosignerOf(uint256 accountId) external view returns (address);
    function recordMint(uint256 firstTokenId, uint256 quantity, uint256 toAccountId) external payable;
    function MAX_ROYALTY_BPS() external view returns (uint256);
    function useLaunchCredits(uint256 accountId) external;
}
