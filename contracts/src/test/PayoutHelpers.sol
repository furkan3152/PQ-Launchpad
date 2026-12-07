// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Test-only payout wallets used by test/DirectPayouts.ts.

/// Refuses every ETH transfer.
contract RevertingPayout {
    receive() external payable {
        revert("no");
    }
}

/// Burns all the gas it is given.
contract GasBurnerPayout {
    uint256 public sink;

    receive() external payable {
        while (true) {
            sink += 1;
        }
    }
}

/// Accepts ETH after spending about `work` rounds of hashing (a heavy smart wallet).
contract GasHungryPayout {
    uint256 public immutable work;
    bytes32 public last;

    constructor(uint256 work_) {
        work = work_;
    }

    receive() external payable {
        bytes32 h;
        for (uint256 i = 0; i < work; ++i) {
            h = keccak256(abi.encode(h, i));
        }
        last = h;
    }
}

/// Return bomb: answers every ETH transfer with `size` bytes of return data (or of revert
/// data when `fail` is set), paying the memory for them itself. Used by test/ReturnBomb.ts.
contract ReturnBombReceiver {
    uint256 public immutable size;
    bool public immutable fail;

    constructor(uint256 size_, bool fail_) {
        size = size_;
        fail = fail_;
    }

    receive() external payable {
        uint256 n = size;
        if (fail) {
            assembly {
                revert(0, n)
            }
        }
        assembly {
            return(0, n)
        }
    }
}
