# Qwaddle

![Qwaddle](brand/logo/x-banner-1500x500.png)

Robinhood Chain üzerinde NFT launchpad + marketplace. Herkes kendi koleksiyonunu (32x32 piksel trait'ler, tamamen zincirde) ilk günden çıkarabilir. NFT'ler ve satış gelirleri, hash tabanlı post-kuantum imza (LMS, RFC 8554 / NIST SP 800-208) ile korunan bir kasada (vault) tutulur. Beta sürümünde her işlem LMS imzası **ve** hesaba bağlı cüzdanı birlikte ister.

> Denetlenmemiş beta. Zincir, normal cüzdanlar ve kasa dışına çıkan varlıklar klasik kriptografiyle korunur.

## Klasörler

| Klasör | İçerik |
|---|---|
| `packages/pq-signer` | LMS imzalayıcı/doğrulayıcı (TypeScript), anahtar türetme, işlem özeti (digest), çevrimdışı `keygen` |
| `contracts` | `LMSVerifier`, `QwaddleVault`, `QwaddleFactory`, `QwaddleCollection`, `QwaddleRenderer`, `PixelLayers` (Solidity 0.8.28, Hardhat 3) |
| `app` | Marketplace arayüzü (Vite + React + viem): Explore, koleksiyon, item, Create stüdyosu, Vault. PQ anahtarı tarayıcıda, Web Worker içinde |
| `brand` | Logo, X görselleri ve animasyonları, Qwaddle Genesis trait'leri, maskot Qelvin |
| `docs` | Araştırma, tasarım planı, MVP spesifikasyonu, ekip bilgilendirmesi |

## Testler

```bash
npm install
npm test          # imzalayıcı (RFC 8554 vektörleri) + kontratlar
```

- İmzalayıcı, RFC 8554 Ek F test vektörlerini doğrular ve Test Case 2'nin H10/W4 ağacını özel anahtardan bayt bayt yeniden üretir.
- Solidity doğrulayıcı aynı RFC vektörlerini zincir üzerinde doğrular ve TypeScript imzalayıcıyla diferansiyel test edilir.
- Vault testleri: cosigner zorunluluğu, yaprak (one-time key) tekrarının reddi, PoP, tavanlar, yeniden giriş (reentrancy), satış/royalty muhasebesi, anahtar döndürme, kurtarma.
- Trait testleri: yalnızca yaratıcı yükleyebilir, mühürden sonra değişmez, bozuk katman ve JSON'u bozan isimler reddedilir, ağırlıklı dağılım, zincir üstü metadata, en kötü durum render gazı.

## Yerelde çalıştırma

```bash
# 1. terminal
npm run node -w contracts
# 2. terminal
npm run build -w packages/pq-signer
npm run deploy:local -w contracts     # app/public/deployments/31337.json yazar
npm run dev -w app                    # http://localhost:5173
```

Cüzdanda `http://127.0.0.1:8545` (chain id 31337) ağını ekleyin ve Hardhat'in test hesaplarından birini içe aktarın. Yerel dağıtım, Qwaddle Genesis koleksiyonunu `brand/genesis/traits.json`'dan oluşturur, trait'leri yükler ve mühürler. Arayüz cüzdansız da gezilebilir.

### Partner projelerle yerel veri (yalnızca geliştirme)

Ana sayfada Genesis'in yanında partner projeleri görmek için, `deploy:local`'dan sonra aynı düğüme şunu çalıştırın:

```bash
npm run seed:dev -w contracts         # yalnızca chain id 31337'de çalışır
```

`contracts/scripts/seed-dev.ts`, admin olarak Hardhat cüzdanları 7, 8 ve 9'u allowlist'e ekler (E2E'nin kullandığı 1-6'ya dokunmaz), her birine tek kullanımlık LMS anahtarlarıyla vault hesabı açar ve `brand/dev-seed/*.json`'daki üç koleksiyonu zincir üstü trait moduyla çıkarır: Polar Relics (tükendi), Southern Skies (mint sürüyor), Krill Club (mint 3 gün sonra başlıyor). Ardından gerçek mint, listeleme, satın alma ve iptal işlemleri yapar; floor, hacim ve aktivite bu olaylardan gelir. Anahtarlar yalnızca betiğin belleğinde yaşar, bu hesaplar arayüzden yönetilemez. Aynı zincirde ikinci çalıştırma hiçbir şey yapmaz; sıfırdan başlamak için düğümü yeniden başlatıp `deploy:local` ve `seed:dev`'i tekrar çalıştırın. Görseller `python3 brand/dev-seed/make_partners.py` ile yeniden üretilir (önizlemeler `brand/dev-seed/previews/`). Launch kapısını test ederken 7, 8 ve 9'u kullanmayın; zaten allowlist'teler. Kapalı ve açık durumu, hiç allowlist'e eklenmemiş bir cüzdanla (ör. 5 ya da 10 ve sonrası) doğrulayın.

## Testnet dağıtımı

1. Hazine anahtarlarını çevrimdışı bir makinede üretin: `npm run keygen -w packages/pq-signer -- <chainId>`. İki gizli anahtarı ayrı ayrı, çevrimdışı saklayın. **Her dağıtım için yeni anahtar üretin:** LMS ağacı zincir ve epoch'a bağlı, kasa adresine değil; aynı hazine anahtarı iki kasada kullanılırsa aynı tek kullanımlık yaprak iki farklı mesajı imzalayabilir.
2. `TREASURY_MAIN_PUB`, `TREASURY_RECOVERY_PUB` ve isteğe bağlı olarak `MARKET_FEE_BPS`, `PRIMARY_FEE_BPS`, `ACCOUNT_CAP_ETH`, `TVL_CAP_ETH`, `RECOVERY_DELAY_SECONDS` ortam değişkenlerini ayarlayın.
3. `hardhat.config.ts` içine ağı ekleyip `npx hardhat run scripts/deploy.ts --network <ağ>` çalıştırın.
4. Arayüzü yayınlarken `vite.config.ts` içindeki Content-Security-Policy başlığını sunucuda da uygulayın.

Genesis'i testnet'te de oluşturmak için `DEPLOY_GENESIS=1` verin. Arayüzü testnet'e bağlamak için `VITE_CHAIN_ID` ve `VITE_RPC_URL`.

Projenin tamamı: [`docs/qwaddle-genel-tanitim.md`](docs/qwaddle-genel-tanitim.md). Ayrıntılar: [`docs/mvp-spesifikasyonu.md`](docs/mvp-spesifikasyonu.md) ve [`docs/ekip-bilgilendirme.md`](docs/ekip-bilgilendirme.md).
