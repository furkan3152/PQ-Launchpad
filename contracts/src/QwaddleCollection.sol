// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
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
 *   token's traits are drawn by weight from a seed fixed at mint, and its image and
 *   metadata are rendered on-chain.
 *
 * Trait draws use commit and reveal. A mint records a commitment and a target block
 * (the next block); the batch's seed is the hash of that later block's hash and the
 * commitment, so nobody can see a draw inside the minting transaction and pick or revert
 * on it. The seed can be read as soon as the target block is in the past; reveal(),
 * which anyone may call and every mint runs for up to AUTO_REVEAL earlier batches,
 * stores it. If nobody stores it within 256 blocks the block hash is gone; the next
 * reveal() then moves the batch's target to the following block instead of using any
 * value known at mint, so waiting gives the minter no draw it could compute in advance.
 * The block hash comes from the chain's sequencer, which is trusted not to grind it.
 *
 * Setup rights before seal() follow the creator account's current cosigner, so an
 * LMS-signed cosigner change also takes them away from a lost or compromised wallet.
 *
 * Tokens enter the vault only by minting or through QwaddleVault.depositNFT; a plain
 * transfer to the vault reverts, because the vault could not credit it to any account.
 */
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

    struct Commit {
        uint64 firstId;
        uint64 targetBlock;
        bytes32 entropy;
    }

    struct Category {
        string name;
        uint32 totalWeight;
        Trait[] traits;
    }

    uint256 public constant MAX_BATCH = 20;
    uint256 public constant MAX_CATEGORIES = 16;
    uint256 public constant MAX_TRAITS = 64;
    uint256 public constant MAX_NAME = 32;
    uint256 public constant MAX_WEIGHT = 10_000;
    uint256 public constant AUTO_REVEAL = 4;

    IQwaddleVault public immutable vault;
    QwaddleRenderer public immutable renderer;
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

    string public description;
    string private _base;
    bool public sealed_;
    bytes private _palette;
    Category[] private _categories;

    uint256 public totalMinted;
    mapping(address => uint256) public mintedBy;
    /// Tokens minted into each vault account; capped by maxPerWallet like mintedBy.
    mapping(uint256 => uint256) public mintedTo;
    Commit[] private _commits;
    mapping(uint256 => bytes32) private _batchSeed;
    /// Commits [0, revealedBatches) have their seed stored.
    uint256 public revealedBatches;
    /// True once a token has ever left the vault, i.e. it was at some point held by a
    /// classical address and its history is no longer PQ-only.
    mapping(uint256 => bool) public everLeft;

    event TraitsSealed(uint256 categories);
    event Revealed(uint256 indexed batch, uint256 firstId);
    event RevealRetargeted(uint256 indexed batch, uint256 targetBlock);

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

    constructor(IQwaddleVault vault_, QwaddleRenderer renderer_, address creator_, Config memory c)
        ERC721(c.name, c.symbol)
    {
        _checkText(bytes(c.name), 1, 64);
        _checkText(bytes(c.symbol), 1, 16);
        _checkText(bytes(c.description), 0, 1000);
        vault = vault_;
        renderer = renderer_;
        factory = msg.sender;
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
        sealed_ = !onchainTraits;
    }

    // ------------------------------------------------------------ trait setup

    modifier setup() {
        if (msg.sender != vault.cosignerOf(creatorAccountId)) revert NotCreator();
        if (sealed_) revert Sealed();
        _;
    }

    /// RGB bytes, 3 per colour, 1..255 colours. Can be set once, before any trait.
    function setPalette(bytes calldata rgb) external setup {
        if (_palette.length != 0 || rgb.length == 0 || rgb.length % 3 != 0 || rgb.length / 3 > PixelLayers.MAX_PALETTE) {
            revert BadTraits();
        }
        _palette = rgb;
    }

    function addCategory(string calldata name) external setup {
        if (_categories.length >= MAX_CATEGORIES) revert BadTraits();
        _checkText(bytes(name), 1, MAX_NAME);
        _categories.push().name = name;
    }

    function addTraits(uint256 categoryIndex, string[] calldata names, uint16[] calldata weights, bytes[] calldata layers)
        external
        setup
    {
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

    /// Freezes the traits forever and opens minting.
    function seal() external setup {
        uint256 n = _categories.length;
        if (n == 0) revert BadTraits();
        for (uint256 i = 0; i < n; ++i) {
            if (_categories[i].traits.length == 0) revert BadTraits();
        }
        sealed_ = true;
        emit TraitsSealed(n);
    }

    // ------------------------------------------------------------------ mint

    function mint(uint256 quantity, uint256 toAccountId) external payable {
        if (!sealed_) revert NotSealed();
        if (block.timestamp < startTime || (endTime != 0 && block.timestamp > endTime)) revert MintClosed();
        if (quantity == 0 || quantity > MAX_BATCH) revert BadQuantity();
        if (totalMinted + quantity > maxSupply) revert SoldOut();
        if (mintedBy[msg.sender] + quantity > maxPerWallet) revert WalletLimit();
        if (mintedTo[toAccountId] + quantity > maxPerWallet) revert WalletLimit();
        if (msg.value != price * quantity) revert WrongPayment();

        uint256 first = totalMinted + 1;
        totalMinted += quantity;
        mintedBy[msg.sender] += quantity;
        mintedTo[toAccountId] += quantity;
        if (onchainTraits) {
            _reveal(AUTO_REVEAL);
            _commits.push(
                Commit({
                    firstId: uint64(first),
                    targetBlock: uint64(block.number + 1),
                    entropy: keccak256(abi.encode(blockhash(block.number - 1), msg.sender, toAccountId, first))
                })
            );
        }
        for (uint256 i = 0; i < quantity; ++i) {
            _mint(address(vault), first + i);
        }
        vault.recordMint{value: msg.value}(first, quantity, toAccountId);
    }

    /// @notice Stores the seeds of up to `maxBatches` pending mint batches whose target
    ///         block has passed. Anyone may call it.
    function reveal(uint256 maxBatches) external {
        _reveal(maxBatches);
    }

    function _reveal(uint256 maxBatches) private {
        uint256 i = revealedBatches;
        uint256 n = _commits.length;
        uint256 end = i + maxBatches;
        while (i < n && i < end) {
            Commit memory c = _commits[i];
            if (block.number <= c.targetBlock) break;
            bytes32 h = blockhash(c.targetBlock);
            if (h == 0) {
                // The target block is older than 256 blocks: draw from the next block instead.
                _commits[i].targetBlock = uint64(block.number + 1);
                emit RevealRetargeted(i, block.number + 1);
                break;
            }
            _batchSeed[i] = keccak256(abi.encode(h, c.entropy));
            emit Revealed(i, c.firstId);
            ++i;
        }
        revealedBatches = i;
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

    /// The token's trait seed. Reverts with NotRevealed while its target block has not
    /// passed, and after 256 blocks until reveal() has retargeted and then stored the batch.
    function seedOf(uint256 tokenId) public view returns (bytes32) {
        if (tokenId == 0 || tokenId > totalMinted || !onchainTraits) revert NotRevealed();
        // Commits are ordered by firstId: find the last one with firstId <= tokenId.
        uint256 lo = 0;
        uint256 hi = _commits.length;
        while (hi - lo > 1) {
            uint256 mid = (lo + hi) / 2;
            if (_commits[mid].firstId <= tokenId) lo = mid;
            else hi = mid;
        }
        bytes32 batch = _batchSeed[lo];
        if (batch == 0) {
            Commit memory c = _commits[lo];
            if (block.number <= c.targetBlock) revert NotRevealed();
            bytes32 h = blockhash(c.targetBlock);
            if (h == 0) revert NotRevealed();
            batch = keccak256(abi.encode(h, c.entropy));
        }
        return keccak256(abi.encode(batch, address(this), tokenId));
    }

    /// Trait index per category for a minted token (empty in URI mode).
    function traitsOf(uint256 tokenId) public view returns (uint256[] memory idx) {
        _requireOwned(tokenId);
        if (!onchainTraits) return idx;
        bytes32 seed = seedOf(tokenId);
        uint256 n = _categories.length;
        idx = new uint256[](n);
        for (uint256 c = 0; c < n; ++c) {
            Category storage cat = _categories[c];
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
        if (from == address(vault) && to != address(vault)) everLeft[tokenId] = true;
    }
}
