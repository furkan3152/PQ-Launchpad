// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Test-only stand-in for the ArbSys precompile (0x...64). Tests copy its runtime code to
/// that address with hardhat_setCode, so the collection runs its Orbit path on Hardhat.
/// L2 block numbers are offset from the Hardhat block number and L2 block hashes are
/// derived from (not equal to) the Hardhat block hash, so code that wrongly read
/// block.number or blockhash() instead of ArbSys would not match what the tests expect.
/// Like ArbSys, arbBlockHash reverts outside the last 256 L2 blocks and for the current
/// or a future block.
contract MockArbSys {
    uint256 public constant OFFSET = 1_000_000;

    function arbBlockNumber() external view returns (uint256) {
        return block.number + OFFSET;
    }

    function arbBlockHash(uint256 n) external view returns (bytes32) {
        uint256 cur = block.number + OFFSET;
        require(n < cur && n + 256 >= cur, "invalid block number for ArbBlockHash");
        return keccak256(abi.encode("mock-l2", blockhash(n - OFFSET)));
    }
}
