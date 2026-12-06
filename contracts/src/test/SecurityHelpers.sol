// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Test-only contract used by test/SecurityScenarios.ts. It can act as an account cosigner
/// (through `forward`) and, when it receives ETH or an ERC-721, calls `target` with a
/// stored payload once, recording whether that nested call succeeded and its revert data.
contract HostileReceiver {
    address public target;
    bytes public payload;
    bool public armed;
    bool public reentered;
    bool public reentrySucceeded;
    bytes public reentryResult;

    function arm(address target_, bytes calldata payload_) external {
        target = target_;
        payload = payload_;
        armed = true;
        reentered = false;
        reentrySucceeded = false;
        delete reentryResult;
    }

    /// Lets this contract send transactions, e.g. to be an account's cosigner.
    function forward(address to, bytes calldata data) external payable returns (bytes memory) {
        (bool ok, bytes memory ret) = to.call{value: msg.value}(data);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 32), mload(ret))
            }
        }
        return ret;
    }

    function _hit() private {
        if (armed && !reentered) {
            reentered = true;
            (reentrySucceeded, reentryResult) = target.call(payload);
        }
    }

    receive() external payable {
        _hit();
    }

    function onERC721Received(address, address, uint256, bytes calldata) external returns (bytes4) {
        _hit();
        return this.onERC721Received.selector;
    }
}

