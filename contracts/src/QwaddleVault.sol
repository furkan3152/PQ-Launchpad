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
 * A separate LMS recovery key can replace the cosigner and the main key after
 * RECOVERY_DELAY; the main key can cancel it before then.
 *
 * There is no owner, no upgrade path, no pause and no rescue function.
 */
contract QwaddleVault is ReentrancyGuard {
    // ---------------------------------------------------------------- constants

    bytes32 public constant DOMAIN_TAG = keccak256("QWADDLE_V1");
    uint256 public constant LEAVES = LMSVerifier.QWADDLE_LEAVES;
    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_FEE_BPS = 1_000;
    uint256 public constant MAX_ROYALTY_BPS = 1_000;
    uint256 public constant TREASURY_ACCOUNT = 1;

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
    /// LMS identifiers (I) ever registered. A key may back at most one account, ever,
    /// otherwise two accounts could consume the same one-time leaf.
    mapping(bytes16 => bool) public keyIdUsed;
    /// collection => tokenId => accountId (0 = not held by the vault)
    mapping(address => mapping(uint256 => uint256)) public ownerAccount;
    /// collection => tokenId => active listing id (0 = none)
    mapping(address => mapping(uint256 => uint256)) public activeListing;
    mapping(uint256 => Listing) private _listings;

    mapping(uint256 => NftRef[]) private _holdings;
    mapping(address => mapping(uint256 => uint256)) private _holdingIndex; // 1-based
    mapping(address => uint256[]) private _accountsByCosigner;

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
    event LeafUsed(uint256 indexed accountId, bool recoveryKey, uint32 leaf, uint8 opType);
    event KeyRotated(uint256 indexed accountId, uint32 keyEpoch, bytes16 newKeyId);
    event CosignerChanged(uint256 indexed accountId, address cosigner);
    event RecoveryStarted(uint256 indexed accountId, address newCosigner, bytes16 newKeyId, uint64 readyAt);
    event RecoveryCancelled(uint256 indexed accountId);
    event RecoveryFinalized(uint256 indexed accountId, uint32 keyEpoch);

    uint8 private constant CREDIT_SALE = 1;
    uint8 private constant CREDIT_ROYALTY = 2;
    uint8 private constant CREDIT_FEE = 3;
    uint8 private constant CREDIT_MINT = 4;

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

    function cosignerOf(uint256 accountId) external view returns (address) {
        return _accounts[accountId].cosigner;
    }

    function holdingsOf(uint256 accountId) external view returns (NftRef[] memory) {
        return _holdings[accountId];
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
    function opDigest(uint256 accountId, uint32 keyEpoch, uint32 leaf, uint8 opType, bytes memory opData)
        public
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(
                DOMAIN_TAG, block.chainid, address(this), accountId, keyEpoch, leaf, opType, keccak256(opData)
            )
        );
    }

    /// Proof-of-possession message for a new key. It names neither an account id nor an
    /// epoch, so a transaction that fails (or is front-run) can be resent with the very
    /// same signature instead of signing leaf 0 twice.
    function popDigest(bytes memory pubKey, address cosigner) public view returns (bytes32) {
        return opDigest(0, 0, 0, OP_OPEN, abi.encodePacked(pubKey, cosigner));
    }

    // ---------------------------------------------------- unsigned entry points

    /**
     * @notice Open a PQ account whose cosigner is msg.sender. Both keys prove possession
     *         by signing popDigest with their leaf 0.
     */
    function openAccount(bytes calldata mainPub, bytes calldata recoveryPub, bytes calldata mainPop, bytes calldata recoveryPop)
        external
        returns (uint256 accountId)
    {
        PublicKey memory m = _parseKey(mainPub);
        PublicKey memory r = _parseKey(recoveryPub);
        _checkPop(mainPub, msg.sender, mainPop);
        _checkPop(recoveryPub, msg.sender, recoveryPop);
        accountId = _createAccount(msg.sender, m, r, 1, 1);
    }

    function depositETH(uint256 accountId) external payable nonReentrant {
        Account storage a = _existing(accountId);
        _credit(accountId, msg.value);
        if (a.balance > ACCOUNT_BALANCE_CAP) revert CapExceeded();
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
        if (msg.value > 0) {
            uint256 fee = msg.value * PRIMARY_FEE_BPS / BPS;
            uint256 creator = IQwaddleCollection(collection).creatorAccountId();
            if (fee > 0) _creditTagged(TREASURY_ACCOUNT, fee, CREDIT_FEE);
            _creditTagged(creator, msg.value - fee, CREDIT_MINT);
        }
        emit NftMinted(toAccountId, collection, firstTokenId, quantity);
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

        uint256 fee = price * MARKET_FEE_BPS / BPS;
        uint256 royalty = price * IQwaddleCollection(collection).royaltyBps() / BPS;
        if (fee > 0) _creditTagged(TREASURY_ACCOUNT, fee, CREDIT_FEE);
        if (royalty > 0) _creditTagged(IQwaddleCollection(collection).creatorAccountId(), royalty, CREDIT_ROYALTY);
        _creditTagged(seller, price - fee - royalty, CREDIT_SALE);
        emit Sold(listingId, toAccountId, msg.sender, price);
    }

    // ------------------------------------------------------ signed entry points

    /**
     * @notice Run an operation authorised by the account's main LMS key. Must be sent by
     *         the account's cosigner. The leaf index is read from the signature itself.
     */
    function execute(uint256 accountId, uint8 opType, bytes calldata opData, bytes calldata sig)
        external
        nonReentrant
    {
        Account storage a = _existing(accountId);
        if (msg.sender != a.cosigner) revert NotCosigner();
        uint32 leaf = _leafOf(sig);
        if (leaf < a.nextLeaf || leaf >= LEAVES) revert BadLeaf();
        bytes32 digest = opDigest(accountId, a.keyEpoch, leaf, opType, opData);
        if (!LMSVerifier.verifyQwaddle(_keyBytes(a.main), digest, sig)) revert BadSignature();
        a.nextLeaf = leaf + 1;
        emit LeafUsed(accountId, false, leaf, opType);

        if (opType == OP_WITHDRAW_ETH) {
            (address to, uint256 amount) = abi.decode(opData, (address, uint256));
            _withdraw(accountId, a, to, amount);
        } else if (opType == OP_UNVAULT_NFT) {
            (address collection, uint256 tokenId, address to) = abi.decode(opData, (address, uint256, address));
            _unvault(accountId, collection, tokenId, to);
        } else if (opType == OP_TRANSFER_NFT) {
            (address collection, uint256 tokenId, uint256 toAccount) = abi.decode(opData, (address, uint256, uint256));
            _existing(toAccount);
            _requireHolder(collection, tokenId, accountId);
            _closeListingOf(collection, tokenId);
            _move(collection, tokenId, accountId, toAccount);
        } else if (opType == OP_LIST) {
            (address collection, uint256 tokenId, uint256 price) = abi.decode(opData, (address, uint256, uint256));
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
            _setCosigner(accountId, a, newCosigner);
        } else if (opType == OP_CANCEL_RECOVERY) {
            if (_recoveries[accountId].readyAt == 0) revert NoRecovery();
            delete _recoveries[accountId];
            emit RecoveryCancelled(accountId);
        } else {
            revert UnknownOp();
        }
    }

    /**
     * @notice Start replacing the cosigner and main key with the recovery key. Needs no
     *         cosigner, so it also works after the wallet is lost. A later call replaces
     *         a pending request and restarts the delay.
     * @param recoverySig Recovery-key signature over opDigest(accountId, keyEpoch, leaf,
     *        OP_START_RECOVERY, abi.encode(newCosigner, newMainPub)).
     * @param newMainPop Leaf-0 signature of the new main key over popDigest(newMainPub, newCosigner).
     */
    function startRecovery(
        uint256 accountId,
        address newCosigner,
        bytes calldata newMainPub,
        bytes calldata newMainPop,
        bytes calldata recoverySig
    ) external nonReentrant {
        Account storage a = _existing(accountId);
        if (newCosigner == address(0)) revert ZeroAddress();
        uint32 leaf = _leafOf(recoverySig);
        if (leaf < a.recoveryNextLeaf || leaf >= LEAVES) revert BadLeaf();
        bytes32 digest =
            opDigest(accountId, a.keyEpoch, leaf, OP_START_RECOVERY, abi.encode(newCosigner, newMainPub));
        if (!LMSVerifier.verifyQwaddle(_keyBytes(a.recovery), digest, recoverySig)) revert BadSignature();
        a.recoveryNextLeaf = leaf + 1;
        emit LeafUsed(accountId, true, leaf, OP_START_RECOVERY);

        PublicKey memory k = _parseKey(newMainPub);
        _checkPop(newMainPub, newCosigner, newMainPop);
        _claimKeyId(k.I);
        uint64 readyAt = uint64(block.timestamp + RECOVERY_DELAY);
        _recoveries[accountId] = PendingRecovery({newCosigner: newCosigner, readyAt: readyAt, newMain: k});
        emit RecoveryStarted(accountId, newCosigner, k.I, readyAt);
    }

    /// @notice Complete a recovery after its delay. Anyone may call this.
    function finalizeRecovery(uint256 accountId) external nonReentrant {
        Account storage a = _existing(accountId);
        PendingRecovery memory r = _recoveries[accountId];
        if (r.readyAt == 0) revert NoRecovery();
        if (block.timestamp < r.readyAt) revert RecoveryNotReady();
        delete _recoveries[accountId];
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
        if (m.I == r.I) revert KeyAlreadyUsed();
        _claimKeyId(m.I);
        _claimKeyId(r.I);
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

    function _claimKeyId(bytes16 id) private {
        if (keyIdUsed[id]) revert KeyAlreadyUsed();
        keyIdUsed[id] = true;
    }

    function _checkPop(bytes memory pub, address cosigner, bytes calldata pop) private view {
        if (_leafOf(pop) != 0) revert BadLeaf();
        if (!LMSVerifier.verifyQwaddle(pub, popDigest(pub, cosigner), pop)) revert BadSignature();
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
        (bool ok,) = to.call{value: amount}("");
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

    function _rotate(uint256 accountId, Account storage a, bytes memory newPub, bytes memory pop) private {
        PublicKey memory k = _parseKey(newPub);
        if (_leafOfMem(pop) != 0) revert BadLeaf();
        if (!LMSVerifier.verifyQwaddle(newPub, popDigest(newPub, a.cosigner), pop)) revert BadSignature();
        _claimKeyId(k.I);
        a.main = k;
        a.keyEpoch += 1;
        a.nextLeaf = 1;
        a.listingGen += 1; // listings signed with the old key die
        if (_recoveries[accountId].readyAt != 0) {
            delete _recoveries[accountId];
            emit RecoveryCancelled(accountId);
        }
        emit KeyRotated(accountId, a.keyEpoch, k.I);
    }

    function _setCosigner(uint256 accountId, Account storage a, address newCosigner) private {
        if (newCosigner == address(0)) revert ZeroAddress();
        a.cosigner = newCosigner;
        a.listingGen += 1; // listings approved by the old wallet die
        _accountsByCosigner[newCosigner].push(accountId);
        emit CosignerChanged(accountId, newCosigner);
    }

    function _credit(uint256 accountId, uint256 amount) private {
        uint256 total = totalBalances + amount;
        if (total > GLOBAL_TVL_CAP) revert CapExceeded();
        totalBalances = total;
        _accounts[accountId].balance += amount;
    }

    function _creditTagged(uint256 accountId, uint256 amount, uint8 reason) private {
        _credit(accountId, amount);
        emit Credited(accountId, amount, reason);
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
