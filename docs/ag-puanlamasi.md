# Ağ Puanlaması (Ağırlıklı)

*Veri tarihi: 6 Aralık 2026. Zincir üstü metrikler (TVL, stablecoin, DEX hacmi) bu tarihte DefiLlama API'sinden alındı. Fiyat ve kullanıcı verileri günden güne değişir; bu belgedeki rakamlar anlık görüntüdür. Doğrulanamayan iddialar **DOĞRULANMADI** olarak işaretlendi.*

Her ağ üç farklı bakış açısıyla puanlandı: **piyasa**, **kriptografi/mühendislik** ve **ekosistem**. Tablodaki puanlar bu üç değerlendirmenin ortalamasıdır.

---

## 1. Kriter tanımı

**Ağ gücü / likidite (ağırlık x0.6).** Bu çalışmada "likidite" yalnızca TVL demek değildir. Bir ağın launchpad için **genel piyasa gücünü** ölçer:

- **Hype ve ilgi:** sosyal gündem, anlatı gücü, fiyat momentumu.
- **İsim tanınırlığı:** perakende ve kurumsal yatırımcının ağı ismen bilip bilmediği. Ethereum'u herkes bilir, Arc'ın hype'ı ise düşüktür.
- **NFT pazarı:** pazar yerlerinin varlığı ve mint/satış hacmi. Ethereum'un güçlü olduğu alan.
- **Token-launch / memecoin kültürü:** launchpad'ler, günlük lansman sayısı ve hacim. Solana'nın güçlü olduğu alan.
- **Kullanıcı ve klasik likidite:** aktif cüzdanlar, TVL, stablecoin arzı, DEX hacmi ve köprüler.

**Zorluk + Yenilikçilik (x0.2).** Gerçek PQ kriptografiyle (mock olmadan) hibrit modeli kurmanın kolaylığı ve o ağda "ilk" olmanın değeri. Yüksek puan, kurulumun daha kolay ve farklılaşmanın daha güçlü olduğu anlamına gelir.

**Geliştirici avantajları (x0.2).** Hibeler, araç olgunluğu, denetim desteği, eş-pazarlama imkânı ve Türkiye'ye özel programlar.

---

## 2. Tier list doğrulaması

**Genel not.** Viral tier list'in özgün kaynağını ve metodolojisini bulamadık. Logo eşleştirmelerinin bir kısmı bu yüzden **DOĞRULANMADI**. StarkWare'in tracker'ı (quantum.starkware.co/networks, v2, 24 Kasım 2026) "protokol seviyesinde canlı" olarak yalnızca üç ağ gösteriyor: Algorand (Falcon-1024, opt-in), NEAR (ML-DSA-65, opt-in) ve QRL (XMSS, varsayılan). Turuncu omega/atom logosunun QRL olması bu yüzden kuvvetle muhtemel.

| Ağ | Listedeki yer | Doğru mu? | Gerçek PQ durumu (6 Ara 2026) |
|---|---|---|---|
| **Algorand** | Protokol seviyesi | ✅ Doğru | go-algorand v5.0.0 ile yerel Falcon-1024 hesapları mainnet'te. Yeni hesap açılabiliyor veya mevcut hesap rekey edilebiliyor, Pera destekliyor. Konsensüs ve VRF hâlâ klasik, yerel PQ multisig henüz yok. |
| **NEAR** | Protokol seviyesi ("N" logosu büyük olasılıkla NEAR) | ✅ Doğru | NEP-645: ML-DSA-65 erişim anahtarları her normal hesap için 20 Temmuz 2026'dan beri mainnet'te. `ml_dsa_verify` host fonksiyonu protocol 87'de geldi, mainnet şu an protocol 88'de. Sınırlar: klasik anahtarlar silinmedikçe koruma oluşmuyor, validatör anahtarları Ed25519 kalıyor, NEAR Intents ML-DSA kabul etmiyor (issue #398 açık). |
| **Arc** (gümüş "A") | Canlı (kısmi) | ✅ Muhtemelen doğru, logo **DOĞRULANMADI** | SLH-DSA-SHA2-128s doğrulama precompile'ı mainnet'te. Yerel işlem imzası hâlâ ECDSA ve docs bunu "future milestone" olarak tanımlıyor. PQ cüzdan imzası "In progress". Aptos (AIP-137) yalnızca devnet'te, dolayısıyla "A" için daha güçlü bir aday görünmüyor. |
| **Stellar** | Canlı (kısmi) | ✅ Doğru | Protocol 30 "Bell" / CAP-87 ile Soroban'a ML-DSA-44/65/87 host fonksiyonları geldi. Yalnızca kontrat hesapları kullanabiliyor. Klasik G-hesaplar ve konsensüs Ed25519. Mainnet aktivasyonunu yalnızca ikincil kaynaklar bildiriyor; resmi SDF duyurusu bulunamadı. |
| **Starknet** | Canlı (kısmi) | ✅ Doğru | Native account abstraction sayesinde Falcon-512 hesabı mainnet'te gösterildi. Doğrulayıcılar denetlenmemiş ve cüzdan desteği yok. 3 Aralık'ta duyurulan "PQ L1" planı bir **öneri**; bağlayıcı oylama henüz yapılmadı. |
| **Solana** | Canlı (kısmi) | ✅ Doğru, liste biraz **abartıyor** | Normal hesaplar için yerel PQ yok, imzalar Ed25519. Uygulama katmanında Winternitz vault ve Falcon-512 doğrulayıcı crate'leri var ama denetlenmemişler. Blueshift Vector README'si programın "undeployed" olduğunu söylüyor. Recovery-key programının mainnet hedefi 31 Mart 2027, garanti değil. |
| **Ethereum** | Testnet | ✅ Savunulabilir | Testnetteki PQ çalışması yalnızca konsensüs devnet'leri (pq-devnet-1 canlı, pq-devnet-2'nin 8 Aralık'ta başlaması planlanıyor). EIP-8051/8052 precompile'ları Draft. EIP-8141 2027 (Hegota) hedefli. Solidity Falcon doğrulayıcıları mevcut, fakat ETHFALCON README'si "not audited, DO NOT USE IN PRODUCTION" diyor. |

Listenin diğer satırları (Tron, Polygon, Sui, XRP, Base, BNB, Optimism, Zcash, Hedera, Bitcoin, Avalanche, Arbitrum, Cardano, Dogecoin) bu çalışmanın kapsamı dışında. Yalnızca ZKNox PQbeat'in Base, Arbitrum ve Optimism'i "inherits L1 contracts" ve PQ özelliği yok olarak gösterdiğini not ediyoruz (github.com/ZKNoxHQ/PQbeat). Bu, listenin "Dated plan / Draft" yerleşimiyle uyumlu.

**Konumlandırma uyarısı.** Kendini "PQ launchpad" olarak tanıtan projeler zaten var: quantpad (Solana, SLH-DSA, devnet), pqs.money (Solana, 3 Aralık 2026 duyurusu), Hashward ve BunkerPad. **"Dünyanın ilk PQ launchpad'i" iddiası savunulamaz.** Savunulabilir alternatifler şunlar: "NEAR'daki ilk PQ launchpad", "protokol seviyesinde PQ hesaplar üzerine kurulu ilk launchpad" veya "ilk PQ NFT launchpad'i" (bu son kategoride bir rakip bulunamadı).

---

## 3. Puan tablosu

| Ağ | Ağ gücü (x0.6) | Zorluk+Yenilikçilik (x0.2) | Geliştirici avantajları (x0.2) | **Ağırlıklı toplam** | (eşit ağırlıkla) |
|---|---|---|---|---|---|
| Ethereum *(referans)* | 9.00 | 4.17 | 8.17 | **7.87** | 7.11 |
| Solana | 8.50 | 4.67 | 8.33 | **7.70** | 7.17 |
| NEAR | 4.17 | 8.50 | 5.33 | **5.27** | 6.00 |
| Stellar | 3.50 | 6.83 | 7.67 | **5.00** | 6.00 |
| Arc | 4.17 | 6.00 | 6.33 | **4.97** | 5.50 |
| Starknet | 3.17 | 6.33 | 6.67 | **4.50** | 5.39 |
| Algorand | 3.00 | 8.00 | 3.67 | **4.13** | 4.89 |

**Ethereum hakkında.** Ethereum kurucunun odak listesinde yok ve yalnızca **referans** olarak tabloda. Ağırlıklı puanda Ethereum (7.87) Solana'nın (7.70) önünde, yani **listeye dahil edilseydi kazanırdı**. Eşit ağırlıkla ise Solana (7.17) Ethereum'u (7.11) az farkla geçiyor. Pratikte Ethereum'un pazarına L1'den değil L2'lerden (Base vb.) ulaşılır, çünkü L1'de PQ imza doğrulaması imza başına yaklaşık 1.4M–3.8M gas tutuyor.

---

## 4. Ağ bazında gerekçeler

### Ethereum (referans), 7.87
- **Piyasa (9):** En güçlü marka ve en derin likidite. TVL yaklaşık 31.4 milyar $ (tüm DeFi'nin ~%55'i), stablecoin ~126.5 milyar $, günlük DEX hacmi ~4.9 milyar $ ([DefiLlama](https://api.llama.fi/v2/chains), [stablecoins](https://stablecoins.llama.fi/stablecoinchains)). Yapısal olarak lider NFT zinciri, ancak 5 Aralık'a kadarki haftada Bitcoin'in gerisinde 2. sırada kaldı ([crypto.news](https://crypto.news/weekly-nft-sales-december-5-bitcoin-ethereum/)). L1 gaz maliyeti küçük token lansmanlarını zorlaştırıyor. ETH ~1.414 $ seviyesinde ve düşüşte.
- **Zorluk/Yenilik (4.17):** ERC-4337 ve Solidity Falcon/ML-DSA doğrulayıcılarıyla kurulabilir, ama ETHFALCON denetlenmemiş ([README](https://raw.githubusercontent.com/ZKNoxHQ/ETHFALCON/main/README.md)). Precompile'lar Draft ([EIP-8052](https://eips.ethereum.org/EIPS/eip-8052)). Dış işlem (bundler) ECDSA. PQ akıllı hesap fikri yeni değil (EF Kohaku/ZKNox), dolayısıyla yenilik yalnızca uygulama katmanında.
- **Geliştirici (8.17):** En iyi araçlar, denetçiler ve yetenek havuzu. EF PQ'yu öncelik olarak tanımladı ([The Block](https://www.theblock.co/news/ecosystems/2026-01-24-ethereum-foundation-forms-post-quantum-security-team-adds-1-million-research-prize-386938)), fakat uygulamalara yönelik bir PQ hibe hattı **DOĞRULANMADI**.

### Solana, 7.70
- **Piyasa (8.5):** Token ve memecoin kültüründe açık ara lider. Bitquery Kasım 2025 – Ekim 2026 arasında 11.5 milyon yeni token saydı ve pump.fun'ın payını ~%78–90 olarak ölçtü ([Bitquery](https://bitquery.io/investigations/solana-launchpad-year)). 30 günlük DEX hacmi ~43 milyar $ ([DefiLlama](https://api.llama.fi/overview/dexs/solana)). Buna karşılık TVL (~4.06 milyar $) ve stablecoin (~11.76 milyar $) düşüşte; stablecoin Kasım'da %12 geriledi ([EconoTimes](https://econotimes.com/Solana-Stablecoin-Supply-Falls-12-4-in-November-to-12-80-Billion-1781920)). NFT pazarı küçük: Kasım satışları ~3.58 milyon $ ([CryptoSlam](https://www.cryptoslam.io/blockchains/solana)).
- **Zorluk/Yenilik (4.67):** Hibrit model bugün kurulabilir. Falcon-512 imzasıyla açılan bir PDA kullanılır, imza zincir üstünde ~175k CU ile doğrulanır ve varlıklar normal SPL token olarak kalır. Ancak [solana-falcon512](https://github.com/blueshift-gg/solana-falcon512) denetlenmemiş, [Vector](https://github.com/blueshift-gg/vector) "undeployed", ücret ödeyen anahtar Ed25519 ve Phantom/Solflare PQ imzalamıyor. Rakip PQ launchpad'ler (quantpad, pqs.money) zaten bu zincirde. 2027'de gelecek yerel recovery key'ler temel PQ korumasını sıradanlaştırabilir ([Unchained](https://unchainedcrypto.com/solana-puts-a-date-on-quantum-defense-aiming-for-recovery-keys-on-mainnet-by-march-2027/)).
- **Geliştirici (8.33):** Olgun araçlar (Anchor, Metaplex, Token-2022), yıl boyu açık Foundation hibeleri ve yerelde Superteam Türkiye ([tr.superteam.fun](https://tr.superteam.fun/)). Türkiye hibe havuzu şu an **"Applications Paused"** ([Superteam Earn](https://superteam.fun/earn/grants/solana-foundation-turkey-grants/references)) ve 2026 hackathonları sona erdi.

### NEAR, 5.27
- **Piyasa (4.17):** Tanınmış marka. ABD spot ETF'leri var (2 Aralık'ta 24.5 milyon $ giriş, ama net varlık yalnızca ~87 milyon $; [cryptodaily](https://cryptodaily.co.uk/2026/12/near-longs-buy-into-the-rally-above-3-as-etf-inflows-hit-24-5m-in-a-single-day)). "PQ anahtarlı ilk büyük zincir" anlatısı güçlü. Yerel piyasa ise zayıf: TVL ~131 milyon $, yerel DEX hacmi günde ~9.3 milyon $. Meme.Cooking 30 günde yalnızca ~367 $ hacim yaptı, yani fiilen uykuda. Paras NFT işinden çekildi ([RootData](https://www.rootdata.com/projects/detail/Paras?k=MjU1Nw%3D%3D)). NEAR Intents ayda ~5 milyar $ akış işliyor ([DefiLlama](https://api.llama.fi/summary/dexs/near-intents)), ancak bu zincirler arası bir akış ve ML-DSA-only hesaplar intent imzalayamıyor ([issue #398](https://github.com/near/intents/issues/398)).
- **Zorluk/Yenilik (8.5):** Gerçek PQ için en kolay yol. Her isimli hesap protokol seviyesinde ML-DSA-65 kullanabiliyor ([NEP-645](https://github.com/near/neps/pull/645)). Varlıklar standart NEP-141/171 olarak kalıyor. `ml_dsa_verify` ile PQ imzalı voucher ve allowlist'ler zincir üstünde doğrulanabiliyor ([near-sdk-rs #1622](https://github.com/near/near-sdk-rs/issues/1622)). Anahtarı döndürüp klasik anahtarı silme akışı belgelenmiş ([Fireblocks](https://www.fireblocks.com/blog/post-quantum-key-rotation-ml-dsa-near)). NEAR'da bir PQ launchpad bulunamadı, bu yüzden "NEAR'daki ilk" iddiası tutarlı görünüyor.
- **Geliştirici (5.33):** Doğrudan Foundation hibeleri 2023'te sona erdi ([near.org](https://pages.near.org/?p=19669)). Şu anki yollar Protocol Rewards (koşulları **DOĞRULANMADI**) ve hackathonlar. FastNEAR PQ SDK iyi durumda ([js.fastnear.com](https://js.fastnear.com/post-quantum)). Cüzdan desteği sınırlı: Meteor canlı, Ledger bekleniyor.

### Stellar, 5.00
- **Piyasa (3.5):** Eski ve tanınmış bir marka (XLM ~#18–21), ama gücü kurumsal: RWA ve ödemeler. RWA ~4.4 milyar $ (**DOĞRULANMADI**). TVL ~192 milyon $, stablecoin ~439 milyon $, günlük DEX hacmi ~11 milyon $; hacmin çoğu orderbook'ta ([DefiLlama DEX](https://api.llama.fi/overview/dexs/stellar)). NFT ve memecoin kültürü neredeyse yok. Bell yükseltmesi perakende tarafında bir ralli yaratmadı ([AMBCrypto](https://ambcrypto.com/why-arent-xlm-crypto-traders-betting-big-before-the-23-november-vote/)).
- **Zorluk/Yenilik (6.83):** Soroban'da yerel ML-DSA host fonksiyonları var ([CAP-87](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md)). OpenZeppelin smart account ile hibrit model kurulabiliyor ve SAC/SEP-41 varlıklar DeFi uyumlu kalıyor. Zorluklar: OZ imzacı anahtar sınırı 256 bayt olduğu için 32 baytlık bir hash commitment gerekiyor, ücretleri Ed25519 relayer ödüyor, ML-DSA imzalayan cüzdan yok ve maliyet kalibrasyonu henüz kesinleşmedi. Referans uygulama [Starseal](https://github.com/Starseal-soroban/Starseal) yalnızca testnette ve denetlenmemiş.
- **Geliştirici (7.67):** En yapılandırılmış program burada. SCF Build Award XLM cinsinden 150K $'a kadar, kilometre taşı bazlı ödeniyor; proje ömrü boyunca toplam 300K $'a kadar çıkabiliyor. Ayrıca kullanıcı fonu güvenliği için önemli olan Audit Bank ve 15K $'a kadar Instawards var ([SCF v7](https://stellar.org/blog/ecosystem/introducing-scf-v7)).

### Arc, 4.97
- **Piyasa (4.17):** Kurumsal marka güçlü (Circle, BlackRock, Visa), perakende hype'ı ise zayıf. Bu, kurucunun gözlemiyle örtüşüyor. Gerçek günlük kullanıcı sayısı lansmandan Kasım ortasına ~%96 düştü ve ~12.9k'ya indi ([Bitquery](https://bitquery.io/investigations/arc-blockchain-six-months)). Tüm launchpad'lerin toplam TVL'i ~335K $ ([Substack](https://thelearningpill.substack.com/p/what-is-left-after-arcs-casino-emptied)). Klasik likidite PQ katmanındaki ağlar arasında en iyisi: TVL ~531 milyon $, stablecoin ~1.8 milyar $, günlük DEX hacmi ~84 milyon $. Bir artı: Arc 25 Kasım'da tek günde memecoin hacminin ~%13.5'ini aldı ([TokenPost](https://www.tokenpost.com/news/investing/55505)). Validatörler izinli ve protokol seviyesinde bir blocklist var; bu, izinsiz lansman kültürüyle çelişiyor.
- **Zorluk/Yenilik (6.0):** EVM ve ERC-4337 üzerinde, mainnet'te canlı bir SLH-DSA precompile var ([docs.arc.io](https://docs.arc.io/arc/concepts/post-quantum-security.md)). İmzalar ~7.9KB ve üretimi yavaş. Precompile'ın gas maliyeti ve adresi yayımlanmamış. İşlem zarfı ECDSA. Arc'ta bir PQ launchpad bulunamadı ve Circle PQ'yu "baseline" olarak konumluyor, bu da eş-pazarlama uyumunu iyi kılıyor.
- **Geliştirici (6.33):** Circle hibeleri 10K–100K $ aralığında, çoğunlukla 10–20K $, kilometre taşı bazlı ödeniyor. Başvuru için çalışan bir ürün ve USDC settlement odaklı bir kurgu gerekiyor ([circle.com/grants](https://www.circle.com/grants)). Arc Builders Fund da var. Türkiye'deki bir ekibin uygunluğu **DOĞRULANMADI**.

### Starknet, 4.50
- **Piyasa (3.17):** Bu haftanın en sıcak PQ anlatısı: STRK 24 saatte ~%77 yükseldi. Bu hype spekülatif görünüyor. Hacim piyasa değerini aşıyor, fiyat ATH'nin ~%98 altında ve 15 Aralık'ta ~127M STRK unlock var. Yeni danışman Nikita Bier Foundation yönetim kurulunda ve STRK sahibi, yani çıkar çatışması söz konusu ([Bankless](https://www.bankless.com/read/news/starknet-unveils-post-quantum-l1-plan-taps-nikita-bier-as-advisor)). Temeller ince: TVL ~33.6 milyon $, stablecoin ~39 milyon $, birkaç bin günlük kullanıcı, NFT ve meme pazarı ihmal edilebilir düzeyde.
- **Zorluk/Yenilik (6.33):** Native AA ve [OZ cairo-pq-verifiers](https://github.com/OpenZeppelin/cairo-pq-verifiers) ile Falcon hesabında normal ERC-20/721 varlık tutmak kolay. Doğrulayıcıların hepsi denetlenmemiş, Cairo niş bir dil ve cüzdan desteği yok. 2027'de olası L1 geçişi köprü ve settlement belirsizliği yaratıyor ([The Block](https://www.theblock.co/news/ecosystems/2026-12-03-starkware-pitches-quantum-resistant-vault-replace-ethereum-starknets-settlement-layer-449655)).
- **Geliştirici (6.67):** Seed hibeleri 25K $'a kadar, Growth hibeleri 25K–1M $ arasında, ikisi de STRK ile ödeniyor ([starknet.io/grants](https://www.starknet.io/grants/)). Foundation PQ çalışmalarını aktif olarak fonluyor (Falcon challenge), bu yüzden eş-pazarlama olası.

### Algorand, 4.13
- **Piyasa (3.0):** "Kuantuma hazır zincir" anlatısının sahibi. ALGO 3 Aralık'ta %19 yükseldi ([Crypto Briefing](https://cryptobriefing.com/algorand-algo-rallies-quantum-cryptography/)). Likidite çok küçük: TVL ~35.5 milyon $ (#37), 30 günlük DEX hacmi ~22 milyon $. NFT rakamları projelerin kendi beyanına dayanıyor; memecoin tarafında rug.ninja istatistik yayımlamıyor. Piyasa gücü açısından Arc'a Solana'dan daha yakın.
- **Zorluk/Yenilik (8.0):** Kullanıcıya açık en olgun protokol seviyesi PQ. Yerel Falcon-1024 hesapları var, Pera destekliyor ([Pera](https://support.perawallet.app/en/article/create-or-upgrade-to-a-quantum-account-on-pera-wallet-19d53rn/)). Varlıklar normal ASA olarak kaldığı için zincir üstü doğrulayıcı gerekmiyor. Farklılaşma ise sınırlı: Foundation ve Pera kuantum hesaplarını zaten pazarlıyor ve Falcon imzalı NFT'ler mint edildi.
- **Geliştirici (3.67):** En zayıf ekosistem desteği. xGov hibeleri 6 Aralık 2026 itibarıyla durduruldu, forum kapandı ve konseyler dağıtıldı ([Algorand](https://algorand.co/blog/algorand-community-update)). AlgoKit ve Puya araçları ise iyi durumda.

---

## 5. Seçim

**Odak listesi:** birinci grup NEAR, Solana ve Arc; ikinci grup Stellar, Starknet ve Algorand.

### Birincil ağ: **Solana** (7.70)
Odak listesindeki en yüksek puan Solana'da ve fark büyük. Kurucunun "likidite" tanımının iki ana bileşeninde, isim tanınırlığı ve token-launch kültüründe, rakipsiz. Launchpad'in alıcı bulacağı tek odak ağı bu.

### İkinci ağ: **NEAR** (5.27)
NEAR gerçek PQ hikâyesi en güçlü ağ (Zorluk+Yenilikçilik 8.5). Protokol seviyesinde opt-in ML-DSA hesapları ve zincir üstü `ml_dsa_verify` sayesinde "gerçek PQ, mock yok" şartı en temiz biçimde burada karşılanıyor. NEAR'da henüz bir PQ launchpad yok.

### Multichain sırası
1. **Solana:** piyasa ve kullanıcı.
2. **NEAR:** PQ-native amiral gemisi ve güvenilirlik.
3. **Stellar:** 5.00 puan. SCF ve Audit Bank, denetim maliyetini düşürüyor.
4. **Arc:** 4.97 puan. EVM, ileride Ethereum/Base'e açılmak için köprü görevi görüyor. Circle eş-pazarlaması mümkün.
5. **Starknet:** L1 geçişi netleşince.
6. **Algorand:** teknik olarak kolay, ama piyasa ve hibe desteği zayıf.

**Not.** Stellar ile Arc arasındaki fark yalnızca 0.03 puan, yani pratikte eşitler. Ekip EVM yeteneğini ileride Ethereum/Base için de kullanmak isterse Arc öne alınabilir.

### Duyarlılık (eşit ağırlık)
Eşit ağırlıkta da Solana birinci kalıyor (7.17) ve sıralama değişmiyor. NEAR ile Stellar 6.00'da eşitleniyor; Arc (5.50) ve Starknet (5.39) yakın takipte. Sonuç olarak **birincil ağ seçimi ağırlıklara duyarlı değil**. İkinci sıra ise ağırlıklara duyarlı: piyasa ağırlığı düştükçe Stellar NEAR'a yetişiyor. Ethereum yalnızca eşit ağırlıkta Solana'nın gerisine düşüyor (7.11 / 7.17).

### Senaryo B: PQ öncelikli ağırlıklar
Ağırlıklar: ağ gücü x0.2, zorluk+yenilikçilik (PQ adaptasyonu ve geliştirme uygunluğu) x0.6, geliştirici avantajları x0.2. Alt puanlar aynı, yalnızca ağırlıklar değişti.

| Sıra | Ağ | Ağ gücü (x0.2) | Zorluk+Yenilikçilik (x0.6) | Geliştirici avantajları (x0.2) | **Toplam** |
|---|---|---|---|---|---|
| 1 | NEAR | 4.17 | 8.50 | 5.33 | **7.00** |
| 2 | Stellar | 3.50 | 6.83 | 7.67 | **6.33** |
| 3 | Solana | 8.50 | 4.67 | 8.33 | **6.17** |
| 4 | Algorand | 3.00 | 8.00 | 3.67 | **6.13** |
| 5 | Ethereum *(referans)* | 9.00 | 4.17 | 8.17 | **5.94** |
| 6 | Starknet | 3.17 | 6.33 | 6.67 | **5.77** |
| 7 | Arc | 4.17 | 6.00 | 6.33 | **5.70** |

Not: "Zorluk+Yenilikçilik" puanı, gerçek PQ'yu kurmanın kolaylığının yanında o ağda ilk olmanın değerini de içeriyor. Yani saf bir "PQ adaptasyonu" puanı değil.

### Dürüst trade-off: en güçlü piyasa, en zayıf PQ hikâyesi
Solana piyasada en güçlü, ama gerçek PQ durumu odak listesindeki en zayıf durumlar arasında:
- Normal hesaplar için yerel PQ yok; hedef 31 Mart 2027 ve garanti değil.
- Falcon doğrulayıcıları denetlenmemiş.
- Ücret ödeyen anahtar Ed25519.
- Ana akım cüzdanlarda PQ imza yok.
- quantpad ve pqs.money gibi PQ launchpad rakipleri zaten bu zincirde.
- pump.fun lansmanların ~%80–90'ını elinde tutuyor.

**Telafi yolu:**
1. **Solana'da PQ vault / akıllı hesap katmanı.** Creator, hazine ve kullanıcı fonları bir PDA'da tutulur; PDA yalnızca zincir üstünde doğrulanan bir Falcon-512 veya ML-DSA imzasıyla açılır. Varlıklar normal SPL/Token-2022 olarak kalır ve Raydium/Meteora mezuniyeti bozulmaz. Bu hibrit modelin ta kendisi. **Mainnet'ten önce doğrulayıcı ve programın bağımsız denetimi şart**; kullanıcı fonu güvenliği bunu gerektiriyor. Farklılaşma pump.fun ile hacim yarışında değil, PQ ile kilitli LP/vesting, PQ multisig hazine ve PQ imzalı creator kontrollerinde aranmalı. 2027'de yerel recovery-key programı gelince ona entegre olunmalı.
2. **NEAR'da PQ-native özellikler.** Protokol seviyesinde ML-DSA hesabı zorunlu olan creator ve hazineler, `ml_dsa_verify` ile PQ imzalı allowlist ve mint voucher'ları, klasik anahtarı silinmiş hesapların indexer ile doğrulanması. NEAR, markanın "gerçek PQ" kanıtı olarak vitrinde durur; hacim ise Solana'dan gelir.
3. **Hibrit modele etkisi.** Hibrit model her iki ağda da çalışıyor: yetkilendirme PQ, varlık standart. Fark güvenlik seviyesinde. NEAR'da PQ protokolün kendisinde. Solana'da PQ uygulama katmanında, yani programın ve doğrulayıcının güvenliğine bağlı ve dış işlem Ed25519 kalıyor. Pazarlama dili buna göre kesin olmalı: "fully quantum-safe" değil, **"PQ ile yetkilendirilmiş hesaplar / vault'lar"**. Küresel "ilk PQ launchpad" iddiası yerine "NEAR'daki ilk PQ launchpad" veya "ilk PQ NFT launchpad'i" gibi savunulabilir bir iddia kullanılmalı.

---

## 6. Kaynaklar

**Genel / tier list**
- https://quantum.starkware.co/networks
- https://quantum.starkware.co/roadmap
- https://github.com/ZKNoxHQ/PQbeat
- https://www.cryptotimes.io/insights/how-the-top-blockchains-are-racing-to-survive-q-day/
- https://github.com/quantpadxyz/quantpad
- https://x.com/pqsmoney/status/2128557257298436367
- https://bunkerpad.fun/
- https://hashward.app/

**Piyasa verisi (6 Aralık 2026)**
- https://api.llama.fi/v2/chains
- https://stablecoins.llama.fi/stablecoinchains
- https://api.llama.fi/overview/dexs/solana
- https://api.llama.fi/overview/dexs/near
- https://api.llama.fi/overview/dexs/stellar
- https://api.llama.fi/overview/dexs/Arc
- https://api.llama.fi/overview/dexs/starknet
- https://api.llama.fi/overview/dexs/Algorand
- https://api.llama.fi/summary/dexs/near-intents
- https://api.coingecko.com/api/v3/coins/starknet

**Ethereum**
- https://pq.ethereum.org/
- https://eips.ethereum.org/EIPS/eip-8052
- https://eips.ethereum.org/EIPS/eip-8141
- https://eips.ethereum.org/EIPS/eip-8530
- https://raw.githubusercontent.com/ZKNoxHQ/ETHFALCON/main/README.md
- https://crypto.news/weekly-nft-sales-december-5-bitcoin-ethereum/
- https://www.theblock.co/news/ecosystems/2026-01-24-ethereum-foundation-forms-post-quantum-security-team-adds-1-million-research-prize-386938
- https://www.cryptotimes.io/2026/12/04/ethereums-post-quantum-devnet-targets-december-8-launch-with-65536-validators/

**Solana**
- https://solana.com/news/solana-is-going-post-quantum
- https://unchainedcrypto.com/solana-puts-a-date-on-quantum-defense-aiming-for-recovery-keys-on-mainnet-by-march-2027/
- https://github.com/blueshift-gg/solana-falcon512
- https://github.com/blueshift-gg/vector
- https://bitquery.io/investigations/solana-launchpad-year
- https://www.cryptoslam.io/blockchains/solana
- https://econotimes.com/Solana-Stablecoin-Supply-Falls-12-4-in-November-to-12-80-Billion-1781920
- https://decrypt.co/359422/magic-eden-pulls-plug-bitcoin-ethereum-doubles-down-solana
- https://tr.superteam.fun/
- https://superteam.fun/earn/grants/solana-foundation-turkey-grants/references

**NEAR**
- https://github.com/near/neps/pull/645
- https://github.com/near/near-sdk-rs/issues/1622
- https://github.com/near/intents/issues/398
- https://www.near.org/blog/near-quantum-safe-roadmap
- https://js.fastnear.com/post-quantum
- https://www.fireblocks.com/blog/post-quantum-key-rotation-ml-dsa-near
- https://thequantuminsider.com/2026/10/07/quantus-launches-post-quantum-asset-qtc-on-near-com
- https://cryptodaily.co.uk/2026/12/near-longs-buy-into-the-rally-above-3-as-etf-inflows-hit-24-5m-in-a-single-day
- https://www.rootdata.com/projects/detail/Paras?k=MjU1Nw%3D%3D
- https://pages.near.org/?p=19669

**Arc**
- https://docs.arc.io/arc/concepts/post-quantum-security.md
- https://levduc.github.io/circle-pqc/
- https://www.theblock.co/post/396378/circle-layer-1-arc-quantum-resistant
- https://bitquery.io/investigations/arc-blockchain-six-months
- https://thelearningpill.substack.com/p/what-is-left-after-arcs-casino-emptied
- https://www.cryptopolitan.com/arc-chain-memecoin-launchpad-volume/
- https://www.tokenpost.com/news/investing/55505
- https://www.circle.com/grants
- https://cryptobriefing.com/aptos-aip-137-post-quantum-signatures/

**Stellar**
- https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md
- https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan
- https://stellar.org/blog/developers/introducing-bell-protocol-30-on-stellar
- https://tech.yahoo.com/science/articles/stellar-activates-bell-protocol-30-114951105.html
- https://github.com/Starseal-soroban/Starseal
- https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account
- https://stellar.org/blog/ecosystem/introducing-scf-v7
- https://ambcrypto.com/why-arent-xlm-crypto-traders-betting-big-before-the-23-november-vote/
- https://communityfund.stellar.org/project/starloom-ox2

**Starknet**
- https://github.com/OpenZeppelin/cairo-pq-verifiers
- https://starkware.co/blog/starknets-quantum-edge-starks-and-native-account-abstraction/
- https://cryptobriefing.com/starknet-falcon-512-quantum-safe-cost/
- https://www.theblock.co/news/ecosystems/2026-12-03-starkware-pitches-quantum-resistant-vault-replace-ethereum-starknets-settlement-layer-449655
- https://www.bankless.com/read/news/starknet-unveils-post-quantum-l1-plan-taps-nikita-bier-as-advisor
- https://www.starknet.io/grants/

**Algorand**
- https://forum.algorand.co/t/mainnet-and-testnet-update-go-algorand-5-0-0/15409
- https://support.perawallet.app/en/article/create-or-upgrade-to-a-quantum-account-on-pera-wallet-19d53rn/
- https://www.tokenpost.com/news/technology/34563
- https://cryptobriefing.com/algorand-algo-rallies-quantum-cryptography/
- https://algorand.co/blog/algorand-community-update
- https://dev.algorand.co/reference/algorand-teal/opcodes
