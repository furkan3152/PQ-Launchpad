# Qwaddle

Robinhood Chain üzerinde NFT launchpad + marketplace. NFT'ler ve satış gelirleri, hash tabanlı post-kuantum imza (LMS, RFC 8554 / NIST SP 800-208) ile korunan bir kasada (vault) tutulur. Beta sürümünde her işlem LMS imzası **ve** hesaba bağlı cüzdanı birlikte ister.

> Denetlenmemiş beta. Zincir, normal cüzdanlar ve kasa dışına çıkan varlıklar klasik kriptografiyle korunur.

## Klasörler

| Klasör | İçerik |
|---|---|
| `packages/pq-signer` | LMS imzalayıcı/doğrulayıcı (TypeScript), anahtar türetme, işlem özeti (digest), çevrimdışı `keygen` |
| `contracts` | `LMSVerifier`, `QwaddleVault`, `QwaddleFactory`, `QwaddleCollection` (Solidity 0.8.28, Hardhat 3) |
| `app` | Piksel arayüz (Vite + React + viem). PQ anahtarı tarayıcıda, Web Worker içinde |
| `brand` | Maskot Qelvin, logo, X animasyonları ve paylaşım metinleri |
| `docs` | Araştırma, tasarım planı, MVP spesifikasyonu, ekip bilgilendirmesi |

## Testler

```bash
npm install
npm test          # imzalayıcı (RFC 8554 vektörleri) + kontratlar
```

- İmzalayıcı, RFC 8554 Ek F test vektörlerini doğrular ve Test Case 2'nin H10/W4 ağacını özel anahtardan bayt bayt yeniden üretir.
- Solidity doğrulayıcı aynı RFC vektörlerini zincir üzerinde doğrular ve TypeScript imzalayıcıyla diferansiyel test edilir.
- Vault testleri: cosigner zorunluluğu, yaprak (one-time key) tekrarının reddi, PoP, tavanlar, yeniden giriş (reentrancy), satış/royalty muhasebesi, anahtar döndürme, kurtarma.

## Yerelde çalıştırma

```bash
# 1. terminal
npm run node -w contracts
# 2. terminal
npm run build -w packages/pq-signer
npm run deploy:local -w contracts     # app/public/deployments/31337.json yazar
npm run dev -w app                    # http://localhost:5173
```

Cüzdanda `http://127.0.0.1:8545` (chain id 31337) ağını ekleyin ve Hardhat'in test hesaplarından birini içe aktarın. Yerel dağıtım, hazineye (hesap #1) ait bir demo koleksiyon da oluşturur.

## Testnet dağıtımı

1. Hazine anahtarlarını çevrimdışı bir makinede üretin: `npm run keygen -w packages/pq-signer -- <chainId>`. İki gizli anahtarı ayrı ayrı, çevrimdışı saklayın.
2. `TREASURY_MAIN_PUB`, `TREASURY_RECOVERY_PUB` ve isteğe bağlı olarak `MARKET_FEE_BPS`, `PRIMARY_FEE_BPS`, `ACCOUNT_CAP_ETH`, `TVL_CAP_ETH`, `RECOVERY_DELAY_SECONDS` ortam değişkenlerini ayarlayın.
3. `hardhat.config.ts` içine ağı ekleyip `npx hardhat run scripts/deploy.ts --network <ağ>` çalıştırın.
4. Arayüzü yayınlarken `vite.config.ts` içindeki Content-Security-Policy başlığını sunucuda da uygulayın.

Ayrıntılar: [`docs/mvp-spesifikasyonu.md`](docs/mvp-spesifikasyonu.md) ve [`docs/ekip-bilgilendirme.md`](docs/ekip-bilgilendirme.md).
