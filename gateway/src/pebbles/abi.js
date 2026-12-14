/**
 * The events the Pebbles indexer reads, copied from contracts/src (QwaddleVault.sol,
 * QwaddleFactory.sol, QwaddleCollection.sol). Names, types and `indexed` must match the
 * Solidity exactly, or the topic hashes differ; test/pebbles-abi.test.js checks them
 * against the compiled artifacts when those exist.
 */
import { parseAbi, toEventSelector } from "viem";

export const VAULT_ABI = parseAbi([
  "event AccountOpened(uint256 indexed accountId, address indexed cosigner, bytes16 mainKeyId, bytes16 recoveryKeyId)",
  "event CosignerChanged(uint256 indexed accountId, address cosigner)",
  "event NftMinted(uint256 indexed accountId, address indexed collection, uint256 firstTokenId, uint256 quantity)",
  "event Listed(uint256 indexed listingId, uint256 indexed seller, address indexed collection, uint256 tokenId, uint256 price)",
  "event Sold(uint256 indexed listingId, uint256 indexed buyerAccount, address buyer, uint256 price)",
  "event LaunchCreditEarned(uint256 indexed accountId, address indexed collection, uint256 indexed tokenId, uint256 credits)",
]);

export const FACTORY_ABI = parseAbi(["event CollectionCreated(address indexed collection, uint256 indexed creatorAccountId, string name, string symbol)"]);

/**
 * Emitted by a collection in the same tx as the vault's NftMinted of a reserve mint: a team
 * mint (ReserveMinted) or, on older deployments only, a free Merkle reserve claim
 * (ReserveClaimed, one token; current collections no longer have it). Neither earns mint
 * Pebbles. The paid GTD mint of current collections (claimMint, event ClaimMinted) is
 * deliberately NOT listed: it is a normal paid mint and earns mint Pebbles like a public mint.
 */
export const COLLECTION_ABI = parseAbi([
  "event ReserveMinted(uint256 firstId, uint256 quantity)",
  "event ReserveClaimed(address indexed wallet, uint256 indexed tokenId, uint256 accountId)",
]);

const selectors = (abi) => abi.map((e) => toEventSelector(e));

export const VAULT_TOPICS = selectors(VAULT_ABI);
export const FACTORY_TOPICS = selectors(FACTORY_ABI);
export const RESERVE_TOPICS = selectors(COLLECTION_ABI);
export const NFT_MINTED_TOPIC = toEventSelector(VAULT_ABI[2]);
