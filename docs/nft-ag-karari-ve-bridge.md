# NFT Marketplace için Ağ Kararı ve Bridge

> Tarih: 6 Aralık 2026. Doğrulanamayan bilgiler **(DOĞRULANMADI)** olarak işaretlendi. Rakamlar kaynaklardan alındı, tahmin yok.

## Kısa cevap

- **Ana ağ (birincil zincir): Stellar.** NFT'leri Stellar'da basıyoruz (native mint). Ürün Stellar **mainnet**'inde çalışacak.
- **NEAR**: PQ teknik referansı ve yedek seçenek. Bu aşamada ikinci deployment yok.
- **Solana**: 3. aşamada **köprüyle değil, ayrı bir native deployment** olarak gelir. Amaç alıcı kitlesine ulaşmak.
- **Kendi köprümüzü yazmıyoruz.** NFT'leri köprülemiyoruz. Köprüleri sadece kullanıcıların para (USDC) getirmesi için kullanıyoruz; bunun için Circle CCTP V2 var.

Hiçbir aday hem gerçek PQ'yu hem de güçlü NFT hacmini birlikte sunmuyor. Bu yüzden hacmi hazır bulmayı değil, PQ'nun dürüstçe çalıştığı ve hibelerin finanse ettiği zincirde ürünü kanıtlamayı hedefliyoruz. Hacim için sonra Solana'ya gideriz.

---

## 1) NFT marketplace için hangisi en iyi?

### Önce iki varsayımı düzeltelim

1. **"Solana'nın hacmi çok büyük" kısmen yanlış.** 28 Kasım 2026'da biten haftada **tüm zincirlerdeki NFT satışlarının toplamı yaklaşık 30,4 milyon dolar.** Solana'nın payı **962.750 dolar** ve hacimde **7. sırada**. Önünde Ethereum (12,25 milyon), Polygon (6,57 milyon), Bitcoin (3,03 milyon), Immutable (2,30 milyon), BNB (2,10 milyon) ve Base (1,93 milyon) var. Solana'nın asıl gücü **alıcı sayısı**: **30.191 alıcıyla 2. sırada.** Yani çok sayıda küçük perakende alıcı var. NEAR ve Stellar bu listede hiç yer almıyor.
2. **"Solana'da geliştirici avantajı yok" yanlış.** Solana Foundation hibeleri var; ticari projeler için "convertible grant" yolu da mevcut. Ayrıca Colosseum hackathonları ve accelerator'ı var (girişim başına 250 bin dolar yatırım). Superteam Türkiye de var ve aktif. Doğru tespit şu: Solana'daki destek **daha rekabetçi ve daha az garantili**. Colosseum kabul oranı yaklaşık %0,7. Superteam Türkiye için şu an açık bir hibe turu bulunamadı. $10k'lık Superteam mikrohibesinin hedef ülkeleri arasında Türkiye adı geçmiyor **(DOĞRULANMADI)**. Stellar'ın hibe merdiveni ise küçük ekipler için daha erişilebilir ve daha net.

### Karşılaştırma tablosu

| Kriter | **Solana** | **NEAR** | **Stellar** |
|---|---|---|---|
| Haftalık NFT hacmi (28 Kas 2026'da biten hafta) | 962.750 $, 7. sıra; 30.191 alıcı (2. sıra) | Ölçülebilir veri yok; muhtemelen ihmal edilebilir düzeyde **(DOĞRULANMADI)** | Ölçülebilir veri yok; muhtemelen ihmal edilebilir düzeyde **(DOĞRULANMADI)** |
| Marketplace'ler | Magic Eden (Mart 2026'dan beri sadece Solana; Packs ve casino/bahis ürünlerine de yöneliyor), Tensor (Tensor Foundation), OpenSea (31 Ağustos 2026'da 4 koleksiyonla dar bir başlangıç yaptı) | Paras NFT işinden çekilmiş olabilir **(DOĞRULANMADI)**. Mintbase, Bitte Protocol'e dönüştü; Bitte'nin satıldığı iddia ediliyor **(DOĞRULANMADI)**. Aktif bir pazar bulunamadı. | Litemint (2026 aktivitesi **DOĞRULANMADI**). Diğerleri traction'ı olmayan GitHub projeleri. |
| Cüzdanlar | Phantom, Solflare, Backpack | Meteor, HOT, MyNearWallet (NFT desteği **DOĞRULANMADI**) | Freighter (SEP-50'yi tam destekleyen ilk cüzdan). LOBSTR NFT desteği **DOĞRULANMADI**. |
| NFT standardı | Metaplex Core (mint başına yaklaşık 0,003 SOL; royalty allowlist ve denylist) | NEP-171, NEP-178 (approval), NEP-199 (payout) | SEP-50 (OpenZeppelin; ilk büyük kullanım Meridian 2025) |
| PQ durumu | Normal hesaplarda native PQ yok. Uygulama seviyesindeki Falcon ve Winternitz çözümleri denetlenmemiş. | **En temiz yol.** ML-DSA-65 access key'leri 20 Temmuz 2026'dan beri mainnet'te (upgrade 2.13, NEP-645). PQ anahtarlı normal bir hesap `nft_approve` çağırabilir. | Protocol 30 "Bell" ile CAP-87 sayesinde Soroban'da ML-DSA doğrulaması geldi. İkincil kaynaklara göre 23–24 Kasım 2026'da mainnet'te aktifleşti; resmi SDF duyurusu henüz görülmedi **(kısmen DOĞRULANMADI)**. Sadece kontrat hesapları (C-adresi) için geçerli. |
| Hibeler | Solana Foundation (convertible grant), Colosseum (250 bin $, 8–12 hafta, çok seçici), Superteam Türkiye (açık tur bulunamadı) | En zayıfı. Açık bir builder grant turu doğrulanamadı. NEAR Protocol Rewards 2026'da devam ediyor mu, **DOĞRULANMADI**. | **En güçlüsü.** Instawards (toplamda 15 bin $'a kadar), SCF Build (150 bin $'a kadar), Soroban Audit Bank (şartlı) |
| USDC girişi | Circle CCTP V2 (hızlı transfer dahil) | CCTP yok. Circle native USDC ve NEAR Intents var. | CCTP V2 (mainnet'te 18 Mayıs 2026'dan beri) |

### Karar

- **Pazara hazır olmak** isteseydik tek cevap Solana olurdu. Ama Solana'da gerçek PQ yok ve PQ vault'taki bir NFT'nin Magic Eden veya Tensor'da işlem görebileceği kanıtlanmadı.
- **PQ teknolojisi** açısından en temiz zincir NEAR. Ama hibe yok, pazar da yok.
- **Stellar** üç şeyi bir arada sunuyor: gerçek PQ (ML-DSA kontrat hesapları), en güçlü hibe merdiveni ve CCTP ile diğer zincirlerden USDC girişi. Hacim zayıf. Ancak NEAR'da da hacim yok; yani bu iki zincir arasında hacim belirleyici değil, belirleyici olan hibe.

**Önerimiz: Stellar birincil zincir.** Pazarı kendimiz kuracağız; Stellar'da rakip neredeyse yok. Likidite için Solana deployment'ı 3. aşamada gelir.

---

## 2) Bridge nasıl olacak, ana ağda mı olacağız?

### Basit anlatım

- **Ana ağda mı olacağız? Evet.** Kontratlarımız Stellar'ın mainnet'inde (Pubnet) çalışacak. Testnet sadece prova ortamı: oradaki varlıklar değersizdir ve mainnet'e taşınmaz, testnet de periyodik olarak sıfırlanır. Denetlenmiş kontratı mainnet'e yeniden deploy edeceğiz.
- **Köprü ne işe yarar?** Başka zincirdeki parayı bizim zincirimize getirir. Biz bir köprünün üstünde yaşamıyoruz; köprü sadece kullanıcıların içeri giriş kapısı.
- **NFT'ler köprülenmez.** NFT'ler doğrudan Stellar'da basılır. Köprülenmiş bir NFT, hedef zincirde klasik (kuantuma dayanıksız) anahtarların kontrolüne geçer ve **PQ garantisi kaybolur.** Ayrıca bu üç zincirin hiçbiri için 2026'da çalışan, doğrulanmış bir production NFT köprüsü bulunamadı.

### Kullanıcı parayı nasıl getirir?

| Kaynak | Yol |
|---|---|
| Solana, Ethereum, Base, Arbitrum vb. | **Circle CCTP V2.** Stellar'ın CCTP domain numarası 27. |
| Borsalar (CEX) | XLM veya USDC'yi doğrudan Stellar'a çekme (borsa bazında **DOĞRULANMADI**) |
| Diğer | LI.FI (Stellar için 4 köprü: CCTP, NEAR Intents, Polymer Fast ve Standard), Axelar (16 Şubat 2026'dan beri canlı), NEAR Intents |

**Teknik uyarılar (fon güvenliği için kritik):**
- Stellar'a gelen CCTP transferlerinde **CctpForwarder** kullanılmalı. `mintRecipient` veya `destinationCaller` yanlış ayarlanırsa **fonlar kalıcı olarak kilitlenir.**
- USDC Stellar'da **7 ondalıklı**, CCTP mesajlarında **6 ondalıklı**. Dönüşüm hatası para kaybı demektir.
- CCTP V1 1 Aralık 2026'da tamamen kapandı. **Sadece V2 entegre edilmeli.**
- Stellar'da "fast transfer" yok, çünkü standart onay zaten hızlı.

### Kendi köprümüzü yazmalı mıyız? **Hayır, asla.**

Köprüler kripto tarihinin en büyük hack hedefleri: Ronin (Mart 2022, yaklaşık 624 milyon $), Wormhole (Şubat 2022, yaklaşık 326 milyon $), Nomad (Ağustos 2022, yaklaşık 190 milyon $), Harmony (Haziran 2022, yaklaşık 97 milyon $). Fon güvenliği önceliğimiz bunu kesin olarak dışarıda bırakıyor. Ayrıca mevcut köprülerin hepsi klasik kriptografiyle korunuyor (örneğin Wormhole'da 19 Guardian'dan 13'ünün imzası gerekiyor). Bu yüzden arayüzde kullanıcıya şu uyarıyı göstereceğiz: **"Bu adım klasik kriptografi kullanır; PQ koruması varlık Stellar'daki vault'a girdikten sonra başlar."**

### "Sonra multichain" ne demek?

Her zincirde **ayrı, bağımsız, native deployment.** Hepsinde aynı vault ve marketplace mantığı çalışır; indexer, API ve frontend ortak olur. Kullanıcının tek ML-DSA public key'i her zincirdeki vault'unu yetkilendirir. Koleksiyonlar zincire özel olur. Zincirler arası NFT taşıma ancak ileride, denetlenmiş üçüncü taraf mesajlaşma ile ve opsiyonel olarak eklenir. Kontratlara bugünden replay koruması (chainId, nonce) eklenmeli.

---

## 3) Önerilen strateji

### Zincirlerin rolleri

| Zincir | Rol |
|---|---|
| **Stellar** | Birincil: PQ vault, launchpad, marketplace, hibe finansmanı |
| **NEAR** | Yedek ve referans. Stellar'da CAP-87 resmi olarak doğrulanamazsa veya pratikte sorun çıkarsa geçilecek zincir (ML-DSA-65 mainnet'te doğrulanmış durumda). |
| **Solana** | 3. aşamada likidite için ayrı deployment |

### Aşamalı plan

**Aşama 0 – Doğrulama (1–2 hafta)**
- Stellar Protocol 30 ve CAP-87'nin mainnet'te aktif olduğunu **resmi kanaldan** doğrula (stellar.org, stellar-dev mailing list). Şu an sadece ikincil kaynaklar var.
- ML-DSA `__check_auth` ile SEP-50 approve ve transfer akışının maliyetini (CPU ve bütçe) testnet'te ölç.

**Aşama 1 – Testnet MVP (yaklaşık 1–3 ay)**
- ML-DSA kontrat hesabı (PQ vault) ve SEP-50 koleksiyonu (OpenZeppelin wizard).
- Launchpad mint sayfası, basit listeleme ve satın alma, Freighter entegrasyonu.
- CCTP V2 ile USDC girişini testnet'te uçtan uca dene (forwarder ve ondalık testleri dahil).
- PQ vault'u **yeniden kullanılabilir, açık kaynak bir primitive** olarak tasarla; Audit Bank'a erişim için bu önemli.

**Aşama 2 – Mainnet (denetimden sonra)**
- Harici denetim ve bug bounty. Upgrade yetkisi multisig ve timelock arkasında olsun.
- Mint ve yatırma limitleriyle başla, limitleri kademeli artır.
- İlk koleksiyonları kendimiz getiriyoruz; pazar hazır değil, kuracağız.

**Aşama 3 – Genişleme (mainnet'te traction sonrası)**
- Solana devnet'te prototip: "PQ ile yetkilendirilmiş listeleme anında delegate veya serbest bırakma" tasarımı. Tensor programına CPI ve Metaplex Core allowlist uyumunu test et.
- Başarılı olursa Solana mainnet'e ayrı deployment. Bu aşamada Colosseum'a ve Solana Foundation convertible grant'ine başvur.

### Hangi hibelere önce başvurmalı?

1. **Stellar Instawards (hemen).** İlk ödül genelde 1–5 bin $ (XLM olarak), takip ödülleriyle toplamda 15 bin $'a kadar. Kapsam 30 günlük bir sprint olmalı. İnceleme sürekli açık ve 3–5 iş günü sürüyor. KYC zorunlu. **Şart:** yerel bir Stellar Ambassador Chapter'da aktif katılım. Türkiye chapter'ının durumu **DOĞRULANMADI**; ilk iş bunu bulmak. Ödeme XLM ile yapılıyor, kur riski bizde.
   Kurallar: https://stellar.gitbook.io/scf-handbook/scf-awards/instawards/official-rules
2. **SCF Build Award (testnet MVP hazır olunca).** 150 bin $'a kadar (XLM olarak). Ödemeler MVP, Testnet ve Mainnet aşamalarına bağlı tranşlarla yapılıyor. Her 6 haftada bir yeni tur açılıyor. SCF #46'nın son başvuru tarihi 9 Kasım 2026'ydı ve kapandı; **sıradaki turun tarihi DOĞRULANMADI.** Takip: https://communityfund.stellar.org/awards
   Emsal: Nebula'nın "Quantum-Proof Stellar Wallet" projesi SCF #41 ve #42'de ödül alamadı. PQ tek başına yetmiyor; ürün ve traction da gösterilmeli.
3. **Soroban Audit Bank (mainnet öncesi, şartlı).** İlk denetimde %5 katkı payı ödeniyor; bulgular süresinde düzeltilirse iade ediliyor. **Ancak** öncelikli altyapı kategorisi "birden fazla servise yaygın entegre edilmiş" bileşenler istiyor. Sadece kendi launchpad'imizin kullandığı bir vault muhtemelen bu kategoriye girmez. Ayrıca başka bir ticari SDF hibesi almak Audit Bank'tan diskalifiye ediyor. **İlk denetim için kendi bütçemizi ayırmalıyız.**
   Kurallar: https://stellar.gitbook.io/scf-handbook/supporting-programs/audit-bank/official-rules
4. **Paralel olarak:** Superteam Türkiye ile doğrudan iletişime geçip açık programları sor (resmi hibe sayfası 404 veriyor). NEAR Protocol Rewards'ın 2026 turunu kontrol et.
5. **3. aşamada:** Colosseum (https://colosseum.com/accelerator) ve Solana Foundation hibeleri (https://solana.org/grants).

---

## 4) Dürüst riskler

- **Hacim riski en büyük risk.** Stellar'da ölçülebilir NFT pazarı yok; alıcıları kendimiz getirmek zorundayız. Hibe almak, ürün-pazar uyumu olduğu anlamına gelmiyor.
- **Bütün NFT pazarı küçülüyor.** Haftalık toplam yaklaşık 30 milyon $. Nifty Gateway (son kapanış 23 Nisan 2026) ve Binance NFT (3 Temmuz 2026) kapandı. Magic Eden NFT'den çeşitlenmeye gidiyor.
- **CAP-87'nin mainnet durumu resmi olarak doğrulanmadı.** Kaynaklar ikincil. Ayrıca ML-DSA doğrulaması Ed25519'dan çok daha ağır; işlem maliyeti ölçülmeli.
- **PQ kapsamı sınırlı.** Stellar'da PQ sadece kontrat hesaplarında var; klasik hesaplar için PQ imza 2027'de planlanıyor. Kullanıcının fee ödeyen hesabı ve köprüden gelen fonlar klasik kriptografiyle korunuyor. Pazarlamada "tamamen kuantum güvenli" dememeliyiz; "varlık vault'ta PQ ile yetkilendirilir" demeliyiz.
- **Köprü ve CCTP riski.** Yanlış `mintRecipient` kalıcı fon kaybına yol açar, ondalık farkı da hataya. Köprüler klasik kriptografi kullanıyor.
- **Hibe riski.** Ödemeler XLM ile yapılıyor (kur riski). Instawards Ambassador Chapter şartı Türkiye'den karşılanamayabilir. SCF rekabetçi; PQ cüzdan emsali reddedildi.
- **Solana genişlemesi kanıtlanmadı.** PDA vault'taki NFT'lerin Magic Eden veya Tensor'da listelenip listelenemeyeceği belli değil. Royalty allowlist'i vault programını engelleyebilir.
- **Tek zincir bağımlılığı.** Stellar'ın NFT ekosistemi canlanmazsa Solana aşamasını öne çekmek gerekebilir. Kontratları zincirden bağımsız tasarlamak bu riski azaltır.

---

## 5) Kaynaklar

**NFT pazarı**
- https://crypto.news/weekly-nft-sales-fall-nov-28/
- https://invezz.com/news/2026/02/27/magic-eden-shuts-bitcoin-and-evm-nft-markets-to-refocus-on-solana/
- https://crypto.news/nft-marketplace-magic-eden-exits-bitcoin-evm-trading/
- https://www.theblock.co/news/markets/2026-08-31-opensea-solana-nft-trading-413128
- https://www.theblock.co/post/379964/coinbase-vector-fun-tensor-solana-everything-exchange-vision
- https://www.metaplex.com/docs/core
- https://www.metaplex.com/docs/smart-contracts/core/plugins/royalties
- https://www.rootdata.com/projects/detail/Paras?k=MjU1Nw%3D%3D
- https://bitteprotocol.substack.com/p/mintbase-is-now-bitte-protocol
- https://stellar.org/blog/ecosystem/art-smart-contracts-nfts-at-meridian-2025
- https://docs.allium.so/historical-data/supported-blockchains/other-ecosystems/stellar/nfts.md
- https://gemini.com/blog/announcing-nifty-gateways-closure
- https://www.theblock.co/post/403483/binance-winds-down-centralized-nft-service-gives-users-one-month-to-withdraw-assets

**PQ**
- https://github.com/near/neps/pull/645
- https://www.fireblocks.com/blog/post-quantum-key-rotation-ml-dsa-near
- https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan
- https://coingape.com/block-of-fame/pulse/stellar-activates-bell-protocol-30-upgrade-begins-work-on-quantum-resistant-signatures/
- https://www.digitaltoday.co.kr/en/view/134098/stellar-applies-protocol-30-upgrade-to-mainnet-adds-quantum-resistant-signature-verification
- https://www.techflowpost.com/en-US/newsletter/146462

**Bridge ve USDC**
- https://developers.circle.com/cctp/cctp-supported-blockchains
- https://developers.circle.com/release-notes/cctp-2026
- https://developers.circle.com/cctp/references/stellar.md
- https://stellar.org/blog/foundation-news/circle-cctp-is-live-on-stellar
- https://developers.stellar.org/meetings/2026/07/30
- https://www.circle.com/blog/migrate-to-cctp-v2-ahead-of-cctp-v1-legacy-deprecation
- https://www.circle.com/blog/usdc-is-now-available-on-near
- https://docs.near-intents.org/resources/chain-support
- https://docs.near.org/chain-abstraction/omnibridge/overview
- https://axelar.network/blog/axelar-stellar-integration
- https://docs.li.fi/introduction/stellar-ecosystem
- https://wormhole.com/docs/protocol/infrastructure/guardians/
- https://wormhole.com/blog/sunsetting-portal-legacy-what-you-need-to-know
- https://www.certik.com/blog/cross-chain-vulnerabilities-and-bridge-exploits-in-2022

**Hibeler**
- https://stellar.gitbook.io/scf-handbook/scf-awards/instawards/official-rules
- https://communityfund.stellar.org/awards
- https://stellar.gitbook.io/scf-handbook/supporting-programs/audit-bank/official-rules
- https://communityfund.stellar.org/submissions/recuRA0YWV9ZKYey7
- https://solana.org/grants
- https://colosseum.com/accelerator
- https://blog.colosseum.com/announcing-colosseums-accelerator-cohort-5/
- https://earn.superteam.fun/grants/superteam-turkey-irl-workshop-microgrant
- https://www.near.org/blog/near-protocol-rewards-what-it-means-to-graduate-from-a-hackathon
