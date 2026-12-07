// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {LMSVerifier} from "./LMSVerifier.sol";
import {IQwaddleFactory} from "./interfaces/IQwaddleFactory.sol";
import {IQwaddleCollection} from "./interfaces/IQwaddleCollection.sol";

/**
 * @title QwaddleVault
 * @notice Post-quantum accounts, NFT custody and marketplace for Qwaddle collections.
 *
 * Every account is controlled by an LMS (RFC 8554, H10/W4) key. During the beta every
 * authorised operation needs BOTH a valid LMS signature AND a transaction sent by the
 * account's cosigner wallet, so neither a broken classical key nor a bug in the LMS
 * verifier is enough on its own to move assets.
 *
 * One-time leaves: a leaf is spent as soon as its signature verifies, even when the
 * operation itself then fails (the op body runs in a self-call wrapped in try/catch and
 * a failure is reported with OpFailed). A signature that reached the chain can therefore
 * never be followed by a second signature on the same leaf that the vault would accept.
 * Every signed operation also carries a deadline, so a signature that never landed
 * expires.
 *
 * A separate LMS recovery key can replace the cosigner and the main key after
 * RECOVERY_DELAY; the main key (with the cosigner) can cancel it before then, and can
 * replace the recovery key itself. Starting a recovery needs only the recovery key: it is
 * a single factor, protected by the delay and the owner's ability to cancel.
 *
 * Cosigner changes need the new address to accept (acceptCosigner, or sending
 * finalizeRecovery), so no account can be attached to a wallet that did not agree.
 *
 * Caps: ACCOUNT_BALANCE_CAP and GLOBAL_TVL_CAP limit ETH deposited with depositETH.
 * Sale credits are not capped, so no third party can block buys by filling the vault.
 *
 * Direct payouts: the vault holds no revenue. Inside the mint or buy transaction it sends
 * the primary fee and the market fee to factory.protocolPayout(), and mint revenue and
 * royalties to collectionPayout(collection) (event Payout). Only a seller's proceeds
 * are credited, to the seller's own PQ account. Every payout call gets exactly
 * PAYOUT_GAS and returns no data, and the sender must leave enough gas for that, so a
 * failure cannot be forced with a low gas limit. If a payout fails (event PayoutFailed):
 * - mint: a failed primary fee is added to the creator payout; a failed creator payout
 *   reverts the mint (it only affects the creator's own collection);
 * - buy: the failed market fee or royalty is credited to the seller instead, so no
 *   payout address can block a secondary sale.
 * Payout addresses are expected to be wallets (EOAs or simple smart wallets).
 * A collection's payout wallet is the wallet that created it (collection.creator()) until
 * the creator account's current cosigner sets another with setCollectionPayout.
 *
 * Burn-to-launch: an account burns launch-pass NFTs (the Genesis collection) with the
 * LMS-signed OP_BURN_NFT and earns one launch credit per burn. Launching a collection costs
 * launchBurnCost credits (QwaddleFactory.createCollection calls useLaunchCredits; the
 * factory admin is exempt). A launch spends only credits the LMS key armed for it with
 * OP_ARM_LAUNCH, so the cosigner wallet alone cannot spend them; the launch returns any
 * armed credits it did not need, and a cosigner proposal or a recovery start disarms them.
 * Burning is final: the token is destroyed, not held. Credits are
 * not transferable and are not money. The factory admin can set the launch pass (an
 * official collection, or 0 to turn burning off) and the cost (0..MAX_LAUNCH_BURN_COST);
 * it cannot burn, move or touch anyone's tokens or credits. Both settings take effect at
 * once, with no delay: credits already earned are kept, but a later launch pays the cost
 * in force when it runs.
 *
 * There is no owner, no upgrade path, no pause and no rescue function. The factory admin's
 * only rights here are the two burn-to-launch settings above.
 */
contract QwaddleVault is ReentrancyGuard {
    // ---------------------------------------------------------------- constants

    bytes32 public constant DOMAIN_TAG = keccak256("QWADDLE_V2");
    uint256 public constant LEAVES = LMSVerifier.QWADDLE_LEAVES;
    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_FEE_BPS = 1_000;
    uint256 public constant MAX_ROYALTY_BPS = 1_000;
    uint256 public constant TREASURY_ACCOUNT = 1;
    /// Gas given to every payout call (see the contract notes).
    uint256 public constant PAYOUT_GAS = 100_000;
    uint8 public constant PAY_MINT = 1;
    uint8 public constant PAY_PRIMARY_FEE = 2;
    uint8 public constant PAY_MARKET_FEE = 3;
    uint8 public constant PAY_ROYALTY = 4;

    uint8 public constant OP_OPEN = 1;
    uint8 public constant OP_WITHDRAW_ETH = 2;
    uint8 public constant OP_UNVAULT_NFT = 3;
    uint8 public constant OP_TRANSFER_NFT = 4;
    uint8 public constant OP_LIST = 5;
    uint8 public constant OP_CANCEL = 6;
    uint8 public constant OP_ROTATE_KEY = 7;
    uint8 public constant OP_SET_COSIGNER = 8;
    uint8 public constant OP_CANCEL_RECOVERY = 9;
    uint8 public constant OP_START_RECOVERY = 10;
    uint8 public constant OP_ROTATE_RECOVERY = 11;
    uint8 public constant OP_BURN_NFT = 12;
    uint8 public constant OP_ARM_LAUNCH = 13;
    /// Upper bound of launchBurnCost.
    uint256 public constant MAX_LAUNCH_BURN_COST = 100;

    // --------------------------------------------------------------- immutables

    IQwaddleFactory public immutable factory;
    uint256 public immutable MARKET_FEE_BPS;
    uint256 public immutable PRIMARY_FEE_BPS;
    uint256 public immutable ACCOUNT_BALANCE_CAP;
    uint256 public immutable GLOBAL_TVL_CAP;
    uint256 public immutable RECOVERY_DELAY;

    // -------------------------------------------------------------------- types

    struct PublicKey {
        bytes16 I;
        bytes32 T;
    }

    struct Account {
        address cosigner;
        uint32 nextLeaf;
        uint32 recoveryNextLeaf;
        uint32 keyEpoch;
        uint32 listingGen;
        PublicKey main;
        PublicKey recovery;
        uint256 balance;
    }

    struct PendingRecovery {
        address newCosigner;
        uint64 readyAt;
        PublicKey newMain;
    }

    struct Listing {
        address collection;
        uint256 tokenId;
        uint256 seller;
        uint256 price;
        uint32 gen;
        bool active;
    }

    struct NftRef {
        address collection;
        uint256 tokenId;
    }

    // -------------------------------------------------------------------- state

    uint256 public accountCount;
    uint256 public listingCount;
    uint256 public totalBalances;

    mapping(uint256 => Account) private _accounts;
    mapping(uint256 => PendingRecovery) private _recoveries;
    /// keccak256(I, T) of every LMS public key ever registered. A key may back at most one
    /// account role, ever, otherwise two accounts could consume the same one-time leaf.
    /// The full key is used, not I alone: I is chosen by whoever generates a key, so
    /// registering by I would let anyone block a key whose I they have seen.
    mapping(bytes32 => bool) public keyUsed;
    /// Address a cosigner change waits on; it takes effect when that address accepts.
    mapping(uint256 => address) public pendingCosigner;
    /// collection => tokenId => accountId (0 = not held by the vault)
    mapping(address => mapping(uint256 => uint256)) public ownerAccount;
    /// collection => tokenId => active listing id (0 = none)
    mapping(address => mapping(uint256 => uint256)) public activeListing;
    mapping(uint256 => Listing) private _listings;

    mapping(uint256 => NftRef[]) private _holdings;
    mapping(address => mapping(uint256 => uint256)) private _holdingIndex; // 1-based
    mapping(address => uint256[]) private _accountsByCosigner;
    /// Payout wallet set with setCollectionPayout (0 = collection.creator()).
    mapping(address => address) private _payout;

    /// Burn-to-launch (see the contract notes). The only collection OP_BURN_NFT accepts
    /// (0 = burning is off), the credits a launch costs, and each account's credits.
    address public launchPass;
    uint256 public launchBurnCost = 10;
    mapping(uint256 => uint256) public launchCredits;
    /// Credits set aside for the next launch with OP_ARM_LAUNCH; the only credits a launch spends.
    mapping(uint256 => uint256) public launchArmed;

    // ------------------------------------------------------------------- events

    event AccountOpened(uint256 indexed accountId, address indexed cosigner, bytes16 mainKeyId, bytes16 recoveryKeyId);
    event Deposited(uint256 indexed accountId, address indexed from, uint256 amount);
    event Withdrawn(uint256 indexed accountId, address indexed to, uint256 amount);
    event Credited(uint256 indexed accountId, uint256 amount, uint8 reason);
    event NftDeposited(uint256 indexed accountId, address indexed collection, uint256 indexed tokenId);
    event NftMinted(uint256 indexed accountId, address indexed collection, uint256 firstTokenId, uint256 quantity);
    event NftMoved(
        uint256 indexed fromAccount, uint256 indexed toAccount, address indexed collection, uint256 tokenId
    );
    event NftUnvaulted(uint256 indexed accountId, address indexed collection, uint256 indexed tokenId, address to);
    event Listed(
        uint256 indexed listingId, uint256 indexed seller, address indexed collection, uint256 tokenId, uint256 price
    );
    event ListingClosed(uint256 indexed listingId);
    event Sold(uint256 indexed listingId, uint256 indexed buyerAccount, address buyer, uint256 price);
    /// ETH sent out of the vault as revenue. kind: PAY_MINT, PAY_PRIMARY_FEE, PAY_MARKET_FEE, PAY_ROYALTY.
    event Payout(address indexed collection, uint8 indexed kind, address indexed to, uint256 amount);
    event CollectionPayoutChanged(address indexed collection, address indexed payout);
    /// A payout `to` refused; see the contract notes for where the amount went instead.
    event PayoutFailed(address indexed collection, uint8 indexed kind, address indexed to, uint256 amount);
    event LeafUsed(uint256 indexed accountId, bool recoveryKey, uint32 leaf, uint8 opType);
    event KeyRotated(uint256 indexed accountId, uint32 keyEpoch, bytes16 newKeyId);
    event CosignerChanged(uint256 indexed accountId, address cosigner);
    event CosignerProposed(uint256 indexed accountId, address cosigner);
    event RecoveryKeyRotated(uint256 indexed accountId, bytes16 newKeyId);
    /// A signed operation whose leaf was spent but whose body reverted with `reason`.
    event OpFailed(uint256 indexed accountId, uint32 leaf, uint8 opType, bytes reason);
    event RecoveryStarted(uint256 indexed accountId, address newCosigner, bytes16 newKeyId, uint64 readyAt);
    event RecoveryCancelled(uint256 indexed accountId);
    event RecoveryFinalized(uint256 indexed accountId, uint32 keyEpoch);
    /// A launch-pass token was burned from `accountId`; `credits` is its new credit count.
    event LaunchCreditEarned(
        uint256 indexed accountId, address indexed collection, uint256 indexed tokenId, uint256 credits
    );
    /// The LMS key set `accountId`'s armed credits to `armed` (0 = disarmed).
    event LaunchArmed(uint256 indexed accountId, uint256 armed);
    /// A launch by `accountId` spent `cost` credits; `credits` are left (unarmed).
    event LaunchCreditsUsed(uint256 indexed accountId, uint256 cost, uint256 credits);
    event LaunchPassSet(address indexed collection);
    event LaunchBurnCostChanged(uint256 cost);

    uint8 private constant CREDIT_SALE = 1;
    /// A market fee or royalty whose payout failed, credited to the seller (see buy).
    uint8 private constant CREDIT_PAYOUT_FALLBACK = 5;
    /// See _touch: gas cap and batch count for the collection's reveal().
    uint256 private constant TOUCH_GAS = 150_000;
    uint256 private constant TOUCH_BATCHES = 2;

    // ------------------------------------------------------------------- errors

    error BadConfig();
    error BadPublicKey();
    error KeyAlreadyUsed();
    error BadSignature();
    error BadLeaf();
    error NotCosigner();
    error NoAccount();
    error NotCollection();
    error NotHolder();
    error AlreadyListed();
    error ListingInactive();
    error WrongPrice();
    error CapExceeded();
    error InsufficientBalance();
    error TransferFailed();
    error UnknownOp();
    error NoRecovery();
    error RecoveryNotReady();
    error ZeroAddress();
    error Expired();
    error OutOfGas();
    error OnlyVault();
    error NotRevealed();
    error NotAdmin();
    error NotLaunchPass();
    error NotEnoughCredits();
    error NotFactory();

    // -------------------------------------------------------------- constructor

    /**
     * @param factory_ Factory deployed beforehand with this vault's (precomputed) address.
     * @param treasuryCosigner Cosigner wallet of the treasury account (id 1).
     * @param treasuryMain LMS public key of the treasury account.
     * @param treasuryRecovery LMS recovery public key of the treasury account.
     */
    constructor(
        IQwaddleFactory factory_,
        uint256 marketFeeBps,
        uint256 primaryFeeBps,
        uint256 accountBalanceCap,
        uint256 globalTvlCap,
        uint256 recoveryDelay,
        address treasuryCosigner,
        bytes memory treasuryMain,
        bytes memory treasuryRecovery
    ) {
        if (factory_.vault() != address(this)) revert BadConfig();
        if (marketFeeBps > MAX_FEE_BPS || primaryFeeBps > MAX_FEE_BPS) revert BadConfig();
        if (accountBalanceCap == 0 || globalTvlCap < accountBalanceCap) revert BadConfig();
        if (recoveryDelay < 1 hours || recoveryDelay > 90 days) revert BadConfig();
        if (treasuryCosigner == address(0)) revert ZeroAddress();
        factory = factory_;
        MARKET_FEE_BPS = marketFeeBps;
        PRIMARY_FEE_BPS = primaryFeeBps;
        ACCOUNT_BALANCE_CAP = accountBalanceCap;
        GLOBAL_TVL_CAP = globalTvlCap;
        RECOVERY_DELAY = recoveryDelay;
        // The deployer checks these keys off-chain; no proof of possession is required here.
        _createAccount(treasuryCosigner, _parseKey(treasuryMain), _parseKey(treasuryRecovery), 0, 0);
    }

    // ------------------------------------------------------------------- views

    function getAccount(uint256 accountId) external view returns (Account memory) {
        return _accounts[accountId];
    }

    function getRecovery(uint256 accountId) external view returns (PendingRecovery memory) {
        return _recoveries[accountId];
    }

    function getListing(uint256 listingId) external view returns (Listing memory) {
        return _listings[listingId];
    }

    /// Wallet that receives `collection`'s mint revenue (minus the primary fee) and royalties.
    function collectionPayout(address collection) public view returns (address p) {
        p = _payout[collection];
        if (p == address(0)) p = IQwaddleCollection(collection).creator();
    }

    function cosignerOf(uint256 accountId) external view returns (address) {
        return _accounts[accountId].cosigner;
    }

    /// Every holding of an account. Anyone can mint or sell into any account, so this list
    /// can be made long; read it with holdingsCount + holdingsPage instead.
    function holdingsOf(uint256 accountId) external view returns (NftRef[] memory) {
        return _holdings[accountId];
    }

    function holdingsCount(uint256 accountId) external view returns (uint256) {
        return _holdings[accountId].length;
    }

    function holdingsPage(uint256 accountId, uint256 offset, uint256 limit)
        external
        view
        returns (NftRef[] memory out)
    {
        NftRef[] storage all = _holdings[accountId];
        uint256 n = all.length;
        if (offset >= n) return out;
        uint256 end = limit > n - offset ? n : offset + limit;
        out = new NftRef[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            out[i - offset] = all[i];
        }
    }

    /// True once `pubKey` (56-byte LMS public key) backs an account role.
    function isKeyUsed(bytes memory pubKey) external view returns (bool) {
        return keyUsed[_keyHash(_parseKey(pubKey))];
    }

    /// Accounts that ever had `cosigner` as cosigner; check `cosignerOf` for the current one.
    function accountsOf(address cosigner) external view returns (uint256[] memory) {
        return _accountsByCosigner[cosigner];
    }

    function isListingValid(uint256 listingId) public view returns (bool) {
        Listing storage l = _listings[listingId];
        return l.active && l.gen == _accounts[l.seller].listingGen
            && ownerAccount[l.collection][l.tokenId] == l.seller && activeListing[l.collection][l.tokenId] == listingId;
    }

    /// The 32-byte message an LMS key signs for an operation.
    function opDigest(
        uint256 accountId,
        uint32 keyEpoch,
        uint32 leaf,
        uint8 opType,
        uint64 deadline,
        bytes memory opData
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                DOMAIN_TAG,
                block.chainid,
                address(this),
                accountId,
                keyEpoch,
                leaf,
                opType,
                deadline,
                keccak256(opData)
            )
        );
    }

    /// Message both keys of a new account sign with leaf 0. It names both keys and the
    /// cosigner, so neither key can be paired with a key or wallet its owner did not pick,
    /// and it names no account id or epoch, so a failed open can be resent with the very
    /// same signatures instead of signing leaf 0 twice.
    function openPopDigest(bytes memory mainPub, bytes memory recoveryPub, address cosigner)
        public
        view
        returns (bytes32)
    {
        return opDigest(0, 0, 0, OP_OPEN, 0, abi.encodePacked(mainPub, recoveryPub, cosigner));
    }

    /// Message a key added to an existing account signs with leaf 0. `opType` is
    /// OP_ROTATE_KEY or OP_START_RECOVERY for a new main key and OP_ROTATE_RECOVERY for a
    /// new recovery key. It names the account and the purpose, so it is accepted nowhere
    /// else (in particular not by openAccount), and neither the cosigner nor the epoch, so
    /// a retry yields the same message.
    function keyPopDigest(uint256 accountId, uint8 opType, bytes memory pubKey) public view returns (bytes32) {
        return opDigest(accountId, 0, 0, opType, 0, pubKey);
    }

    // ---------------------------------------------------- unsigned entry points

    /**
     * @notice Open a PQ account whose cosigner is msg.sender. Both keys prove possession
     *         by signing openPopDigest(mainPub, recoveryPub, msg.sender) with their leaf 0.
     */
    function openAccount(bytes calldata mainPub, bytes calldata recoveryPub, bytes calldata mainPop, bytes calldata recoveryPop)
        external
        returns (uint256 accountId)
    {
        PublicKey memory m = _parseKey(mainPub);
        PublicKey memory r = _parseKey(recoveryPub);
        bytes32 digest = openPopDigest(mainPub, recoveryPub, msg.sender);
        _checkPop(mainPub, digest, mainPop);
        _checkPop(recoveryPub, digest, recoveryPop);
        accountId = _createAccount(msg.sender, m, r, 1, 1);
    }

    /// @notice Deposits are the only inflow the caps apply to.
    function depositETH(uint256 accountId) external payable nonReentrant {
        Account storage a = _existing(accountId);
        if (totalBalances + msg.value > GLOBAL_TVL_CAP) revert CapExceeded();
        if (a.balance + msg.value > ACCOUNT_BALANCE_CAP) revert CapExceeded();
        _credit(accountId, msg.value);
        emit Deposited(accountId, msg.sender, msg.value);
    }

    /// @notice Move a Qwaddle NFT owned by msg.sender into `accountId`.
    function depositNFT(address collection, uint256 tokenId, uint256 accountId) external nonReentrant {
        if (!factory.isCollection(collection)) revert NotCollection();
        _existing(accountId);
        // transferFrom(msg.sender, ...) fails unless msg.sender is the current owner, so an
        // operator approval given to the vault can never be used by a third party.
        IERC721(collection).transferFrom(msg.sender, address(this), tokenId);
        if (IERC721(collection).ownerOf(tokenId) != address(this)) revert NotHolder();
        _assign(collection, tokenId, accountId);
        emit NftDeposited(accountId, collection, tokenId);
    }

    /// @notice Called by a Qwaddle collection right after minting tokens to the vault.
    function recordMint(uint256 firstTokenId, uint256 quantity, uint256 toAccountId) external payable nonReentrant {
        address collection = msg.sender;
        if (!factory.isCollection(collection)) revert NotCollection();
        _existing(toAccountId);
        for (uint256 i = 0; i < quantity; ++i) {
            uint256 id = firstTokenId + i;
            if (IERC721(collection).ownerOf(id) != address(this) || ownerAccount[collection][id] != 0) {
                revert NotHolder();
            }
            _assign(collection, id, toAccountId);
        }
        emit NftMinted(toAccountId, collection, firstTokenId, quantity);
        if (msg.value > 0) {
            // Rounding: the fee rounds down, the creator payout gets the rest.
            uint256 fee = msg.value * PRIMARY_FEE_BPS / BPS;
            uint256 rest = msg.value - fee;
            if (!_pay(collection, PAY_PRIMARY_FEE, factory.protocolPayout(), fee)) rest = msg.value;
            if (!_pay(collection, PAY_MINT, collectionPayout(collection), rest)) revert TransferFailed();
        }
    }

    /// @notice Buy a listed NFT into `toAccountId`, paying exactly the listed price.
    function buy(uint256 listingId, uint256 toAccountId) external payable nonReentrant {
        if (!isListingValid(listingId)) revert ListingInactive();
        _existing(toAccountId);
        Listing storage l = _listings[listingId];
        if (msg.value != l.price) revert WrongPrice();
        address collection = l.collection;
        uint256 tokenId = l.tokenId;
        uint256 seller = l.seller;
        uint256 price = l.price;

        _closeListing(listingId);
        _move(collection, tokenId, seller, toAccountId);
        _touch(collection);

        // Rounding: fee and royalty round down, the seller gets the rest.
        uint256 fee = price * MARKET_FEE_BPS / BPS;
        uint256 royalty = price * IQwaddleCollection(collection).royaltyBps() / BPS;
        _creditTagged(seller, price - fee - royalty, CREDIT_SALE);
        emit Sold(listingId, toAccountId, msg.sender, price);

        // Interactions last. A payout that fails goes to the seller, so it cannot block the sale.
        uint256 back;
        if (!_pay(collection, PAY_MARKET_FEE, factory.protocolPayout(), fee)) back = fee;
        if (!_pay(collection, PAY_ROYALTY, collectionPayout(collection), royalty)) back += royalty;
        if (back > 0) _creditTagged(seller, back, CREDIT_PAYOUT_FALLBACK);
    }

    /// Sends `amount` to `to` with exactly PAYOUT_GAS and no return data copied. Reverts
    /// (OutOfGas) unless the callee can get all of PAYOUT_GAS, so a sender cannot make a
    /// payout fail by choosing a low gas limit. Returns false if `to` refused.
    function _pay(address collection, uint8 kind, address to, uint256 amount) private returns (bool ok) {
        if (amount == 0) return true;
        // 64/63 for the call's 1/64 rule, plus the call's own cost (value, cold account, new account).
        if (gasleft() < PAYOUT_GAS * 64 / 63 + 40_000) revert OutOfGas();
        assembly ("memory-safe") {
            ok := call(PAYOUT_GAS, to, amount, 0, 0, 0, 0)
        }
        if (ok) emit Payout(collection, kind, to, amount);
        else emit PayoutFailed(collection, kind, to, amount);
    }

    // ------------------------------------------------------ signed entry points

    /**
     * @notice Run an operation authorised by the account's main LMS key. Must be sent by
     *         the account's cosigner before `deadline`. The leaf index is read from the
     *         signature itself.
     * @dev Once the signature verifies, the leaf is spent and stays spent: the op body
     *      runs in a self-call and a revert inside it is caught and reported with
     *      OpFailed. Only running out of gas inside the body reverts the whole call, so
     *      that gas estimation finds a limit at which the op actually runs.
     * @return ok False when the op body reverted (see OpFailed).
     */
    function execute(uint256 accountId, uint8 opType, bytes calldata opData, uint64 deadline, bytes calldata sig)
        external
        nonReentrant
        returns (bool ok)
    {
        Account storage a = _existing(accountId);
        if (msg.sender != a.cosigner) revert NotCosigner();
        if (block.timestamp > deadline) revert Expired();
        uint32 leaf = _leafOf(sig);
        if (leaf < a.nextLeaf || leaf >= LEAVES) revert BadLeaf();
        bytes32 digest = opDigest(accountId, a.keyEpoch, leaf, opType, deadline, opData);
        if (!LMSVerifier.verifyQwaddle(_keyBytes(a.main), digest, sig)) revert BadSignature();
        a.nextLeaf = leaf + 1;
        emit LeafUsed(accountId, false, leaf, opType);

        uint256 gasBefore = gasleft();
        try this.runOp(accountId, opType, opData) {
            ok = true;
        } catch (bytes memory reason) {
            // The callee gets at most 63/64 of the gas; if it used all of it, the caller
            // is left with about 1/64. Treat that as out of gas, not as a failed op.
            if (gasleft() <= gasBefore / 63) revert OutOfGas();
            emit OpFailed(accountId, leaf, opType, reason);
        }
    }

    /// @dev Body of execute(). Only the vault itself may call it, from execute().
    function runOp(uint256 accountId, uint8 opType, bytes calldata opData) external {
        if (msg.sender != address(this)) revert OnlyVault();
        Account storage a = _accounts[accountId];
        if (opType == OP_WITHDRAW_ETH) {
            (address to, uint256 amount) = abi.decode(opData, (address, uint256));
            _withdraw(accountId, a, to, amount);
        } else if (opType == OP_UNVAULT_NFT) {
            (address collection, uint256 tokenId, address to) = abi.decode(opData, (address, uint256, address));
            _requireRevealed(collection, tokenId);
            _unvault(accountId, collection, tokenId, to);
        } else if (opType == OP_TRANSFER_NFT) {
            (address collection, uint256 tokenId, uint256 toAccount) = abi.decode(opData, (address, uint256, uint256));
            _existing(toAccount);
            _requireHolder(collection, tokenId, accountId);
            _closeListingOf(collection, tokenId);
            _move(collection, tokenId, accountId, toAccount);
            _touch(collection);
        } else if (opType == OP_LIST) {
            (address collection, uint256 tokenId, uint256 price) = abi.decode(opData, (address, uint256, uint256));
            _requireRevealed(collection, tokenId);
            _list(accountId, a, collection, tokenId, price);
        } else if (opType == OP_CANCEL) {
            uint256 listingId = abi.decode(opData, (uint256));
            Listing storage l = _listings[listingId];
            if (!l.active || l.seller != accountId) revert ListingInactive();
            _closeListing(listingId);
        } else if (opType == OP_ROTATE_KEY) {
            (bytes memory newPub, bytes memory pop) = abi.decode(opData, (bytes, bytes));
            _rotate(accountId, a, newPub, pop);
        } else if (opType == OP_SET_COSIGNER) {
            address newCosigner = abi.decode(opData, (address));
            _proposeCosigner(accountId, a, newCosigner);
        } else if (opType == OP_CANCEL_RECOVERY) {
            if (_recoveries[accountId].readyAt == 0) revert NoRecovery();
            delete _recoveries[accountId];
            emit RecoveryCancelled(accountId);
        } else if (opType == OP_ROTATE_RECOVERY) {
            (bytes memory newPub, bytes memory pop) = abi.decode(opData, (bytes, bytes));
            _rotateRecovery(accountId, a, newPub, pop);
        } else if (opType == OP_BURN_NFT) {
            (address collection, uint256 tokenId) = abi.decode(opData, (address, uint256));
            _burnForCredit(accountId, collection, tokenId);
        } else if (opType == OP_ARM_LAUNCH) {
            _arm(accountId, abi.decode(opData, (uint256)));
        } else {
            revert UnknownOp();
        }
    }

    /**
     * @notice Set the wallet that receives `collection`'s mint revenue and royalties. Only
     *         the current cosigner of the collection's creator account, so the right follows
     *         LMS-signed cosigner changes. A wallet that refuses ETH makes the collection's
     *         mints revert; it never blocks a secondary sale (see buy).
     */
    function setCollectionPayout(address collection, address to) external nonReentrant {
        if (!factory.isCollection(collection)) revert NotCollection();
        if (msg.sender != _accounts[IQwaddleCollection(collection).creatorAccountId()].cosigner) revert NotCosigner();
        if (to == address(0) || to == address(this)) revert ZeroAddress();
        _payout[collection] = to;
        emit CollectionPayoutChanged(collection, to);
    }

    // ---------------------------------------------------------- burn-to-launch

    /// @notice Factory admin: the collection OP_BURN_NFT accepts. Must be official (created
    ///         by the admin for the house account); address(0) turns burning off.
    function setLaunchPass(address collection) external {
        if (msg.sender != factory.admin()) revert NotAdmin();
        if (collection != address(0) && !factory.isOfficial(collection)) revert NotCollection();
        launchPass = collection;
        emit LaunchPassSet(collection);
    }

    /// @notice Factory admin: credits a launch costs, 0..MAX_LAUNCH_BURN_COST.
    function setLaunchBurnCost(uint256 cost) external {
        if (msg.sender != factory.admin()) revert NotAdmin();
        if (cost > MAX_LAUNCH_BURN_COST) revert BadConfig();
        launchBurnCost = cost;
        emit LaunchBurnCostChanged(cost);
    }

    /// @notice Spends launchBurnCost of `accountId`'s armed credits (OP_ARM_LAUNCH) and
    ///         returns the rest to its unarmed credits. Only the factory calls it, from
    ///         createCollection, after checking the caller is the account's cosigner.
    ///         Makes no external call.
    function useLaunchCredits(uint256 accountId) external {
        if (msg.sender != address(factory)) revert NotFactory();
        uint256 cost = launchBurnCost;
        uint256 armed = launchArmed[accountId];
        if (armed < cost) revert NotEnoughCredits();
        delete launchArmed[accountId];
        uint256 left = launchCredits[accountId] += armed - cost;
        emit LaunchCreditsUsed(accountId, cost, left);
    }

    /**
     * @notice Accept a cosigner change proposed with OP_SET_COSIGNER. Must be sent by the
     *         proposed address, which proves it agrees to back the account.
     */
    function acceptCosigner(uint256 accountId) external nonReentrant {
        Account storage a = _existing(accountId);
        address next = pendingCosigner[accountId];
        if (next == address(0) || msg.sender != next) revert NotCosigner();
        delete pendingCosigner[accountId];
        _setCosigner(accountId, a, next);
    }

    /**
     * @notice Start replacing the cosigner and main key with the recovery key. Needs no
     *         cosigner, so it also works after the wallet is lost. A later call replaces
     *         a pending request and restarts the delay.
     * @param newMainPop Leaf-0 signature of the new main key over
     *        keyPopDigest(accountId, OP_START_RECOVERY, newMainPub).
     * @param recoverySig Recovery-key signature over opDigest(accountId, keyEpoch, leaf,
     *        OP_START_RECOVERY, deadline, abi.encode(newCosigner, newMainPub)).
     * @dev Every check that can fail runs before the recovery signature is verified, so a
     *      verified recovery signature always spends its leaf.
     */
    function startRecovery(
        uint256 accountId,
        address newCosigner,
        bytes calldata newMainPub,
        bytes calldata newMainPop,
        uint64 deadline,
        bytes calldata recoverySig
    ) external nonReentrant {
        _existing(accountId);
        if (newCosigner == address(0)) revert ZeroAddress();
        if (block.timestamp > deadline) revert Expired();
        _recoveryLeaf(accountId, recoverySig);
        PublicKey memory k = _parseKey(newMainPub);
        _checkPop(newMainPub, keyPopDigest(accountId, OP_START_RECOVERY, newMainPub), newMainPop);
        _claimKey(k);
        _spendRecoveryLeaf(accountId, newCosigner, newMainPub, deadline, recoverySig);
        _arm(accountId, 0);

        uint64 readyAt = uint64(block.timestamp + RECOVERY_DELAY);
        _recoveries[accountId] = PendingRecovery({newCosigner: newCosigner, readyAt: readyAt, newMain: k});
        emit RecoveryStarted(accountId, newCosigner, k.I, readyAt);
    }

    function _recoveryLeaf(uint256 accountId, bytes calldata recoverySig) private view returns (uint32 leaf) {
        leaf = _leafOf(recoverySig);
        if (leaf < _accounts[accountId].recoveryNextLeaf || leaf >= LEAVES) revert BadLeaf();
    }

    /// Verifies the recovery-key signature and spends its leaf. Nothing after it can revert.
    function _spendRecoveryLeaf(
        uint256 accountId,
        address newCosigner,
        bytes calldata newMainPub,
        uint64 deadline,
        bytes calldata recoverySig
    ) private {
        Account storage a = _accounts[accountId];
        uint32 leaf = _recoveryLeaf(accountId, recoverySig);
        bytes32 digest =
            opDigest(accountId, a.keyEpoch, leaf, OP_START_RECOVERY, deadline, abi.encode(newCosigner, newMainPub));
        if (!LMSVerifier.verifyQwaddle(_keyBytes(a.recovery), digest, recoverySig)) revert BadSignature();
        a.recoveryNextLeaf = leaf + 1;
        emit LeafUsed(accountId, true, leaf, OP_START_RECOVERY);
    }

    /**
     * @notice Complete a recovery after its delay. Must be sent by the new cosigner, which
     *         is how that address agrees to back the account.
     */
    function finalizeRecovery(uint256 accountId) external nonReentrant {
        Account storage a = _existing(accountId);
        PendingRecovery memory r = _recoveries[accountId];
        if (r.readyAt == 0) revert NoRecovery();
        if (block.timestamp < r.readyAt) revert RecoveryNotReady();
        if (msg.sender != r.newCosigner) revert NotCosigner();
        delete _recoveries[accountId];
        delete pendingCosigner[accountId];
        a.main = r.newMain;
        a.keyEpoch += 1;
        a.nextLeaf = 1; // leaf 0 of the new key was spent on its proof of possession
        a.listingGen += 1; // listings made with the old key die
        if (a.cosigner != r.newCosigner) {
            a.cosigner = r.newCosigner;
            _accountsByCosigner[r.newCosigner].push(accountId);
            emit CosignerChanged(accountId, r.newCosigner);
        }
        emit RecoveryFinalized(accountId, a.keyEpoch);
    }

    // ---------------------------------------------------------------- internals

    function _createAccount(address cosigner, PublicKey memory m, PublicKey memory r, uint32 nextLeaf, uint32 recLeaf)
        private
        returns (uint256 accountId)
    {
        if (_keyHash(m) == _keyHash(r)) revert KeyAlreadyUsed();
        _claimKey(m);
        _claimKey(r);
        accountId = ++accountCount;
        Account storage a = _accounts[accountId];
        a.cosigner = cosigner;
        a.nextLeaf = nextLeaf;
        a.recoveryNextLeaf = recLeaf;
        a.main = m;
        a.recovery = r;
        _accountsByCosigner[cosigner].push(accountId);
        emit AccountOpened(accountId, cosigner, m.I, r.I);
    }

    function _claimKey(PublicKey memory k) private {
        bytes32 h = _keyHash(k);
        if (keyUsed[h]) revert KeyAlreadyUsed();
        keyUsed[h] = true;
    }

    function _keyHash(PublicKey memory k) private pure returns (bytes32) {
        return keccak256(abi.encodePacked(k.I, k.T));
    }

    function _checkPop(bytes memory pub, bytes32 digest, bytes memory pop) private view {
        if (_leafOfMem(pop) != 0) revert BadLeaf();
        if (!LMSVerifier.verifyQwaddle(pub, digest, pop)) revert BadSignature();
    }

    function _existing(uint256 accountId) private view returns (Account storage a) {
        a = _accounts[accountId];
        if (a.cosigner == address(0)) revert NoAccount();
    }

    function _withdraw(uint256 accountId, Account storage a, address to, uint256 amount) private {
        if (to == address(0)) revert ZeroAddress();
        if (amount > a.balance) revert InsufficientBalance();
        a.balance -= amount;
        totalBalances -= amount;
        emit Withdrawn(accountId, to, amount);
        // All gas is forwarded as before, but no return data is copied: a recipient that
        // returns a huge blob cannot make the vault pay for the memory (return bomb). The app
        // also refuses contract recipients other than the user's own connected wallet.
        bool ok;
        assembly ("memory-safe") {
            ok := call(gas(), to, amount, 0, 0, 0, 0)
        }
        if (!ok) revert TransferFailed();
    }

    function _unvault(uint256 accountId, address collection, uint256 tokenId, address to) private {
        if (to == address(0)) revert ZeroAddress();
        _requireHolder(collection, tokenId, accountId);
        _closeListingOf(collection, tokenId);
        _unassign(collection, tokenId, accountId);
        emit NftUnvaulted(accountId, collection, tokenId, to);
        IERC721(collection).safeTransferFrom(address(this), to, tokenId);
    }

    function _list(uint256 accountId, Account storage a, address collection, uint256 tokenId, uint256 price)
        private
    {
        if (price == 0) revert WrongPrice();
        _requireHolder(collection, tokenId, accountId);
        uint256 existing = activeListing[collection][tokenId];
        if (existing != 0 && isListingValid(existing)) revert AlreadyListed();
        uint256 listingId = ++listingCount;
        _listings[listingId] = Listing({
            collection: collection,
            tokenId: tokenId,
            seller: accountId,
            price: price,
            gen: a.listingGen,
            active: true
        });
        activeListing[collection][tokenId] = listingId;
        emit Listed(listingId, accountId, collection, tokenId, price);
    }

    /// OP_BURN_NFT body. Same reveal rule as listing: a token with hidden traits cannot be
    /// burned, so nobody burns a token that would have turned out rare (or keeps one only
    /// after seeing it). Effects first, then the burn, the only external call that changes state.
    function _burnForCredit(uint256 accountId, address collection, uint256 tokenId) private {
        if (collection == address(0) || collection != launchPass) revert NotLaunchPass();
        _requireHolder(collection, tokenId, accountId);
        _requireRevealed(collection, tokenId);
        _closeListingOf(collection, tokenId);
        _unassign(collection, tokenId, accountId);
        uint256 credits = ++launchCredits[accountId];
        emit LaunchCreditEarned(accountId, collection, tokenId, credits);
        IQwaddleCollection(collection).burn(tokenId);
    }

    /// OP_ARM_LAUNCH body: sets the armed credits to `n`, moving credits between the two
    /// pools (n = 0 disarms). Also called with 0 by a cosigner proposal and a recovery start.
    function _arm(uint256 accountId, uint256 n) private {
        uint256 total = launchCredits[accountId] + launchArmed[accountId];
        if (n > total) revert NotEnoughCredits();
        launchArmed[accountId] = n;
        launchCredits[accountId] = total - n;
        emit LaunchArmed(accountId, n);
    }

    function _rotate(uint256 accountId, Account storage a, bytes memory newPub, bytes memory pop) private {
        PublicKey memory k = _parseKey(newPub);
        _checkPop(newPub, keyPopDigest(accountId, OP_ROTATE_KEY, newPub), pop);
        _claimKey(k);
        a.main = k;
        a.keyEpoch += 1;
        a.nextLeaf = 1;
        a.listingGen += 1; // listings signed with the old key die
        if (_recoveries[accountId].readyAt != 0) {
            delete _recoveries[accountId];
            emit RecoveryCancelled(accountId);
        }
        // A cosigner change proposed with the old key dies with it.
        if (pendingCosigner[accountId] != address(0)) {
            delete pendingCosigner[accountId];
            emit CosignerProposed(accountId, a.cosigner);
        }
        emit KeyRotated(accountId, a.keyEpoch, k.I);
    }

    /// Replaces the recovery key. Cancels a pending recovery: whoever started it used the
    /// old recovery key.
    function _rotateRecovery(uint256 accountId, Account storage a, bytes memory newPub, bytes memory pop) private {
        PublicKey memory k = _parseKey(newPub);
        _checkPop(newPub, keyPopDigest(accountId, OP_ROTATE_RECOVERY, newPub), pop);
        _claimKey(k);
        a.recovery = k;
        a.recoveryNextLeaf = 1;
        if (_recoveries[accountId].readyAt != 0) {
            delete _recoveries[accountId];
            emit RecoveryCancelled(accountId);
        }
        emit RecoveryKeyRotated(accountId, k.I);
    }

    /// Proposing the current cosigner withdraws a pending proposal.
    function _proposeCosigner(uint256 accountId, Account storage a, address newCosigner) private {
        if (newCosigner == address(0)) revert ZeroAddress();
        // The wallet being replaced may be the reason for the change: it loses armed credits.
        _arm(accountId, 0);
        if (newCosigner == a.cosigner) {
            delete pendingCosigner[accountId];
        } else {
            pendingCosigner[accountId] = newCosigner;
        }
        emit CosignerProposed(accountId, newCosigner);
    }

    function _setCosigner(uint256 accountId, Account storage a, address newCosigner) private {
        a.cosigner = newCosigner;
        a.listingGen += 1; // listings approved by the old wallet die
        _accountsByCosigner[newCosigner].push(accountId);
        emit CosignerChanged(accountId, newCosigner);
    }

    /// Not capped: the caps apply to depositETH only (see the contract notes).
    function _credit(uint256 accountId, uint256 amount) private {
        totalBalances += amount;
        _accounts[accountId].balance += amount;
    }

    function _creditTagged(uint256 accountId, uint256 amount, uint8 reason) private {
        _credit(accountId, amount);
        emit Credited(accountId, amount, reason);
    }

    /// Lets a collection store its pending trait seeds (QwaddleCollection.reveal) when one of
    /// its tokens moves or is listed inside the vault. Only factory collections reach the
    /// vault, so this calls known code; gas is capped and a failure is ignored, because
    /// it is only a convenience for the reveal.
    function _touch(address collection) private {
        try IQwaddleCollection(collection).reveal{gas: TOUCH_GAS}(TOUCH_BATCHES) {} catch {}
    }

    /// Stores what the collection can, then refuses a token whose traits are still hidden.
    /// From the block after the target anyone can compute those traits, while a seller
    /// listing (or unvaulting to sell elsewhere) in the mint or target block cannot, so a
    /// fixed price would let buyers pick off the rare ones. Waiting one L2 block is enough.
    function _requireRevealed(address collection, uint256 tokenId) private {
        _touch(collection);
        if (!IQwaddleCollection(collection).isRevealed(tokenId)) revert NotRevealed();
    }

    function _requireHolder(address collection, uint256 tokenId, uint256 accountId) private view {
        if (ownerAccount[collection][tokenId] != accountId || accountId == 0) revert NotHolder();
    }

    function _closeListingOf(address collection, uint256 tokenId) private {
        uint256 id = activeListing[collection][tokenId];
        if (id != 0) _closeListing(id);
    }

    function _closeListing(uint256 listingId) private {
        Listing storage l = _listings[listingId];
        l.active = false;
        if (activeListing[l.collection][l.tokenId] == listingId) delete activeListing[l.collection][l.tokenId];
        emit ListingClosed(listingId);
    }

    function _move(address collection, uint256 tokenId, uint256 from, uint256 to) private {
        _unassign(collection, tokenId, from);
        _assign(collection, tokenId, to);
        emit NftMoved(from, to, collection, tokenId);
    }

    function _assign(address collection, uint256 tokenId, uint256 accountId) private {
        ownerAccount[collection][tokenId] = accountId;
        _holdings[accountId].push(NftRef(collection, tokenId));
        _holdingIndex[collection][tokenId] = _holdings[accountId].length;
    }

    function _unassign(address collection, uint256 tokenId, uint256 accountId) private {
        delete ownerAccount[collection][tokenId];
        NftRef[] storage list = _holdings[accountId];
        uint256 idx = _holdingIndex[collection][tokenId] - 1;
        uint256 last = list.length - 1;
        if (idx != last) {
            NftRef memory moved = list[last];
            list[idx] = moved;
            _holdingIndex[moved.collection][moved.tokenId] = idx + 1;
        }
        list.pop();
        delete _holdingIndex[collection][tokenId];
    }

    function _parseKey(bytes memory pub) private pure returns (PublicKey memory k) {
        if (pub.length != LMSVerifier.PUBLIC_KEY_LENGTH) revert BadPublicKey();
        uint32 lmsType;
        uint32 otsType;
        bytes32 w0;
        bytes32 t;
        assembly ("memory-safe") {
            w0 := mload(add(pub, 32))
            t := mload(add(pub, 56))
        }
        lmsType = uint32(uint256(w0) >> 224);
        otsType = uint32(uint256(w0) >> 192);
        if (lmsType != LMSVerifier.LMS_SHA256_M32_H10 || otsType != LMSVerifier.LMOTS_SHA256_N32_W4) {
            revert BadPublicKey();
        }
        k.I = bytes16(w0 << 64);
        k.T = t;
    }

    function _keyBytes(PublicKey memory k) private pure returns (bytes memory) {
        return abi.encodePacked(LMSVerifier.LMS_SHA256_M32_H10, LMSVerifier.LMOTS_SHA256_N32_W4, k.I, k.T);
    }

    function _leafOf(bytes calldata sig) private pure returns (uint32) {
        if (sig.length < 4) revert BadSignature();
        return uint32(bytes4(sig[0:4]));
    }

    function _leafOfMem(bytes memory sig) private pure returns (uint32 q) {
        if (sig.length < 4) revert BadSignature();
        assembly ("memory-safe") {
            q := shr(224, mload(add(sig, 32)))
        }
    }
}
