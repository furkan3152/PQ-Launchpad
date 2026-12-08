// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QwaddleCollection} from "./QwaddleCollection.sol";
import {QwaddleCollectionDeployer} from "./QwaddleCollectionDeployer.sol";
import {IQwaddleVault} from "./interfaces/IQwaddleVault.sol";
import {QwaddleRenderer} from "./QwaddleRenderer.sol";

/**
 * @title QwaddleFactory
 * @notice Launchpad. Deploys immutable QwaddleCollection contracts. Only collections
 *         created here can enter the vault.
 *
 * Direct payouts: the vault holds no revenue. Mint revenue and royalties go straight to
 * each collection's payout wallet (QwaddleVault.collectionPayout); the primary fee and
 * the market fee go straight to `protocolPayout` (the owner's wallet). The admin can change protocolPayout only through
 * a public timelock (proposeProtocolPayout, then executeProtocolPayout at least
 * PAYOUT_DELAY later), so a stolen admin key cannot redirect fees at once. The admin or the
 * current protocolPayout wallet can cancel a pending change, and accepting the admin role
 * clears any pending change. The veto is only real if the payout wallet is a different key
 * from the admin key.
 *
 * Launch gate: at first only the admin (the team) and creators it allowlists can launch,
 * so the house collection mints first. `openLaunches()` makes launching permissionless
 * for good; it cannot be undone. Apart from the timelocked protocolPayout, the admin
 * cannot touch funds, NFTs, listings, fees or any existing collection.
 *
 * Burn-to-launch: apart from the admin, a creator launches only by spending
 * QwaddleVault.launchBurnCost launch credits of the creator account, earned by burning
 * launch-pass NFTs (Genesis) from that account. Credits, the launch pass and the cost live in
 * the vault (one source of truth, and this contract stays under the size limit). The launch
 * gate above still applies on top of it.
 *
 * Official collections: a collection is marked official only when the admin creates it
 * for the house account (vault account 1). Creating it also needs msg.sender to be account
 * 1's cosigner (changed only with an LMS signature), and its revenue goes to that wallet
 * until the same cosigner changes it, so the admin's ECDSA key alone cannot create an
 * official collection that pays anyone else.
 *
 * The admin key is an ECDSA key. Whoever holds it can allowlist creators, open launches,
 * hand the admin role on and (with the timelock) change protocolPayout.
 *
 * Deployed before the vault with the vault's precomputed address; the vault constructor
 * checks that the address matches.
 *
 * Size: the collection's creation code lives in QwaddleCollectionDeployer, which this
 * contract creates in its constructor (one transaction, so the deployer's nonce and the
 * predicted vault address are unchanged). Only this factory can call it, and the factory
 * still runs every check and alone records isCollection / isOfficial.
 */
contract QwaddleFactory {
    uint256 internal constant HOUSE_ACCOUNT = 1;
    uint256 public constant PAYOUT_DELAY = 48 hours;

    address public immutable vault;
    QwaddleRenderer public immutable renderer;
    QwaddleCollectionDeployer public immutable collectionDeployer;
    address[] private _collections;
    mapping(address => bool) public isCollection;
    mapping(address => bool) public isOfficial;

    address public admin;
    address public pendingAdmin;
    bool public launchesOpen;
    mapping(address => bool) public allowedCreator;
    /// Wallet that receives the primary fee and the market fee.
    address public protocolPayout;
    /// Pending protocolPayout change and the time it can be executed (0 = none).
    address public pendingProtocolPayout;
    uint64 public protocolPayoutReadyAt;

    event CollectionCreated(address indexed collection, uint256 indexed creatorAccountId, string name, string symbol);
    event CreatorAllowed(address indexed creator, bool allowed);
    event LaunchesOpened();
    event AdminTransferStarted(address indexed from, address indexed to);
    event AdminTransferred(address indexed from, address indexed to);
    event ProtocolPayoutProposed(address indexed to, uint64 readyAt);
    event ProtocolPayoutCancelled(address indexed to);
    event ProtocolPayoutChanged(address indexed from, address indexed to);

    error NotCreator();
    error BadConfig();
    error NotAdmin();
    error LaunchesClosed();
    error AlreadyOpen();
    error NotReady();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    constructor(address vault_, QwaddleRenderer renderer_, address protocolPayout_) {
        if (protocolPayout_ == address(0) || protocolPayout_ == vault_) revert BadConfig();
        vault = vault_;
        renderer = renderer_;
        collectionDeployer = new QwaddleCollectionDeployer();
        admin = msg.sender;
        protocolPayout = protocolPayout_;
        emit AdminTransferred(address(0), msg.sender);
        emit ProtocolPayoutChanged(address(0), protocolPayout_);
    }

    /// @notice Start changing protocolPayout. Replaces a pending proposal and restarts the delay.
    function proposeProtocolPayout(address to) external onlyAdmin {
        if (to == address(0) || to == vault) revert BadConfig();
        uint64 readyAt = uint64(block.timestamp + PAYOUT_DELAY);
        pendingProtocolPayout = to;
        protocolPayoutReadyAt = readyAt;
        emit ProtocolPayoutProposed(to, readyAt);
    }

    /// @notice The admin or the current protocolPayout wallet can cancel. The payout
    ///         wallet's veto still works if a stolen admin key moves the admin role.
    function cancelProtocolPayout() external {
        if (msg.sender != admin && msg.sender != protocolPayout) revert NotAdmin();
        address to = pendingProtocolPayout;
        if (to == address(0)) revert NotReady();
        _clearPendingPayout();
        emit ProtocolPayoutCancelled(to);
    }

    function executeProtocolPayout() external onlyAdmin {
        address to = pendingProtocolPayout;
        if (to == address(0) || block.timestamp < protocolPayoutReadyAt) revert NotReady();
        _clearPendingPayout();
        emit ProtocolPayoutChanged(protocolPayout, to);
        protocolPayout = to;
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
        // A new admin starts with no pending payout change; it must propose (and wait) again.
        address p = pendingProtocolPayout;
        if (p != address(0)) {
            _clearPendingPayout();
            emit ProtocolPayoutCancelled(p);
        }
    }

    function canLaunch(address who) public view returns (bool) {
        return launchesOpen || who == admin || allowedCreator[who];
    }

    /// @notice msg.sender must be the cosigner of `c.creatorAccountId`. Mint revenue and
    ///         royalties go to msg.sender's wallet until the creator account's cosigner
    ///         changes it with QwaddleVault.setCollectionPayout. With an empty
    ///         baseURI the collection starts in on-chain trait setup mode: msg.sender
    ///         uploads the traits and seals it before minting opens.
    function createCollection(QwaddleCollection.Config calldata c) external returns (address) {
        if (!canLaunch(msg.sender)) revert LaunchesClosed();
        IQwaddleVault v = IQwaddleVault(vault);
        if (v.cosignerOf(c.creatorAccountId) != msg.sender) revert NotCreator();
        // Burn-to-launch: everyone but the admin spends the creator account's launch credits
        // (QwaddleVault.launchBurnCost of them; reverts when short).
        if (msg.sender != admin) v.useLaunchCredits(c.creatorAccountId);
        if (c.royaltyBps > v.MAX_ROYALTY_BPS()) revert BadConfig();
        if (c.maxSupply == 0 || c.maxPerWallet == 0) revert BadConfig();
        if (c.endTime != 0 && c.endTime <= c.startTime) revert BadConfig();

        // Text fields are validated by the collection constructor.
        address col = collectionDeployer.deploy(v, renderer, msg.sender, c);
        isCollection[col] = true;
        if (msg.sender == admin && c.creatorAccountId == HOUSE_ACCOUNT) isOfficial[col] = true;
        _collections.push(col);
        emit CollectionCreated(col, c.creatorAccountId, c.name, c.symbol);
        return col;
    }

    /// One copy of the two deletes.
    function _clearPendingPayout() private {
        delete pendingProtocolPayout;
        delete protocolPayoutReadyAt;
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
