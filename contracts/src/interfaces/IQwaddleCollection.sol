// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IQwaddleCollection {
    function creatorAccountId() external view returns (uint256);
    function creator() external view returns (address);
    function royaltyBps() external view returns (uint16);
    function reveal(uint256 maxBatches) external;
    function isRevealed(uint256 tokenId) external view returns (bool);
    function burn(uint256 tokenId) external;
}
