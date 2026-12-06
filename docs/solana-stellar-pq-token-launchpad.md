# Stellar mi Solana mı, Solana'da Gerçek PQ ve PQ Token Launchpad Tasarımı

*Tarih: 2026-12-06. "DOĞRULANMADI" ile işaretli bilgiler tek bir ikincil kaynağa dayanıyor ya da birincil kaynaktan teyit edilemedi. Bu bilgiler pitch, pazarlama veya parametre seçiminde kullanılmadan önce yeniden kontrol edilmeli.*

---

## 1. Kısa cevaplar

**Stellar mi Solana mı?** Ürün, kullanıcıya ulaşan bir NFT/token launchpad'i olacaksa **Solana**. Kullanıcı, cüzdan, likidite ve pump.fun tarzı davranış alışkanlığı orada. Stellar teknik olarak PQ için daha temiz bir zemin sunuyor: CAP-87 ile ML-DSA doğrulaması protokolün içinde. Ancak Stellar'da pump.fun ölçeğinde bir pazar ve hazır launchpad altyapısı yok. Stellar, hibe destekli ikinci bir hat olarak düşünülebilir. Ana ürünün yeri ise Solana.

**"Stellar EVM olmadığı için cüzdanlar desteklemiyor" düşüncesine küçük bir düzeltme:** Solana da EVM değil. Kendi çalışma ortamı (SVM), Ed25519 anahtarları ve base58 adresleri var. Phantom, Solflare ve Backpack gibi kendi cüzdanları var. Cüzdan desteğini EVM uyumluluğu değil, **ekosistemin büyüklüğü** belirliyor. Stellar'ın da kendi cüzdanları var (Varial, eski adı Freighter; LOBSTR; xBull; Hana; Ledger ve diğerleri), ama kullanıcı tabanları çok küçük. Sonuçta "Solana'nın EVM olmasına gerek yok, kullanıcı tabanı var" tespiti doğru.

**Solana'da yaptığımız gerçekten PQ olur mu?** **Kısmen ve sınırları net çizilirse evet.** Gerçek PQ olan tek kısım, bizim PQ vault'umuzun tuttuğu varlıklardır. Bunun için harcamanın zincir üzerinde doğrulanan bir PQ imza gerektirmesi, vault programının değiştirilemez olması ya da yalnızca PQ yönetişimle güncellenebilmesi gerekir. Kullanıcı cüzdanları, bonding curve havuzları, Token-2022, Metaplex Core ve zincirin kendisi PQ değildir. "PQ token" veya "PQ launchpad" demek yanlış olur. "PQ korumalı kasa / treasury" demek doğrudur.

**Pump.fun tarzı launchpad nasıl olur?** Kendi bonding curve kodumuzu yazmak yerine **Meteora Dynamic Bonding Curve (DBC)** üzerinde partner config'i kurmayı öneriyoruz. Alternatifi Raydium LaunchLab. Treasury, creator tahsisleri ve kilitli LP pozisyonları PQ vault'ta tutulur. Denetim ertelendiği sürece "kullanıcı fonu asla kaybolmamalı" kısıtı, kendi curve kodumuzu yazmamamız için en güçlü gerekçe.

---

## 2. Cüzdan ve kullanıcı karşılaştırması

| Konu | Solana | Stellar |
|---|---|---|
| EVM mi? | Hayır (SVM, Ed25519) | Hayır (Stellar Core + Soroban, Ed25519) |
| Ana cüzdanlar | Phantom, Solflare, Backpack; MetaMask'ta da Solana ağı var | Varial (eski Freighter, 2026-10-29'da yeniden adlandırıldı), LOBSTR, xBull, Hana, Albedo, Rabet, HOT, Klever, OneKey, Bitget, Ledger, Trezor |
| dApp bağlantı katmanı | Wallet Adapter (yaygın) | Stellar Wallets Kit: 14 modül; MetaMask modülü yok |
| Chrome eklenti kullanıcı sayısı (2026-12-06) | Phantom: yaklaşık 5M | Varial: yaklaşık 20.000; LOBSTR: yaklaşık 6.000 (yeniden kontrol edilmedi) |
| Cüzdan MAU | Phantom: 15M MAU (Ocak 2025, şirketin kendi rakamı); yaklaşık 17M zirve (CEO beyanı, ikincil). 22M ve 30M rakamları DOĞRULANMADI | Güvenilir bir rakam bulunamadı |
| Ağ aktivitesi | Yaklaşık 1,97M günlük aktif adres (2026-11-09, DeFiLlama, Crypto Briefing üzerinden). 3Ç 2026 için 4,1M ortalaması DOĞRULANMADI | 3Ç 2026 ortalaması 70.304 günlük aktif adres (Blockworks raporu) |
| Kaba oran | Yaklaşık 28 kat, Solana lehine. Metrik tanımları tam örtüşmüyor; pitch için aynı sağlayıcıdan veri alınmalı | |
| MetaMask | Solana desteği var (Temmuz 2025, ikincil kaynak) | Stellar varsayılan ağlar arasında (destek sayfası). Soroban dApp ve kontrat erişimi DOĞRULANMADI |
| Phantom | Ana cüzdan | Stellar desteği yok |
| PQ imza (ML-DSA / Falcon) atabilen yaygın cüzdan | **Yok** | **Yok** |
| Türk kullanıcı için giriş | SOL/TRY BtcTurk ve Binance TR'de var. Phantom'a gönderim basit | XLM/TRY var. 1 XLM hesap rezervi, trustline başına 0,5 XLM ve borsadan çekimde memo zorunluluğu sürtünme yaratıyor. Çekim ağları DOĞRULANMADI |
| Pump.fun tarzı altyapı | Olgun: pump.fun, Meteora DBC, Raydium LaunchLab | Soroban'da eşdeğer bir partner altyapısı bulunamadı (DOĞRULANMADI) |

**Kritik ortak nokta:** Hangi zincir seçilirse seçilsin, hiçbir yaygın cüzdan PQ imza atmıyor. PQ anahtarının üretilmesi, saklanması ve imza atılması **bizim uygulamamızın** sorumluluğunda. Ürünün en büyük UX işi bu. Normal cüzdanlar yalnızca ücret ödemek ve vault'a para yatırmak için kullanılır.

---

## 3. Solana'da gerçek PQ

### 3.1 Neyi korur, neyi korumaz

| Bileşen | PQ mi? | Açıklama |
|---|---|---|
| PQ vault'taki varlıklar (SPL token, SOL) | **Evet**, aşağıdaki kurallar uygulanırsa | Varlıklar vault programının PDA'sında durur. Harcama, zincir üstünde doğrulanan PQ imza ister. |
| Launchpad treasury'si ve partner ücretleri | **Evet**, ücretler vault'a akıyorsa | DBC'de `feeClaimer` ve `receiver` vault'a yönlendirilir (bkz. §4) |
| Creator ve takım tahsisleri, kilitli LP pozisyonları | **Evet**, vault tutuyorsa | Rug pull ve satış PQ imza gerektirir |
| Kendi programımızın upgrade ve admin hakları | **Evet**, upgrade authority yoksa ya da PQ yönetişime bağlıysa | Klasik bir upgrade anahtarı kalırsa bütün PQ iddiası çöker |
| Kullanıcının Phantom cüzdanı (Ed25519) | Hayır | Anza'ya göre önlem alınmazsa her fee payer hesabı boşaltılabilir |
| Bonding curve aşamasındaki fonlar | Hayır | Bu fonlar Meteora, Raydium veya pump.fun programlarında durur |
| SPL Token programı | Anahtarla değiştirilemez, ama PQ değil | Upgrade authority yok. p-token (SIMD-0266) ile validator oylu bir feature gate üzerinden yerinde değiştirildi, yani ağ yönetişimi programı değiştirebilir. |
| Token-2022 | Hayır | Upgradeable; authority `AeLmXCbPaQHGWRLr2saFsEVfmMNuKnxRAbWCT9P5twgz` (klasik) |
| Metaplex Core (NFT) | Hayır | Upgradeable; authority `bfQVv6niKVgEURYqQ1beJmiEQQN7MrvLRvk3mZGFubb`. Asset tek tek immutable yapılabilir ama program yine de değiştirilebilir. |
| pump.fun, Meteora DBC, Raydium LaunchLab | Hayır | Üçü de upgradeable. Authority'leri PDA, büyük ihtimalle klasik multisig (bu kısım çıkarım) |
| Validator konsensüsü | Hayır | Solana'nın PQ yol haritası: kurtarma anahtarları için Q1 2027 hedefi (31 Mart 2027 tarihi yalnızca ikincil kaynaklarda geçiyor), konsensüs için 2027 sonu hedefi ("Quantumglow"). DOĞRULANMADI. |

Upgrade authority verileri 2026-12-06'da Solana mainnet RPC'den (`getAccountInfo`, slot yaklaşık 478,17M) okundu.

### 3.2 Upgrade authority sorunu

Vault'un tuttuğu varlığın **token programı** klasik bir anahtarla değiştirilebiliyorsa, o varlık kuantum saldırganına karşı dolaylı olarak açıktır. Token-2022 ve Metaplex Core bu durumda. SPL Token için anahtarla upgrade yolu yok. Risk, Solana'nın feature-gate yönetişimine kayıyor ve bu da protokol düzeyinde kabul edilmesi gereken bir güven varsayımı.

### 3.3 Zorunlu tasarım kuralları

1. **Vault yalnızca "temiz" varlık kabul eder:** SOL ve SPL Token (Tokenkeg). Token-2022 varlıkları ve Core NFT'ler kabul edilmez. Ürün bunları kabul edecekse UI'da "PQ dışı varlık" olarak ayrıca etiketlenir.
2. **Mint koşulları:** mint authority ve freeze authority boş olmalı, permanent delegate olmamalı. Launchpad token'ları DBC'de `tokenAuthorityOption = 1 (Immutable)` ve `tokenType = SPL` ile çıkarılır.
3. **Kendi programımızın upgrade authority'si** ya kaldırılır (immutable) ya da harcama gibi PQ imzayla, zaman kilidi ve eşik imza kurallarıyla yönetilir. Klasik bir Squads multisig'e bağlamak PQ iddiasıyla çelişir.
4. **İmza şeması sırası** (Solana'ya özel):
   - **Winternitz OTS (hash tabanlı).** Ucuz, hash syscall'larıyla tek işleme sığar, açık kaynak bir örneği var. Tek kullanımlık anahtar olduğu için anahtarın tekrar kullanılmaması zincir üstünde zorlanmalı (nonce ve bir sonraki anahtara commitment). **İlk tercih.**
   - **Falcon-512.** İmza 666 B, açık anahtar 897 B. Açık anahtar vault hesabında saklanırsa imza tek işleme sığar. Blueshift Vector ile doğrulama yaklaşık 184k CU tutuyor; denetimi yok (ikincil kaynak). **İkinci tercih.**
   - **ML-DSA-44.** İmza 2.420 B ve klasik 1.232 B işlem limitine sığmıyor. Çok işlemli bir imza buffer'ı gerekir. Daha büyük (4.096 B) bir v1 işlem formatının 2026-09-15'te yayına girdiği bilgisi DOĞRULANMADI; devnet'te test edilmeden ona güvenilmemeli. **MVP'de önerilmiyor.**
5. **"Fonlar asla kaybolmamalı" için:**
   - 2-of-3 PQ imza seti (örneğin Winternitz ve Falcon anahtarları, ayrı cihazlarda).
   - Zaman kilitli bir kurtarma yolu.
   - Kullanıcı anahtarını kaybederse ne olacağı, tasarımın ilk gününde yazılı olmalı.
6. **İmza kütüphanesi:** `@noble/post-quantum` v0.7.1 (2026-08-27) ML-DSA, SLH-DSA ve Falcon (Round 3) içeriyor. Bağımsız denetimi yok; v0.6.1 yalnızca ekibin kendi denetiminden geçti. Sabit zamanlı çalıştığını iddia etmiyor. Falcon'u FN-DSA (FIPS 206) değil, kesinleştiğinde API'si değişecek. Anahtar üretimi ve imza mümkünse çevrimdışı bir cihazda yapılmalı.
7. **Denetim ertelendiği sürece:** mainnet'te mevduat tavanı, beta etiketi ve "kodu denetlenmedi" uyarısı. Gerçek kullanıcı fonu ancak bu üç koşulla alınmalı.

### 3.4 Dürüst pazarlama ifadesi

> "PQ-secured vault: Kasadaki varlıkları yalnızca sizin post-quantum imzanız hareket ettirebilir. Solana zincirinin kendisi, cüzdanınız ve alım-satım havuzları henüz post-quantum değildir. Kod bağımsız bir denetimden geçmemiştir."

Kullanılmaması gerekenler: "Kuantuma dayanıklı token", "PQ launchpad", "Solana üzerinde tamamen kuantum güvenli". Bu ifadelerin hepsi yanlış ya da yanıltıcı.

---

## 4. PQ token launchpad tasarımı

### 4.1 Mimari

```
Kullanıcı (Phantom, Ed25519)
   │  al / sat
   ▼
Meteora DBC havuzu (bizim partner config'imiz)       ← PQ değil
   │  mezuniyet (migrationQuoteThreshold)
   ▼
Meteora DAMM v2 havuzu                               ← PQ değil
   │
   ├── Partner trading fee ──► feeClaimer / receiver ──► PQ Vault (treasury)
   ├── Partner/creator LP payı (kilitli) ─────────────► PQ Vault
   └── Creator tahsisi (lockedVesting) ───────────────► Creator'ın PQ Vault'u

PQ Vault programı (bizim): Winternitz → Falcon-512 doğrulama,
  sig_buffer hesabı (büyük imzalar için), zaman kilitli kurtarma,
  upgrade authority = yok ya da PQ yönetişim
```

**DBC config'inde sabitlenecekler** (Meteora SDK dokümanı):
- `tokenType = SPL`
- `tokenAuthorityOption = 1` (Immutable)
- `migrationOption = DAMM v2` (DAMM v1 kullanımdan kalktı)
- `feeClaimer` ve `leftoverReceiver` vault'a bağlı
- LP payları için kalıcı kilit yüzdeleri: `partnerPermanentLockedLiquidityPercentage`, `creatorPermanentLockedLiquidityPercentage`
- `lockedVesting` ile creator tahsisi

**Açık teknik risk:** `claimPartnerTradingFee` çağrısı, `feeClaimer`'ın config'teki ile eşleşmesini ve imza atmasını istiyor gibi görünüyor. Bir PDA'nın `invoke_signed` ile `feeClaimer` olup olamayacağı DOĞRULANMADI ve ilk hafta devnet'te test edilmeli. Yedek plan: `receiver` alanı sayesinde klasik bir claimer bile ücreti aynı işlem içinde doğrudan vault'un token hesabına aktarabiliyor. Bu durumda klasik anahtar yalnızca "tetikleyici" olur, fonları elinde tutmaz.

### 4.2 Kullanıcı akışı

1. **Creator:**
   - Phantom ile bağlanır.
   - Uygulama tarayıcıda ya da tercihen ayrı bir cihazda creator'ın PQ anahtarını üretir ve yedeklemesini zorunlu tutar.
   - Creator'ın PQ vault'u açılır.
   - Token, DBC config'imizle oluşturulur. Mint immutable olur, creator tahsisi vesting ile vault'a gider.
2. **Alıcı:** Phantom ile curve üzerinden alır ve satar. Bu aşama pump.fun ile aynıdır ve PQ değildir. UI bunu açıkça gösterir.
3. **Mezuniyet:** Eşik dolunca havuz DAMM v2'ye taşınır. LP payları kilitli olarak vault'lara gider.
4. **İsteğe bağlı kullanıcı kasası:** Alıcı token'ını "PQ kasaya taşı" ile kendi vault'una koyabilir. Çekim PQ imza ister.
5. **Treasury:** Platform ücretleri sürekli olarak PQ vault'ta birikir. Harcama için 2-of-3 PQ imza ve zaman kilidi gerekir.

### 4.3 Ücret modeli

Referans olarak mevcut rakamlar:

| Platform | Curve aşaması | Mezuniyet sonrası | Diğer |
|---|---|---|---|
| pump.fun (resmi `/docs/fees`, 2026-12-04 güncellemesi) | %1,25 (creator %0,30, protokol %0,95) | PumpSwap 0–420 SOL piyasa değeri kademesinde %1,25 (creator %0,30, protokol %0,93, LP %0,02); yüksek piyasa değerinde %0,30'a iniyor | Mezuniyet ücreti 0,015 SOL. Web ve uygulamada %0,45 platform ücreti (referans koduyla %0,40); 16 Kasım 2026'dan beri Pack ve Collectible satışlarında da geçerli |
| Meteora DBC | Ücretin %20'si protokolün, %80'i partner ve creator arasında bölünüyor (`creator_trading_fee_percentage`). Taban ücret en az %0,25 | Sabit %0,2 protokol likidite ücreti. Migration fee seçenekleri %0,25, %0,3, %1, %2, %4, %6 veya özel (DAMM v2) | Pool creation fee'nin %10'unun Meteora'ya gittiği bilgisi güncel olarak DOĞRULANMADI |
| Raydium LaunchLab | Raydium protokol ücreti %0,25. Platform kendi ücretini belirliyor: Raydium arayüzünde %0,75 ya da %1 (kaynaklar çelişiyor), letsbonk'ta %1,00 | Varsayılan olarak LP'nin %90'ı yakılıyor, %10'u creator'a gidiyor (DOĞRULANMADI) | Platform ücret tavanı 500 bps (changelog 2026-08-26; bir kaynakta hâlâ "upcoming" olarak geçiyor) |

**Önerimiz:** DBC üzerinde, toplam işlem ücretini pump.fun'ın %1,25 ve %0,45 toplamının altında tutan bir config. Partner payının bir bölümü creator'a verilmeli, çünkü creator'ları çekecek olan bu. Gelirin tamamı PQ treasury'ye akar. Kesin oranlar rakip analizi ve devnet simülasyonundan sonra belirlenmeli; bu belgede bir oran önerilmiyor.

### 4.4 Build mi, reuse mu?

| Seçenek | Artı | Eksi | Karar |
|---|---|---|---|
| Kendi bonding curve programımız | Tam kontrol, curve aşamasını da PQ'ya taşıma imkânı | Denetim yok, kullanıcı fonu doğrudan bizim kodumuzda; "fonlar asla kaybolmamalı" kısıtıyla çelişir | **Şimdilik hayır** |
| **Meteora DBC partner config** | 1–16 segmentli curve, ücret zamanlayıcı ve dinamik ücret, immutable mint seçeneği, TS SDK, Offside Labs denetimi ve Code4rena yarışması (yeniden kontrol edilmedi) | Program upgradeable (Meteora'nın anahtarı); `feeClaimer` PDA testi gerekli | **Önerilen** |
| Raydium LaunchLab platform PDA | Raydium likiditesi, platform ücreti 500 bps'e kadar, kilitli LP Fee Key modeli | Mezuniyet eşiği yayımlanmamış, claim talimatı dokümanda adıyla geçmiyor | Alternatif |
| pump.fun | En büyük kitle | Partner modeli yok, bizim ürünümüz olmaz | Uygun değil |

### 4.5 Güvenlik

- **Sniper ve bundler'lar:**
  - DBC'nin ücret zamanlayıcısı (`baseFeeMode` 0 doğrusal ya da 1 üstel azalan) ile açılışta yüksek ücret uygulanıp zamanla düşürülebilir. Rate limiter modu yeni config'lerde kullanımdan kalktı.
  - Dinamik ücret açık tutulmalı.
  - Creator'ın kendi token'ını aynı blokta toplaması (bundle) için UI'da şeffaflık sağlanmalı: ilk alıcıları ve creator cüzdanını göstermek gibi.
- **MEV:** Kullanıcıya varsayılan bir slippage limiti verilmeli. Sandwich riskine karşı işlemler korumalı yollarla gönderilebilir; hangi sağlayıcının kullanılacağı ayrıca değerlendirilmeli.
- **Curve ve yuvarlama hataları:** Denetlenmiş DBC kullanmanın ana nedeni bu. Kendi curve matematiğimizi yazmıyoruz.
- **Ayrıcalıklı anahtar riski:** pump.fun, 16 Mayıs 2024'te ayrıcalıklı bir "withdraw authority"ye sahip eski bir çalışanın flash loan kullanmasıyla yaklaşık 12,3K SOL (yaklaşık 1,9M dolar) kaybetti (The Block post-mortem). Bizim sistemimizde **klasik bir anahtarın fon çekebildiği hiçbir yol** olmamalı.
- **Treasury ve vault:**
  - Winternitz anahtarının tekrar kullanılması zincir üstünde engellenmeli.
  - Yalnızca temiz varlık kabul edilmeli (§3.3).
  - Mevduat tavanı ve bir acil durum yolu olmalı. Bu yol fon çekememeli, yalnızca yeni mevduatı durdurabilmeli.
- **Bağımlılık riski:** DBC, DAMM v2 ve Token programları üçüncü tarafların anahtarlarıyla değiştirilebilir. Bu kabul edilen bir risk olarak dokümante edilmeli.

### 4.6 MVP kapsamı

1. **Devnet, hafta 1–2:**
   - PQ vault programı (yalnızca Winternitz), SOL ve SPL yatırma/çekme.
   - DBC `feeClaimer` olarak PDA testi.
   - v1 işlem boyutu testi.
2. **Devnet, hafta 3–6:**
   - DBC partner config (immutable SPL mint, DAMM v2 migration, kilitli LP).
   - Treasury'nin vault'a akışı.
   - Creator vault'u ve vesting.
   - Basit bir web UI ve PQ anahtar yedekleme akışı.
3. **Sonraki adım:** Falcon-512 doğrulaması (Vector'un CU maliyeti ve denetim durumu kontrol edildikten sonra) ve 2-of-3 PQ imza.
4. **Mainnet beta:** Mevduat tavanı, "denetlenmedi" uyarısı ve programların herkese açık doğrulanabilir build'i.
5. **Kapsam dışı:** ML-DSA (Solana'da), Token-2022 varlıkları, kendi curve programımız, NFT pazaryeri.

### 4.7 Hukuki not

- Türkiye'de 7518 sayılı Kanun'la kripto varlık hizmet sağlayıcıları SPK lisansı ve MASAK yükümlülüklerine bağlandı. Token çıkarmaya aracılık eden bir launchpad'in bu kapsama girip girmediği **DOĞRULANMADI**.
- Ücret alan, token listeleyen ve Türk kullanıcıya hizmet veren bir platformun kuruluşundan önce kripto ve sermaye piyasası alanında uzman bir avukat görüşü alınmalı.
- Meme token'ların büyük kısmı değer kaybediyor (bkz. §5). Kullanım koşulları ve risk bildirimi zorunlu.

---

## 5. Önerilen yol

**Pazar notu:** pump.fun aktivitesi üç ayda yaklaşık %80 düştü (The Block, 2026-06-16). Mezuniyet oranı bir ara %0,26'ya geriledi, BOOST değişikliğinden sonra yaklaşık %6,7'ye çıktı (The Block, 2026-07-29). Launchpad pazarı büyük ama doymuş ve dalgalı. Farklılaşma "PQ korumalı treasury, creator kilidi ve rug yapılamayan LP" vaadinden gelmeli.

**NFT ve token birlikte mi?** Birlikte değil, sırayla.

1. **Aşama 1: PQ vault çekirdeği** (Solana, Winternitz). İki ürünün de güven temeli bu ve en riskli kod da bu. Önce bunun doğru olması gerekiyor.
2. **Aşama 2: Token launchpad** (Meteora DBC partner config ve PQ treasury/creator vault). Gelir modeli net, altyapı hazır, kullanıcı burada.
3. **Aşama 3: NFT.** Metaplex Core programı upgradeable olduğu için NFT'nin kendisi PQ olamaz. NFT, "PQ vault'a erişim veya üyelik" ya da asset düzeyinde immutable koleksiyon olarak konumlanabilir. Ayrı bir ürün olarak başlamak odağı dağıtır.
4. **Paralel ve isteğe bağlı: Stellar hattı.** Soroban'da CAP-87 ile ML-DSA doğrulama protokolde mevcut (Protocol 30, Horizon'da doğrulandı). Hibe başvurusu için "native ML-DSA vault" prototipi, ana ürünü yavaşlatmadan yapılabilir. Ana kullanıcı ürünü ise Solana'da kalır.

**Mainnet öncesi kırmızı çizgi:** Denetim yapılmadıkça gerçek kullanıcı fonu ancak düşük bir tavanla ve açık uyarıyla kabul edilir. "Fonlar asla kaybolmamalı" hedefi, denetimsiz kodla sınırsız mevduatı kaldırmaz.

---

## 6. Kaynaklar

**Cüzdanlar ve kullanıcılar**
- https://stellarwalletskit.dev/wallets/supported-wallets.html
- https://developers.stellar.org/docs/tools/developer-tools/wallets
- https://developers.stellar.org/docs/build/guides/freighter
- https://blockchain.news/news/stellar-freighter-rebrands-varial-discover-directory
- https://chromewebstore.google.com/detail/freighter/bcacfldlkkdogcmkkibnjlakofdplcbk
- https://chromewebstore.google.com/detail/phantom/bfnaelmomeimhlpmgjnjophhpkkoljpa
- https://support.metamask.com/configure/networks/stellar/
- https://www.kucoin.com/news/flash/metamask-adds-stellar-as-default-network-for-mobile-and-extension-users
- https://communityfund.stellar.org/dashboard/submissions/reccBR6CyNvbjqL2E
- https://www.phantom.com/learn/blog/phantom-series-c
- https://coinlaw.io/phantom-wallet-statistics/
- https://coinbureau.com/review/phantom-wallet-review
- https://cryptobriefing.com/bnb-chain-tops-active-addresses-rankings/
- https://cryptobriefing.com/solana-active-addresses-13-month-high/
- https://blockworks.com/api/investor-report/stellar-token-holder-report-q3-2026/pdf

**Solana PQ, upgrade authority ve kütüphaneler**
- Solana mainnet RPC `getAccountInfo` (api.mainnet-beta.solana.com), 2026-12-06, slot yaklaşık 478,17M
- https://solana.com/upgrades/p-token
- https://helius.dev/blog/solana-p-token
- https://www.anza.xyz/blog/securing-solana-against-a-powerful-quantum-adversary
- https://jumpcrypto.com/resources/quantum-migration-paths-for-solana
- https://solana.com/news/solana-is-going-post-quantum (erişilemedi, 429)
- https://coingape.com/solana-developers-target-march-2027-mainnet-launch-for-post-quantum-asset-security/
- https://solanacompass.com/news/anza-details-solanas-post-quantum-key-registry-and-a-falcon-512-prototype-that-averaged-18400-tps
- https://solanacompass.com/news/squads-builder-says-falcon-512-post-quantum-multisig-voting-has-been-tested-on-solana-mainnet
- https://decrypt.co/299511/solana-quantum-resistant-what-mean
- https://www.metaplex.com/docs/smart-contracts/core/guides/immutability
- https://github.com/paulmillr/noble-post-quantum
- https://jsr.io/@noble/post-quantum/0.7.1/README.md
- https://registry.npmjs.org/@noble/post-quantum

**Stellar PQ**
- https://horizon.stellar.org/
- https://raw.githubusercontent.com/stellar/stellar-protocol/master/core/cap-0087.md
- https://stellar.org/blog/foundation-news/yardstick-stellar-protocol-26

**Launchpad altyapısı ve pazar**
- https://pump.fun/docs/fees
- https://www.theblock.co/post/295029/pump-fun-post-mortem
- https://www.theblock.co/post/347360/pump-fun-launches-dex-called-pumpswap-to-instantly-migrate-graduated-tokens
- https://theblock.co/news/defi/2026-07-29-pump-fun-token-graduation-rate-jumps-boost-changes-launch-incentives-409815
- https://theblock.co/news/ecosystems/2026-06-16-pump-fun-activity-craters-80-three-months-solana-fees-lower-traders-rotate-perps-404806
- https://www.dextools.io/news/pump-fun-graduation-collapse-solana-fees-2026
- https://docs.meteora.ag/core-products/dbc/fees/overview.md
- https://docs.meteora.ag/overview/products/dbc/what-is-dbc.md
- https://github.com/meteoraag/dynamic-bonding-curve-sdk (Context7 `/meteoraag/dynamic-bonding-curve-sdk`)
- https://docs.raydium.io/products/launchlab/platforms.md
- https://docs.raydium.io/reference/changelog/2026-08-26-launchlab-platform-fee-rate-cap.md
- https://blockworks.co/analytics/raydium/raydium-launchlab/raydium-launchlab-fees
