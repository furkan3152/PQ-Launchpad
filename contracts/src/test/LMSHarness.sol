// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {LMSVerifier} from "../LMSVerifier.sol";

/// Test-only wrapper exposing the library.
contract LMSHarness {
    function verify(bytes calldata pub, bytes calldata message, bytes calldata sig) external view returns (bool) {
        return LMSVerifier.verify(pub, message, sig);
    }

    function verifyQwaddle(bytes calldata pub, bytes32 message, bytes calldata sig) external view returns (bool) {
        return LMSVerifier.verifyQwaddle(pub, message, sig);
    }
}

/// Test-only contract that tries to re-enter the vault when it receives ETH.
contract Reenterer {
    address public target;
    bytes public payload;
    bool public reentered;
    bool public reentrySucceeded;

    function arm(address target_, bytes calldata payload_) external {
        target = target_;
        payload = payload_;
    }

    receive() external payable {
        if (!reentered && target != address(0)) {
            reentered = true;
            (reentrySucceeded,) = target.call(payload);
        }
    }
}
