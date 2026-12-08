// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QwaddleCollection} from "./QwaddleCollection.sol";
import {IQwaddleVault} from "./interfaces/IQwaddleVault.sol";
import {QwaddleRenderer} from "./QwaddleRenderer.sol";

/**
 * @title QwaddleCollectionDeployer
 * @notice Holds QwaddleCollection's creation code so QwaddleFactory stays far below the
 *         EIP-170 size limit. Created by QwaddleFactory in its own constructor, so `factory`
 *         is that factory and nothing else can ever create through it. It keeps no state and
 *         makes no decisions: the factory runs every check, then calls deploy() and registers
 *         the returned address (isCollection / isOfficial live only in the factory).
 */
contract QwaddleCollectionDeployer {
    address public immutable factory;

    error NotFactory();

    constructor() {
        factory = msg.sender;
    }

    function deploy(IQwaddleVault vault, QwaddleRenderer renderer, address creator, QwaddleCollection.Config calldata c)
        external
        returns (address)
    {
        if (msg.sender != factory) revert NotFactory();
        return address(new QwaddleCollection(vault, renderer, msg.sender, creator, c));
    }
}
