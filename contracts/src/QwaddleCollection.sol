// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {IQwaddleVault} from "./interfaces/IQwaddleVault.sol";
import {PixelLayers, SSTORE2} from "./PixelLayers.sol";
import {QwaddleRenderer} from "./QwaddleRenderer.sol";

/**
 * @title QwaddleCollection
 * @notice Ownerless ERC-721 created by QwaddleFactory. Every token is minted straight into
 *         QwaddleVault and credited to the buyer's PQ account; mint revenue goes to the
 *         creator's PQ account.
 *
 * Two metadata modes:
 * - URI mode (baseURI set): tokenURI = baseURI + id. Sealed from the start.
 * - On-chain trait mode (baseURI empty): the creator uploads a palette, trait categories
 *   and 32x32 pixel layers, then calls seal(). From then on nothing can change. Each
 *   token's traits are drawn by weight from a seed fixed just after mint, and its image and
 *   metadata are rendered on-chain.
 *
 * Trait draws use commit and reveal on L2 block hashes. A mint records a batch whose target
 * is the next L2 block (ArbSys.arbBlockNumber() + 1); every mint in the same L2 block joins
 * the same batch. Once the target block exists its hash is final: adding more blocks or
 * transactions afterwards cannot change it. (On Orbit chains Solidity's block.number and
 * blockhash() follow the parent chain and stay grindable while the parent block lasts, so
 * they are not used.) seedOf / traitsOf / tokenURI revert with NotRevealed until the batch
 * is settled, so the contract never shows a value that could still change.
 *
 * A batch is settled in one of two ways, and never changes after that:
 * - Stored: during the 256 L2 blocks after the target block (ArbSys only serves the last
 *   256 hashes), any mint, any ERC-721 transfer, any vault transfer, listing or sale, or
 *   reveal() (anyone may call it) stores the seed from the target block's hash. Mints and
 *   transfers store every batch that can be stored, so no queue of batches can shield one
 *   batch from the next interaction.
 * - Missed: if nothing stores the batch in those 256 L2 blocks (about a minute when the
 *   chain is busy), its tokens get the fallback: the most common trait of every category
 *   (the first one on a tie). There is no second draw. A fresh draw after a missed window
 *   would let a minter look at the first result off-chain, hold back, and try again; the
 *   fallback is never rarer than a drawn trait, so holding back cannot buy a rarer token.
 *   Clicking "Reveal now" in the app, or any other interaction, avoids the fallback.
 *
 * Trust and limits, in plain words: the sequencer orders transactions and produces the
 * blocks, so it could influence these hashes; it is trusted not to. Between the target
 * block and the store, anyone can work out the coming seed from public data. The seed
 * cannot be changed by that (the only other outcome is the fallback), but a price set
 * without knowing the traits could be picked off by someone who does, so the vault refuses
 * to list or unvault a token until isRevealed() is true (the vault first tries to store the
 * seed, so this only bites in the mint block and the target block). On a chain with no other
 * traffic, someone who predicts the sequencer's next block exactly could try different
 * contents for the target block; closing that would need a randomness source from outside
 * the chain.
 *
 * Only on the local dev chain (31337) without code at the ArbSys address does the
 * contract fall back to block.number and blockhash().
 *
 * Setup rights before seal() follow the creator account's current cosigner, so an
 * LMS-signed cosigner change also takes them away from a lost or compromised wallet.
 *
 * Burning: only the vault can burn, and only a token it holds, when the account that owns
 * it burns it for a launch credit (QwaddleVault OP_BURN_NFT). maxSupply counts every id ever
 * minted, so a burned id is never minted again.
 *
 * Guaranteed (GTD) phase and the claim window: the creator account's cosigner may publish,
 * with setClaims(root, claimStart, claimEnd), a Merkle root of wallets that may mint early,
 * themselves, with claimMint, only inside [claimStart, claimEnd). A GTD mint is a normal paid
 * mint: same price (msg.value == price * quantity, paid out by the vault exactly like mint()),
 * same maxPerWallet counted in the same mintedBy (so GTD plus public never exceed
 * maxPerWallet per wallet), from the public supply (publicCap), never from the team reserve.
 * The public startTime does not apply to it; set startTime = claimEnd so nobody else can mint
 * during the window, which is what makes the list guaranteed while it is smaller than the
 * supply. setClaims can be repeated (to fix the list or the times, or with all zeros to
 * cancel) only until claimStart; from then on the window is final.
 *
 * Phases (all automatic, no extra transaction): before claimEnd the public and GTD mints
 * always leave room for the unminted team reserve (cap maxSupply - (reserve - reserveMinted)).
 * From claimEnd on, reserveMint and GTD mints stop for good and the unminted reserve is
 * released to the public mint (cap maxSupply), see publicCap(). Without a window
 * (claimEnd == 0) the reserve stays held for reserveMint, as before. Leaves follow the OpenZeppelin merkle-tree package's
 * StandardMerkleTree for ["address"]: keccak256(bytes.concat(keccak256(abi.encode(wallet)))).
 *
 * Tokens enter the vault only by minting or through QwaddleVault.depositNFT; a plain
 * transfer to the vault reverts, because the vault could not credit it to any account.
 */
interface IArbSys {
    function arbBlockNumber() external view returns (uint256);
    function arbBlockHash(uint256 arbBlockNum) external view returns (bytes32);
}

contract QwaddleCollection is ERC721 {
    using Strings for uint256;

    struct Config {
        string name;
        string symbol;
        string description;
        string baseURI;
        uint256 maxSupply;
        uint256 price;
        uint256 maxPerWallet;
        uint64 startTime;
        uint64 endTime; // 0 = open-ended
        uint16 royaltyBps;
        uint256 creatorAccountId;
    }

    struct Trait {
        string name;
        uint16 weight;
        address layer; // SSTORE2 pointer to the RLE layer
    }

    /// One per L2 block with mints in trait mode. targetBlock is an L2 block number.
    struct Commit {
        uint64 firstId;
        uint64 targetBlock;
    }

    struct Category {
        string name;
        uint32 totalWeight;
        Trait[] traits;
    }

    uint256 public constant MAX_BATCH = 20;
    uint256 internal constant MAX_CATEGORIES = 16;
    uint256 internal constant MAX_TRAITS = 64;
    uint256 internal constant MAX_NAME = 32;
    uint256 internal constant MAX_WEIGHT = 10_000;
    /// L2 blocks served by ArbSys.arbBlockHash (and by blockhash on the dev chain).
    uint256 internal constant HASH_WINDOW = 256;
    address internal constant ARB_SYS = 0x0000000000000000000000000000000000000064;

    IQwaddleVault public immutable vault;
    QwaddleRenderer internal immutable renderer;
    address public immutable factory;
    address public immutable creator;
    uint256 public immutable maxSupply;
    uint256 public immutable price;
    uint256 public immutable maxPerWallet;
    uint64 public immutable startTime;
    uint64 public immutable endTime;
    uint16 public immutable royaltyBps;
    uint256 public immutable creatorAccountId;
    bool public immutable onchainTraits;
    /// True only on the local dev chain without ArbSys: block numbers and hashes then come
    /// from block.number and blockhash().
    bool public immutable localBlocks;

    string public description;
    string private _base;
    bool public sealed_;
    bytes private _palette;
    Category[] private _categories;

    uint256 public totalMinted;
    /// Tokens minted by each sending address, capped by maxPerWallet. There is no cap per
    /// receiving account: anyone may mint into any account, and a per-account count would
    /// let a stranger use up someone else's allowance. Like any per-wallet limit on a public
    /// chain, it does not stop one person using many addresses.
    mapping(address => uint256) public mintedBy;
    /// Team reserve: tokens the house account's cosigner mints free, through reserveMint,
    /// into the house account itself. Only for collections of the house account (PQ #1, i.e.
    /// Genesis), fixed before seal (setReserve). Public mints always leave room for the
    /// unminted part.
    uint256 public reserve;
    uint256 public reserveMinted;
    /// Merkle root of the wallets that may mint in the GTD window (0 = no GTD phase).
    bytes32 public claimRoot;
    /// GTD window [claimStart, claimEnd), unix seconds (both 0 = no window). From claimEnd
    /// on, the unminted reserve belongs to the public mint.
    uint64 public claimStart;
    uint64 public claimEnd;
    Commit[] private _commits;
    mapping(uint256 => bytes32) private _batchSeed;
    /// Commits [0, revealedBatches) are settled: seed stored, or window missed (seed 0).
    uint256 public revealedBatches;
    /// True once a token has ever left the vault, i.e. it was at some point held by a
    /// classical address and its history is no longer PQ-only.
    mapping(uint256 => bool) public everLeft;

    event TraitsSealed(uint256 categories);
    event ReserveSet(uint256 reserve);
    event ReserveMinted(uint256 firstId, uint256 quantity);
    event ClaimsSet(bytes32 root, uint64 start, uint64 end);
    /// A paid GTD mint (claimMint) of `quantity` ids from `firstId` into `accountId`.
    event ClaimMinted(address indexed wallet, uint256 indexed firstId, uint256 quantity, uint256 accountId);
    /// sourceBlock is the L2 block whose hash fixed the seed (the batch's target block), or
    /// 0 when the batch missed its window and uses the fallback traits.
    event Revealed(uint256 indexed batch, uint256 firstId, uint256 sourceBlock);

    error MintClosed();
    error BadQuantity();
    error SoldOut();
    error WalletLimit();
    error WrongPayment();
    error NotCreator();
    error Sealed();
    error NotSealed();
    error BadText();
    error BadTraits();
    error NotRevealed();
    error NoDirectDeposit();
    error NotVault();
    error ClaimClosed();
    error BadProof();
    error BadWindow();
    error ReserveReleased();

    /// Deployed by QwaddleCollectionDeployer on behalf of `factory_` (see QwaddleFactory).
    constructor(IQwaddleVault vault_, QwaddleRenderer renderer_, address factory_, address creator_, Config memory c)
        ERC721(c.name, c.symbol)
    {
        _checkText(bytes(c.name), 1, 64);
        _checkText(bytes(c.symbol), 1, 16);
        _checkText(bytes(c.description), 0, 1000);
        vault = vault_;
        renderer = renderer_;
        factory = factory_;
        creator = creator_;
        maxSupply = c.maxSupply;
        price = c.price;
        maxPerWallet = c.maxPerWallet;
        startTime = c.startTime;
        endTime = c.endTime;
        royaltyBps = c.royaltyBps;
        creatorAccountId = c.creatorAccountId;
        description = c.description;
        _base = c.baseURI;
        onchainTraits = bytes(c.baseURI).length == 0;
        localBlocks = block.chainid == 31337 && ARB_SYS.code.length == 0;
        sealed_ = !onchainTraits;
    }

    // ------------------------------------------------------------ trait setup

    /// Setup calls: the creator account's current cosigner, before seal. A private function,
    /// not a modifier, so its code is not copied into every setup function (size limit: this
    /// contract's creation code lives inside QwaddleCollectionDeployer). Returns the creator account id.
    function _setup() private view returns (uint256 id) {
        id = _onlyCosigner();
        if (sealed_) revert Sealed();
    }

    /// Setup and reserve rights follow the creator account's current cosigner. Returns the
    /// creator account id (one read site of the immutable keeps the bytecode small).
    function _onlyCosigner() private view returns (uint256 id) {
        id = creatorAccountId;
        if (msg.sender != vault.cosignerOf(id)) revert NotCreator();
    }

    /// RGB bytes, 3 per colour, 1..255 colours. Can be set once, before any trait.
    function setPalette(bytes calldata rgb) external {
        _setup();
        if (_palette.length != 0 || rgb.length == 0 || rgb.length % 3 != 0 || rgb.length / 3 > PixelLayers.MAX_PALETTE) {
            revert BadTraits();
        }
        _palette = rgb;
    }

    function addCategory(string calldata name) external {
        _setup();
        if (_categories.length >= MAX_CATEGORIES) revert BadTraits();
        _checkText(bytes(name), 1, MAX_NAME);
        _categories.push().name = name;
    }

    function addTraits(uint256 categoryIndex, string[] calldata names, uint16[] calldata weights, bytes[] calldata layers)
        external
    {
        _setup();
        if (categoryIndex >= _categories.length || _palette.length == 0) revert BadTraits();
        if (names.length != weights.length || names.length != layers.length) revert BadTraits();
        Category storage cat = _categories[categoryIndex];
        if (cat.traits.length + names.length > MAX_TRAITS) revert BadTraits();
        uint256 paletteLen = _palette.length / 3;
        uint32 total = cat.totalWeight;
        for (uint256 i = 0; i < names.length; ++i) {
            _checkText(bytes(names[i]), 1, MAX_NAME);
            if (weights[i] == 0 || weights[i] > MAX_WEIGHT) revert BadTraits();
            PixelLayers.validate(layers[i], paletteLen);
            cat.traits.push(Trait({name: names[i], weight: weights[i], layer: SSTORE2.write(layers[i])}));
            total += weights[i];
        }
        cat.totalWeight = total;
    }

    /// Team reserve out of maxSupply, set before seal (minting cannot start before seal).
    /// Only collections of the house account (PQ #1, QwaddleFactory.HOUSE_ACCOUNT) may have
    /// one: other creators cannot give themselves a free, fee-less share.
    function setReserve(uint256 n) external {
        if (_setup() != 1) revert NotCreator();
        if (n > maxSupply) revert SoldOut();
        reserve = n;
        emit ReserveSet(n);
    }

    /// Freezes the traits forever and opens minting.
    function seal() external {
        _setup();
        uint256 n = _categories.length;
        if (n == 0) revert BadTraits();
        for (uint256 i = 0; i < n; ++i) {
            if (_categories[i].traits.length == 0) revert BadTraits();
        }
        sealed_ = true;
        emit TraitsSealed(n);
    }

    // ------------------------------------------------------------------ burn

    /// @notice Burns a token the vault holds. Only the vault calls it, for a launch credit
    ///         (QwaddleVault OP_BURN_NFT). The id is never minted again (totalMinted only
    ///         grows), and traitsOf / tokenURI / imageOf of a burned id revert as nonexistent.
    function burn(uint256 tokenId) external {
        if (msg.sender != address(vault)) revert NotVault();
        _burn(tokenId);
    }

    // ------------------------------------------------------------------ mint

    /// True once the claim window has ended: the unminted reserve then belongs to the public.
    function _released() private view returns (bool) {
        uint64 e = claimEnd;
        return e != 0 && block.timestamp >= e;
    }

    /// @notice Highest totalMinted the public mint can reach right now: maxSupply minus the
    ///         unminted reserve while it is held (no window, or before claimEnd), maxSupply
    ///         from claimEnd on. reserveMinted <= reserve <= maxSupply, so it cannot underflow.
    function publicCap() public view returns (uint256) {
        return _released() ? maxSupply : maxSupply - (reserve - reserveMinted);
    }

    function mint(uint256 quantity, uint256 toAccountId) external payable {
        if (!sealed_) revert NotSealed();
        if (block.timestamp < startTime || (endTime != 0 && block.timestamp > endTime)) revert MintClosed();
        _paidMint(quantity, toAccountId);
    }

    /// Shared by mint and claimMint: public supply, per-wallet limit, exact payment.
    /// Returns the first minted id.
    function _paidMint(uint256 quantity, uint256 toAccountId) private returns (uint256 first) {
        if (quantity == 0 || quantity > MAX_BATCH) revert BadQuantity();
        if (totalMinted + quantity > publicCap()) revert SoldOut();
        if (mintedBy[msg.sender] + quantity > maxPerWallet) revert WalletLimit();
        if (msg.value != price * quantity) revert WrongPayment();
        mintedBy[msg.sender] += quantity;
        first = totalMinted + 1;
        _mintBatch(quantity, toAccountId);
    }

    /// @notice Mints from the team reserve, free, always into the creator account (PQ #1).
    ///         Only that account's current cosigner; ignores the sale window and
    ///         maxPerWallet. Handing a minted reserve token to anyone else is an LMS-signed
    ///         vault transfer from PQ #1. Tokens join the same commit-reveal batches as
    ///         public mints, so their traits are drawn the same way and cannot be chosen.
    ///         Refused from claimEnd on: the unminted reserve then belongs to the public.
    ///         Mint the team share early (before claimEnd): what is still unminted at
    ///         claimEnd is released to the public.
    function reserveMint(uint256 quantity) external {
        uint256 house = _onlyCosigner();
        if (!sealed_) revert NotSealed();
        if (_released()) revert ReserveReleased();
        if (quantity == 0 || quantity > MAX_BATCH) revert BadQuantity();
        emit ReserveMinted(_mintReserve(quantity, house), quantity);
    }

    /// @notice Sets the GTD list and its window [start, end) (unix seconds). Only the
    ///         creator account's current cosigner, only on a collection with a reserve, and
    ///         only before the current window starts: it may be called again to fix the
    ///         values, or with (0, 0, 0) to cancel the GTD phase (the reserve is then held for
    ///         reserveMint with no release time). Otherwise needs now < start < end. Once
    ///         claimStart is reached nothing can change: GTD mints run until claimEnd and the
    ///         unminted reserve is then released to the public mint. mintedBy is never reset.
    ///         Trust: this is a classical-key (ECDSA) right: until claimStart the cosigner key
    ///         decides who may mint (paid, within maxPerWallet) before the public startTime,
    ///         and when the unminted reserve is released. Keep the cosigner key cold and
    ///         mint the team share with reserveMint early.
    function setClaims(bytes32 root, uint64 start, uint64 end) external {
        _onlyCosigner();
        if (reserve == 0) revert SoldOut();
        uint64 s = claimStart;
        if (s != 0 && block.timestamp >= s) revert ClaimClosed();
        if (root != 0 || start != 0 || end != 0) {
            if (start <= block.timestamp || end <= start) revert BadWindow();
        }
        claimRoot = root;
        claimStart = start;
        claimEnd = end;
        emit ClaimsSet(root, start, end);
    }

    /// @notice GTD mint: a wallet on the list mints `quantity` tokens into `toAccountId`,
    ///         only inside [claimStart, claimEnd); the public startTime / endTime do not
    ///         apply. Otherwise exactly like mint(): same price (msg.value == price *
    ///         quantity, paid out by the vault like any mint), from the public supply
    ///         (publicCap, never the team reserve), counted in mintedBy against maxPerWallet
    ///         together with public mints. Anyone may mint into any existing vault account.
    function claimMint(bytes32[] calldata proof, uint256 quantity, uint256 toAccountId) external payable {
        if (!sealed_) revert NotSealed();
        bytes32 root = claimRoot;
        // root != 0 implies 0 < claimStart < claimEnd (setClaims).
        if (root == 0 || block.timestamp < claimStart || block.timestamp >= claimEnd) revert ClaimClosed();
        // leaf = keccak256(bytes.concat(keccak256(abi.encode(msg.sender)))), hashed in scratch
        // space (bytes 0..31) instead of allocating memory, to keep the bytecode small.
        bytes32 leaf;
        assembly ("memory-safe") {
            mstore(0, caller())
            mstore(0, keccak256(0, 32))
            leaf := keccak256(0, 32)
        }
        if (!MerkleProof.verifyCalldata(proof, root, leaf)) revert BadProof();
        emit ClaimMinted(msg.sender, _paidMint(quantity, toAccountId), quantity, toAccountId);
    }

    /// Team reserve mints (reserveMint): one reserve counter, never above `reserve`.
    /// Returns the first minted id.
    function _mintReserve(uint256 quantity, uint256 toAccountId) private returns (uint256 first) {
        if (reserveMinted + quantity > reserve || totalMinted + quantity > maxSupply) revert SoldOut();
        reserveMinted += quantity;
        first = totalMinted + 1;
        _mintBatch(quantity, toAccountId);
    }

    /// Mints ids totalMinted+1 .. +quantity into the vault for `toAccountId` and forwards
    /// msg.value (0 for reserve mints) to the vault, which pays it out.
    function _mintBatch(uint256 quantity, uint256 toAccountId) private {
        uint256 first = totalMinted + 1;
        totalMinted += quantity;
        if (onchainTraits) {
            uint256 l2 = _l2Block();
            _reveal(type(uint256).max, l2, true);
            uint256 n = _commits.length;
            // Mints in the same L2 block share one batch (their ids are consecutive).
            if (n == 0 || _commits[n - 1].targetBlock != l2 + 1) {
                _commits.push(Commit({firstId: uint64(first), targetBlock: uint64(l2 + 1)}));
            }
        }
        for (uint256 i = 0; i < quantity; ++i) {
            _mint(address(vault), first + i);
        }
        vault.recordMint{value: msg.value}(first, quantity, toAccountId);
    }

    /// @notice Settles up to `maxBatches` pending mint batches whose target block has
    ///         passed: stores the seed while the target hash is served, or marks the
    ///         fallback once it is not. Anyone may call it; a settled batch never changes,
    ///         so calling it again is harmless.
    function reveal(uint256 maxBatches) external {
        if (onchainTraits) _reveal(maxBatches, _l2Block(), true);
    }

    /// Settles pending batches in order. `l2` is the current L2 block number.
    ///
    /// Gas stays small: every mint first settles all it can, and only mints add batches (at
    /// most one per L2 block), so at most two batches can be waiting with a served hash.
    /// With `strict` (mint and reveal), a hash read that fails inside the window reverts the
    /// whole transaction, so a mint never adds a batch while an earlier one it could store is
    /// left behind; this keeps the queue at two. Transfers pass `strict = false`: a failed
    /// read stops settling and leaves the batch pending (never missed early, since missing
    /// depends only on the L2 block number), so moving a token can never be blocked by it.
    function _reveal(uint256 maxBatches, uint256 l2, bool strict) private {
        uint256 i = revealedBatches;
        uint256 n = _commits.length;
        uint256 end = maxBatches > n - i ? n : i + maxBatches;
        while (i < end) {
            Commit memory c = _commits[i];
            if (l2 <= c.targetBlock) break;
            if (c.targetBlock + HASH_WINDOW >= l2) {
                bytes32 h = _l2Hash(c.targetBlock);
                if (h == 0) {
                    if (strict) revert NotRevealed();
                    break;
                }
                _batchSeed[i] = keccak256(abi.encode(h, address(this), i));
                emit Revealed(i, c.firstId, c.targetBlock);
            } else {
                emit Revealed(i, c.firstId, 0); // window missed: fallback traits, seed stays 0
            }
            ++i;
        }
        if (i != revealedBatches) revealedBatches = i;
    }

    function _l2Block() private view returns (uint256) {
        if (localBlocks) return block.number;
        return IArbSys(ARB_SYS).arbBlockNumber();
    }

    /// Only called for a block inside the served window, so ArbSys does not revert for a
    /// valid reason. A failed call (or one starved of gas) returns 0; the caller decides.
    function _l2Hash(uint256 n) private view returns (bytes32) {
        if (localBlocks) return blockhash(n);
        try IArbSys(ARB_SYS).arbBlockHash(n) returns (bytes32 h) {
            return h;
        } catch {
            return 0;
        }
    }

    /// True if `batch` was not stored within HASH_WINDOW L2 blocks of its target, so its
    /// tokens use the fallback traits. Final once true.
    function _missed(uint256 batch) private view returns (bool) {
        return _batchSeed[batch] == 0 && uint256(_commits[batch].targetBlock) + HASH_WINDOW < _l2Block();
    }

    // ----------------------------------------------------------------- views

    function categoryCount() external view returns (uint256) {
        return _categories.length;
    }

    function category(uint256 c) external view returns (string memory name, uint256 traitCount, uint256 totalWeight) {
        Category storage cat = _categories[c];
        return (cat.name, cat.traits.length, cat.totalWeight);
    }

    function trait(uint256 c, uint256 t) external view returns (string memory name, uint16 weight, bytes memory layer) {
        Trait storage tr = _categories[c].traits[t];
        return (tr.name, tr.weight, SSTORE2.read(tr.layer));
    }

    function palette() external view returns (bytes memory) {
        return _palette;
    }

    function commitCount() external view returns (uint256) {
        return _commits.length;
    }

    /// A mint batch: first token id, target L2 block, its seed (0 until stored, and for
    /// good if the window was missed) and whether it missed the window (fallback traits).
    function commitOf(uint256 batch)
        external
        view
        returns (uint256 firstId, uint256 targetBlock, bytes32 seed, bool missed)
    {
        Commit memory c = _commits[batch];
        return (c.firstId, c.targetBlock, _batchSeed[batch], _missed(batch));
    }

    /// The token's trait seed. Reverts with NotRevealed while its batch is pending; returns
    /// 0 if the batch missed its window (the token then has the fallback traits).
    function seedOf(uint256 tokenId) public view returns (bytes32) {
        if (tokenId == 0 || tokenId > totalMinted || !onchainTraits) revert NotRevealed();
        uint256 lo = _batchOf(tokenId);
        bytes32 batch = _batchSeed[lo];
        if (batch != 0) return keccak256(abi.encode(batch, address(this), tokenId));
        if (_missed(lo)) return 0;
        revert NotRevealed();
    }

    /// True once the token's traits are final: always in URI mode; in trait mode once its
    /// batch is stored or has missed its window. False for a token that does not exist.
    /// The vault refuses to list or unvault a token while this is false (see QwaddleVault).
    function isRevealed(uint256 tokenId) external view returns (bool) {
        if (!onchainTraits) return true;
        if (tokenId == 0 || tokenId > totalMinted) return false;
        uint256 b = _batchOf(tokenId);
        return _batchSeed[b] != 0 || _missed(b);
    }

    /// Index of the batch holding minted `tokenId`. Commits are ordered by firstId: find the
    /// last one with firstId <= tokenId.
    function _batchOf(uint256 tokenId) private view returns (uint256 lo) {
        uint256 hi = _commits.length;
        while (hi - lo > 1) {
            uint256 mid = (lo + hi) / 2;
            if (_commits[mid].firstId <= tokenId) lo = mid;
            else hi = mid;
        }
    }

    /// Trait index per category for a minted token (empty in URI mode). A token whose batch
    /// missed its window gets the most common trait of each category (first on a tie).
    function traitsOf(uint256 tokenId) public view returns (uint256[] memory idx) {
        _requireOwned(tokenId);
        if (!onchainTraits) return idx;
        bytes32 seed = seedOf(tokenId);
        uint256 n = _categories.length;
        idx = new uint256[](n);
        for (uint256 c = 0; c < n; ++c) {
            Category storage cat = _categories[c];
            if (seed == 0) {
                uint256 best = 0;
                for (uint256 k = 1; k < cat.traits.length; ++k) {
                    if (cat.traits[k].weight > cat.traits[best].weight) best = k;
                }
                idx[c] = best;
                continue;
            }
            uint256 r = uint256(keccak256(abi.encode(seed, c))) % cat.totalWeight;
            uint256 t = 0;
            while (r >= cat.traits[t].weight) {
                r -= cat.traits[t].weight;
                ++t;
            }
            idx[c] = t;
        }
    }

    /// The token's 32x32 SVG (on-chain trait mode only).
    function imageOf(uint256 tokenId) external view returns (string memory) {
        (,, bytes[] memory layers) = _resolve(traitsOf(tokenId));
        return renderer.svg(layers, _palette);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        if (!onchainTraits) return string.concat(_base, tokenId.toString());
        (string[] memory cats, string[] memory names, bytes[] memory layers) = _resolve(traitsOf(tokenId));
        return renderer.tokenURI(
            string.concat(name(), " #", tokenId.toString()), description, cats, names, layers, _palette
        );
    }

    /// Collection metadata; the image shows the first trait of every category.
    function contractURI() external view returns (string memory) {
        uint256 n = onchainTraits ? _categories.length : 0;
        uint256[] memory idx = new uint256[](n);
        for (uint256 c = 0; c < n; ++c) {
            if (_categories[c].traits.length == 0) return "";
        }
        (,, bytes[] memory layers) = _resolve(idx);
        return renderer.contractURI(name(), description, layers, _palette);
    }

    function _resolve(uint256[] memory idx)
        private
        view
        returns (string[] memory cats, string[] memory names, bytes[] memory layers)
    {
        uint256 n = idx.length;
        cats = new string[](n);
        names = new string[](n);
        layers = new bytes[](n);
        for (uint256 c = 0; c < n; ++c) {
            Trait storage tr = _categories[c].traits[idx[c]];
            cats[c] = _categories[c].name;
            names[c] = tr.name;
            layers[c] = SSTORE2.read(tr.layer);
        }
    }

    /// Printable ASCII without '"' and '\' so text can be embedded in JSON as is.
    function _checkText(bytes memory s, uint256 minLen, uint256 maxLen) private pure {
        if (s.length < minLen || s.length > maxLen) revert BadText();
        for (uint256 i = 0; i < s.length; ++i) {
            bytes1 ch = s[i];
            if (ch < 0x20 || ch > 0x7e || ch == '"' || ch == "\\") revert BadText();
        }
    }

    function _baseURI() internal view override returns (string memory) {
        return _base;
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        // Into the vault only by minting (auth 0) or by the vault itself (depositNFT);
        // anything else would leave the token owned by the vault and credited to no one.
        if (to == address(vault) && auth != address(0) && auth != address(vault)) revert NoDirectDeposit();
        from = super._update(to, tokenId, auth);
        // A burn (to 0) does not count as leaving the vault: the token never reached a
        // classical address.
        if (from == address(vault) && to != address(vault) && to != address(0)) everLeft[tokenId] = true;
        // Every transfer or burn (not a mint, which reveals on its own) settles pending batches.
        if (from != address(0) && onchainTraits) _reveal(type(uint256).max, _l2Block(), false);
    }
}
