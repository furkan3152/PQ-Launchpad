// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QwaddleCollection} from "./QwaddleCollection.sol";
import {IQwaddleVault} from "./interfaces/IQwaddleVault.sol";
import {QwaddleRenderer} from "./QwaddleRenderer.sol";

/**
 * @title QwaddleFactory
 * @notice Launchpad. Deploys immutable QwaddleCollection contracts whose revenue goes to
 *         the creator's PQ account. Only collections created here can enter the vault.
 *
 * Launch gate: at first only the admin (the team) and creators it allowlists can launch,
 * so the house collection mints first. `openLaunches()` makes launching permissionless
 * for good; it cannot be undone. The admin cannot touch funds, NFTs, listings, fees or
 * any existing collection, and nothing it does affects the vault.
 *
 * Official collections: a collection is marked official only when the admin creates it
 * for the house account (vault account 1, the treasury). All its mint revenue therefore
 * goes to an account that needs an LMS signature to spend from, so whoever holds the
 * admin's ECDSA key cannot create an official collection that pays anyone else.
 *
 * The admin key is an ECDSA key. Whoever holds it can allowlist creators, open launches
 * and hand the admin role on; these only change who may launch.
 *
 * Deployed before the vault with the vault's precomputed address; the vault constructor
 * checks that the address matches.
 */
contract QwaddleFactory {
    uint256 public constant HOUSE_ACCOUNT = 1;

    address public immutable vault;
    QwaddleRenderer public immutable renderer;
    address[] private _collections;
    mapping(address => bool) public isCollection;
    mapping(address => bool) public isOfficial;

    address public admin;
    address public pendingAdmin;
    bool public launchesOpen;
    mapping(address => bool) public allowedCreator;

    event CollectionCreated(address indexed collection, uint256 indexed creatorAccountId, string name, string symbol);
    event CreatorAllowed(address indexed creator, bool allowed);
    event LaunchesOpened();
    event AdminTransferStarted(address indexed from, address indexed to);
    event AdminTransferred(address indexed from, address indexed to);

    error NotCreator();
    error BadConfig();
    error NotAdmin();
    error LaunchesClosed();
    error AlreadyOpen();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    constructor(address vault_, QwaddleRenderer renderer_) {
        vault = vault_;
        renderer = renderer_;
        admin = msg.sender;
        emit AdminTransferred(address(0), msg.sender);
    }

    /// @notice Lets `creator` launch before launches open. No effect once they are open.
    function setCreatorAllowed(address creator, bool allowed) external onlyAdmin {
        if (launchesOpen) revert AlreadyOpen();
        allowedCreator[creator] = allowed;
        emit CreatorAllowed(creator, allowed);
    }

    /// @notice Opens launching to everyone. Irreversible.
    function openLaunches() external onlyAdmin {
        if (launchesOpen) revert AlreadyOpen();
        launchesOpen = true;
        emit LaunchesOpened();
    }

    /// @notice Two-step handover, e.g. to a multisig. address(0) cancels a pending one.
    function transferAdmin(address to) external onlyAdmin {
        pendingAdmin = to;
        emit AdminTransferStarted(msg.sender, to);
    }

    function acceptAdmin() external {
        if (msg.sender != pendingAdmin || msg.sender == address(0)) revert NotAdmin();
        emit AdminTransferred(admin, msg.sender);
        admin = msg.sender;
        pendingAdmin = address(0);
    }

    function canLaunch(address who) public view returns (bool) {
        return launchesOpen || who == admin || allowedCreator[who];
    }

    /// @notice msg.sender must be the cosigner of `c.creatorAccountId`. With an empty
    ///         baseURI the collection starts in on-chain trait setup mode: msg.sender
    ///         uploads the traits and seals it before minting opens.
    function createCollection(QwaddleCollection.Config calldata c) external returns (address) {
        if (!canLaunch(msg.sender)) revert LaunchesClosed();
        IQwaddleVault v = IQwaddleVault(vault);
        if (v.cosignerOf(c.creatorAccountId) != msg.sender) revert NotCreator();
        if (c.royaltyBps > v.MAX_ROYALTY_BPS()) revert BadConfig();
        if (c.maxSupply == 0 || c.maxPerWallet == 0) revert BadConfig();
        if (c.endTime != 0 && c.endTime <= c.startTime) revert BadConfig();

        // Text fields are validated by the collection constructor.
        QwaddleCollection col = new QwaddleCollection(v, renderer, msg.sender, c);
        isCollection[address(col)] = true;
        if (msg.sender == admin && c.creatorAccountId == HOUSE_ACCOUNT) isOfficial[address(col)] = true;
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
