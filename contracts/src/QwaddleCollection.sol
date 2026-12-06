// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IQwaddleVault} from "./interfaces/IQwaddleVault.sol";

/**
 * @title QwaddleCollection
 * @notice Ownerless, immutable ERC-721 created by QwaddleFactory. Every token is minted
 *         straight into QwaddleVault and credited to the buyer's PQ account; mint revenue
 *         goes to the creator's PQ account.
 */
contract QwaddleCollection is ERC721 {
    using Strings for uint256;

    struct Config {
        string name;
        string symbol;
        string baseURI;
        uint256 maxSupply;
        uint256 price;
        uint256 maxPerWallet;
        uint64 startTime;
        uint64 endTime; // 0 = open-ended
        uint16 royaltyBps;
        uint256 creatorAccountId;
    }

    uint256 public constant MAX_BATCH = 20;

    IQwaddleVault public immutable vault;
    address public immutable factory;
    uint256 public immutable maxSupply;
    uint256 public immutable price;
    uint256 public immutable maxPerWallet;
    uint64 public immutable startTime;
    uint64 public immutable endTime;
    uint16 public immutable royaltyBps;
    uint256 public immutable creatorAccountId;

    string private _base;
    uint256 public totalMinted;
    mapping(address => uint256) public mintedBy;
    /// True once a token has ever left the vault, i.e. it was at some point held by a
    /// classical address and its history is no longer PQ-only.
    mapping(uint256 => bool) public everLeft;

    error MintClosed();
    error BadQuantity();
    error SoldOut();
    error WalletLimit();
    error WrongPayment();

    constructor(IQwaddleVault vault_, Config memory c) ERC721(c.name, c.symbol) {
        vault = vault_;
        factory = msg.sender;
        maxSupply = c.maxSupply;
        price = c.price;
        maxPerWallet = c.maxPerWallet;
        startTime = c.startTime;
        endTime = c.endTime;
        royaltyBps = c.royaltyBps;
        creatorAccountId = c.creatorAccountId;
        _base = c.baseURI;
    }

    function mint(uint256 quantity, uint256 toAccountId) external payable {
        if (block.timestamp < startTime || (endTime != 0 && block.timestamp > endTime)) revert MintClosed();
        if (quantity == 0 || quantity > MAX_BATCH) revert BadQuantity();
        if (totalMinted + quantity > maxSupply) revert SoldOut();
        if (mintedBy[msg.sender] + quantity > maxPerWallet) revert WalletLimit();
        if (msg.value != price * quantity) revert WrongPayment();

        uint256 first = totalMinted + 1;
        totalMinted += quantity;
        mintedBy[msg.sender] += quantity;
        for (uint256 i = 0; i < quantity; ++i) {
            _mint(address(vault), first + i);
        }
        vault.recordMint{value: msg.value}(first, quantity, toAccountId);
    }

    function _baseURI() internal view override returns (string memory) {
        return _base;
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = super._update(to, tokenId, auth);
        if (from == address(vault) && to != address(vault)) everLeft[tokenId] = true;
    }
}
