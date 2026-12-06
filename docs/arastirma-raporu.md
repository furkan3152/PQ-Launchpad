# PQ Launchpad — Araştırma Raporu

> **Güncelleme:** Ağ seçimi, kurucunun ağırlıklarıyla (ağ gücü %60, zorluk+yenilikçilik %20, geliştirici avantajları %20) yeniden puanlandı. Güncel ağ önerisi için bkz. [ag-puanlamasi.md](ag-puanlamasi.md). Bu belgedeki §1 ve §4 ağ önerisi (Arc öncelikli) o puanlamadan önceye aittir.

*Tarih: 2026-12-06. Kapsam: ürün tipi (NFT mi token mı), ağ seçimi, hibrit PQ modeli, mimari, güvenlik ve yol haritası. Doğrulanamayan bilgiler **[DOĞRULANMADI]** olarak işaretlendi. Kaynaklar birbiriyle çeliştiğinde her iki taraf da yazıldı.*

---

## 1. Yönetici Özeti

**Kısa cevaplar**

| Soru | Karar | Tek cümlelik gerekçe |
|---|---|---|
| NFT mi, token mı? | **Önce NFT (ama ortak "PQ Vault + Verifier" çekirdeği üzerine). Token modülü Faz 2'de, hukuki görüşten sonra.** | PQ imza, NFT sahipliğini doğrudan ve zincir üstünde gösterilebilir şekilde korur. PQ NFT launchpad'i için rakip bulunamadı. Token launchpad'i hem kalabalık hem hukuken (SPK "ilk satış/dağıtıma aracılık") çok daha riskli. |
| Hangi ağ? | **Arc testnet ile başla, ilk mainnet Arc olsun. Likidite ayağı ikinci sırada Base ve Ethereum. Starknet izleme listesinde.** | Arc, EVM uyumlu ve canlı olan tek ağ. Zincirin kendi kodunda, NIST-final bir PQ doğrulayıcısı var: SLH-DSA-SHA2-128s (FIPS 205) precompile'ı. Bu sayede güven yoluna denetlenmemiş Solidity kriptosu girmiyor. |
| Hibrit model | **Qubit Cats'teki "vault ↔ normal ERC-721/20" modeli, ama düzeltilmiş hâliyle.** Vault içindeki varlığı hareket ettiren her yol (unvault dahil) PQ imzası ister. Vault dışındaki varlık standart token'dır ve DeFi'ye bağlı kalır. | Tamamen PQ bir yapı DeFi'den kopar. Hibrit yapı ise ancak ECDSA'nın tek başına vault'taki varlığı oynatamadığı durumda gerçek PQ güvenliği sağlar. |

**Rahatsız edici ama bilinmesi gereken gerçekler**

1. **"İlk PQ launchpad" iddiası zaten yanlış.** En az 6-8 ürün bu iddiayı kullanıyor: Quantpad, qHOST, Lamport, qOMPUTE, Q-Safe, pqc.market, BunkerPad, bunker.markets, pqs.money. Çoğu Solana'daki token launchpad'leri. Savunulabilir konumlanma şöyle: *"denetimden geçmiş, mainnet'te gerçek parayla çalışan, neyin PQ olup neyin olmadığını açıkça söyleyen ilk PQ **NFT** launchpad'i / Arc-native NIST precompile kullanan ilk launchpad"*. Bu da lansmandan önce tekrar kontrol edilmeli.
2. **Bugün hiçbir zincir uçtan uca PQ değil.** Arc dahil her yerde işlemi gönderen hesap, konsensüs, sequencer'lar ve köprüler hâlâ eliptik eğri kullanıyor. Biz yalnızca *kontratlarımızın içindeki varlıkların kimin tarafından hareket ettirilebileceğini* PQ ile koruyabiliriz. Pazarlamada bundan fazlası iddia edilemez.
3. **"Hibrit" modlarda, ECDSA tek başına yetki verebiliyorsa (OR mantığı, admin kurtarma, ECDSA ile unvault) PQ güvenliği sıfırdır.** Kuantum saldırganı en zayıf yolu kullanır.
4. **Kullanıcının fonunu kaybetmesinin en olası yolu kuantum değil.** En olası yollar istemci tarafı PQ anahtar yönetimi (yedek kaybı, tek kullanımlık anahtarın yeniden kullanılması), frontend/npm tedarik zinciri ve admin anahtarları.
5. **Anlatı birkaç günlük ve manşete bağlı.** Ajanslar "acil ve yaygın bir tehdit yok" diyor. Solana (2027-03-31 hedefi), Starknet PQ L1 (Q1 2027 hedefi, bağlayıcı oylamaya tabi) ve Ethereum (2028-2029) yerel PQ getirdiğinde "PQ vault" tek başına bir avantaj olmaktan çıkar. Rekabet avantajı denetim, kullanıcı deneyimi ve güvenlik geçmişinden gelmeli. Denetim, hype penceresini yakalamak için feda edilmemeli.

---

## 2. Piyasa ve Anlatı

### 2.1 Kuantum hype'ının kaynağı

**2026 boyunca biriken etkenler**
- **Google Quantum AI (30-31 Mart 2026):** EF ve Stanford ile birlikte yazılan makaleye göre secp256k1, ≤1.200 mantıksal kübit (90M Toffoli) ya da ≤1.450 mantıksal kübit (70M Toffoli) ile, <500k fiziksel kübitte dakikalar içinde kırılabilir. Bu mevcut donanım değil, bir kaynak tahmini. (IACR ePrint 2026/625)
- **Circle Arc PQ yol haritası (Nisan 2026)** ve **Solana kuantum hazırlık yazısı (27 Nisan 2026)**.
- **Ethereum:** EF 2029'da kuantuma dayanıklı bir L1 hedefliyor, yeniden değerlendirme Ocak 2027'de. Hash tabanlı imzaya yönelim var.
- **Bitcoin:** BIP-360 (P2MR) taslak aşamasında ve aktive edilmedi.

**Asıl tetikleyici (2-3 Aralık 2026)**
- NSA, CISA ve ONCD ortak bir açıklama yaptı. Açıklamaya göre yapay zekâ şirketleri, kullanılan bazı kriptografileri etkileyen bulguları gizli olarak bildirdi. NSA, ulusal güvenlik sistemlerinde PQC geçişinin hemen hızlandırılmasını istedi.
- Aynı gün sekiz şirket ortak bir bildiriyle bu çağrıyı destekledi: Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle.
- Ajanslar "acil ve yaygın bir tehdit yok" dedi. Anthropic de bulgularının yakın bir tehdit oluşturmadığını söyledi.
- "Yapay zekâ ECC'yi klasik yoldan kırdı" yorumu doğrulanamadı. **Pazarlamada kullanılmamalı.**
- Not: Temmuz 2026'da bir yapay zekâ modelinin aday PQ imzası HAWK'a karşı bir saldırı bulduğu açıklandı. Bu, kafes tabanlı yeni adaylar yerine muhafazakâr (hash tabanlı, NIST-final) şemaları tercih etmek için bir argüman.

### 2.2 Fiyat iddialarının kontrolü

- **STRK "1 haftada 2x":** Kaynaklar çelişiyor.
  - Destekleyenler: CoinGecko günlük verisi ~$0,0303 (29 Kas) → ~$0,064-0,067 (6 Ara), yani ~2,2x. CoinCentral 24 saatte +%96. TokenPost ikinci ayakta 24 saatte +%82.
  - Daha düşük rakam verenler: Coinpaprika ve Bloomingbit haftalık +%13,5 ile +%14,1, Coincodex +%28,4, BSC News ~+%46. Bir kaynak fiyatın ~$0,031-0,035'e geri çekildiğini söylüyor.
  - Sonuç: **gün içinde ~2x'e yakın bir hareket olası ama tartışmalı ve kalıcılığı belirsiz.**
  - STRK Ekim 2026'da da bir haftada ~%118 yükselmişti (HTX).
  - Mart 2027'ye kadar aylık ~127,6M STRK unlock var, 15 Aralık'taki de bunlardan biri. Bu, tekrarlayan bir satış baskısı.
- **"Diğerleri %20-60 düştü":** **Kısmen doğru.**
  - 8 günlük değişim: BTC ~-%25, XRP ~-%21, DOGE ~-%18, SOL ~-%16, ADA ~-%16, ETH ~-%14,5.
  - Bloomingbit, 5 Aralık'a kadarki haftada BNB -%23, SOL -%21, ETH -%17 veriyor.
  - Adı belli bir projede -%60 düşüş **[DOĞRULANMADI]**.
  - BTC dip seviyesi kaynağa göre değişiyor: CryptoSlate iki yılın en düşüğü $52.867 diyor, Yahoo 4 Aralık'ta $42.715 diyor. CryptoSlate'e göre tasfiyeler ~$1,76 milyar.
- **PQ etiketli varlıklar yükseldi:** QRL +%72-88, ALGO +%26-68, QANX ~+%38-90, CKB +%88 (5 Aralık). Para "PQ" etiketli her şeye dönüyor. Bu geniş ama kırılgan bir rotasyon.

### 2.3 Rakipler ve emsaller

| Proje | Ağ | Ne yapıyor | PQ kapsamı | Durum |
|---|---|---|---|---|
| Quantpad (quantpad.family / github quantpadxyz) | Solana | Token launchpad, bonding curve → Raydium, LP yakılıyor | Lansman imzası SLH-DSA (zincir üstünde), creator vault ve admin için WOTS+/XMSS. Takas işlemleri klasik | Devnet, denetim yok |
| qHOST | Robinhood Chain, Elysium (EVM) | Vault'lar | Keccak tabanlı özel Winternitz (w=256). "quantum-resistant, not quantum-proof" diyor | 2026-10-11'den beri canlı, 23 test, denetim yok |
| BunkerPad (bunkerpad.fun) | Ethereum mainnet (iddia) | Token launchpad | SPHINCS tarzı hash imza (~105k gas iddiası), holder vault'ları ve creator fee | ~2 coin. **Kontratlar ve denetim [DOĞRULANMADI]** |
| bunker.markets | Solana | Token launchpad | WOTS/XMSS, SPHINCS+, ML-DSA, Falcon | ~2 aydır canlı (iddia) |
| pqs.money | LaunchOnSF / StonkFun | Token | WOTS + 256 yapraklı XMSS | 3 Ara 2026, test aşaması **[DOĞRULANMADI]** |
| Lamport, qOMPUTE, Q-Safe, pqc.market | Solana | pump.fun tarzı | Yan vault ya da metadata. Q-Safe coin ve cüzdanların ed25519 kaldığını kabul ediyor | Bazılarının sitesi aralıklı olarak 404 veriyor |
| Qubit Cats | Ethereum L1 | Tek NFT koleksiyonu (launchpad değil) | WOTS+/Keccak vault | Bugün deploy edildi, denetim yok (bkz. §3) |

- **Boşluk:** Hiçbir zincirde **çok koleksiyonlu bir PQ NFT launchpad'i** bulunamadı. Starknet ve Arc'ta da PQ launchpad'i bulunamadı. Bulunamamış olması yokluğun kanıtı değil, lansmandan önce tekrar taranmalı.
- **Arc'taki token tarafı kalabalık.** Mainnet'in ilk gününde $410,8M DEX hacminin ~$336,3M'ı (~%82) 19 memecoin launchpad'inden geldi. Bunların lideri arguspad.io (~$202M). Arc'ta yerel NFT pazaryeri tarafı ise zayıf görünüyor (yalnızca lansman öncesi bir Orixa anması bulundu). Rakamlar lansman dönemine ait, Aralık verisi yok.
- **Talep sinyali zayıf.** Qubit Cats ücretsiz mint edildi ve ilk saatlerdeki hacmi <1 ETH. BunkerPad'de ~2 coin var. PQ özelliklerinin gerçek kullanımı, PQ etiketli L1 token'larının fiyat hareketinin çok gerisinde.

### 2.4 Konumlanma

- **Slogan önerisi:** "PQ etiketi değil; lansmanlar için PQ saklama ve köken (custody & provenance)."
- **Farklılaşma ekseni:**
  1. Bağımsız denetim.
  2. Mainnet'te gerçek parayla çalışmak.
  3. Neyin PQ olduğunu açık açık anlatan dürüst bir tehdit modeli.
  4. Anahtar kurtarma güvenliği.
  5. DeFi ile bağlantılı hibrit çıkış.
- **Kullanılmaması gereken ifadeler:** "ilk PQ launchpad", "quantum-proof", "yapay zekâ ECC'yi kırdı".

---

## 3. Qubit Cats İncelemesi

### 3.1 Nasıl çalışıyor (doğrulanmış)

**Kontrat ve yayın**
- Ethereum mainnet'te tek bir kontrat: `QVault721`, adres `0x3fE0AcebC6dF928BC480f1a24811c4c216b95A59`. Sourcify'da "exact_match", solc 0.8.28.
- **2026-12-06 07:23:59 UTC'de** (blok 26569640) deploy edildi. Deploy eden adres yeni bir EOA (`0x580d…7296`, nonce 0), aynı zamanda değiştirilemez fee alıcısı.
- 10.000 adet ücretsiz mint edildi, adres başına en fazla 5. Mint iki işlemde yapılıyor (reserve + mint, commit-reveal).
- Owner, admin, upgrade ve pause yok. Kaynak kodda "Experimental and unaudited" yazıyor. Ekip anonim, sosyal medya ve basında bir izi bulunamadı.

**İmza şeması**
- Özel bir **WOTS+ over Keccak-256** (n=32, w=16, 67 zincir). Doğrulama tamamen zincir üstünde, assembly ile yapılıyor.
- Ortalama ~500 Keccak çağrısı, en kötü durumda ~1.005. Bu yüzden gas mesaja göre değişiyor.
- NIST SP 800-208 (XMSS/LMS) ya da FIPS 205 değil. Tweak tasarımı SPHINCS+-"simple" tarzında ama standart dışı.
- SLH-DSA yalnızca off-chain katalog imzasının public key hash'i (`provenanceKeyHash`) olarak geçiyor. Zincir üstünde hiçbir şey bunu kontrol etmiyor.

**Vault modu**
- Vault'taki NFT'nin sahibi (ownerOf) kontratın kendisi.
- Her hareket için tek kullanımlık bir PQ imza gerekiyor ve her eylemde yeni bir commitment yazılıyor (`commitmentUsed[]` eski anahtara dönüşü engelliyor).
- İmzalanan özet şunları bağlıyor: domain, chainid, kontrat, eylem, tokenId, mevcut commitment, hedef ve rand.
- İşlemi herkes relay edebilir. ECDSA cüzdanı yalnızca gas öder, çalınması kediyi hareket ettirmeye yetmez.

**"Denklik" mekanizması**
- Köprü ya da ayna token yok. Tek bir token'ın iki modu var.
- `unvault()` token'ı normal, ECDSA sahipli bir ERC-721'e çevirir ve `everUnvaulted` işaretini **kalıcı olarak** koyar ("Has left the vault").
- `vault()` ile token geri kilitlenebilir (~106k gas), ama işaret kalır.
- Vault'taki kediler yalnızca kontratın kendi `list()/buy()` pazarında satılabilir, sabit %2 ücretle. OpenSea ve Blur'da listelenemezler.

**Gas**
- Ölçülen: mint ~283k, list ~262k (2.404 bayt calldata), buy ~71k.
- Sitenin verdiği: transfer ~225k, unvault ~250k, withdraw ~36k.

**İstatistikler hızla değişiyor**
- Blok 26570473'te 157 satış ve ~0,547 ETH hacim vardı. ~54 blok sonra 257 satış ve ~0,727 ETH oldu.
- Ücretsiz mint ve kolayca sybil yapılabilen adres başı 5 limiti nedeniyle talebin organik olduğu **[DOĞRULANMADI]**. Wash trading ihtimali dışlanamıyor.

### 3.2 Gerçekten PQ mi?

**Kriptografi gerçek ama kapsamı dar.** Vault'taki NFT'yi hiçbir ECDSA anahtarı hareket ettiremiyor. Şunlar ise klasik kalıyor:

1. **Tüm ETH.** Satış gelirleri ve fee ECDSA adreslerine yazılıyor. `withdrawTo` ECDSA imzalı bir işlem gerektiriyor. Kuantum saldırganı kediyi alamaz ama parayı alabilir.
2. **Ethereum işlem imzaları ve konsensüs.** Proje bunu kendisi de açıkça söylüyor.
3. **Unvault edilmiş token'lar.** Bunlar düz ERC-721.
4. **Vault seed'i.** Tek kaynağa göre seed localStorage'da (`qv.wallet.v2`) ve JSON yedekte düz metin olarak duruyor, token başına 64 anahtar sınırı var **[tek kaynak, DOĞRULANMADI]**. XSS, kötü niyetli bir eklenti, ele geçirilmiş bir frontend sürümü ya da çalınan bir yedek, kuantum bilgisayarına gerek olmadan tüm kedileri alır.
5. **Tek kullanımlık anahtar tuzakları.** Eski bir yedeği geri yükleyip yeniden imzalamak anahtarı ifşa eder ve kedi çalınabilir. Yedeğin kaybolması ise varlığı sonsuza kadar dondurur, kurtarma yolu yok.
6. **Kompozisyon.** Vault'taki varlık DeFi'den ve pazaryerlerinden kopuk.

**Kod düzeyindeki notlar**
- `buy()`, buyerRoot'u msg.sender'a bağlamıyor. Bekleyen bir alım kopyalanabilir. Fon güvende kalır ama kullanıcı yarışı kaybedebilir.
- Mesaj özeti `block.chainid`, commitment ise `GENESIS_CHAIN_ID` kullanıyor. Bu, fork'larda replay'i önlüyor.
- Admin olmaması, hata çıktığında kurtarma da olmaması demek.

### 3.3 Bizim için dersler

**Alınacaklar**
- (a) Vault/normal olmak üzere iki modlu tek varlık ve kalıcı köken işareti.
- (b) Herkesin relay edebildiği PQ imzalar.
- (c) İmzalanan mesaja chainId, kontrat, eylem, mevcut durum ve hedefin bağlanması.
- (d) Kullanıcı varlıklarına dokunan kontratlarda admin olmaması.

**Düzeltilecekler**
- Ev yapımı WOTS yerine standart ya da zincirin yerel doğrulayıcısı (Arc'ta SLH-DSA). Durum tutmayan (stateless) bir şema, anahtarın yeniden kullanılması ve "yedeği tazele" sorununu ortadan kaldırır.
- Seed hiçbir zaman düz metin olarak saklanmamalı.
- Unvault için PQ imza zorunlu kalmalı.
- Satış gelirleri için de PQ ile talep edilen (claim) bir yol olmalı.
- Bağımsız kripto denetimi ve kontrat denetimi.
- Değiştirilemez frontend (IPFS/ENS) ve SRI.

**Sonuç:** Qubit Cats bir **tasarım referansı**. Pazar talebinin ya da güvenilir bir uygulamanın kanıtı değil.

---

## 4. Ağ Karşılaştırması

| Ağ | PQ durumu (bugün) | Doğrulama maliyeti | AA | Testnet | DeFi likiditesi | Gerçek PQ mi, anlatı mı? |
|---|---|---|---|---|---|---|
| **Arc (Circle)** | SLH-DSA-SHA2-128s doğrulama precompile'ı `0x1800…0004` resmi dokümanda listeli ve mainnet'te canlı. Native işlem imzası hâlâ ECDSA (EIP-8141 ile gelecek). Validator PQ'su uzun vadeli | Gas resmi olarak yayımlanmadı. Bir üçüncü taraf projesi ~230k diyor **[DOĞRULANMADI]**. İmza 7.856 bayt | Resmi kontrat listesinde **ERC-4337 EntryPoint yok**. Arachnid CREATE2, Multicall3 ve Permit2 var | 5042002. Zero6 testnette 2026-05-27'de aktif oldu, precompile'ın testnette çalıştığı arc-node #521'e dayanıyor. Açık bir gating bug'ı var | Lansman döneminde TVL ~$494M (10. gün), Aave V4, Morpho, Uniswap. Memecoin tarafı yoğun, NFT tarafı zayıf | **Uygulama katmanında gerçek** (NIST-final, zincir kodu). Zincirin geri kalanı klasik |
| **Ethereum L1** | Protokolde PQ yok. EIP-8051 (ML-DSA-44), 8052 (Falcon) ve 8355 taslak. EIP-8141 taslak, Hegota 2027'ye "planlandı" deniyor ama durum çelişkili | Solidity'de: ZKnox Falcon 3,8M / 1,4M, deneysel ~447k. ML-DSA-44 ~1,2M (Fireblocks 1,23M + 4,1M kayıt). SPHINCS- ~127-150k (standart dışı, imza bütçesi sınırlı). WOTS+ ~100-280k | 4337 ve 7702 var | Sepolia | En yüksek. NFT kültürü burada | Kontrat düzeyinde gerçek olabilir ama doğrulayıcıların hepsi denetimsiz ("DO NOT USE IN PRODUCTION") |
| **Base / Arbitrum / OP** | PQ precompile yok. Optimism'in devnet çalışması **[DOĞRULANMADI]** | L1 ile aynı gas birimi, ama birim maliyet 10-100 kat ucuz | 4337 var | Var | Yüksek | L1 ile aynı |
| **Starknet** | Native AA. OZ Falcon-512 hesapları deneysel ve denetimsiz. ML-DSA ve Poseidon-WOTS yalnızca stub. PQ L1 bir **teklif**: 3 Aralık'ta duyuruldu, testnet ~Ocak 2027 ortası, mainnet Q1 2027, bağlayıcı oylamaya tabi. Ekim'deki %93,52'lik oylama bağlayıcı değildi ve yalnızca araştırma içindi | Falcon: 12M L2 gas (Poseidon, standart dışı) ile 50-60M (SHAKE, standart) arası. Doğrulama sınırı 100M | Native | Var | Orta | Hesap düzeyinde gerçek ama deneysel. Mainnet'te declare işlemleri allowlist'e tabi. L1 geçişi belirsiz ve köprü prosedürü yayımlanmadı |
| **Algorand** | `falcon_verify` AVM v12'den beri var. Native Falcon hesapları Ağustos 2026'dan beri mainnet'te (>2.000 hesap). Konsensüs klasik | **[DOĞRULANMADI]** | Rekey ile | Var | Düşük (NFT ve launchpad tarafında) | Likit L1'ler arasında en gerçek yerel PQ. EVM değil |
| **Solana** | Winternitz Vault canlı. Yerel PQ varlık koruması 2027-03-31 **hedefi** (Falcon-512, ML-DSA-44, SLH-DSA-128s) | — | — | Var | Memecoin likiditesi en yüksek | Bugün yalnızca vault düzeyinde. PQ token launchpad rakipleri burada |
| **Sui / Aptos** | Sui: ML-DSA-65 için testnet 2026 sonu, mainnet Q1 2027. Aptos: SLH-DSA yalnızca devnet'te **[tek kaynak]** | — | — | — | Orta | 2027'de gelecek |
| **QRL Zond** | EVM + ML-DSA-87 native hesaplar | — | — | Yalnızca testnet | Çok düşük | Gerçek ama üretimde kullanılamaz **[tek kaynak]** |
| **Bitcoin** | BIP-360 taslak | — | — | — | — | Launchpad için uygun değil |

### Öneri

**1) Birincil ağ: Arc (önce testnet, sonra mainnet).**

Gerekçe: zincirin kendi kodunda NIST-final ve stateless bir PQ doğrulayıcısı var. Denetimsiz Solidity kripto güven yoluna girmiyor, tek kullanımlık anahtar tuzakları yok ve EVM olduğu için DeFi'ye bağlı.

Kurucunun bilmesi gereken Arc dezavantajları:
- İzinli ve kurumsal bir validator seti (11 kurucu validator: BlackRock, DTCC, Visa, Mastercard, Galaxy ve diğerleri).
- Circle'ın native coin düzeyinde blocklist precompile'ı (`0x1800…0001`). "Güvene dayanmayan kuantum vault'u" anlatısıyla çelişiyor ve rakipler bunu kullanacaktır.
- Gas USDC ile ödeniyor (18 ondalık). Native USDC ile ERC-20 USDC **aynı bakiye**. Muhasebe kodunda çift sayım ya da reentrancy riski var.
- EntryPoint resmi listede yok.
- Precompile'ın gas maliyeti ve ABI'si yayımlanmadı.
- Kitle kurumsal. Kurucunun hedeflediği degen kitlesiyle uyumu kanıtlanmamış.

**Başlamadan önce geçilmesi gereken kapılar (P0 go/no-go):** precompile testnette çalışıyor mu, gas maliyeti ve ABI ölçüldü mü, `#521` durumu ne?

**2) Multichain sırası**
1. **Arc.**
2. **Base, sonra Ethereum L1 (likidite ayağı).** Aynı Solidity çekirdeği kullanılır, doğrulayıcı tarafı değişir. Hash tabanlı doğrulayıcımız kendi denetimimizden geçmeden ya da EIP-8051/8052 precompile'ı gelmeden mainnet'e çıkılmaz.
3. **Starknet.** Cairo portu gerekir. Bağlayıcı oylama ve PQ L1'in akıllı kontrat kabiliyeti netleşene, OZ doğrulayıcıları denetlenene kadar beklenir.
4. **Algorand.** Gerçek native Falcon var ama likidite küçük.
5. **Sui ve Aptos.** Native PQ mainnet'e geldikten sonra.
6. **Solana.** Yalnızca token modülü seçilirse anlamlı. Rakiplerin ve pump.fun likiditesinin olduğu yer, bilinçli olarak ya önceliklendirilmeli ya da tamamen dışarıda bırakılmalı.
7. **QRL Zond.** Mainnet ve denetimler tamamlandıktan sonra.

---

## 5. Ürün Kararı: NFT mi Token mı?

| Kriter | NFT launchpad | Token launchpad |
|---|---|---|
| PQ neyi korur? | Vault'taki varlığın sahipliğini doğrudan korur (Qubit Cats bunu kanıtladı) | Creator vesting, treasury, LP kilidi, admin ve fee anahtarlarını koruyabilir (Quantpad örneği). AMM havuzları, bonding curve rezervi ve takas yolu **klasik kalır** |
| Fungible varlıkta zorluk | — | Bakiyelerin UTXO benzeri şekilde yeniden anahtarlanması gerekir (her harcamada change çıktısı). Belirgin şekilde daha karmaşık |
| Pazar büyüklüğü | Küçük ve zayıflıyor: 2025 hacmi ~$5,5 milyar (-%37), 2026 başında ayda ~$300M | Büyük ama tek oyuncu kazanıyor: Pump.fun 2026 Q1'de ~$124,7M, kümülatif >$1 milyar. Kopyalar haftalar içinde pay kaybediyor |
| PQ rekabeti | Bulunamadı | 6-8 ürün "ilk" olduğunu iddia ediyor. Arc'ta 19+ memecoin launchpad'i var |
| Saldırı yüzeyi | Daha küçük (mint, reveal, iade) | MEV, sniping, bundle'lar, graduation manipülasyonu, curve ödeme gücü, rug pull |
| Hukuk (Türkiye) | 7518 sayılı Kanun ve SPK III-35/B.2 kapsamı belirsiz. "Benzersiz varlıklar" ile ilgili ifadenin istisna olup olmadığı **[DOĞRULANMADI]**, avukat görüşü şart | B.2 "ilk satış ya da dağıtıma aracılık" faaliyetini lisanslı hizmet sayıyor. Lisans için Türk anonim şirketi ve yüksek sermaye gerekiyor (kaynaklar 150-250M TL diyor). Getiri vaat eden token'lar sermaye piyasası aracı sayılıyor |
| Hukuk (AB, ABD) | MiCA Art. 2(3) benzersiz NFT'leri hariç tutuyor, ama büyük seriler fungible sayılabilir. Fraksiyonlama ve gelir paylaşımı kapsam içine girer | SEC personeli 27 Şubat 2025'te meme coin'lerin menkul kıymet olmadığını söyledi. Buna rağmen Pump.fun SDNY'de toplu davayla (RICO, kayıtsız menkul kıymet) karşı karşıya |
| Talep kanıtı | Zayıf (Qubit Cats ücretsiz, hacmi <1 ETH) | Spekülatif talep güçlü, PQ özelliği kullanımı zayıf (BunkerPad ~2 coin) |

### Öneri: **NFT-first, ortak çekirdek ile**

Tek bir "PQ Vault + Verifier" çekirdeği kurulur. Faz 1'de NFT Drop modülü bu çekirdeğe bağlanır. Faz 2'de token modülü aynı çekirdeği kullanır: fair-launch, ön satış yok, getiri vaadi yok, creator/LP/vesting/admin anahtarları PQ vault'ta. Token modülü ancak Türk hukuk görüşü ve curve ödeme gücünün formal doğrulaması tamamlandıktan sonra açılır.

Dürüst not: Token launchpad'inde de **gerçek** PQ kapsamı mümkün (admin, fee ve vault anahtarları rug ve hırsızlığın asıl yaşandığı yer). NFT'yi öne almanın en güçlü gerekçesi hukuki risk ve rekabet. "Token'da PQ'nun koruyacağı bir şey yok" argümanı tek başına doğru değil.

### MVP kapsamı (Faz 1)

1. **Factory ile deploy edilen, değiştirilemez ERC-721 koleksiyonları.**
   - Owner, upgrade ve pause yok. Arz, fiyat, cüzdan limiti ve zaman aralığı constructor'da sabitlenir.
   - Merkle allowlist kullanılır (hash tabanlı olduğu için PQ açısından güvenli). Sunucu ECDSA voucher'ları kullanılmaz.
   - Commit-reveal ya da VRF ile reveal. Reveal yapılmazsa iade.
   - Pull-payment kullanılır, platform kullanıcı fonunu tutmaz. Platform ücreti koleksiyon başına sabit ve değiştirilemez.
2. **PQVault (tek, denetimli singleton).**
   - Herhangi bir ERC-721 PQ public key commitment'ına karşı yatırılır.
   - Transfer, list, buy ve **unvault** işlemlerinin hepsi PQ imzası gerektirir. Herkes relay edebilir.
   - Vault'tan vault'a pazar vardır.
   - Unvault ile varlık normal ERC-721'e döner, köken işareti tutulur.
   - Satış gelirleri için PQ ile claim edilen bir yol olur.
3. **İstemci tarafı PQ imzalayıcı ve anahtar yöneticisi** (bkz. §6.2). Kurtarma tasarımı zorunlu.
4. **Admin yalnızca factory seviyesinde.** Ücret parametresi ve yeni lansmanları durdurma yetkisi. Timelock ve multisig arkasında. Kullanıcı varlıklarına giden admin yolu yok.
5. **Gelir modeli:** mint ücreti (%1-2,5 ya da koleksiyon başına sabit) ve vault pazarı ücreti (%1-2).

---

## 6. Mimari

### 6.1 Hibrit hesap ve vault modeli

**Temel ilke:** PQ, *yetkilendirmede* uygulanır. Lansman kontratları standart ve değiştirilemez EVM kodudur. Lansmanla çıkan varlıklar düz ERC-20/721 olarak kalır.

**İki katman**

- **Katman A, PQVault (MVP):** Kontrat düzeyinde doğrudan çağrılarla çalışır. Kullanıcı mesajı PQ ile imzalar, herhangi bir hesap işlemi gönderir. Bu model 4337 altyapısına bağımlı değildir, bu da Arc'ta EntryPoint listelenmediği için önemli.

- **Katman B, Hibrit akıllı hesap (Faz 2+):**
  - OpenZeppelin Contracts 5.x `Account` + `MultiSignerERC7913` ile 2-of-2 kurulur: ECDSA ya da passkey (P-256), **VE** bir PQ imzası.
  - **Mantık her zaman AND olmalı, asla OR olmamalı.** AND'de sahtecilik için iki şemanın da kırılması gerekir. Denetimsiz PQ doğrulayıcısındaki bir hata da tek başına fonları boşaltamaz.
  - Arc'ta 4337 kullanmak için EntryPoint'i bizim deploy edip işletmemiz gerekebilir (P0 kontrolü).
  - Not: ML-DSA ve ECDSA birleşimi SUF-CMA özelliğini miras almaz. Nonce'lar takip edilmeli, imza baytları ID olarak kullanılmamalı.

**Değiştirilemez kurallar**
- PQ korumalı durumu değiştiren **her** değer hareketi PQ doğrulaması gerektirir. Unvault dahil, admin bypass'ı yok, ECDSA ile kurtarma yok.
- Her PQ imzalı mesaj şunlara bağlanır: `chainId`, doğrulayan kontrat, şema ve sürüm etiketi, eylem tipi, nonce ya da mevcut commitment, son kullanma zamanı, hedef (alıcı, fiyat, yeni kök).
  - ZKnox doğrulayıcıları bunu kendileri yapmıyor.
  - Falcon ile EPERVIER imzaları birbirine çevrilebiliyor, bu yüzden şema etiketi zorunlu.
  - Kullanılan nonce'lar takip edilir, imza baytları takip edilmez (Falcon malleability).
- Tek kullanımlık şemalar yalnızca kontrat tek kullanımı zorladığında kullanılır. Tek kullanımlık anahtarın güvenliği istemci durumuna bırakılmaz.

**Doğrulayıcı seçimi (ağa göre)**

| Ağ | Varsayılan | Not |
|---|---|---|
| Arc | SLH-DSA-SHA2-128s precompile | Stateless, NIST-final. İmza ~7,8 KB calldata, USDC gas ile ucuz |
| Ethereum / Base | Hash tabanlı doğrulayıcımız (zincir üstünde yaprak indeksi zorlanan XMSS/WOTS) ya da SPHINCS- (~127-150k gas, standart dışı, imza bütçesi sınırlı). Kendi denetimimizden sonra | ML-DSA-44 (~1,2M gas) ve Falcon (~0,45-1,4M) denetimsiz. EIP-8051/8052/8355 precompile'ı gelirse adaptör ile ona geçilir |
| Starknet | Falcon-512 (SHAKE, standart) | 50-60M L2 gas. Denetimsiz. Falcon FIPS 206 henüz final değil ve imzalamada yan kanal riski var |

**Kripto çevikliği:** Doğrulayıcı ERC-7913 arayüzünün arkasına konur. Zincir başına doğrulayıcı adresleri değiştirilemez bir registry'de sabitlenir. Yeni şemaya geçiş versiyonlu ve opt-in olur. Hesaplar ya da varlıklar taşınmaz.

### 6.2 İstemci tarafı anahtar yönetimi

**Durum**
- Hiçbir ana akım cüzdan (MetaMask, Phantom, Ledger, Trezor, Safe) PQ imzası üretemiyor. Yalnızca topluluk Snap'leri var.
- Bağımsız denetimden geçmiş bir tarayıcı PQ imzalayıcısı yok:
  - `@noble/post-quantum`: bağımsız denetimi yok, sabit zamanlı olduğunu iddia etmiyor, Falcon implementasyonu Round 3.
  - `liboqs`: Trail of Bits kütüphanenin yalnızca bazı bölümlerini inceledi. Denetimli bir WASM sürümü doğrulanamadı.
  - RustCrypto `ml-dsa` crate'i hâlâ RC aşamasında ve CVE-2026-22705 (zamanlama açığı) içeriyor.

**Tasarım**
- Anahtar üretimi yalnızca `crypto.getRandomValues` ile yapılır. Randstorm dersi.
- Tek bir BIP-39 mnemonic'ten domain ayrımlı türetme: ECDSA (BIP-44) ve PQ seed (HKDF/SLIP-0010 tarzı). PQ tarafında BIP-32 parent-scalar türetme kullanılmaz.
- Keystore IndexedDB'de AES-GCM ile tutulur. Şifreleme anahtarı WebAuthn PRF'den (passkey) ya da argon2/scrypt'ten türetilir. Mnemonic kanonik offline yedektir.
- **Anahtarlar sunucuya hiç gitmez.** Sunucu silinse ya da ele geçirilse bile kullanıcı anahtarı kaybolmaz.
- İmzalama, minimum bağımlılıkla ayrı bir worker'da yapılır. Kütüphane sürümleri sabitlenir. CI'da NIST KAT/ACVP vektörleri kullanılır ve noble ile liboqs arasında diferansiyel testler çalışır.
- Falcon kullanılırsa `extraEntropy` ayarı ML-DSA örneklerinden kopyalanmaz. Aksi hâlde nonce yeniden kullanılır ve anahtar ifşa olur.

**Kurtarma (çözülmesi gereken çelişki)**
- Kayıp PQ anahtarı varlığı kalıcı olarak kilitler. Bu, bireysel düzeyde bir Akutars riski.
- Akla gelen "ECDSA ile 7-14 gün timelock'lu PQ anahtar rotasyonu" çözümü, **klasik bir ele geçirme yolu açar.** ECDSA'yı taklit edebilen kuantum saldırganı rotasyonu başlatabilir.
- Kabul edilebilir tasarım:
  - Rotasyonu iptal etmek için **PQ imzası** gerekir.
  - İsteğe bağlı, offline ve kendisi de PQ olan bir guardian anahtarı.
  - Zincir üstü olaylar için izleme ve bildirim (watchtower).
  - Platformun kurtarma arka kapısı **asla** olmaz.

### 6.3 Kontratlar

- **LaunchFactory:** CREATE2 ve ERC-1167 clone'ları ile çalışır. Klonlanan implementasyonlar denetimli ve değiştirilemez.
- **Upgrade edilebilen tek parça factory ve registry'dir.** UUPS, PQ-hibrit ağırlıklı multisig ve 48-72 saatlik timelock arkasında. Upgrade'ler daha önce deploy edilmiş lansmanları **asla** etkilemez.
- **Modüller**
  - `NFTDrop`: ERC-721A tarzı, Merkle allowlist, cüzdan limiti, reveal ve pull-payment.
  - `TokenLaunch` (Faz 2): sabit arz, mint ve blacklist fonksiyonu yok. Curve veya fair-launch. Graduation atomik olur (havuz aynı işlemde oluşturulur ya da rezervleri kontrol edilir). LP yakılır veya değiştirilemez bir locker'a kilitlenir. Graduation izinsiz ve deterministiktir.
  - `Vesting`, `FeeVault`.
  - `PQVault`.
- **Kurallar**
  - Checks-effects-interactions ve `nonReentrant`. `_safeMint` callback'inden önce sayaçlar güncellenir (HypeBears dersi).
  - Her alım ve satımda slippage ve deadline.
  - Ücret tavanları koda gömülü.
  - **Pause yalnızca yeni lansmanları ve yatırmaları durdurabilir. Çıkışları ve iadeleri asla durduramaz.**
- **Arc'a özgü:** Fiyatlar ERC-20 bir kote varlıkla ifade edilir. Native USDC ile ERC-20 USDC'nin aynı bakiye olduğu varsayımıyla kod yazılır.

### 6.4 Multichain

- Faz 1'de **köprü yok.** Her zincire bağımsız ve kanonik deploy yapılır. İmzalarda zincir kapsamlı domain kullanılır.
- Deterministik adresler için Arc'ta Arachnid CREATE2 factory resmi listede var. CreateX ve Safe singleton listede yok.
- Bugün tüm köprü attestation'ları klasik. LayerZero'nun "Akita" çalışması DVN imzalarını PQ yapmıyor.
- Köprüler en büyük exploit sınıfı. Örnek: Nisan 2026'da Kelp DAO'da 1-of-1 DVN üzerinden ~$292M kaybedildi.
- İleride köprü kurulursa: rate limitli, en az 2 bağımsız doğrulayıcılı, tavanlı ve varsayılan olarak kapalı.
- Starknet için ayrı bir Cairo kod tabanı gerekir.

### 6.5 Bileşen diyagramı

```
[Tarayıcı dApp — IPFS/ENS'e pinlenmiş, tekrarlanabilir build, SRI, sıkı CSP]
  ├─ KeyManager: BIP-39 → {ECDSA (BIP-44), PQ seed (HKDF, domain ayrımlı)}
  │               → keystore (IndexedDB, AES-GCM, anahtar: WebAuthn PRF / argon2)
  ├─ PQSigner (izole worker): SLH-DSA-128s | (ileride) ML-DSA-44 | Falcon-512
  └─ Tx/UserOp builder (viem / starknet.js)
        │ PQ imzalı mesaj: {chainId, kontrat, şema/sürüm, eylem, nonce|commitment, hedef, expiry}
        ▼
  Herhangi bir relayer / kullanıcının EOA'sı (yalnızca gas, klasik zarf)
        ▼
[Zincir üstü — zincir başına]
  PQVault (singleton, admin yok)
    └─ IPQVerifier (ERC-7913 adaptörü)
         ├─ Arc: SLH-DSA precompile 0x1800…0004
         ├─ EVM: denetimli hash tabanlı doğrulayıcı / ileride EIP-8051/8052 precompile
         └─ Starknet: Cairo Falcon-512 (ayrı kod tabanı)
  ProtocolOwner = PQ-hibrit multisig → Timelock (48–72s) → LaunchFactory (tek upgrade edilebilir parça)
  LaunchFactory → CREATE2 klonları (değiştirilemez):
     NFTDrop | TokenLaunch → Graduator → DEX havuzu + LP Locker
     Vesting | FeeVault
  (Faz 2) HybridAccount: OZ Account + MultiSignerERC7913 2-of-2 (ECDSA/P-256 AND PQ)

[Zincir dışı] salt-okunur indexer/API, izleme ve alarmlar, sunucuda ANAHTAR YOK
[İleride] köprü adaptörleri: rate limitli, çoklu doğrulayıcılı, varsayılan kapalı
```

### 6.6 Teknoloji yığını

- **Kontratlar:** Solidity + Foundry (fuzz ve invariant testleri), Halmos veya Certora (curve ve escrow invariant'ları), Slither ve Aderyn sınıfı statik analiz.
- **Kütüphaneler:** OpenZeppelin Contracts 5.x (Account, ERC-7913 signer'lar, TimelockController).
- **Frontend:** TypeScript + viem. `@noble/post-quantum` sürümü sabitlenmiş olarak, diferansiyel testlerle.
- **Starknet:** Scarb, Starknet Foundry, OZ cairo-contracts.

---

## 7. Güvenlik Tehdit Modeli

### 7.1 Öncelikli tehdit → önlem tablosu

| Öncelik | Tehdit (emsal) | Önlem |
|---|---|---|
| P0 | Frontend, DNS, CDN ya da build'in ele geçirilip drainer veya değiştirilmiş calldata sunması (Curve, Balancer, BONK.fun; Bybit/Safe S3, ~$1,4-1,5 milyar) | Tekrarlanabilir build, SRI, CSP, çalışma zamanında üçüncü taraf JS yüklenmemesi, IPFS/ENS aynası, registrar kilidi, npm/registrar/CDN'de donanım anahtarlı 2FA, deploy edilen bundle hash'inin izlenmesi, eylem ve kontrat adresinin okunabilir şekilde gösterilmesi |
| P0 | npm tedarik zinciri (Ledger connect-kit, chalk/debug) | Kripto bağımlılıklarının vendor'lanması ve sabitlenmesi, otomatik güncellenen loader kullanılmaması, bağımlılık allowlist'i ve taraması, minimum bağımlılıklı imzalama worker'ı |
| P0 | PQ anahtar saklama: yedek kaybı, tek kullanımlık anahtarın yeniden kullanılması, düz metin seed (Qubit Cats deseni) | Stateless şema (Arc SLH-DSA), şifreli keystore, mnemonic yedeği, PQ ile iptal edilen kurtarma, tek kullanımlık şemalarda zincir üstünde yaprak indeksi |
| P0 | Hibrit downgrade: ECDSA yolunun PQ varlığını hareket ettirmesi | Tüm değer yollarında PQ zorunlu, unvault dahil. Vault'ta admin override yok. Hesaplarda AND |
| P0 | Ayrıcalıklı anahtar ya da içeriden saldırgan (pump.fun Mayıs 2024, eski çalışanın withdraw yetkisiyle ~12.300 SOL) | Escrow'dan admin çekimi yok, graduation izinsiz, timelock ve donanım cüzdanlı multisig, rol ayrımı, işten ayrılan kişinin anahtarlarının döndürülmesi |
| P0 | Mantık hatasıyla fonların kilitlenmesi (Akutars, 11.539 ETH) | Kullanıcı bazlı pull ile iade, global döngü yok, "her yatıran her zaman çıkabilir" invariant'ı, pause'un çıkışları engellememesi |
| P0 | İmza replay'i (NBA "The Association", cross-chain ve cross-contract) | msg.sender, chainId, verifyingContract, nonce, expiry, eylem ve şema bağlanır. İmza baytları değil nonce'lar takip edilir |
| P0 | Doğrulayıcı hatası (geçersizi kabul etme ya da geçerliyi reddetme, kanonik olmayan encoding) | NIST uyumlu varyantlar, KAT ve liboqs'a karşı diferansiyel fuzzing, katı uzunluk kontrolleri, ayrı kripto denetimi, değiştirilemez doğrulayıcı ve versiyonlu geçiş |
| P0 | Reentrancy (HypeBears) | CEI, `nonReentrant`, callback'ten önce durum güncellemesi |
| P1 | Zayıf rastgelelik (Randstorm) | Yalnızca `crypto.getRandomValues`, belgelenmiş türetme |
| P1 | Falcon yan kanalları ve float sorunları, FIPS 206'nın final olmaması | Kullanıcı anahtarlarında SLH-DSA (ya da precompile gelince ML-DSA) |
| P1 | Gas DoS, blok limiti, calldata boyutu (~7,8 KB SLH-DSA) | Zincir başına benchmark, kullanıcının verdiği diziler üzerinde doğrulama döngüsü yok, batch limiti, bundler ve mempool limitlerinin test edilmesi |
| P1 | Sniping, bundle ve MEV (token modülü) | Commit-reveal ya da batch auction, cüzdan limitleri, anti-bundle penceresi, creator alımının açıklanması ve sınırlanması |
| P1 | Creator rug | Graduation'da LP kilidi, lansmandan sonra creator mint yetkisi yok, vesting, değiştirilemez arz, reveal olmazsa iade |
| P1 | Cüzdan phishing'i (EIP-7702 sweeper'ları, sınırsız approve) | 7702 delegasyonu ya da sınırsız onay istenmez. Tam tutarlı ve süreli permit |
| P1 | Arc'a özgü: native/ERC-20 USDC'nin aynı bakiye olması, blocklist, precompile gating bug'ı (#521) | Muhasebe testleri, risklerin kullanıcıya açıklanması, gating durumunun takibi |
| P2 | Upgrade kötüye kullanımı | Değiştirilemez çekirdek, factory için ≥48-72 saat timelock, opt-in geçiş |
| P2 | Köprü ve mesajlaşma | Faz 1'de köprü yok |
| P2 | PQ'yu abartarak pazarlamak (itibar ve hukuk; MiCA white paper doğruluğu, tüketici koruması) | Neyin PQ olduğunu ve olmadığını açıkça yazan kamuya açık bir beyan |

### 7.2 PQ'ya özgü tuzaklar

- **Kapsam sınırı.** EVM'de işlem gönderimi, konsensüs, sequencer, köprü ve Safe multisig ECDSA olarak kalır. PQ yalnızca kontratlarımızın uyguladığı varlık kurallarını korur.
- **Hibrit OR mantığı veya ECDSA bypass'ı = PQ güvenliği yok.**
- **Tek kullanımlık anahtarın yeniden kullanılması sahteciliğe yol açar.** Takılan bir işlemi yeniden imzalamak, eski yedeği geri yüklemek ya da çoklu cihaz senkronizasyonu bunun klasik yollarıdır.
- **Falcon riskleri.** SUF-CMA kanıtlanamadı (malleability), float tabanlı örnekleme yan kanal riski taşıyor, FIPS 206 henüz final değil.
- **ZKnox doğrulayıcıları.** setKey izinsiz, domain bağlaması yok. README'de "DO NOT USE IN PRODUCTION, LOSS OF FUND WILL OCCUR" yazıyor ve gerçek hatalar zaten bulunmuş.
- **EIP-8052 taslağı.** Keccak varyantı NIST uyumlu değil, malleability'yi ele almıyor.
- **Açık public key.** Bir EOA bir kez işlem gönderdiğinde public key'i herkese açık hâle gelir. Gelecekteki sahtecilik riski bu anahtarlar için geçerlidir. "Harvest-now-decrypt-later" imzalar için değil şifreleme için geçerli bir kavram, pazarlamada karıştırılmamalı.

### 7.3 Mainnet öncesi zorunlu süreçler

1. **En az iki bağımsız denetim.** Biri lattice ve hash tabanlı PQ uzmanlığı olan bir firma (doğrulayıcı, adaptör, imzalama istemcisi), biri Solidity (ve gerekirse Cairo) için. Ek olarak bir denetim yarışması.
   - Hem PQ kriptoyu hem kontrat kapsamını üstlenen ve bunu kamuya açık şekilde yapmış bir firma bulunamadı **[DOĞRULANMADI]**.
   - OZ, Cairo PQ doğrulayıcılarını kendisi geliştirdiği için bunların denetiminde çıkar çatışması var.
2. **Testler.** Invariant ve fuzz testleri, curve ödeme gücü ve iade yollarının formal doğrulaması. NIST KAT/ACVP ile ve noble/liboqs/zincir üstü doğrulayıcı arasında diferansiyel testler. **Mock kripto yok.**
3. **Kod dondurma.** Sabit inceleme penceresi ve dondurulmuş kod hash'i.
4. **Bug bounty.** TVL'den önce açılır. Immunefi standardında kritik bulgular için riskteki fonların %10'u, tavanlı.
5. **İzleme ve olay müdahalesi.** Zincir üstü izleme (anomaliler, büyük çekimler, admin çağrıları). Yazılı olay runbook'u ve önceden hazırlanmış kullanıcı iletişim şablonu.
6. **Kademeli mainnet.** Lansman başına ve global TVL tavanları kademeli olarak kaldırılır.
7. **Kamuya açık "Neyi koruyoruz / neyi korumuyoruz" belgesi.**

---

## 8. Yol Haritası

**Faz 0: Doğrulama ve tasarım (tahmini 2-3 hafta)**
- Arc testnette (5042002) precompile'ın varlığını, ABI'sini ve gas maliyetini ölç. `arc-node #521` durumunu kontrol et.
- Arc'ta ERC-4337 EntryPoint, bundler ve EIP-7702 desteği var mı, kontrol et. Yoksa MVP'yi vault modeliyle sınırla.
- Mobil ve tarayıcıda SLH-DSA-128s imzalama süresini ölç **[tahmin: yavaş olabilir, ölçülmeli]**.
- STRIDE ve ekonomik saldırılar için tehdit modeli. Teknik spesifikasyonlar.
- Türk avukattan SPK/7518 görüşü al (NFT mint factory ve fair-launch token factory için ayrı ayrı). Şirket yapısını ve coğrafi kısıtlamayı netleştir.
- Rakip taramasını güncelle ("ilk PQ NFT launchpad" iddiası hâlâ doğru mu?).

**Faz 1: Testnet (tahmini 4-6 hafta)**
- Arc testnette `PQVault`, `NFTDrop`, factory ve gerçek SLH-DSA imzalayıcı.
- Base Sepolia'da hash tabanlı doğrulayıcının prototipi ve gas benchmark'ı.
- Tam invariant ve fuzz paketi. KAT ve diferansiyel testler.
- Kurtarma akışı (PQ ile iptal ve guardian).
- Kamuya açık testnet ve bug bounty.

**Faz 2: Güvenlik**
- İki bağımsız denetim ve denetim yarışması.
- Formal doğrulama.
- Kod dondurma.
- Frontend'in IPFS/ENS'e pinlenmesi, SRI ve CSP.

**Faz 3: Kontrollü mainnet (Arc)**
- TVL tavanları, aktif bug bounty, izleme ve runbook.
- Tavanlar kademeli olarak kaldırılır.
- Hız hedefi denetimin önüne geçemez.

**Faz 4: Genişleme**
- Base ve Ethereum: kendi doğrulayıcımız denetlendikten ya da precompile geldikten sonra.
- Token modülü: hukuk görüşü ve curve formal doğrulaması tamamlandıktan sonra.
- Starknet: bağlayıcı oylama, PQ L1'in netleşmesi ve doğrulayıcı denetiminden sonra.
- Sonra Algorand, Sui ve Aptos.
- Köprüler en son.
- EIP-8141 ya da native PQ işlemler geldiğinde, imzalama yolu varlıklar taşınmadan native'e geçirilir.

---

## 9. Riskler ve Açık Sorular

### 9.1 Riskler

- **Anlatı riski.** Hype birkaç günlük. Ajanslar ve şirketler "acil bir tehdit yok" diyor. STRK'nin aylık unlock'ları var. Büyük zincirlerin 2027'de yerel PQ getirmesi vault avantajını sıradanlaştırabilir.
- **Talep riski.** PQ özelliklerinin gerçek kullanımı çok küçük (Qubit Cats hacmi <1 ETH, BunkerPad ~2 coin).
- **Arc platform riski.** İzinli validatorlar, USDC blocklist, 2027'de olası PoS geçişi, kurumsal kitle, precompile maliyetinin bilinmemesi.
- **Kütüphane olgunluğu.** Denetimli bir tarayıcı PQ imzalayıcısı yok. Bu en büyük teknik risk.
- **Hukuk.** Türkiye'de lisans gerekliliği, Türkçe pazarlamanın "yetkisiz hizmet" sayılma ihtimali, MiCA'da büyük serilerin durumu.
- **"Hızlı mainnet" ile çoklu denetim takvimi arasındaki çatışma.** Denetim sürelerine ve maliyetlerine dair veri yok.

### 9.2 Kurucudan beklenen kararlar

1. **Konumlanma:** "İlk PQ launchpad" iddiasından vazgeçip "denetimli ilk PQ NFT launchpad'i / Arc-native PQ" konumlanmasını kabul ediyor musun?
2. **Ağ:** Arc'ın merkezileşme ve blocklist dezavantajlarını, NIST-final yerel doğrulayıcı avantajı karşılığında kabul ediyor musun? Yoksa flagship Base/Ethereum mu olmalı (doğrulayıcı denetimi tamamlanana kadar mainnet ertelenir)?
3. **Ürün sırası:** NFT-first ve token Faz 2 sırası onaylanıyor mu? Yoksa token modülü öne alınıp Solana'daki rakiplerle doğrudan rekabet mi edilecek?
4. **Şirket yapısı:** Türk şirketi ve SPK lisansı mı, yoksa yabancı bir şirket, coğrafi kısıtlama ve Türkçe pazarlamanın sınırlanması mı? Bu ürün sırasını doğrudan etkiliyor.
5. **Kurtarma modeli:** Guardian ve PQ ile iptal edilen rotasyon tasarımı UX açısından kabul edilebilir mi? Kurtarma tamamen kapalı olursa varlık kaybı riskini kullanıcı üstlenir.
6. **Admin modeli:** Kullanıcı varlıklarına dokunan kontratlar tamamen adminsiz olacak, upgrade yalnızca factory'de. Bu, hata durumunda kurtarma olmaması anlamına geliyor. Onaylanıyor mu?
7. **Bütçe:** İki denetim, denetim yarışması ve bug bounty için bütçe ayrılabiliyor mu?

### 9.3 Açık teknik sorular

- Arc precompile'ının gas maliyeti, ABI'si ve testnetteki durumu. Arc'ta 4337 EntryPoint ve P256 (0x100) desteği.
- Hegota ile EIP-8141/8051/8052/8355'in kesin durumu.
- Starknet PQ L1'in akıllı kontrat çalıştırıp çalıştırmayacağı, köprü ve geçiş prosedürü.
- FIPS 206'nın final tarihi (NIST CSRC'den kontrol edilmeli).
- Qubit Cats'teki WOTS+ varyantının multi-target zayıflıkları (formal inceleme gerekir).
- Rakiplerin kullanım metrikleri: Quantpad, qHOST, BunkerPad, bunker.markets.

---

## 10. Kaynaklar

**Piyasa ve anlatı**
- https://research.google/blog/safeguarding-cryptocurrency-by-disclosing-quantum-vulnerabilities-responsibly/
- https://eprint.iacr.org/2026/625
- https://www.theblock.co/news/regulation/2026-03-31-google-quantum-computing-earlier-395814
- https://www.coindesk.com/markets/2026/04/01/the-first-winners-of-the-quantum-crypto-debate-are-already-clear-and-some-of-them-are-up-50
- https://www.csoonline.com/article/4256210/nsa-urges-immediate-post-quantum-shift-after-ai-labs-report-cryptography-breakthroughs.html
- https://www.whitehouse.gov/wp-content/uploads/2026/12/Encryption-Statement.pdf
- https://www.ctvnews.ca/business/article/tech-companies-back-us-call-to-upgrade-encryption-systems-as-cybersecurity-fears-mount/
- https://news.bloomberglaw.com/california-brief/anthropic-says-cryptography-findings-pose-no-imminent-threat-1
- https://dev.to/alifar/anthropic-says-claude-mythos-preview-found-cryptography-implementation-weaknesses-2dhk
- https://phemex.com/news/article/anthropic-says-claude-traced-nist-curve-seeds-to-199798-timestamps-100198
- https://fortune.com/2026/12/04/bitcoin-zcash-surges-quantum-resistant-upgrade/
- https://www.tradingview.com/news/cointelegraph:7bdb6eede094b:0-strk-jumps-over-40-as-starknet-unveils-quantum-resistant-l1-plans-adds-nikita-bier/
- https://cointelegraph.com/news/strk-jumps-starknet-quantum-resistant-l1-nikita-bier
- https://coincentral.com/starknet-strk-price-surges-96-as-quantum-security-plans-fuel-investor-interest/
- https://www.tokenpost.com/news/investing/69562
- https://coinpaprika.com/news/strk-soars-40-day-starknet-races-beat-quantum
- https://bsc.news/news/starknet-strk-rises-46-quantum-resistance
- https://www.thecryptoupdates.com/starknet-plans-post-quantum-l1-as-strk-jumps-75/
- https://www.cryptotimes.io/2026/12/03/strk-price-jumps-52-as-starknet-founder-sets-out-post-quantum-l1-vision/
- https://www.htx.com/pt-pt/news/with-a-weekly-doubling-and-an-rsi-approaching-88-can-strk-st-OGeHdvqHr/
- https://cryptoslate.com/starknet-doubles-in-a-week-as-ethereum-exit-plan-ignite-2-billion-trading-frenzy/
- https://beincrypto.com/starknet-price-pullback-rally-token-unlock/
- https://en.bloomingbit.io/feed/news/125969
- https://finance.yahoo.com/markets/crypto/article/bitcoin-plunges-below-43000-as-quantum-computing-fears-mount-235705075.html
- https://cryptoslate.com/bitcoin-crashes-to-two-year-low-as-quantum-fears-mount-and-nearly-2-billion-in-crypto-bets-unravel/
- https://kucoin.com/news/flash/quantum-resistant-crypto-tokens-surge-strk-up-44-4-qtc-up-127-5

**Rakipler**
- https://quantpad.family/
- https://github.com/quantpadxyz/quantpad
- https://www.qhost.world/
- https://bunkerpad.fun/
- https://x.com/bunkermarkets
- https://x.com/pqsmoney/status/2128557257298436367
- https://x.com/pqcmarket/status/2108596098365616321
- https://launchonlam.com/
- https://www.qompute.online/
- https://qompute.wtf/
- https://rivotechnology.com/
- https://thequantuminsider.com/2026/02/03/01-quantum-quantum-resistant-blockchain-toolkit/
- https://www.bitrue.com/blog/what-is-posr-quantum-cat-pqc
- https://github.com/regitxx/qvault
- https://github.com/qvltmy/quantum-vault

**Qubit Cats**
- https://qubitcats.com/
- https://qubitcats.com/llms.txt
- https://qubitcats.com/api/state
- https://sourcify.dev/server/v2/contract/1/0x3fE0AcebC6dF928BC480f1a24811c4c216b95A59

**Arc**
- https://docs.arc.io/arc/concepts/post-quantum-security
- https://docs.arc.io/arc/concepts/execution-layer
- https://docs.arc.io/arc/references/connect-to-arc
- https://docs.arc.io/arc/references/contract-addresses
- https://github.com/circlefin/arc-node/issues/521
- https://www.circle.com/blog/circles-preparations-for-the-post-quantum-era
- https://www.circle.com/pressroom/circle-launches-arc-mainnet-an-economic-operating-system-for-the-internet
- https://6778953.fs1.hubspotusercontent-na1.net/hubfs/6778953/PDFs/quantum_paper.pdf
- https://www.theblock.co/news/ecosystems/2026-09-16-circle-launches-arc-mainnet-blackrock-and-visa-among-validators-mints-10-billion-arc-tokens-415250
- https://www.mitrade.com/insights/news/live-news/article-3-2094060-20260917
- https://github.com/ngjupeng/leash

**Ethereum ve EVM PQ**
- https://eips.ethereum.org/EIPS/eip-8051
- https://eips.ethereum.org/EIPS/eip-8052
- https://eips.ethereum.org/EIPS/eip-8355
- https://eips.ethereum.org/EIPS/eip-8141
- https://coinmarketcap.com/academy/article/ethereum-locks-eip-8141-into-2027-hegota-upgrade
- https://ethereum-magicians.org/t/frame-transactions-vs-schemedtransactions-for-post-quantum-ethereum/28056
- https://www.theblock.co/news/ecosystems/2026-09-08-ethereum-foundation-quantum-resistance-2029-413716
- https://ethereum.org/roadmap/security/
- https://raw.githubusercontent.com/ZKNoxHQ/ETHFALCON/main/README.md
- https://raw.githubusercontent.com/ZKNoxHQ/ETHDILITHIUM/main/README.md
- https://www.fireblocks.com/blog/post-quantum-signatures-ethereum-cheaper-gas
- https://ethresear.ch/t/sphincs-minus-efficient-stateless-post-quantum-signature-verification-on-the-evm/25165
- https://etherspot.io/blog/post-quantum-accounts-for-0-07-with-kohaku-gasless-ai-agent-payments-tokenized-treasury-on-ethereum/
- https://github.com/ZKNoxHQ/PQbeat

**Starknet**
- https://theblock.co/news/ecosystems/2026-10-22-starknet-community-backs-independent-post-quantum-layer-1-421885
- https://theblock.co/news/ecosystems/2026-12-03-starkware-pitches-quantum-resistant-vault-replace-ethereum-starknets-settlement-layer-449655
- https://coinmarketcap.com/academy/article/starkware-starknet-l1-quantum-ready-mainnet-q1-2027
- https://cryptobriefing.com/starkware-quantum-resistant-vault-starknet-settlement/
- https://github.com/OpenZeppelin/cairo-pq-verifiers
- https://github.com/starknet-innovation/bramble/issues/1141
- https://starkware.co/blog/the-architecture-advantage-starknets-quantum-readiness-roadmap/
- https://postquantum.com/security-pqc/starknet-post-quantum-l1/

**Diğer zincirler**
- https://algorand.co/blog/algorand-post-quantum-cryptography-roadmap
- https://algorand.co/blog/post-quantum-security-frequently-asked-questions
- https://solana.com/news/solana-is-going-post-quantum
- https://solana.com/news/quantum-readiness
- https://www.theblock.co/news/web3/2026-08-06-sui-post-quantum-signature-scheme-410968
- https://www.tokenpost.com/news/technology/64641
- https://qrindex.org/projects/quantum-resistant-ledger/
- https://github.com/monad-crypto/MIPs/pull/118
- https://www.spark.money/research/bitcoin-bip-360-quantum-resistant-address-format

**Kriptografi kütüphaneleri ve standartlar**
- https://raw.githubusercontent.com/paulmillr/noble-post-quantum/main/README.md
- https://www.npmjs.com/package/@noble/post-quantum
- https://openquantumsafe.org/liboqs/security
- https://nvd.nist.gov/vuln/detail/CVE-2026-22705
- https://csrc.nist.gov/pubs/fips/205/final
- https://www.encryptionconsulting.com/education-center/fn-dsa-fips-206/
- https://quantumsecuritydefence.com/insights/fips-206-fn-dsa/
- https://datatracker.ietf.org/doc/draft-prabel-cfrg-suf-hybrid-sigs/
- https://eprint.iacr.org/2023/1905
- https://eprint.iacr.org/2026/2046

**Güvenlik olayları**
- https://www.theblock.co/post/295029/pump-fun-post-mortem
- https://www.nccgroup.com/research/in-depth-technical-analysis-of-the-bybit-hack/
- https://www.blockaid.io/post/attack-report-ledger-connect-kit
- https://semgrep.dev/blog/2025/chalk-debug-and-color-on-npm-compromised-in-new-supply-chain-attack
- https://www.theblock.co/post/354067/curve-finances-front-end-targeted-in-dns-attack-on-website
- https://cryptobriefing.com/bonkfun-security-breach-report/
- https://blocksec.com/blog/when-safe-mint-becomes-unsafe-lessons-from-the-hype-bears-security-incident
- https://blocksecteam.medium.com/how-to-verify-a-signature-in-a-wrong-way-the-associationnft-case-5a913e9b8a1d
- https://www.halborn.com/blog/post/explained-the-akutars-nft-incident-april-2022
- https://www.theblock.co/post/356481
- https://www.kaspersky.com/blog/vulnerability-in-hot-cryptowallets-from-2011-2015/49943/
- https://www.coindesk.com/tech/2026/04/20/layerzero-blames-kelp-s-setup-for-usd290-million-exploit-attributes-it-to-north-korea-s-lazarus

**Pazar ve hukuk**
- https://cointelegraph.com/news/pumpfun-over-third-solana-q1-revenue-memecoin-slowdown
- https://blockchain.news/news/pump-fun-solana-revenue-q1-2026
- https://cryptorank.io/news/feed/ef301-are-nfts-dead
- https://www.legal500.com/intelligence/turkey/finance-and-banking/turkeys-crypto-asset-framework-in-2026-licensing-compliance-and-the-tax-question
- https://www.lexpera.com.tr/mevzuat/tebligler/kripto-varlik-hizmet-saglayicilarin-calisma-usul-ve-esaslari-ile-sermaye-yeterliligi-hakkinda-teblig-1
- https://www.mkk.com.tr/sites/default/files/2025-11/Kripto_Varlik_Hizmet_Saglayicilarin_Calisma_Usul_ve_Esaslari_ile_Sermaye_Yeterliligi_Hakkinda-Teblig.pdf
- https://pegahukuk.com/spk-iii-35-b-2-kripto-tebligi-2026-eksiksiz-hukuki-rehber/
- https://www.fma.gv.at/en/cross-sectoral-topics/markets-in-crypto-assets-regulation-micar/non-fungible-tokens-nfts/
- https://www.esma.europa.eu/sites/default/files/2025-10/Updated_Joint_ESAs_Factsheet_on_crypto-assets_LU_EN.pdf
- https://sec.gov/newsroom/speeches-statements/staff-statement-meme-coins
- https://decrypt.co/331528
