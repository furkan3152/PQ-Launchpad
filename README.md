# Qwaddle

![Qwaddle](brand/logo/x-banner-1500x500.png)

Robinhood Chain üzerinde NFT launchpad + marketplace. Herkes kendi koleksiyonunu (32x32 piksel trait'ler, tamamen zincirde) ilk günden çıkarabilir. NFT'ler ve satıcı payları, hash tabanlı post-kuantum imza (LMS, RFC 8554 / NIST SP 800-208) ile korunan bir kasada (vault) tutulur. Beta sürümünde her işlem LMS imzası **ve** hesaba bağlı cüzdanı birlikte ister. Kontratlar harici olarak denetlenmedi (denetlenmemiş beta), bu yüzden kasada gelir tutulmaz: mint geliri, royalty ve platform ücretleri her mint ve satışta aynı işlemde doğrudan normal cüzdanlara gider (protokol cüzdanı `PROTOCOL_PAYOUT`, koleksiyon başına ödeme cüzdanı).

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

1. Ağı `hardhat.config.ts` içine ekleyin ve `npx hardhat run scripts/deploy.ts --network <ağ>` komutunu hazine anahtarları olmadan bir kez çalıştırın. Betik durur ve kasanın alacağı adresi yazar (dağıtıcı cüzdanın nonce'una bağlıdır; arada bu cüzdandan işlem göndermeyin).
2. Hazine anahtarlarını çevrimdışı bir makinede o adres için üretin: `npm run keygen -w packages/pq-signer -- <chainId> <kasaAdresi>`. Ağaç zincire, kasa adresine ve epoch'a bağlıdır, yani aynı sır her dağıtımda farklı bir ağaç verir. İki gizli anahtarı ayrı ayrı, çevrimdışı saklayın.
3. `TREASURY_MAIN_PUB`, `TREASURY_RECOVERY_PUB`, `TREASURY_VAULT` (keygen çıktısındaki `vault`), `PROTOCOL_PAYOUT` (ücretleri alacak normal cüzdan; dev zinciri dışında zorunlu, Genesis geliri de varsayılan olarak buraya gider, `GENESIS_PAYOUT` ile ayrı verilebilir) ve isteğe bağlı olarak `MARKET_FEE_BPS`, `PRIMARY_FEE_BPS`, `ACCOUNT_CAP_ETH`, `TVL_CAP_ETH`, `RECOVERY_DELAY_SECONDS` ortam değişkenlerini ayarlayıp `deploy.ts`'i tekrar çalıştırın. `TREASURY_VAULT` dağıtılacak adresle eşleşmezse betik durur.
4. Arayüzü yayınlarken `vercel.json` içindeki Content-Security-Policy başlığını sunucuda uygulayın. Üretim derlemesi aynı politikayı ayrıca bir `<meta>` etiketi olarak da içerir (`connect-src`, `VITE_RPC_URL` ve `VITE_RPC_FALLBACK_URL`'den alınır). Tarayıcı başlık ve meta politikasının ikisini de uygular: `VITE_RPC_URL` veya `VITE_RPC_FALLBACK_URL` başka bir origin'e işaret ediyorsa o origin başlıktaki `connect-src`'ye de eklenmelidir (`vercel.json` şu an mainnet ve testnet herkese açık RPC'lerini içerir; Render'daki başlık kuralları için de aynısı geçerli).
5. Mainnet'te `TREASURY_CHAIN_ID` (anahtarların üretildiği zincir) zorunludur ve RPC'nin bildirdiği zincirle eşleşmelidir. Mainnet dağıtıcı anahtarı ayrı bir değişkendir: `MAINNET_DEPLOYER_KEY` (testnet'in `DEPLOYER_KEY`'i mainnet'te kullanılmaz). Genesis kurulumu yarıda kalırsa `GENESIS_RESUME=<koleksiyon>` ile yeni bir şey dağıtmadan kaldığı yerden devam edilir; koleksiyon adresi oluşturulur oluşturulmaz `app/public/deployments/<chainId>.json` içine `genesis` olarak yazılır.

Genesis'i testnet'te de oluşturmak için `DEPLOY_GENESIS=1` verin. Arayüzü testnet'e bağlamak için `VITE_CHAIN_ID` ve `VITE_RPC_URL`.

### Arayüz ortam değişkenleri

Tam liste ve örnekler: [`app/.env.example`](app/.env.example). `VITE_` ile başlayan her değer derlenen JavaScript'e girer ve herkes tarafından okunabilir.

| Değişken | Ne işe yarar |
| --- | --- |
| `VITE_CHAIN_ID` | Arayüzün okuduğu ve cüzdana geçmesini istediği zincir (4663 mainnet, 46630 testnet, 31337 yerel). |
| `VITE_CHAIN_NAME` | Cüzdanın "ağ ekle" isteğinde ve NFT ayrıntılarında görünen ad. |
| `VITE_RPC_URL` | Okuma RPC'si (multicall + JSON-RPC toplu istek). Anahtarlı bir sağlayıcı adresi verilecekse anahtar sitenin origin'ine kilitli olmalı; anahtarlı adresler depoya yazılmaz. |
| `VITE_RPC_FALLBACK_URL` | İsteğe bağlı ikinci okuma RPC'si. İlki hata verince okumalar buna geçer (viem `fallback`). Origin'i CSP `connect-src`'ye otomatik eklenir. |
| `VITE_WALLET_RPC_URL` | `wallet_addEthereumChain` ile cüzdana verilen RPC; cüzdanlar bunu kalıcı saklar. 4663 ve 46630'da varsayılanı zincirin herkese açık uç noktasıdır (`VITE_RPC_URL` değil); diğer zincirlerde `VITE_RPC_URL`. Adres anahtarlı görünüyorsa derleme durur. |
| `VITE_EXPLORER_URL` | İşlem ve kontrat bağlantıları için blok gezgini (mainnet: `https://robinhoodchain.blockscout.com`). |

`vercel.json` içindeki CSP başlığı sabit bir RPC origin'i içerir; okuma RPC'si değişirse orayı da güncelleyin.

### Hazine anahtarlarını tarayıcıda üretmek

`#/admin/treasury-keys` sayfası (Admin sayfasından da açılır, cüzdan ve admin yetkisi gerekmez) hazinenin ana ve kurtarma anahtarlarını sahibin kendi tarayıcısında üretir. Zincir kimliğini ve `deploy.ts`'in yazdığı kasa adresini girin; sayfa `TREASURY_MAIN_PUB` ve `TREASURY_RECOVERY_PUB` değerlerini gösterir, ana anahtarı parolayla şifreli bir anahtar dosyası olarak (PQ #1'e bağlı, Vault sayfasındaki içe aktarma ile açılır) indirir ve kurtarma kodunu bir kez gösterir. Gizli değerler ağa gönderilmez ve tarayıcıda şifresiz saklanmaz. Dağıtımdan sonra hazine, cosigner cüzdanından normal bir PQ hesabı gibi kullanılır.

Projenin tamamı: [`docs/qwaddle-genel-tanitim.md`](docs/qwaddle-genel-tanitim.md). Ayrıntılar: [`docs/mvp-spesifikasyonu.md`](docs/mvp-spesifikasyonu.md) ve [`docs/ekip-bilgilendirme.md`](docs/ekip-bilgilendirme.md).
