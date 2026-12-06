// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QwaddleCollection} from "./QwaddleCollection.sol";
import {IQwaddleVault} from "./interfaces/IQwaddleVault.sol";

/**
 * @title QwaddleFactory
 * @notice Permissionless launchpad. Deploys immutable QwaddleCollection contracts whose
 *         revenue goes to the creator's PQ account. Only collections created here can
 *         enter the vault.
 *
 * Deployed before the vault with the vault's precomputed address; the vault constructor
 * checks that the address matches.
 */
contract QwaddleFactory {
    address public immutable vault;
    address[] private _collections;
    mapping(address => bool) public isCollection;

    event CollectionCreated(address indexed collection, uint256 indexed creatorAccountId, string name, string symbol);

    error NotCreator();
    error BadConfig();

    constructor(address vault_) {
        vault = vault_;
    }

    /// @notice msg.sender must be the cosigner of `c.creatorAccountId`.
    function createCollection(QwaddleCollection.Config calldata c) external returns (address) {
        IQwaddleVault v = IQwaddleVault(vault);
        if (v.cosignerOf(c.creatorAccountId) != msg.sender) revert NotCreator();
        if (c.royaltyBps > v.MAX_ROYALTY_BPS()) revert BadConfig();
        if (c.maxSupply == 0 || c.maxPerWallet == 0) revert BadConfig();
        if (c.endTime != 0 && c.endTime <= c.startTime) revert BadConfig();
        if (bytes(c.name).length == 0 || bytes(c.symbol).length == 0) revert BadConfig();

        QwaddleCollection col = new QwaddleCollection(v, c);
        isCollection[address(col)] = true;
        _collections.push(address(col));
        emit CollectionCreated(address(col), c.creatorAccountId, c.name, c.symbol);
        return address(col);
    }

    function collectionCount() external view returns (uint256) {
        return _collections.length;
    }

    function collections(uint256 offset, uint256 limit) external view returns (address[] memory out) {
        uint256 n = _collections.length;
        if (offset >= n) return out;
        uint256 end = offset + limit > n ? n : offset + limit;
        out = new address[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            out[i - offset] = _collections[i];
        }
    }
}
