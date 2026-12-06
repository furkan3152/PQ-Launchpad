# PQ NFT Launchpad + Marketplace: Tasarım Planı (Robinhood Chain)

> Durum: yalnızca planlama. Bu belgede üretim kodu yok, sadece arayüz ve sözde kod var. Tarih: 2026-12-06.
> Belgedeki **tüm gas ve maliyet rakamları TAHMİNDİR**. "Ölçülmüş (QC)" etiketli olanlar Qubit Cats'in Ethereum ana ağındaki ölçümleridir. Gerçek değerler Robinhood Chain testnet'inde Foundry ile ölçülecek.
> Robinhood Chain ağ kimlikleri: üçüncü taraf kaynaklara göre mainnet 4663, testnet 46630. Bu değerler, veri erişilebilirliği (DA) modu, zaman damgası sınırları ve blockhash davranışı docs.robinhood.com/chain üzerinden ve testnet'te doğrulanacak (§12).

---

## 1. Özet

Robinhood Chain (Arbitrum Orbit tabanlı EVM L2) üzerinde kuantum sonrası (PQ) korumalı bir NFT launchpad'i ve buna bağlı kendi marketplace'imizi kuruyoruz. Qubit Cats'ten (QVault721) kod değil, mantık alıyoruz. Bu mantığın üç parçası var: NFT'yi kontrat tutar, varlığı yalnızca hash tabanlı bir imza hareket ettirir, işlemi herkes relay edebilir. Bunun üzerine yapısal bir değişiklik yapıyoruz. Token başına tek kullanımlık anahtar yerine **kullanıcı başına bir PQ hesabı** olacak. Bu hesap, tek ve değiştirilemez (immutable) bir `PQVault` kontratı içinde yaşar. Birçok NFT'ye ve bir ETH bakiyesine sahip olur ve tek bir tohumdan (seed) türetilen, durumlu (stateful) ve standart bir hash tabanlı imza şemasıyla yönetilir: **LMS, RFC 8554 / NIST SP 800-208**, `LMS_SHA256_M32_H10` + `LMOTS_SHA256_N32_W4`.

Hesabın kullanılmış yaprak indeksi (nonce) zincirde tutulur. Hesap açılışı 0. yaprakla sahiplik kanıtı (PoP) ister ve her anahtar taahhüdü zincirde tek bir hesaba aittir. ECDSA cüzdanın hesaba bağlanması (LINK) hem PQ imzası hem cüzdanın kendi onayını gerektirir. Satış gelirleri, mint gelirleri, telif (royalty) ve platform ücreti dahil tüm para PQ bakiyelerine yazılır ve yalnızca PQ imzasıyla çekilebilir. Böylece Qubit Cats'teki "kediyi değil parayı çalarlar" açığı kapanır.

Her kullanıcı bir **sıcak + soğuk hesap çifti** ile başlar. Sıcak hesabın bakiye ve NFT tavanı vardır; tavanı aşan her alacak otomatik olarak soğuk hesaba yönlenir (Vault Guard, MVP'de). Creator ve platform hesapları zorunlu olarak soğuktur. Kurtarma için zaman kilitli ayrı bir PQ kurtarma anahtarı vardır; kurtarma mesajları tamamen deterministiktir, bu yüzden kitin iki kez girilmesi yaprak yeniden kullanımına yol açmaz. Beta vault'unda **hibrit AND zorunludur**: her yetki yolu PQ imzasına ek olarak bir ECDSA ortak imzası ister, böylece denetlenmemiş doğrulayıcıdaki bir hata tek başına fon kaybettirmez. Hiçbir yolda klasik (ECDSA) arka kapı ya da admin yetkisi yok; ECDSA hiçbir zaman tek başına yetki vermez.

Launchpad, CREATE2 ile değiştirilemez ve sahipsiz ERC-721 koleksiyonları üreten bir fabrikadır. Varlıklar istendiği an normal ERC-721 veya ETH olarak kasadan çıkabilir; bu, OpenSea ve DeFi uyumluluğunu korur. Kasadan çıkış kalıcı provenance kaydı bırakır. Gelecek sürüme geçiş, klasik pencereye uğramadan PQ imzalı `MIGRATE` ile doğrudan vault'tan vault'a yapılır. Harici denetim ertelendiği için kontratlar küçük, değiştirilemez ve admin'siz tutulur. ECDSA ile vault'a giren tüm ETH (mevduat, alım, mint) **global bir TVL tavanına** tabidir; bu, self-dealing ile tavanın aşılmasını engeller. Test ağırlıklı olarak resmi test vektörlerine, diferansiyel testlere ve invariant fuzz'a dayanır.

**Ne PQ, ne klasik?**

| Bileşen | Durum | Açıklama |
|---|---|---|
| Kasadaki NFT'lerin sahipliği | **PQ** (beta'da PQ **ve** ECDSA) | Yalnızca hesabın LMS imzası (veya PQ kurtarma anahtarı) hareket ettirir; beta'da ayrıca ECDSA ortak imzası gerekir, ama ECDSA tek başına hiçbir şey yapamaz |
| PQ hesap ETH bakiyeleri, satış geliri, mint geliri, royalty, platform ücreti | **PQ** | Çekim yalnızca PQ imzasıyla |
| Hesap anahtar değişimi (rotasyon), kurtarma, v2'ye göç | **PQ** | Hash tabanlı imzalar, zaman kilidi; göç vault'tan vault'a doğrudan |
| Kullanıcıların ECDSA cüzdanları (MetaMask, Robinhood Wallet) | Klasik | Kasaya girene kadar ve kasadan çıktıktan sonra |
| Kasadan çıkarılmış (unvault) NFT'ler, çekilmiş ETH | Klasik | Normal ERC-721 / ETH; arayüzde "kuantum korumasından çıkıyor" uyarısı |
| Girişler: mint ödemesi, `buyWithETH` ödemesi, `depositETH`, allowlist uygunluğu (`msg.sender`), LINK'in cüzdan onayı | Klasik | Para kasaya varana kadar ECDSA'ya bağlı. Kurbanın ECDSA anahtarını kıran bir kuantum saldırganı, cüzdanı kendi PQ hesabına yeniden bağlayıp **gelecekteki** girişleri (mint, alım) kendine yönlendirebilir. Kasadaki mevcut varlıklara dokunamaz. |
| Robinhood Chain sequencer'ı, zincir sahibi / ArbOS yükseltme anahtarları, L1 rollup kontratları, köprü | Klasik | Zincir yükseltmesi her durumu değiştirebilir; en büyük artık güven noktası |
| Veri erişilebilirliği (rollup blob DA veya AnyTrust/DAC) | Klasik | Doğrulanacak. AnyTrust/DAC ise komite imzaları ek bir klasik güven noktasıdır |
| L1 delayed inbox üzerinden zorla dahil etme (force inclusion) | Klasik | L1 ECDSA işlemi gerektirir |
| Web imzalayıcının dağıtımı (TLS sertifikası, DNS, CDN, npm) | Klasik | Pratikteki en zayıf halka (bkz. §9) |
| Passkey (WebAuthn PRF) senkronizasyonu (iCloud/Google) | Klasik | Kolaylık katmanı; birincil yedek sayılmaz |
| OpenSea/Blur üzerinden ödenen royalty'ler | Kısmen | Royalty ayırıcıya gelir, PQ hesaba süpürülür; yalnızca creator fee'yi **ödeyen** pazaryerlerinde geçerli (OpenSea dahil büyük pazarlar bunu isteğe bağlı tutuyor) |
| Metadata (IPFS/Arweave), relayer gas cüzdanı, reveal rastgeleliği | Klasik | Bütünlük hash ile korunur, erişilebilirlik ve rastgelelik klasik |

---

## 2. Qubit Cats'ten aldıklarımız / değiştirdiklerimiz / eklediklerimiz

| Konu | Qubit Cats (QVault721) | Bizim kararımız | Tür |
|---|---|---|---|
| Saklama modeli | Kontrat NFT'yi tutar, sahip bir commitment ile temsil edilir | Aynı: vault NFT'yi tutar, sahip bir PQ hesabıdır | **Aldık** |
| İmza doğrulama | Özel Keccak WOTS+ (n=32, w=16, 67 zincir), tamamen zincir üstünde | Standart LMS (RFC 8554, SHA-256 precompile). Keccak WOTS+ yalnızca yedek plan | **Değiştirdik** |
| Herkes relay edebilir | Var | Var. Ücret, relayer ve minGas imzaya bağlı | **Aldık + geliştirdik** |
| Domain ayrımlı digest (chainid, kontrat, aksiyon, durum) | Var | Var. Ayrıca hesap, anahtar dönemi (epoch), yaprak, deadline, `supersedes` ve ops hash'i bağlanır | **Aldık + genişlettik** |
| "Geçerli imza asla boşa gitmez" (`list()` her zaman yeniden anahtarlar) | Var | Genel invariant I5: tüm ön koşulları geçen geçerli PQ imzası nonce'u tüketir; ön koşullardan biri tutmazsa tx bütünüyle revert eder ve hiçbir şey tüketilmez | **Aldık, genelleştirdik** |
| Hash ön görüntüsüyle iptal (`cancelSecret`) | Var | Var. Her listing için ayrı PRF türevli sır, `listingId` ile eşlenir | **Aldık** |
| Unvault'ta `onERC721Received` çağrılmaz | Var | Aynı (`transferFrom`) + kod içeren hedef için istemci uyarısı | **Aldık** |
| Owner, upgrade ve pause yok | Var | Aynı. Ek olarak hiçbir klasik "halt" anahtarı da yok; olay müdahale planı zincir dışı (§9.3) | **Aldık, sıkılaştırdık** |
| Anahtar birimi | Token başına tek kullanımlık anahtar | Kullanıcı başına hesap ve LMS ağacı (1.024 imza/ağaç), toplu (batch) işlem | **Değiştirdik** |
| Satış geliri ve ücretler | ECDSA `credit`, `withdrawTo` ECDSA ile | Tümü PQ bakiyesine, çekim PQ imzasıyla | **Değiştirdik (zayıflık 1)** |
| Unvault edilmiş token | Düz ERC-721 + `everUnvaulted` | Düz ERC-721 (hibrit gereği) + kalıcı `everLeft` bayrağı + dürüst etiket | **Aldık, etiketledik (zayıflık 2)** |
| Seed saklama | Rapora göre localStorage'da düz metin + JSON yedek, token başına 64 anahtar | Hiçbir zaman düz metin yok: Argon2id + ≥8 kelimelik üretilmiş parola, passkey sarma, kağıt kurtarma kiti | **Değiştirdik (zayıflık 3)** |
| Eski yedekle imzalama tuzağı / kayıp yedek | Anahtar sızar veya varlık sonsuza dek donar | Nonce zincirde; skip-ahead; geri yükleme kuralı; deterministik kurtarma; ayrı PQ kurtarma anahtarı | **Değiştirdik (zayıflık 4)** |
| `buy()` alıcıyı bağlamıyor | Kopyalanabilir bekleyen alım | Alıcı hesabı `linkedAccount[msg.sender]` (PQ imzası + cüzdan onayıyla LINK), `listingId` + kesin fiyat | **Değiştirdik (zayıflık 5)** |
| Tek koleksiyon, denetimsiz, kurtarma yok | — | Launchpad fabrikası, global TVL tavanı, zorunlu hibrit beta, kapsamlı test planı, kurtarma | **Ekledik (zayıflık 6)** |
| Hesap açılışı | — | 0. yaprakla sahiplik kanıtı; `keyCommit → accountId` tekil | **Ekledik** |
| Teklif/bid | Yok | Kilitli PQ bakiyesiyle teminatlı teklifler (v1.1) | **Ekledik** |
| Sıcak/soğuk hesap, Vault Guard | Yok | Sıcak hesap tavanı, fazlası otomatik soğuk hesaba; soğukta çıkış gecikmesi + kurtarma anahtarı vetosu | **Ekledik** |
| Hibrit AND modu | Yok | Beta'da **zorunlu**: PQ imzası **ve** ECDSA ortak imzası; cosigner 0'a çekilemez | **Ekledik** |
| Royalty | Yok | Vault içi satışlarda zorunlu, koleksiyon başına sabit (≤%10); dış pazarlarda ayırıcı kontrat | **Ekledik** |
| Provenance | `everUnvaulted` | `pqNative` ("doğuştan kasada") + `everLeft` + `migrated` + canlı "şu an kasada" niteliği | **Ekledik** |
| Sürüm göçü | Yok | PQ imzalı `MIGRATE`: v1 vault'tan v2 vault'a doğrudan, klasik pencere olmadan | **Ekledik** |
| Çok zincirlilik | `GENESIS_CHAIN_ID` | CREATE2 ile aynı adresler, zincir başına ayrı anahtar ağaçları, chainid bağlama | **Ekledik** |

---

## 3. PQ hesap modeli ve imza şeması

### 3.1 Karar: tek vault içinde kullanıcı başına hesap (sıcak + soğuk çift)

| | Token başına (QC) | **Hesap başına (seçilen)** |
|---|---|---|
| Yedeklenecek şey | Token başına anahtar durumu | Tek ana seed + ayrı kurtarma seed'i |
| ETH PQ altında | Hayır | **Evet** |
| N işlem için imza | N | **1 (batch, en fazla 16 op)** |
| Teklif/bid | Mümkün değil | **Mümkün (kilitli bakiye)** |
| Anahtar sızarsa etki | 1 token | Sıcak hesapta: en fazla sıcak tavan (`HOT_BALANCE_CAP` + `HOT_NFT_CAP`). Soğuk hesapta: çıkış gecikmesi + kurtarma vetosu |

Hesaplar her kullanıcı için ayrı bir ERC-4337 cüzdanında değil, tek bir singleton `PQVault` kontratında tutulur. Böylece kod tabanı küçük kalır, proxy olmaz ve kullanıcı başına kontrat dağıtımı gerekmez.

**Sıcak/soğuk çift:** Onboarding aynı masterSeed'den (farklı `accountSalt`) bir soğuk hesap ve bir sıcak hesap açar. Sıcak hesabın kimliği, `guardAccount` olarak soğuk hesabı commit eder.
- **Sıcak hesap:** Listeleme, alım, teklif ve anlık çekim yapabilir. `balance ≤ HOT_BALANCE_CAP` (ör. 0,25 ETH) ve NFT sayısı ≤ `HOT_NFT_CAP` (ör. 10) tutulur. Bu tavanları aşacak her alacak (satış geliri, iade, mint, alım, mevduat) **revert etmeden** `guardAccount`'a yazılır (Vault Guard).
- **Soğuk hesap:** Değer hareket ettiren her op kuyruğa girer (`exitDelay`). Alım, satım, teklif ve listeleme yapamaz.
- **Creator hesabı ve `PLATFORM_ACCOUNT` zorunlu olarak soğuktur.** Fabrika ve vault bunu kontrol eder (§4.5, §4.2).

### 3.2 Şema seçimi ve gerekçe

**v1: LMS (RFC 8554 / NIST SP 800-208), `LMS_SHA256_M32_H10` + `LMOTS_SHA256_N32_W4`.**

- **Neden bu şema:** Harici denetim olmadığı için doğruluğu dışarıdan kanıtlanabilen bir şemaya ihtiyacımız var. LMS standarttır; NIST ACVP test vektörleri mevcuttur ve bağımsız referans implementasyonları (Cisco hash-sigs, BouncyCastle) diferansiyel test ve bilinen-cevap (KAT) üretimi için kullanılabilir. RFC 8554 Ek F vektörleri HSS (L=2) biçiminde ve farklı parametrelerle olduğu için doğrudan değil, ayrıştırılarak kullanılır (§10). Doğrulayıcı yaklaşık 150 satırdır ve hash çağrılarında I, q, i, j "tweak"lerini standart olarak içerir, bu da çoklu hedef saldırılarına karşı koruma sağlar.
- **Maliyet (tahmin):** Yaklaşık 67 zincir × ortalama 7,5 SHA-256 çağrısı (~500) + 10 ağaç hash'i, SHA-256 precompile (0x02) ile; çağrı başına yaklaşık 200–230 gas. L2 yürütmesi ortalama yaklaşık 130–180k gas. En kötü durum digest'inde ~1.000 çağrı (~250k) olur ve minGas buna göre hesaplanır.
- **İmza boyutu:** 4 (q) + 4 (otsType) + 32 (C) + 67·32 (y) + 4 (lmsType) + 10·32 (yol) = **2.508 bayt**.
- **Dürüst etiket:** "NIST SP 800-208 LMS algoritmasını kullanır." SP 800-208 FIPS doğrulaması için durumun donanım modülünde yönetilmesini ister ve biz tarayıcıda yönetiyoruz. Bu yüzden "FIPS doğrulanmış" veya "NIST uyumlu ürün" denmeyecek.

**Değerlendirilip ertelenen alternatifler:**

| Seçenek | Neden v1 değil |
|---|---|
| Keccak WOTS+ XMSS tarzı ağaç (QC çekirdeği + yaprak tweak'i) | Daha ucuz (~50–60k doğrulama, tahmin) ama standart dışı ve resmi vektörü yok. **Yedek plan:** ölçülen LMS maliyeti kabul edilemezse geçilecek. |
| SLH-DSA (FIPS 205), tam parametreler | Solidity'de büyük ve pahalı (poqeth: SPHINCS+ için ~11,6M gas). |
| SLH-DSA-SHA2-128-24 (taslak SP 800-230, "SPHINCS-minus") | Durumsuz (stateless) olduğu için tüm yaprak yeniden kullanım tuzaklarını ortadan kaldırır (~3,9 KB, ~142k gas, raporlanan). Ama kod yeni ve incelenmemiş, standart da taslak. **v2 hedefi**, ayrı bir vault sürümü olarak; göç `MIGRATE` ile. |
| ML-DSA / Falcon (ZKNOX vb.) | ~1,2M–4,8M gas, büyük lattice kodu. Robinhood Chain Stylus açarsa veya precompile gelirse v2 adayı. |

### 3.3 Anahtar türetme

```
masterSeed     = 32 B CSPRNG (bağımsız entropi; ASLA ECDSA imzasından veya EVM mnemoniğinden türetilmez)
recoverySeed   = AYRI 32 B CSPRNG (yalnızca kağıt/çevrimdışı kurtarma kiti)

treeNonce      = rastgele 32 B, her yeni ağaç için; ROTATE/hesap açma olayında zincire yazılır
                 (cihaz devri ROTATE'inde deterministik: PRF(masterSeed, "takeover", chainId, keyEpoch, q, deviceId))
SEED(tree)     = HKDF(masterSeed, "pqlp/v1/main", chainId, vault, accountSalt, keyEpoch, treeNonce)
I(tree)        = trunc16(keccak("pqlp/v1/I", chainId, vault, accountSalt, keyEpoch, treeNonce))   // anahtar başına benzersiz (RFC 8554 gereği)
keyCommit      = keccak(DOMAIN_K, I, T[1], LMS_TYPE, LMOTS_TYPE)
C (randomizer) = HMAC(SEED, "C" ‖ q ‖ digest)        // deterministik: aynı niyet = aynı bayt

// kurtarma tarafı: TAMAMEN deterministik (journal olmadığı için)
RSEED(rEpoch)  = HKDF(recoverySeed, "pqlp/v1/recovery", chainId, vault, accountId, rEpoch)
recoveredMaster(keyEpoch) = HKDF(recoverySeed, "pqlp/v1/recovered-master", chainId, vault, accountId, keyEpoch)
recoveredTreeNonce        = PRF(recoverySeed, "recovered-tree", chainId, vault, accountId, keyEpoch)
nextRecoveryCommit        = keyCommit(RSEED(rEpoch + 1))
```

- **Zincir başına anahtar:** chainId ve vault adresi türetmeye girer. Aynı seed başka zincirde tamamen farklı bir ağaç üretir, dolayısıyla çok zincirli yapı yaprak yeniden kullanımına yol açamaz.
- **Hesap başına anahtar:** `accountSalt` (sıcak/soğuk her hesap için farklı) türetmeye girer. Aynı seed'den açılan iki hesap asla aynı ağacı paylaşmaz.
- **Ağaç başına benzersiz I:** I tüm kullanıcılar arasında paylaşılmaz.
- **Yedekten yeniden kurulabilirlik:** Ağaç = masterSeed + zincirdeki `treeNonce`. Rotasyondan sonra yedek dosyasını güncellemek gerekmez.
- **Kurtarma determinizmi:** Kurtarma mesajının her alanı (yeni ana anahtar, treeNonce, sonraki kurtarma taahhüdü) yalnızca recoverySeed ve zincirdeki durumdan türetilir. Kit iki cihazda veya çökme sonrası yeniden girilse bile aynı yaprakta **bayt bayt aynı** mesaj oluşur (§5.10). Kurtarma sonrası ana anahtar kitten türetildiği için istemci hemen yepyeni rastgele bir masterSeed'e `ROTATE` yapar ve isteğe bağlı olarak yeni bir kit üretir (`SET_RECOVERY`).
- **Yasak türetmeler (spesifikasyonda yazılı):** MetaMask imzasından anahtar türetmek ("kilidi açmak için imzala") ve EVM mnemoniğini yeniden kullanmak. İkisi de PQ güvenliğini ECDSA seviyesine indirir.

### 3.4 Nonce kuralları (zincir üstü)

```
require(h.keyEpoch == acct.keyEpoch)
require(h.q >= acct.nonce)                 // skip-ahead serbest
require(h.q < 1023 || op == ROTATE)        // son yaprak (1023) yalnızca ROTATE'e ayrılmış
require(block.timestamp <= h.deadline)     // süresi geçmişse REVERT; yaprak tüketilmez (imza zaten bir daha geçerli olamaz)
... ortak imza + doğrulama ...
oldNonce = acct.nonce; acct.nonce = h.q + 1
```

- **Skip-ahead:** Önceki yapraklarda inmemiş imzalar, ileri bir yaprak indiğinde kalıcı olarak geçersiz olur.
- **`supersedes` (niyet idempotentliği):** Yeniden deneme veya niyet değişikliği yeni bir yaprakta imzalanır ve `supersedes = eskiQ` alanını taşır. Zincirde `oldNonce <= h.supersedes` değilse, yani eski imza zaten inmişse, yeni op hiçbir şey yapmadan nonce'u tüketir (`OpSuperseded`). Bu, çift ödeme ve çift çekimi engeller.
- **En fazla deadline:** Normal op'larda `MAX_DEADLINE = 30 dk` (sabit). `deadline = 0` ("sonsuz") yok. Kurtarma mesajları deadline taşımaz; deterministik, idempotent ve `keyEpoch`'a bağlıdırlar (§5.10).
- **Süresi dolan op yaprağı yakmaz:** Süresi dolmuş imza revert eder. Bu sayede imzayı gören biri onu geç göndererek yaprağı (özellikle 1023'teki ROTATE'i) yakamaz.
- **Eski ağaca dönüş yasak:** `usedKeyCommit[keyCommit]` global ve kalıcıdır, mevcut ağacı da kapsar. Kullanılmış bir ağaç bir daha kurulamaz (kurtarma dahil).
- **Rotasyon sahiplik kanıtı ister:** `ROTATE(newKeyCommit, newTreeNonce)` op'u, yeni ağacın 0. yaprağıyla imzalanmış ikinci bir imzayı (rotasyon digest'i üzerinden) içerir. Yeni ağaçta nonce 1'den başlar. İstemci de göndermeden önce yeni ağacın imzalayıp doğrulayabildiğini yerel olarak test eder. Rotasyon %50 kullanımda önerilir, %80'de zorunlu hale gelir.
- **`nextKeyCommit` başka op'lara gömülemez.** Rotasyon yalnızca açık bir ROTATE op'uyla yapılır ve imzalayıcı arayüzü bunu kırmızı uyarıyla gösterir.

### 3.5 İstemci tarafı "bir yaprağa tek imza" disiplini

LMOTS'ta aynı yaprakla iki farklı mesaj imzalamak sahteciliğe izin verir. Zincir bunu engelleyemez, istemcinin engellemesi gerekir:

1. **Write-ahead journal:** `(chainId, accountId, keyEpoch, q) → tam imzalı bayt` imza imzalayıcıdan çıkmadan **önce** yazılır (IndexedDB, ayrıca OPFS'te ikinci kopya). Aynı q için farklı bir digest imzalanmaz. Yeniden deneme her zaman aynı baytları yeniden yayınlar.
2. **Tek imzalayıcı örneği:** "Yaprak ayır + imzala" bölümü Web Locks API ile özel kilit altında yürür (SharedWorker'ın olmadığı tarayıcılarda da çalışır); BroadcastChannel ile tek aktif sekme zorlanır. Birden çok sekme ve PWA aynı yaprağı alamaz.
3. **Bekleyen yaprak sınırı:** İmzalayıcı, zincirde inmemiş en fazla `K = 8` yaprak taşır. Her imzadan önce zincirdeki `keyEpoch` ve `nonce` okunur; epoch değişmişse imzalayıcı durur ve "bu cihazda devral" ister.
4. **Journal yoksa (geri yükleme, yeni cihaz, depolama silinmesi):** Normal bir yaprak asla imzalanmaz. Önce cihaz devri yapılır (bkz. §7.3): `q = max(zincir nonce, relayer günlüğü yüksek suyu) + 32` (32 > K). Relayer'ın "rezervasyon yok" cevabı **asla kanıt sayılmaz**, yalnızca nezaket kontrolüdür.
5. **Ücret artırma veya niyet değişikliği** her zaman yeni yaprak + `supersedes` ile yapılır.
6. **Tek aktif cihaz** modeli: ikinci bir cihaz devralma (takeover) yapar ve eski cihazın ağacı ölür.
7. **Hibrit ortak imza** istemcide, PQ imzası serbest bırakılmadan önce doğrulanır.
8. **Depolama kalıcılığı:** Açılışta `navigator.storage.persist()` istenir. iOS'ta Safari ITP, ana ekrana eklenmemiş sitelerin verisini 7 gün kullanılmayınca siler; bu yüzden iOS'ta **PWA kurulumu zorunludur** ve kurulmadan hesap açılmaz. Depolama silinmesi algılanırsa (journal işaretçisi kayıp) imzalayıcı otomatik devralma moduna geçer. Her devralma ~33 yaprak harcar; ağaç bütçesi arayüzde gösterilir ve sık silinme görülürse uyarı verilir.

### 3.6 Mesaj bağlama

```
struct OpHeader {
  uint32  keyEpoch; uint32 q; uint32 supersedes;   // supersedes = type(uint32).max → yok
  uint64  deadline;       // block.timestamp tabanlı (Arbitrum'da block.number L1 tahminidir)
  uint32  minGas;
  address relayer;        // relayerFee > 0 ise != 0 olmalı
  uint96  relayerFee;     // ≤ MAX_RELAYER_FEE (sabit), yalnızca başarıda ödenir
}
digest = keccak256(abi.encode(
  DOMAIN_OP /* keccak("PQLP.Vault.v1.op") */, block.chainid, address(vault),
  accountId, keyEpoch, q, supersedes, deadline, minGas, relayer, relayerFee,
  keccak256(abi.encode(ops))))
LMS imzası digest'i imzalar (içeride Q = H(I‖q‖D_MESG‖C‖digest)).
Hibrit mod: cosigner, EIP-712 PQOp{digest} üzerine ECDSA imzası atar (low-s zorunlu; ERC-1271 kontrat cosigner'ı v1'de yok).
Geçersiz veya eksik ortak imza → tx REVERT (nonce tüketilmez).
```

Doğrulayıcı sıkı ayrıştırır: tam imza uzunluğu, sabit `lmsType`/`otsType`, imza içindeki q'nun `h.q` ile eşitliği ve precompile başarısı/dönüş verisi kontrol edilir. Fazladan bayt veya kısaltma reddedilir.

### 3.7 Hesap kimliği ve açılış

```
accountId = keccak(DOMAIN_ACC, chainid, vault, keyCommit0, treeNonce0, recoveryCommit0,
                   recoveryDelay, exitDelay, cosigner0, recoveryCosigner, guardAccount, accountSalt)
openPoP   = LMS imzası, ağacın 0. yaprağıyla, şu digest üzerine:
            keccak(DOMAIN_OPEN, chainid, vault, accountId, linkWallet)
```

- **Sahiplik kanıtı (PoP) zorunludur.** `openAccount` 0. yaprakla imzalanmış PoP'u doğrular; hesabın nonce'u 1'den başlar.
- **`keyCommit → accountId` tekildir** (`accountOfKey`). Kurbanın keyCommit'iyle ikiz hesap açılamaz, çünkü saldırgan PoP üretemez. PoP olmadan kök "işgali" (squatting) de mümkün değildir.
- **Atomik bağlama:** `linkWallet != 0` ise `msg.sender == linkWallet` zorunludur ve `linkedAccount[msg.sender]` aynı tx'te ayarlanır. PoP `linkWallet`'ı içerdiği için kopyalanan açılış tx'i başka bir cüzdana bağlanamaz. Relay edilen açılışlarda `linkWallet = 0` kullanılır.
- Kimlik tüm parametreleri commit eder. `exitDelay`, `guardAccount` ve `recoveryCosigner` değiştirilemez (kimliğin parçası).
- İstemci, indexer ve arayüz hesapları **yalnızca accountId ile** çözer; keyCommit veya adres üzerinden "keşif" yapılmaz.
- İç paketleme için her hesaba açılışta `uint64 accountIndex` atanır (§4.2).

---

## 4. Kontratlar

Genel ilkeler: hepsi **değiştirilemez**. Owner, upgrade, pause, rescue ve kullanıcı varlıkları üzerinde admin yolu yok. Klasik "halt" anahtarı da yok. Beta güvenliği sabit tavanlar, zorunlu hibrit AND ve sunset zaman damgasıyla sağlanır. Tavan artırmak yeni bir vault sürümü dağıtımı demektir; kullanıcılar varlıklarını PQ imzalı `MIGRATE` op'uyla doğrudan v1 vault'tan v2 vault'a taşır (§5.11), klasik pencereye uğramaz. Dağıtım, deterministik bir CREATE2 dağıtıcısıyla (CreateX, dağıtıcıya korumalı salt) yapılır ve gelecekte diğer EVM zincirlerinde aynı adresleri verir. v1'de köprü yok.

| # | Kontrat | Sorumluluk | Boyut hedefi |
|---|---|---|---|
| 1 | `LMSVerifier` | Saf, durumsuz doğrulama. ERC-7913 tarzı arayüz | ~150 satır |
| 2 | `PQVault` | Hesaplar, ETH defteri, NFT saklama, execute, marketplace, kuyruk, kurtarma, göç | ~900–1.100 satır |
| 3 | `CollectionFactory` | CREATE2 ile tam bytecode koleksiyon dağıtımı, kayıt | ~100 satır |
| 4 | `PQCollection721` | Solady/OpenZeppelin ERC-721 + fazlar, mint, reveal, ERC-2981, ödeme emaneti | ~300 satır kendi kodumuz |
| 5 | `RoyaltySplitter` | Koleksiyon başına. Pasif `receive()` + izinsiz `sweep()` → creator PQ hesabı | ~30 satır |

**24 KB kod boyutu sınırı:** Internal fonksiyonlar ve "iç kütüphaneler" bytecode'a gömüldüğü için sınırı aşmaya yardımcı olmaz. Plan:
1. Önce Robinhood Chain'in `MaxCodeSize` değeri doğrulanır ve gerçek boyut ölçülür.
2. Aşılırsa, durumsuz mantık (ücret/royalty hesabı, listing paketleme, kuyruk kodlaması, ops çözücü) **harici, değiştirilemez, deploy anında bağlanan public kütüphanelere** taşınır (delegatecall). Bu kütüphaneler kendi durumu olmayan, selfdestruct içermeyen kodlardır. Tüm durum ve yetki vault'ta kalır, invariant'lar değişmez.
3. Bu yetmezse vault ayrı kontratlara (ör. `Market`, `RecoveryQueue`) bölünür. Bu durumda yetki sınırları ve I1–I11 yeniden tasarlanır ve ayrı bir spesifikasyon turu yapılır. Bu yol son çaredir.

### 4.1 `LMSVerifier`

```solidity
interface ILMSVerifier {
  // ERC-7913 tarzı: key = abi.encode(I, T1); başarılıysa MAGIC döner
  function verify(bytes calldata key, bytes32 digest, bytes calldata sig) external view returns (bytes4);
  function verifyQ(bytes calldata key, bytes32 digest, bytes calldata sig, uint32 expectedQ) external view returns (bool);
}
```

### 4.2 `PQVault` durum değişkenleri

```solidity
struct PendingRecovery { bytes32 newKeyCommit; bytes32 newTreeNonce; address newCosigner;
                         bytes32 nextRecoveryCommit; uint64 eta; bool cosigned; }
struct Account {
  bytes32 keyCommit;      uint32 keyEpoch;   uint32 nonce;
  bytes32 recoveryCommit; uint32 recoveryNonce; uint32 recoveryEpoch;
  uint32  recoveryDelay;  uint32 exitDelay;  // exitDelay sabit (kimlikte); 0 = sıcak
  address cosigner;       // hibrit AND; beta vault'unda asla 0 olamaz
  address recoveryCosigner; // kurtarma yolunun ECDSA ortağı (kimlikte)
  uint64  guardAccountIdx;  // sıcak hesap için Vault Guard hedefi (soğuk hesap)
  uint32  marketGen;      // yalnız kurtarmada artar → listing/teklifleri öldürür
  uint32  queueEpoch;     // veto/kurtarmada artar → kuyruktaki op'ları öldürür
  bool    frozen;         // soğuk hesapta kurtarma başlatılınca; yalnız kurtarma sonlanınca kalkar
  uint16  nftCount;       // sıcak NFT tavanı için
  uint128 balance;        uint128 locked;
  uint128 userDeposited;  // hesap başına mevduat tavanı muhasebesi
  PendingRecovery pending;
}
mapping(bytes32 => Account) accounts;
mapping(uint64 => bytes32) accountIdOf;    mapping(bytes32 => uint64) accountIndex;
mapping(bytes32 => bytes32) accountOfKey;  // keyCommit → accountId (tekil)
mapping(bytes32 => bool) usedKeyCommit;    // global, kalıcı
mapping(address => bytes32) linkedAccount; // PQ imzası + cüzdan onayıyla
// token durumu tek slotta: holderIdx(8) | tokenNonce(8) | flags(pqNative, everLeft, migrated)
mapping(address => mapping(uint256 => uint256)) tokenState;
// Listing 3 slot: [col(20)|tokenId(4)|tokenNonce(4)|marketGen(4)] [sellerIdx(8)|price(16)|expiry(5)|royaltyBps(2)] [cancelHash(32)]
mapping(uint256 => Listing) listings;  uint256 listingCounter;
mapping(address => mapping(uint256 => uint256)) activeListingOf;
mapping(uint256 => Offer) offers;      uint256 offerCounter;       // v1.1
mapping(bytes32 => mapping(uint256 => Queued)) queue;              // soğuk hesaplar
mapping(address => uint256) relayerCredit;                         // pull
uint256 totalHeld;   // Σbalance + Σlocked + ΣrelayerCredit; iç muhasebe, address(this).balance değil
// sabitler: PLATFORM_FEE_BPS, PRIMARY_FEE_BPS, MAX_ROYALTY_BPS=1000, MIN_PRICE, MAX_PRICE,
//           ACCOUNT_DEPOSIT_CAP, GLOBAL_TVL_CAP, HOT_BALANCE_CAP, HOT_NFT_CAP,
//           MIN_EXIT_DELAY, MIN_RECOVERY_DELAY, COSIGLESS_RECOVERY_DELAY,
//           MAX_RELAYER_FEE, MAX_DEADLINE, SUNSET_TS, BETA_REQUIRE_COSIGNER = true,
//           PLATFORM_ACCOUNT (constructor içinde PoP ile açılır, soğuk), FACTORY, VERIFIER
```

- Koleksiyon token id'leri fabrika koleksiyonlarında sıralı ve `uint32` sınırındadır; bu, listing'in 3 slota paketlenmesine izin verir.
- Vault'ta **`receive()` / `fallback` yok**. ETH yalnızca isimli ödenebilir fonksiyonlarla girer.
- **`PLATFORM_ACCOUNT` tavuk-yumurta sorunu yok:** Vault constructor'ı platform hesabını (soğuk, kurtarmalı, PoP'lu `AccountInit` argümanıyla) **aynı dağıtım tx'inde** açar. Platform hesabı olmadan vault hiç var olamaz.

### 4.3 `PQVault` arayüzü

```solidity
interface IPQVault {
  // --- hesap
  function openAccounts(AccountInit[] calldata inits, bytes[] calldata pops) external payable; // ≤2 (soğuk + sıcak), PoP zorunlu; isteğe bağlı ilk mevduat
  function execute(bytes32 acct, OpHeader calldata h, Op[] calldata ops,
                   bytes calldata lmsSig, bytes calldata rotatePoP, bytes calldata cosig) external; // herkes gönderebilir
  function confirmLink(bytes32 acct) external;   // msg.sender = bağlanacak cüzdan; bekleyen LINK'i onaylar
  function unlink() external;                    // msg.sender kendi bağlantısını her an kaldırabilir
  // --- imzasız girişler (yalnızca değer ekler; hedef hesap var olmalı; ECDSA ETH girişleri GLOBAL_TVL_CAP'e tabi)
  function depositETH(bytes32 acct) external payable;                         // hesap + global tavan, sunset'e tabi
  function depositNFT(address col, uint256 id) external;                      // msg.sender sahip/onaylı; linkedAccount[msg.sender]'a
  function depositNFTTo(address col, uint256 id, bytes32 acct) external;      // açık hediye yolu, ayrı selector
  function buyWithETH(uint256 listingId, uint128 price) external payable;     // alıcı = linkedAccount[msg.sender]
  function buyWithETHFor(uint256 listingId, uint128 price, bytes32 acct) external payable; // açık hediye
  function recordMint(uint256 firstId, uint32 qty, bytes32 acct) external;    // yalnız FACTORY.isCollection(msg.sender), aynı tx'te
  function creditFromCollection(bytes32 creatorAcct, uint128 platformPart) external payable returns (bool accepted); // tavan doluysa false, revert etmez
  // --- göç girişi (v2 için şablon; v1'de yalnız arayüz)
  // --- izinsiz, değer çalamayan yardımcılar
  function cancelBySecret(uint256 listingId, bytes32 secret) external;       // yaprak harcamaz
  function finalizeRecovery(bytes32 acct) external;                           // eta sonrası herkes
  function executeQueued(bytes32 acct, uint256 qid) external;                 // gecikme sonrası herkes
  function reclaimExpiredOffer(uint256 offerId) external;                     // v1.1; iade alıcının PQ bakiyesine
  function claimRelayerCredit() external;
  // --- kurtarma anahtarı yolu (kurtarma ağacıyla imzalı, deterministik)
  function recover(bytes32 acct, uint32 r, bytes calldata recoverySig, bytes calldata recoveryCosig) external;
}
```

**Op türleri:** `LINK(wallet)` (cüzdanın onayı gerekir, aşağıya bkz.) · `TRANSFER_NFT(col,id,toAcct)` · `TRANSFER_ETH(toAcct,amt)` · `UNVAULT(col,id,to)` · `WITHDRAW(to,amt)` · `LIST(col,id,price,expiry,cancelHash)` · `CANCEL(listingId)` · `BUY(listingId,price)` · `OFFER/CANCEL_OFFER/ACCEPT_OFFER` (v1.1) · `MINT(col,phase,qty,proof,maxTotalPrice)` · `ROTATE(newKeyCommit,newTreeNonce)` · `SET_COSIGNER(newCosigner, newCosignerSig)` (beta'da 0 yasak) · `SET_RECOVERY(newCommit,newDelay)` (zaman kilitli) · `RECOVERY_CANCEL` · `MIGRATE(target, targetAcct, assets)`.

**LINK iki taraflıdır:** `LINK(wallet)` op'u yalnızca `pendingLink[wallet] = acct` yazar; bağlantı ancak cüzdan kendisi `confirmLink(acct)` çağırınca (veya `execute`'u gönderen `msg.sender == wallet` ise aynı tx'te) kurulur. Böylece hiçbir PQ hesabı başkasının cüzdanını kendine bağlayamaz veya mevcut bağlantının üzerine yazamaz. Hesap açılışında bağlama atomiktir (§3.7).

Tüm alacaklandırma yollarında `accounts[id].keyCommit != 0` ve `id != 0` zorunludur. Var olmayan, yanlış yazılmış veya başka zincire ait kimliğe hiçbir şey yazılamaz. Sıcak hesaba yapılan her alacak `HOT_BALANCE_CAP` / `HOT_NFT_CAP` aşılıyorsa `guardAccount`'a yönlenir.

### 4.4 `execute()` akışı

```
// ön kontroller: hepsi REVERT eder, zincirde hiçbir şey tüketilmez, aynı bayt sonra yeniden gönderilebilir
require(!acct.frozen)
require(h.keyEpoch == acct.keyEpoch && h.q >= acct.nonce && (h.q < 1023 || isRotate))
require(block.timestamp <= h.deadline && h.deadline <= block.timestamp + MAX_DEADLINE)
require(h.relayerFee <= MAX_RELAYER_FEE && (h.relayerFee == 0 || h.relayer != 0))
require(h.relayer == 0 || h.relayer == msg.sender)
require(ops.length <= 16)
d = digest(...)
require(acct.cosigner == 0 ? !BETA_REQUIRE_COSIGNER : validCosig(acct.cosigner, d, cosig)) // geçersiz cosig → revert
require(gasleft() >= h.minGas * 64/63 + RESERVE)
require(VERIFIER.verifyQ(key(acct), d, lmsSig, h.q))
// ---- buradan sonra her şey geçerli: nonce tüketilir (I5)
oldNonce = acct.nonce; acct.nonce = h.q + 1
if (h.supersedes != NONE && oldNonce > h.supersedes) { emit OpSuperseded; return; }
// yönetim op'ları (ROTATE, SET_RECOVERY, SET_COSIGNER, RECOVERY_CANCEL, LINK) try/catch DIŞINDA; başarısızsa tüm tx revert
// soğuk hesap: değer hareket ettiren her op (TRANSFER, WITHDRAW, UNVAULT, MIGRATE, relayer ücreti dahil) kuyruğa yazılır (queueEpoch ile)
try this.__run{gas: h.minGas}(acct, ops, h.relayerFee, msg.sender) { emit OpExecuted; }
catch { emit OpFailed; }     // dönüş verisi kopyalanmaz (returnbomb yok); ücret de geri alınmış olur
```

- **Relayer ücreti `__run` içinde ilk adım olarak atomik düşülür:** `balance -= fee; relayerCredit[relayer] += fee`. `__run` revert ederse ücret de geri alınır. Bakiye ücrete yetmiyorsa `__run` revert eder.
- `__run` yalnızca `msg.sender == address(this)` ile çağrılabilir. Dışarıdan çağrının her zaman revert ettiği bir invariant testiyle kontrol edilir. Global reentrancy kilidi dış girişlerde tutulur, `__run` için kilit yeniden alınmaz.
- **ETH gönderimi** (WITHDRAW, `claimRelayerCredit`, `executeQueued`) assembly `call` ile yapılır: gas 50k ile sınırlı, `out = 0, outsize = 0` (dönüş verisi kopyalanmaz). Gönderim başarısızsa op başarısız sayılır ve bakiye korunur.

### 4.5 `CollectionFactory` ve `PQCollection721`

```solidity
interface ICollectionFactory {
  function create(CollectionParams calldata p, bytes32 userSalt) external returns (address col);
  // salt = keccak(msg.sender, userSalt); tüm parametreler constructor argümanı → CREATE2 adresi parametreleri commit eder
  // kontroller: creatorAccount var ve SOĞUK; maxSupply × maxPhasePrice ≤ COLLECTION_REVENUE_CAP; fiyatlar ≤ MAX_PRICE
  function isCollection(address) external view returns (bool);
}
struct Phase { uint64 start; uint64 end; uint128 price; bytes32 allowRoot; uint32 perMinter; }
struct CollectionParams {
  string name; string symbol; uint32 maxSupply; uint16 maxPerTx;
  Phase[] phases;                // ≤ 4, sabit
  string preRevealURI; bytes32 revealHash;     // keccak(finalBaseURI)
  bytes32 provenanceHash;        // keccak(sıralı görsel hash'leri), mint'ten önce
  bytes32 creatorAccount;        // var olan SOĞUK PQ hesap olmalı
  uint16 royaltyBps;             // ≤ 1000
}
// allowlist yaprağı: keccak(abi.encode(kind, key)), kind 0 = EVM adresi (bytes32(addr)), kind 1 = PQ accountId
// perMinter sayacı: mintedBy[phase][keccak(kind, key)]
interface IPQCollection721 /* + IERC721, IERC2981 */ {
  function mint(uint8 phase, uint32 qty, bytes32[] calldata proof, address to) external payable;      // düz ERC-721; uygunluk msg.sender (kind 0)
  function mintToVault(uint8 phase, uint32 qty, bytes32[] calldata proof) external payable;           // uygunluk msg.sender (kind 0); hesap = linkedAccount[msg.sender]
  function phaseInfo(uint8 phase) external view returns (Phase memory);  // değiştirilemez; vault fiyatı buradan okur
  function creatorAccount() external view returns (bytes32);
  function mintFromVault(bytes32 acct, uint8 phase, uint32 qty, bytes32[] calldata proof)
      external returns (uint256 firstId);   // yalnız vault; uygunluk acct (kind 1); ödeme vault'ta yapılmıştır
  function flushPayout() external;          // izinsiz: emanette bekleyen geliri vault'a aktarmayı dener
  function commitStartingIndex() external;  // satış bitince/son fazda; gelecekteki bir L2 bloğunu sabitler
  function finalizeStartingIndex() external; // blok hash'i okunamıyorsa yeniden commit (bkz. aşağı)
  function reveal(string calldata finalBaseURI) external;       // herkes; keccak eşleşmeli; bir kez
  function pqStatus(uint256 id) external view returns (uint8);  // yalnız v1 vault'a göre: 0 hiç, 1 doğuştan kasada, 2 yeniden kasada, 3 dışarıda, 4 göç etti
}
```

- Koleksiyonun **owner'ı yok**, `setBaseURI` yok, EOA'ya `withdraw` yok. Creator'ın ECDSA anahtarını ele geçiren biri zincirde hiçbir şey kazanmaz.
- **Gelir akışı ve tavan:** Her ECDSA mint'inde gelir `creditFromCollection` ile vault'a gönderilir (`PRIMARY_FEE_BPS` platforma, kalanı creator'a). Global TVL tavanı doluysa vault `false` döner; mint **revert etmez**, gelir koleksiyonun **ödeme emanetinde** bekler. Emanetteki ETH'nin tek çıkışı vault'taki creator/platform PQ hesaplarıdır (`flushPayout`, izinsiz). Bu ETH vault TVL'ine sayılmaz ama koleksiyon başına `COLLECTION_REVENUE_CAP` ile sınırlıdır.
- **`_update` kancası:** `to == vault` olan her transfer, `msg.sender == vault` değilse **veya** koleksiyonun kendi `mintToVault` yolu (transient `_mintingToVault` bayrağı) değilse reddedilir. `mintToVault` `_mint(vault, id)` yaptıktan sonra **aynı fonksiyonda** `vault.recordMint` çağırır; kayıt başarısızsa tüm mint revert eder. Böylece vault'a "kayıtsız" NFT düşemez (I2).
- **PQ bakiyeden mint (`MINT` op'u):** Vault `phaseInfo(phase)` ve `creatorAccount()`'u okur (değiştirilemez koleksiyon kodu, fabrika kaydı kontrollü), `price × qty ≤ maxTotalPrice` kontrol eder, alıcıdan düşer, creator ve platforma iç alacak yazar, sonra `mintFromVault` çağırır. Koleksiyon faz penceresi, allowlist (kind 1, accountId), `perMinter`, `maxPerTx` ve arz kontrolünü yapar, vault'a mint eder ve ilk id'yi döner; vault `holderOf` ve `pqNative`'i kendisi yazar. Koleksiyon vault'a geri çağrı yapmaz. Koleksiyon revert ederse `__run` revert eder ve muhasebe geri alınır.
- Clone yerine tam bytecode kullanılır: initializer ele geçirme riski olmaz ve CREATE2 adresi parametreleri commit eder.
- **Reveal rastgeleliği:** Arbitrum'da `block.number` L1 tahminidir ve `blockhash` güvenli değildir; bu yüzden ArbSys `arbBlockNumber()` / `arbBlockHash()` kullanılır (Robinhood Chain'de doğrulanacak). `commitStartingIndex` hedef L2 bloğunu sabitler; hedef bloğun hash'i yalnızca 256 L2 bloğu (~1 dakika) boyunca okunabilir. Hash 0 dönerse `finalizeStartingIndex` yeni bir gelecek bloğa yeniden commit eder. `startingIndex = keccak(arbBlockHash(target), provenanceHash, totalMinted) mod maxSupply`. Çağıranın bekleyerek ve sequencer'ın sıralamayla sonucu etkileyebileceği açıkça belirtilir; değerli drop'lar için VRF/drand seçeneği §12'de.

---

## 5. Akışlar

### 5.1 Hesap açma
1. Kullanıcı cüzdanını bağlar ve "Kuantum Kasanı Oluştur"u seçer. iOS'ta önce PWA kurulumu istenir.
2. İzole imzalayıcı (§7) masterSeed ve recoverySeed üretir. Soğuk ve sıcak hesabın ana ağaçları (H10) ve kurtarma ağacı (H5) WebWorker'da kurulur (hesap başına ~1M SHA-256, tahmini 1–4 sn).
3. Yedekleme adımları zorunludur: Argon2id ile sarılmış şifreli yedek dosyası ve kurtarma kitinin yazdırılması. Kiti doğrulamak için rastgele 3 kelime yeniden yazılır. Beta'da `recoveryCosigner` için ayrı bir cüzdan (tercihen donanım) seçilir; seçilmezse bağlı cüzdan kullanılır ve bu durum riskiyle birlikte gösterilir.
4. İstemci her iki `accountId`'yi yerelde hesaplar ve **tek bir tx** ile `openAccounts([soğuk, sıcak], [PoP, PoP])` gönderir. PoP doğrulanır, `keyCommit`'ler tekil olarak kaydedilir ve `linkedAccount[msg.sender] = sıcak hesap` atomik olarak ayarlanır. Bu tx isteğe bağlı ilk mevduatı da taşıyabilir.
5. Açılış ayrı bir tx'tir (mint'e gömülmez); cüzdan bağlantısı bu tx ile kurulduğu için sonraki `mintToVault` / `buyWithETH` çağrıları doğrudan çalışır.
6. Kurtarma kiti doğrulanmadan "varsayılan olarak kasaya mint" açılmaz. Bu durumda mint düz ERC-721 yapılır ve "kasaya yükselt" çağrısı gösterilir.

### 5.2 Mint (launchpad)
1. Creator sihirbazı: sanat yüklenir, provenance hash hesaplanır, fazlar ve allowlist (CSV → Merkle; adres ve/veya PQ hesap kimliği yaprakları) tanımlanır. Ön kontrol yapılır: fazlar fork üzerinde simüle edilir, tarihler okunur biçimde gösterilir, her yaprak türünden örnek kanıtlar test edilir. Ardından tek bir ECDSA işlemiyle `factory.create`. Creator'ın **soğuk** PQ hesabı zorunludur ve kurtarma kiti doğrulanmış olmalıdır.
2. Koleksiyoncu `mintToVault(phase, qty, proof)` çağırır (msg.value ile). Koleksiyon `_mint(vault, id)` yapar ve aynı fonksiyonda `vault.recordMint(firstId, qty, linkedAccount[msg.sender])` çağırır; vault `isCollection(msg.sender)`, `ownerOf(id)==vault` ve kaydın boş olduğunu kontrol eder ve `pqNative=true` atar. Sıcak hesabın NFT tavanı doluysa NFT `guardAccount`'a yazılır. Global TVL tavanı doluysa ödeme alan `mintToVault` revert eder; kullanıcıya düz `mint` seçeneği sunulur.
3. Gelir: platform ücreti `PLATFORM_ACCOUNT`'a, kalan creator'ın soğuk PQ hesabına yazılır; tavan doluysa koleksiyon emanetinde bekler.
4. Alternatif: PQ bakiyesinden `MINT` op'u (§4.5). Allowlist bu yolda accountId üzerinden kontrol edilir.
5. Satış bitince `commitStartingIndex()` gelecekteki bir L2 bloğunu sabitler; `finalizeStartingIndex()` ile kesinleşir. Ardından `reveal(uri)` herkes tarafından çağrılabilir. Metadata CID'i reveal'den önce pinlenmez.

### 5.3 Vault'a koyma (deposit)
1. Kullanıcı vault'a bu token için `approve` verir.
2. `depositNFT(col, id)` çağrılır. Vault, `msg.sender`'ın `ownerOf(id)` veya sahip tarafından onaylı olduğunu kontrol eder. Yalnızca `ownerOf(id)`'den `transferFrom` ile çeker ve `linkedAccount[msg.sender]`'a yazar. Başkasına yazmak için ayrı `depositNFTTo` fonksiyonu kullanılır.
3. Sonrasında `ownerOf==vault` kontrol edilir, `tokenNonce++` yapılır. `everLeft` değişmez (provenance korunur).
4. v1 yalnızca fabrika koleksiyonlarını kabul eder.

### 5.4 Listeleme
1. Kullanıcı NFT'leri ve fiyatları seçer. İmzalayıcı her op'u kendisi çözüp gösterir. Kullanıcı onaylar (passkey/parola) ve beta'da cüzdanında ortak imzayı verir.
2. Tek imzayla en fazla 16 `LIST` gönderilir. Her biri için `listingId = ++listingCounter` ve 3 slotluk paketlenmiş kayıt `{col, tokenId, tokenNonce, marketGen, sellerIdx, price, expiry, royaltyBps snapshot, cancelHash}` yazılır.
3. Kullanıcı kendi cüzdanıyla gönderir (gas'ı öder) veya relayer kullanır (ücret PQ bakiyeden, yalnızca başarıda).
4. Geçersiz koşullu (süresi dolmuş, `MIN_PRICE` altında, `MAX_PRICE` üstünde) maddeler atlanır ve olay yayınlanır. Yaprak yine de tüketilir.
5. Yalnızca sıcak hesaplar listeleyebilir. Soğuk hesaptaki NFT önce kuyruklu `TRANSFER_NFT` ile sıcak hesaba taşınır (sıcak NFT tavanı içinde).

### 5.5 Satın alma
- **ECDSA ödemeli:** `buyWithETH(listingId, price)` ile `msg.value == price`. Listing'in aktif olması, `tokenNonce` ve `marketGen` eşleşmesi, süresinin dolmamış olması ve `totalHeld + price ≤ GLOBAL_TVL_CAP` gerekir (aşarsa revert; alıcının tx'i bütünüyle geri alınır). NFT `linkedAccount[msg.sender]`'a geçer (sıcak tavan doluysa `guardAccount`'a). Fiyat → platform ücreti + royalty + satıcı bakiyesi; hepsi iç alacaklandırmadır ve dış çağrı yoktur.
- **PQ bakiyeli:** `BUY(listingId, price)` op'u. İç transfer olduğu için TVL'i artırmaz.
- Her başarılı alım `activeListingOf` kaydını siler ve `tokenNonce++` yapar.

### 5.6 Teklif (v1.1)
1. `OFFER(col, id, price, expiry ≤ 30 gün)`: fiyat `balance`'tan `locked`'a geçer ve `offerId` atanır.
2. Satıcı `ACCEPT_OFFER(offerId, col, id)`: teklif fiyatı ve token eşleşmesi kontrol edilir, takas atomik yapılır.
3. Alıcı `CANCEL_OFFER` ile iptal edebilir. Süre dolunca herkes `reclaimExpiredOffer` çağırabilir; iade alıcının PQ bakiyesine gider (sıcak tavan aşılırsa guard hesabına).
4. Kurtarma sonrası `marketGen` artar. Eski teklifler tembel biçimde açılır (unlock).

### 5.7 Satış gelirini çekme
1. `WITHDRAW(to, amt)` PQ imzalıdır ve hedef adres imzaya bağlıdır. Arayüz varsayılan olarak bağlı EOA'yı önerir. Hedef bu zincirde kod içeriyorsa, başka zincirlerde kontrat olan bir adresse veya bilinen bir borsa adresiyse uyarı verir.
2. Sıcak hesapta işlem hemen yürür. ETH assembly `call` ile en fazla 50k gas ve dönüş verisi kopyalanmadan gönderilir. Gönderim başarısızsa op başarısız sayılır, bakiye korunur ve yaprak tüketilmiş olur.
3. Soğuk hesapta işlem kuyruğa girer. `exitDelay` sonrasında herkes `executeQueued` çağırabilir.

### 5.8 Vault'tan çıkarma (unvault)
1. `UNVAULT(col, id, to)` PQ imzalıdır ve `to` imzaya bağlıdır. `to != vault` olmalıdır.
2. `transferFrom` kullanılır (geri çağrı yok). Bu yüzden `to` ERC-721 alamayan bir kontratsa NFT orada kilitlenebilir: imzalayıcı, `to` kod içeriyorsa `eth_call` ile `supportsInterface`/`onERC721Received` desteğini kontrol eder ve desteklemiyorsa kırmızı uyarı verir; varsayılan hedef bağlı EOA'dır.
3. `everLeft=true` kalıcı olarak atanır, listing silinir, `tokenNonce++` yapılır.
4. Rozet "Doğuştan Kasada"dan "Klasik"e geçer. "PQ since genesis" rozeti yalnızca `pqNative && !everLeft && şu an kasada (v1 veya göç edilmiş v2)` durumunda gösterilir.

### 5.9 Hesaplar arası transfer
`TRANSFER_NFT(col, id, toAcct)` ve `TRANSFER_ETH(toAcct, amt)`. Hedef hesabın var olması zorunludur. İş akışı tamamen PQ'dan PQ'ya gider. Arayüzde hedef hesap kısa bir kelime parmak izi (idTag) olarak gösterilir ve yalnızca accountId ile çözülür. Soğuk hesapta işlem kuyruklanır. Hedef sıcak hesapsa tavan aşımı hedefin guard hesabına gider.

### 5.10 Kurtarma
1. **Ana anahtar kaybı:** Kullanıcı kurtarma kitini temiz bir cihaza veya CLI imzalayıcıya girer. **Kurtarma kiti asla ele geçirildiğinden şüphelenilen cihaza yazılmaz.**
2. **Tek mesaj türü, tamamen deterministik:** Kurtarma ağacının her `r` yaprağında yalnızca bir mesaj imzalanabilir: `RECOVER(accountId, keyEpoch, r)`. Mesajın tüm içeriği (`newKeyCommit`, `newTreeNonce`, `nextRecoveryCommit`) yalnızca recoverySeed, accountId ve zincirdeki `keyEpoch`'tan türetilir (§3.3); yeni cosigner, hesap kimliğindeki `recoveryCosigner`'dır. Deadline yoktur. İstemci `r`'yi zincirdeki `recoveryNonce`'tan okur. Kit iki cihazda, iki kez veya çökme sonrası girilse bile aynı yaprakta **aynı bayt** üretilir; LMOTS sahteciliği oluşamaz. Kurtarma yaprakları için zincirde skip-ahead geçerlidir (`r ≥ recoveryNonce`) ve içerik aynı olduğu için `supersedes`'e gerek yoktur (idempotent).
3. **`RECOVER`'ın zincir semantiği:** `recoveryNonce = r + 1` (sonuç ne olursa olsun); bekleyen `SET_RECOVERY`/gecikme değişikliklerini iptal eder; bekleyen kurtarma aynı parametrelerle zaten varsa `eta`'yı sıfırlamaz (no-op). Sıcak hesapta kurtarmayı başlatır. Soğuk hesapta ek olarak `queueEpoch++` ve `frozen=true` yapar (veto). `eta = now + recoveryDelay` (varsayılan 8 gün, en az `MIN_RECOVERY_DELAY` = 5 gün; zaman damgası kayması ve force inclusion penceresinin üstünde).
4. **Beta'da hibrit:** `RECOVER`, `recoveryCosigner`'ın ECDSA ortak imzasını ister. Bu ortak imza yoksa "ortak imzasız kurtarma" yolu kullanılır: gecikme `COSIGLESS_RECOVERY_DELAY` (ör. 30 gün), hesabı **dondurmaz** ve ana anahtar + cosigner tarafından her zaman iptal edilebilir. Böylece doğrulayıcıda bir hata olsa bile sahte bir kurtarma tek başına fon kaybettiremez.
5. Bekleme süresinde ana anahtar `RECOVERY_CANCEL` yapabilir (hesap veto ile dondurulmadıysa veya kurtarma ortak imzasızsa). İzleme servisi e-posta/push bildirimi gönderir.
6. `eta` sonrasında herkes `finalizeRecovery` çağırabilir. Bu çağrı atomik olarak şunları yapar: yeni anahtarı kurar (`usedKeyCommit` kontrolüyle), `keyEpoch++`, `nonce=0`, cosigner'ı `recoveryCosigner` yapar, `queueEpoch++` (kuyruk ölür), `marketGen++` (listing ve teklifler ölür), `frozen=false`, `recoveryEpoch++` ve kurtarma taahhüdünü `nextRecoveryCommit` yapar.
7. **Kurtarma sonrası zorunlu adımlar (istemci):** Yeni ana anahtar kitten türetildiği için istemci hemen yepyeni rastgele bir masterSeed'e `ROTATE` yapar. Kitin ifşa olmuş olabileceği düşünülüyorsa yeni bir kit üretilip `SET_RECOVERY` (zaman kilitli) başlatılır.
8. **Kurtarma ağacının kendi rotasyonu:** Kurtarma ağacının son yaprağı (31) yalnızca `RECOVERY_TREE_ROTATE`'e ayrılmıştır; yeni ağaç `RSEED(recoveryEpoch + 1)`'den deterministik olarak gelir.
9. **Soğuk hesapta hırsızlık:** Bkz. §7.4.

### 5.11 v2'ye göç (`MIGRATE`)
1. `MIGRATE(target, targetAcct, assets[])` PQ imzalıdır; hedef vault adresi ve hedef hesap imzaya bağlıdır. Soğuk hesapta kuyruğa girer.
2. v1 vault NFT'leri `transferFrom(v1, target, id)` ile doğrudan v2'ye taşır ve `target.acceptMigration(col, id, targetAcct, flags)` çağırır; ETH için `target.acceptMigrationETH{value}(targetAcct)`. Global kilit altında, sınırlı gas ile yapılır. v1, taşınan token'a `everLeft` yerine kalıcı `migrated` bayrağı yazar.
3. v2 constructor'ı v1 vault ve v1 fabrika adreslerini sabit olarak bilir: yalnızca v1 vault'tan gelen göçü kabul eder, v1 koleksiyonlarını tanır ve provenance bayraklarını (`pqNative`, `everLeft`) v1'den okur.
4. Varlık hiçbir anda ECDSA kontrolüne geçmez; klasik pencere yoktur. `MIGRATE`'in kötü bir hedefe imzalatılması, kötü bir adrese `WITHDRAW` imzalatmakla aynı risktir: imzalayıcı yalnızca kendi içinde sabitlenmiş, yayınlanmış vault adreslerine izin verir; diğerleri için kırmızı uyarı gösterir.
5. Sınırlar: v1 koleksiyonlarının `mintToVault`/`recordMint` yolları sonsuza dek v1 vault'a bağlıdır (v1'e mint edilir, sonra göç edilir). Zincir üstü `pqStatus` yalnızca v1'e göre durum verir; v2 dahil birleşik rozet indexer tarafından hesaplanır ve bu arayüzde belirtilir.

---

## 6. Marketplace kuralları

| Kural | Karar |
|---|---|
| Konum | Marketplace `PQVault` içindedir. Saklama ve ödeme atomiktir, alımda dış çağrı yoktur. |
| Listing kimliği | `listingId = ++counter`, asla yeniden kullanılmaz. |
| Fiyat değişimi | Listing fiyatı değişmez. Değişiklik = iptal + yeni LIST (tek imzalı batch). Yeni id oluşur, böylece fiyat değişimi yarışı yaşanmaz. |
| Alıcı koruması | Alıcı `listingId` ve kesin `price` gönderir. Gördüğünden fazlasını asla ödemez. |
| Zombi listing | Listing `tokenNonce` ve `marketGen` saklar. NFT hareket edip geri gelirse eski listing geçersiz kalır. |
| Sona erme | Zorunlu `expiry`. Varsayılan 7 gün, en fazla 90 gün. Zaman damgası tabanlıdır; sequencer zaman damgasını sınırlar içinde (geri ~24 saate kadar) kaydırabildiği için yaklaşık kabul edilir. |
| İptal | (a) `cancelBySecret(listingId, secret)`: yaprak harcamaz, herkes gönderebilir; `keccak(DOMAIN_CANCEL, secret) == listings[listingId].cancelHash` kontrol edilir. Sır = `PRF(seed, "cancel", chainId, vault, accountId, listingTermsHash)`; `listingTermsHash` col, id, fiyat, expiry ve tokenNonce'u içerir, listing başına benzersizdir ve sunucuda saklanmaz. İstemci `listingId`'yi `Listed` olayından eşler. Henüz inmemiş bir listing'i iptal etmek için `supersedes` kullanılır. (b) PQ imzalı `CANCEL`. (c) Token'ı taşıma veya kurtarma. Arayüz şunu söyler: "İptal istendi; önceden gönderilmiş bir alım önce inebilir." |
| Platform ücreti | Sabit: `PLATFORM_FEE_BPS = 100` (ikincil, %1), `PRIMARY_FEE_BPS = 500` (birincil, %5). Beta için 0 seçeneği kurucu kararıdır (§12). Ücretler soğuk PQ hesabı olan `PLATFORM_ACCOUNT`'a gider. |
| Royalty | Koleksiyon oluşturulurken sabitlenir (≤%10). Listing'e snapshot alınır ve vault içi satışlarda zorunludur. Kasa içi transfer ve tezgah üstü (OTC) satışla aşılabileceği dürüstçe belirtilir: pazarlama metni "marketplace satışlarında zorunlu royalty" olur. |
| Dış pazar royalty'si | ERC-2981 `royaltyInfo` → koleksiyonun `RoyaltySplitter`'ı. Pasif `receive()` ile alır, izinsiz `sweep()` creator PQ hesabına aktarır; vault reddederse (ör. TVL tavanı dolu) ETH splitter'da bekler. Etiket: "creator fee'yi ödeyen pazaryerlerinde". OpenSea dahil büyük pazarların bunu isteğe bağlı tuttuğu açıkça yazılır. |
| Yuvarlama | `MIN_PRICE` ücretlerin sıfıra yuvarlanmasını önler. `fee + royalty ≤ price` assert edilir. |
| Front-running | Arbitrum FCFS sequencer'ında açık mempool yok, ama sequencer işlemleri görür. Kopyalanan `buyWithETH`'te kopyalayan kendi parasını öder, yani bu meşru bir ilk-gelen yarışıdır, hırsızlık değildir. Listing satıcının imzasıyla oluşur ve kopyalanan imza bir kez yürür. Timeboost olup olmadığı doğrulanacak. |
| Relayer ve alım | `BUY` op'larında relayer ücreti yalnızca başarıda ve `__run` içinde atomik ödenir. Ortak imzası bozulmuş veya süresi geçmiş bir op yaprak yakamaz (revert eder), bu yüzden imzayı gören biri kullanıcının BUY'unu yakarak yarışı kazanamaz. Arayüz kısa deadline kullanır ve birden fazla relayer veya kullanıcının kendi göndermesini önerir. |
| Soğuk hesaplar | Alım, satım, teklif ve listeleme yapamaz. Yalnızca kuyruklu çıkışlar ve sıcak hesaba kuyruklu transfer yapılabilir. |
| Self-dealing | Aynı kişinin farklı cüzdanlardan kendine `MAX_PRICE` ile satış yapması vault'taki ETH'yi `GLOBAL_TVL_CAP`'in üstüne çıkaramaz; ECDSA ile giren her ETH tavana tabidir, iç alacaklar toplamı artırmaz. |
| Sahte koleksiyonlar | Fabrika izinsizdir. Arayüzde zincir dışı bir "doğrulanmış creator" katmanı, creator hesap parmak izi ve isim benzerliği uyarısı vardır. Rozetler sanatın özgünlüğünü ima etmez. |

---

## 7. Anahtar yönetimi ve kurtarma

### 7.1 Saklama katmanları

| Katman | Nasıl | Not |
|---|---|---|
| **Birincil (zorunlu)** | Argon2id (tarayıcıda yüksek bellek parametresi, ör. 64–256 MB, kalibre edilecek) ile türetilen anahtar, masterSeed'i XChaCha20-Poly1305 ile sarar. Parola üretilmiş bir diceware cümlesidir, **en az 8 kelime** (~103 bit). | Güvenlik sınırı şifreleme algoritması değil **parola entropisidir**. Yedek sunucusu blob'ları tuttuğu için çevrimdışı tahmin saldırısı mümkündür; bu yüzden kullanıcı parolası kabul edilmez, yalnızca üretilmiş cümle kullanılır. |
| Kolaylık | WebAuthn **PRF** ile ikinci bir sarma (Face ID/Touch ID) | Senkronize passkey (iCloud/Google) klasik kriptoyla korunur. Arayüz bunu kullanıcı başına "klasik güçte" olarak etiketler. Tek faktör sayılmaz. |
| Kurtarma kiti | **Yalnızca recoverySeed** (24 kelime + QR). PDF bellekte üretilir ve doğrudan yazdırılır, diske yazılmaz. | Ana seed varsayılan olarak kağıda basılmaz. İstenirse "iki ayrı kağıt, ayrı yerlerde saklayın" seçeneği sunulur. |
| Beta kurtarma ortağı | `recoveryCosigner`: ayrı bir ECDSA cüzdanı (önerilen: donanım cüzdanı) | Kurtarma kiti çalınsa bile tek başına yetmez (beta). Kaybı, 30 günlük ortak imzasız kurtarma yoluyla telafi edilir. |
| Donanım | YubiKey PRF (cihaza bağlı, senkronize olmayan) | Yüksek bakiyeler için önerilir. |
| Yasak | Düz metin localStorage, MetaMask imzasından türetilen anahtar, EVM mnemoniğinin yeniden kullanımı | Spesifikasyonda yazılıdır ve CI'da kontrol edilir. |

- IndexedDB ve OPFS yalnızca şifreli veri ve journal tutar. Çözülmüş seed yalnızca imzalayıcı worker belleğinde yaşar ve imzadan sonra silinir.
- Yedek sunucusu yalnızca opak şifreli blob tutar. API hibrit PQ TLS (X25519MLKEM768) kullanır.
- Yedek dosyası nonce durumu içermez. Nonce zincirdedir, journal ise yereldir.

### 7.2 İmzalayıcı izolasyonu
- İmzalayıcı **ayrı bir kayıtlı alan adında**, kendi WebAuthn RP ID'siyle, içerik adresli ve sürümlü kod olarak çalışır. Uygulama origin'i seed'i hiçbir zaman çözemez.
- Sıkı CSP, SRI, sıfır üçüncü taraf script, kilitli bağımlılıklar (yalnızca noble-hashes sınıfı kripto) ve tekrar üretilebilir build kullanılır. Build hash'i IPFS'te ve zincirde yayınlanır.
- İmzalayıcı her op'u kendisi çözer, bilinmeyen op türlerini reddeder ve ROTATE, MIGRATE, SET_RECOVERY, SET_COSIGNER, LINK işlemlerini kırmızı uyarıyla gösterir. `MIGRATE` hedefleri yalnızca imzalayıcıda sabitlenmiş vault adresleri olabilir.
- ECDSA ile ödeme yapılan her akıştan (mint, `buyWithETH`, mevduat) önce imzalayıcı zincirdeki `linkedAccount[cüzdan]`'ı okur ve kullanıcının kendi hesabıyla eşleşmiyorsa işlemi durdurur.
- Yüksek bakiyeler için önerilen yol MVP'deki **açık kaynak CLI imzalayıcıdır**. İmzalı sürümlerle tarayıcı eklentisi veya masaüstü imzalayıcı Faz 2'de gelecek.

### 7.3 Cihaz değişimi (devralma)
1. Yeni cihazda (veya depolaması silinmiş cihazda) journal yoktur. Normal yaprak imzalanmaz.
2. Kullanıcıdan eski cihazı kapatması veya imzalayıcısını silmesi istenir.
3. İlk ve tek işlem `ROTATE` olur: yaprak `q = max(zincir nonce, relayer yüksek suyu) + 32`. `treeNonce = PRF(masterSeed, "takeover", chainId, keyEpoch, q, deviceId)` deterministiktir, dolayısıyla yeniden deneme aynı baytları üretir.
4. Rotasyon inince eski cihazın ağacı ölür ve bekleyen imzaları zararsız hale gelir. Eski cihaz her imzadan önce zincirdeki epoch'u kontrol ettiği için epoch değişimini görür, imzalamayı durdurur ve "bu cihazda devral" ister.
5. **Açıkça belirtilen kalıntı risk:** Eski cihaz devralma sırasında çevrimiçiyse ve kurallara uymayıp (bozuk, ele geçirilmiş veya eski sürüm imzalayıcı) zincirde görünmeyen 32'den fazla yaprak imzalamışsa, devralma ROTATE'i ile aynı yaprakta iki mesaj oluşabilir. `MAX_DEADLINE` beklemek bunu önlemez, çünkü sahte bir mesaj kendi taze deadline'ını taşır. Bu risk, kurallara uyan imzalayıcılarda `K = 8` bekleyen yaprak sınırı ve epoch kontrolüyle ortadan kalkar; uymayan cihaz için yalnızca "eski cihazı kapat" talimatı ve soğuk hesap gecikmesi koruma sağlar.

### 7.4 Senaryolar

| Senaryo | Sonuç | Mekanizma |
|---|---|---|
| Ana seed kaybı, kurtarma kiti var | Kurtarılır (≥5–8 gün; ortak imzasızsa 30 gün) | §5.10 |
| Kurtarma kiti kaybı, ana seed var | Sorun yok. Yeni kit üretilir. | `SET_RECOVERY` (zaman kilitli, mevcut kurtarma anahtarı `RECOVER` ile engelleyebilir) |
| İkisi birden kaybolur | **Varlıklar sonsuza dek donar** | Arka kapı olmadan başka sonuç mümkün değil. Onboarding'de açıkça söylenir ve testnet'te kurtarma tatbikatı yaptırılır. |
| Sıcak hesap ana anahtarı (ve beta'da cosigner) çalınır | Hırsız sıcak hesaptaki değeri anında alabilir; kayıp en fazla `HOT_BALANCE_CAP` + `HOT_NFT_CAP` kadar | Vault Guard fazlasını zaten soğuk hesaba yönlendirmiştir. Tahliye runbook'u (§7.5). Hırsız kurtarmayı iptal edebilir; sıcak hesabın sınırı budur ve tavanlar bu yüzden küçüktür. |
| **Soğuk** hesap ana anahtarı çalınır | Değer çıkışı kuyruğa girer. Kurtarma anahtarı `RECOVER` yapar: `queueEpoch++`, `frozen=true`, kurtarma başlar. Donmuş hesapta ana anahtar kurtarmayı **iptal edemez**. Kurtarma sonlanınca hesap sahibine döner. | Soğuk hesapta kurtarma anahtarı baskındır. Veto tek yaprak harcar. Kurtarma ağacının son yaprağı kendi rotasyonuna ayrılmıştır. `exitDelay` zaman damgası kaymasına rağmen yeterli kalacak biçimde seçilir (≥72 saat). |
| Kurtarma kiti çalınır, sahip aktif | Sıcak hesapta sahip bildirim alır ve süre içinde iptal eder. Soğuk hesapta beta'da kit tek başına yetmez (`recoveryCosigner` gerekir; ortak imzasız yol 30 gün, iptal edilebilir ve dondurmaz). Beta sonrası/ortak imzasız ayarda soğuk hesap için risk yüksektir. | Kit çevrimdışı ve ayrı saklanır. Bildirim izleyicisi kurulur. Tahliye runbook'u (§7.5). Bu ödünleşim kullanıcıya açıkça anlatılır. |
| Kurtarma kiti çalınır ve hırsız kurtarma ağacını döndürerek kalıcı veto kurar | Soğuk hesap fiilen hırsızın kontrolüne geçebilir | Beta'da kurtarma ağacı rotasyonu da `recoveryCosigner` ister. Sahip, fark ettiği anda tahliye runbook'unu uygular. |
| İki anahtar (ve beta'da iki ortak imzacı) birden çalınır | Kayıp | Hiçbir tasarım bunu çözemez. Dürüstçe belirtilir. |
| Kurtarma sonrası hırsızın bıraktığı cosigner | Etkisiz | `finalizeRecovery` cosigner'ı `recoveryCosigner` yapar, kuyruğu ve market durumunu öldürür. |
| Kitin iki cihazda / iki kez girilmesi | Zararsız | Kurtarma mesajları deterministik; aynı yaprakta aynı bayt (§5.10). |
| Yetki değiştirme denemesi | Gecikir | `SET_RECOVERY` ve `recoveryDelay` değişikliği ≥ mevcut `recoveryDelay` kadar beklemeye girer ve mevcut kurtarma anahtarı engelleyebilir. `exitDelay`, `guardAccount`, `recoveryCosigner` değiştirilemez. |
| Kurtarma imzasının tekrar oynatılması | Mümkün değil | Kurtarma nonce'u her sonuçta tüketilir. Mesaj `keyEpoch`'a bağlıdır; finalize sonrası eski mesajlar ölür. Taahhüt `nextRecoveryCommit`'e ilerler. |

### 7.5 Tahliye runbook'u ("yeni hesaba taşı")
1. **Tetikleyiciler:** cihaz ele geçirildiği şüphesi, beklenmeyen op/kurtarma bildirimi, kitin kaybolması veya görülmesi, imzalayıcı uyarısı.
2. **Temiz cihazda** yeni masterSeed, yeni kit ve yeni `recoveryCosigner` ile yeni bir sıcak + soğuk hesap çifti açılır (CLI imzalayıcı önerilir).
3. **Sıcak hesap:** Tüm NFT'ler ve ETH tek imzalı batch'lerle (≤16 op) yeni **soğuk** hesaba `TRANSFER_*` edilir. Bu bir yarıştır; arayüz ve relayer'lar tahliye op'larına öncelik verir. Ardından `RECOVER` başlatılır.
4. **Soğuk hesap, ana anahtar şüpheli:** Kurtarma anahtarıyla hemen `RECOVER` (kuyruğu öldürür ve dondurur); finalize sonrası varlıklar yeni hesaba kuyruklu transferle taşınır.
5. **Soğuk hesap, kit şüpheli:** Ana anahtarla tüm varlıklar için kuyruklu transfer başlatılır ve aynı anda `SET_RECOVERY` ile yeni kit kurulur. Hırsız beta'da `recoveryCosigner` olmadan veto edemez. Bu, kullanıcıya adım adım gösterilen bir sihirbazdır ve testnet'te tatbik edilir.
6. Eski hesap boşaltıldıktan sonra eski cüzdan bağlantısı `unlink` ile kaldırılır ve yeni sıcak hesaba bağlanır.

**v2 seçenekleri:** M-of-N vasi (diğer PQ hesapları), miras/ölü adam anahtarı (`lastActive` + uzun zaman kilidi), isteğe bağlı profesyonel kurtarma hizmeti hesabı. Hiçbirinde ECDSA tek başına yetki vermez ve admin yolu yoktur.

---

## 8. Gas ve relayer

### 8.1 Kim öder
- **Varsayılan:** Kullanıcının kendi MetaMask veya Robinhood Wallet'ı `execute`'u gönderir ve gas'ı öder (beta'da ortak imza + gönderim için cüzdan penceresi).
- **Gassız seçenek:** Bizim relayer'ımız gönderir. `relayer` ve `relayerFee` imzaya bağlıdır, ücret ≤ `MAX_RELAYER_FEE` (sabit, ör. 0,001 ETH) olur ve **yalnızca `OpExecuted`'da**, `__run` içinde atomik olarak iç `relayerCredit`'e (pull) yazılır. Süresi dolan op revert eder, başarısız op ücret ödemez; bu, relayer'ın bekletip ücret almasını kârsız kılar.
- **Yeni kullanıcı:** Hesap açılışı ve ilk mint veya alım zaten ECDSA ile ödendiği için ayrı sponsorluk gerekmez. Beta'da relayer'ı hesap başına sınırlı biçimde sübvanse etmek kurucu kararıdır.
- **Relayer:** Durumsuz, açık kaynak, birden fazla örnek. Yalnızca gas tutan klasik bir sıcak cüzdanı var ve **önemli bir anahtarı yok**. Göndermeden önce `eth_call` ile simüle eder ve hesap başına hız sınırı uygular. İkinci bir yaprak günlüğü tutar ve aynı `(hesap, epoch, q)` için ikinci bir digest'i reddeder (yalnızca ek savunma; güven kaynağı değildir). Olay müdahalesinde çıkış op'larına öncelik verir (§9.3).
- **Sansür:** İmzalar kendini doğruladığı için herkes gönderebilir. Zincir seviyesinde Orbit delayed inbox force inclusion vardır (varsayılan ~24 saat; Robinhood Chain ayarı doğrulanacak). Bu yüzden kurtarma ve çıkış süreleri gün cinsindendir.
- **ERC-4337:** v1'de gerekmez, vault kendi giriş noktasıdır. Doğrulayıcı ERC-7913 tarzı arayüzle yayınlanır ve ileride 4337/7702 akıllı hesaplarına uyarlanabilir.

### 8.2 Tahmini maliyetler (TAHMİN — L2 yürütme gas'ı; ayrıca L1 veri bileşeni var)

| İşlem | Tahmin | QC ölçümü (L1) | Not |
|---|---|---|---|
| LMS doğrulama | 130–180k | ~500 keccak (WOTS) | precompile çağrısı başına ~200–230 gas; +2.508 B calldata; en kötü durum digest'i ~250k |
| `openAccounts` (soğuk + sıcak, 2 PoP) | 550–750k | — | hesap başına 6+ slot (~130–170k) + PoP doğrulaması; bir kez |
| Tek PQ op (WITHDRAW, UNVAULT, TRANSFER) | 210–280k | transfer ~225k, unvault ~250k | doğrulama + nonce + iş; beta'da +~5k ECDSA ortak imza |
| Tek `LIST` | 270–340k | list ~262k (2.404 B) | 3 paketli slot + `activeListingOf` |
| 10 `LIST` (batch) | 0,9–1,2M | — | tek imza amortize; listing başına ~75–100k depolama |
| 16 op × en kötü digest | ≤ ~2M | — | blok gas limiti testiyle doğrulanacak |
| ROTATE (sahiplik kanıtıyla) | 350–450k | — | iki doğrulama; ~1.000 op'ta bir |
| `buyWithETH` | 80–120k | buy ~71k | imza yok |
| `mintToVault` (1 adet) | 120–180k | mint ~283k (zincir üstü sanatla) | sanat IPFS'te |
| `cancelBySecret` | 30–45k | — | yaprak harcamaz |
| `MIGRATE` (NFT başına) | +60–90k | — | v2'deki kayıt maliyeti dahil |
| Koleksiyon dağıtımı | 1,5–2,5M | — | creator öder, bir kez |
| Keccak WOTS+ yedek doğrulama | 40–60k | — | yalnızca yedek plan |

Robinhood Chain bir Arbitrum Nitro/Orbit zinciridir; DA modu (L1 blob veya AnyTrust/DAC) henüz doğrulanmadı. Her iki durumda da yürütme ucuzdur; baskın maliyet büyük ihtimalle her PQ op'taki ~2,5 KB sıkıştırılamaz imza verisidir. İşlem başına sent veya altı bekliyoruz; bu, ücret ve sponsorluk bütçesi sabitlenmeden önce testnet'te ölçülecek.

---

## 9. Tehdit modeli

**Güven sınırları (açıklanacak):** Robinhood Chain sequencer'ı ve zincir yükseltme / ArbOS sahibi anahtarları (en büyük artık güven; SHA-256 precompile'ı ve ArbSys'i de ArbOS uygular), L1 rollup kontratları ve köprü, DA modu (AnyTrust/DAC ise komite), kullanıcıların ECDSA cüzdanları, passkey senkronizasyon sağlayıcıları, IPFS/Arweave ve pinleme servisleri, frontend'in DNS ve barındırması.

### 9.1 Tehditler

| # | Tehdit | Önlem |
|---|---|---|
| 1 | Kuantum saldırganı kullanıcının ECDSA anahtarını çıkarır | Kasadaki varlıklar ve PQ bakiyeler ECDSA ile hareket etmez. ECDSA yalnızca giriş (mevduat, alım ödemesi, LINK onayı) ve hibrit modda **ek** ortak imza için kullanılır, asla tek başına yetki vermez. **Kalıntı:** saldırgan kurbanın cüzdanını kendi PQ hesabına yeniden bağlayıp gelecekteki girişleri kendine yönlendirebilir; imzalayıcı her ödemeden önce zincirdeki bağlantıyı kontrol eder ve bu risk "girişler klasiktir" olarak etiketlenir. |
| 2 | Aynı LMS yaprağıyla iki farklı mesaj imzalanır (sahtecilik) | Zincirde `q ≥ nonce` ve skip-ahead; write-ahead journal (IndexedDB + OPFS); Web Locks ile tek imzalayıcı; `K = 8` bekleyen yaprak sınırı; her imzadan önce epoch/nonce kontrolü; deterministik C; "yeniden imzalama yok, aynı baytı yeniden gönder"; journal'sız cihazda yalnızca +32 atlamalı ROTATE; zincir, hesap ve epoch başına ayrı SEED/I. Kurtarma ağacında tam deterministik mesajlar. |
| 3 | Sıcak ve soğuk hesap aynı ağacı paylaşır | `accountSalt` ve `treeNonce` türetmeye girer. `usedKeyCommit` ve `accountOfKey` global ve tekildir. |
| 4 | Kurtarma veya rotasyon kullanılmış bir ağacı geri getirir | `usedKeyCommit`, epoch asla azalmaz, rotasyonda sahiplik kanıtı zorunlu; kurtarma anahtarı `keyEpoch`'a bağlı türetilir ve hemen yeni rastgele seed'e döndürülür. |
| 5 | Doğrulayıcı hatası (denetim yok) | Küçük kod; ACVP ve kendi KAT vektörleri; diferansiyel ve fuzz testleri; beta'da **zorunlu hibrit AND** (cosigner 0'a çekilemez; kurtarma da ECDSA ortağı ister ya da 30 günlük, iptal edilebilir, dondurmayan yola düşer); sabit tavanlar ve global TVL tavanı. |
| 6 | Zincirler, kontratlar veya hesaplar arası replay | Digest chainid, vault, accountId, keyEpoch ve q'yu bağlar. Anahtarlar zincir başına türetilir. CREATE2 aynı adresi verir ama aynı anahtarı vermez. |
| 7 | İmza dövülebilirliği / ayrıştırma belirsizliği | Sıkı ayrıştırıcı (tam uzunluk, sabit türler, gömülü q = h.q). ECDSA'da low-s. Tüm alanlar `abi.encode` ile digest içinde. |
| 8 | Reentrancy | Dış girişlerde global kilit; CEI sırası; alımda yalnızca iç defter hareketi; çıkışlarda `transferFrom` (geri çağrı yok); ETH gönderimi 50k gas, dönüş verisi kopyalanmadan; `__run` yalnızca self-call; PQ bakiyeli mint'te vault iç muhasebeyi kendi yapar ve koleksiyon geri çağrı yapmaz; `MIGRATE` kilit altında. |
| 9 | ERC-721 geri çağrısı sahteciliği / kötü niyetli koleksiyon | v1 yalnızca fabrika koleksiyonlarını kabul eder. `onERC721Received` yolu yok, yalnızca çekme (pull) yolu var. `recordMint`'te koleksiyon `msg.sender`'dır, aynı tx'te çağrılır ve `ownerOf==vault` ile kaydın boş olduğu kontrol edilir. |
| 10 | Onay üzerinden başkasının NFT'sinin "deposit-for" ile çalınması | `msg.sender` sahip veya sahipçe onaylı olmalı. Yalnızca `ownerOf`'tan çekilir. Hedef hesabı çağıran seçer. Onaysız saldırgan aktörle fuzz testi yapılır. |
| 11 | Gas griefing / 63-64 kuralı | İmzalı `minGas`, iç çağrıdan önce `gasleft()` kontrolü (revert), iç çağrıya sabit gas, dönüş verisi kopyalanmaz. Atlama kararları dış çağrı başarısına değil yalnızca duruma bağlıdır. |
| 12 | Gas ile DoS | Op sayısı ≤ 16; sabit boyutlu kanıtlar; kullanıcı verisi üzerinde sınırsız döngü yok; listing'ler dizi değil mapping; 16 op × en kötü digest blok limiti altında test edilir. |
| 13 | Tavanların pazarı kilitlemesi veya tavanın self-dealing ile aşılması | Her ECDSA ETH girişi (`depositETH`, `buyWithETH`, `mintToVault`, `openAccounts` mevduatı) `totalHeld ≤ GLOBAL_TVL_CAP` kontrolüyle revert edebilir (alıcının tx'i geri alınır, kimse fon kaybetmez). İç alacaklar (satış, royalty, iade, `MINT` op'u) toplamı artırmadığı için muaftır ve asla revert etmez. Koleksiyon gelirleri tavan doluyken emanette bekler. `MAX_PRICE` ve `COLLECTION_REVENUE_CAP` oluşturma anında sınırlanır. Çıkışlar hiçbir koşulda engellenmez. |
| 14 | Var olmayan veya yanlış hesaba alacaklandırma | Her alacaklandırma yolunda `keyCommit != 0`. Alıcı varsayılan olarak `linkedAccount[msg.sender]`. Hediye için ayrı selector. Arayüzde idTag parmak izi; çözümleme yalnızca accountId ile. |
| 15 | LINK ile cüzdan ele geçirme | LINK, PQ imzasına ek olarak cüzdanın kendi onayını (`confirmLink` / `msg.sender == wallet`) ister; açılışta bağlama atomiktir. Cüzdan her an `unlink` yapabilir. Saldırgan aktörle fuzz testi yapılır. |
| 16 | İkiz hesap ile ödeme yönlendirme | `openAccount`'ta 0. yaprak PoP'u; `keyCommit → accountId` tekil; arayüz ve indexer yalnızca accountId ile çözer. |
| 17 | Ortak imza ile yaprak yakma | Geçersiz veya eksik cosig revert eder, nonce tüketilmez. Süresi geçmiş op da revert eder. Böylece imzayı gören hiç kimse kullanıcının yaprağını (1023'teki ROTATE dahil) yakamaz. |
| 18 | Ele geçirilmiş frontend alıcı veya mint hesabını değiştirir | Bağlantı zincirdedir ve iki taraflıdır; imzalayıcı ödemeden önce kontrol eder. Hediye yolu ayrıdır ve imzalayıcı onayı ister. |
| 19 | Frontend veya tedarik zinciri ele geçirilmesi, TLS sertifikası sahteciliği (**pratikte en büyük risk**) | İmzalayıcı ayrı alan adı ve RP ID'de, içerik adresli; uygulama origin'i seed'i çözemez; CSP, SRI ve tekrar üretilebilir build; yayınlanan hash; CLI imzalayıcı; soğuk hesaplar; sıcak tavanlar; beta'da ECDSA ortak imzası ayrı bir cüzdan ekranında görülür; "zincirde PQ, dağıtım klasik" etiketi. |
| 20 | Soğuk hesap kuyruğunu dolanma (BUY, ACCEPT_OFFER, MINT, MIGRATE, relayer ücreti) | Soğuk hesapta değer hareket ettiren **her** op kuyruğa girer. Soğuk hesaplar alım, satım, teklif veya mint yapamaz. Relayer ücreti sabit tavanlı. "Gecikmeden önce soğuk hesap durumu değişmez" invariant testi. |
| 21 | Hırsız ile sahip arasında kurtarma kilitlenmesi | Soğukta veto donmaya yol açar ve donmuş hesapta ana anahtar kurtarmayı iptal edemez. Veto tek yaprak. Kurtarma ağacı kendi rotasyonunu yapabilir. Yetki değişiklikleri zaman kilitli. Tahliye runbook'u (§7.5). |
| 22 | `MIGRATE` veya gizli rotasyonla tek imzada boşaltma | `MIGRATE` değer hareket ettiren op olarak soğukta kuyruğa girer; imzalayıcı yalnızca sabitlenmiş vault adreslerine izin verir. Rotasyon yalnızca açık op ve sahiplik kanıtıyla. İmzalayıcıda kırmızı uyarı. |
| 23 | Kurtarma ağacında yaprak yeniden kullanımı | Her kurtarma yaprağının içeriği zincir durumundan deterministik; deadline yok; kit iki kez girilse aynı bayt. Negatif test zorunlu. |
| 24 | Zombi listing / fiyat değişimi yarışı | `tokenNonce` + `marketGen` + değişmez fiyat ve id + zorunlu expiry. |
| 25 | Vault'a yanlışlıkla gönderilen NFT veya ETH | Koleksiyonlar vault'a doğrudan transferi engeller (mint yolu hariç, aynı tx'te kayıtlı). Vault'ta `receive()` yok. Splitter pasif alır ve sonra süpürür. |
| 26 | Kod içeren hedefe UNVAULT ile NFT kilitlenmesi | İmzalayıcıda `eth_call` ile alıcı desteği kontrolü ve kırmızı uyarı; varsayılan hedef bağlı EOA. |
| 27 | CREATE2 adres işgali (koleksiyon veya zincirler arası dağıtıcı) | Salt = `keccak(msg.sender, userSalt)` ve parametreler constructor'da. Vault ve fabrika için CreateX korumalı salt. Arayüz tahmini adresi değil zincirdeki kaydı gösterir. |
| 28 | Passkey senkronizasyonu veya zayıf parolayla seed sızması | Argon2id + üretilmiş ≥8 kelimelik diceware birincil. Passkey "klasik güçte" diye etiketli. Yedek API'de hibrit PQ TLS. |
| 29 | Reveal sırası istismarı (nadir token avcılığı) | Provenance hash commit; CID reveal'den önce pinlenmez; satış sonrası gelecekteki L2 bloğu tabanlı `startingIndex`; hash 0 ise yeniden commit yolu. Sequencer ve bekleyen çağıranın etkisi açıklanır. |
| 30 | Zaman damgası manipülasyonu / kayması | Arbitrum sequencer'ı zaman damgasını yaklaşık 24 saate kadar geride, ~1 saate kadar ileride tutabilir. Bu yüzden `MIN_EXIT_DELAY ≥ 72 saat` (etkin ≥48 saat), `MIN_RECOVERY_DELAY ≥ 5 gün`. Expiry'ler yaklaşık kabul edilir. Gerçek sınırlar Robinhood Chain'de doğrulanacak. |
| 31 | Ele geçirilmiş relayer | Mesajı değiştiremez. Bekletirse kısa deadline ve `supersedes` devreye girer. Ücret yalnızca başarıda ödenir. Herkes gönderebilir. Relayer günlüğü "kanıt" sayılmaz. |
| 32 | Yanlış yapılandırılmış değiştirilemez koleksiyon | Sihirbazda fork simülasyonu, okunur tarihler, her yaprak türü için örnek Merkle kanıtı testi. Mint başlamadan önce yeniden dağıtım önerilir. |
| 33 | iOS/tarayıcı depolama silinmesiyle journal ve seed kaybı | `storage.persist()`, iOS'ta zorunlu PWA, OPFS ikinci kopya, şifreli yedekten geri yükleme, silinme algılanınca otomatik devralma; ağaç bütçesi takibi. |
| 34 | DA komitesi (AnyTrust ise) veriyi saklar veya yanlış onaylar | Doğrulanacak; doğrulanırsa şeffaflık sayfasına ve güven sınırlarına yazılır. |

### 9.2 Formel invariant'lar (property ve Halmos testleri)
- **I1** `totalHeld == Σbalance + Σlocked + ΣrelayerCredit ≤ address(vault).balance` (zorla gönderilen ETH nedeniyle eşitlik değil, ≤).
- **I2** `holderOf[c][id] != 0 ⇔ IERC721(c).ownerOf(id) == vault`.
- **I3** Hesap başına her `(keyEpoch, q)` ve her `(recoveryEpoch, r)` en fazla bir kez kabul edilir. Nonce kesin olarak artar. Kullanılmış bir keyCommit yeniden kurulamaz; her keyCommit en fazla bir hesaba aittir.
- **I4** Bir hesabın varlıkları yalnızca şu yollarla azalır: (a) o hesabın geçerli PQ op'u (beta'da + cosig), (b) hesabın imzaladığı listing veya teklifin doldurulması, (c) PQ kurtarma anahtarıyla sonlanan kurtarma. Soğuk hesapta (a) yalnızca kuyruk ve gecikme sonrasında.
- **I5** Tüm ön koşulları (epoch, q, deadline, cosig, minGas, frozen değil) geçen geçerli PQ imzası nonce'u her zaman tüketir. Ön koşullardan biri tutmazsa tx revert eder ve hiçbir durum değişmez.
- **I6** `keyCommit`, `recoveryCommit` ve `cosigner` yalnızca hesabın kendi PQ yolu veya sonlanmış kurtarma ile değişir. `exitDelay`, `guardAccount`, `recoveryCosigner` hiç değişmez. Beta vault'unda `cosigner != 0` her zaman.
- **I7** Tavanlar yalnızca ECDSA girişlerini sınırlar. Hiçbir koşul çıkışları, iptalleri, göçü veya kurtarmayı engellemez; iç alacaklar asla revert etmez.
- **I8** `fee + royalty ≤ price`. Ücret sabitleri değişmez.
- **I9** `totalHeld` yalnızca ECDSA girişleriyle artar ve her artış sonrası `totalHeld ≤ GLOBAL_TVL_CAP`.
- **I10** `linkedAccount[w]` yalnızca `w`'nin kendi onayıyla ayarlanır.
- **I11** Sıcak hesapta `balance ≤ HOT_BALANCE_CAP` ve `nftCount ≤ HOT_NFT_CAP`; fazlası her zaman `guardAccount`'a gider.

### 9.3 Olay müdahale planı (admin ve pause yok)
1. **Tespit:** Zincir dışı izleyici I1, I2, I9 ve olay akışlarını sürekli kontrol eder; anormal kurtarma, toplu çıkış veya doğrulayıcı reddi oranı alarmı.
2. **İletişim:** Önceden hazırlanmış metinlerle uygulama banner'ı, e-posta/push bildirimi, sosyal kanallar ve şeffaflık sayfası. Ne bildiğimiz, ne bilmediğimiz ve kullanıcının ne yapması gerektiği açıkça yazılır.
3. **Çıkışa yönlendirme:** Arayüz "çıkış modu"na geçer: yeni listeleme ve mint önerilmez, `UNVAULT`/`WITHDRAW`/`MIGRATE` (hazırsa) tek tıkla sunulur. Relayer'lar çıkış op'larına öncelik verir ve bu op'ları ücretsiz relay eder.
4. **Kontrat seviyesinde yapılabilecekler sınırlıdır:** Vault durdurulamaz. Sunset zaten yeni ECDSA mevduatlarını ve koleksiyon oluşturmayı durdurur; global TVL tavanı zararın üst sınırıdır.
5. **Sonrası:** Düzeltilmiş v2 vault'u yayınlanır (göç `MIGRATE` ile), kamuya açık olay sonrası raporu ve bug bounty ödemesi yapılır.
6. Plan testnet betasında bir kez tatbik edilir.

---

## 10. Denetim olmadan test ve yayın planı

1. **Önce spesifikasyon:** Bayt düzeyinde ve dondurulmuş bir belge. Digest alanları, op kodlaması, LMS parametreleri, ayrıştırma kuralları, türetme yolları (kurtarma determinizmi dahil), revert/tüketme kuralları, invariant'lar ve yasaklı türetmeler burada tanımlanır. Spesifikasyon kod yazılmadan önce en az bir dış kriptograf tarafından okunur (tam denetim değildir).
2. **Test vektörleri:**
   - NIST ACVP LMS sigVer vektörlerinden tam `LMS_SHA256_M32_H10 / LMOTS_SHA256_N32_W4` parametre setine ait olanlar filtrelenip Solidity doğrulayıcıdan geçirilir.
   - RFC 8554 Ek F vektörleri HSS (L=2) biçiminde ve farklı türlerde (W8 dahil) olduğu için, HSS imzası ayrıştırılıp iç LMS imzaları yalnızca testte kullanılan genel parametreli bir doğrulayıcı derlemesiyle denetlenir.
   - Cisco hash-sigs ve BouncyCastle ile H10/W4 için kendi bilinen-cevap vektörlerimiz (KAT) üretilir; anahtar, digest, imza, I, accountId ve digest türetmeleri repoda yayınlanır.
   - Negatif vektörler: yanlış tür, yanlış q, fazladan bayt, kısaltma.
3. **Diferansiyel testler:** Bizim TS/WASM imzalayıcımız, CLI imzalayıcı, Cisco hash-sigs (C, FFI/WASM) ve BouncyCastle LMS çıktıları Foundry FFI ile Solidity doğrulayıcıya karşı denenir. 100k+ rastgele mesaj kullanılır. Her bit çevirme ve kısaltma mutantı reddedilmelidir. Checksum sınırındaki digest'ler (tüm-0 / tüm-F) ayrıca test edilir. accountId, I, kurtarma türetmeleri ve op digest'i için TS imzalayıcı, CLI ve Solidity arasında diferansiyel KAT. İkinci bağımsız referans olarak, tercihen farklı bir kişi tarafından yazılmış küçük bir Python implementasyonu eklenir.
4. **WYSIWYS fuzz:** İmzalayıcının op çözücüsü ile Solidity `abi.decode` çıktısının rastgele girdilerde eşit olduğu doğrulanır (imzalayıcının gösterdiği = zincirin yürüttüğü).
5. **Fuzz ve invariant:** Foundry invariant testleri ve Medusa/Echidna ile I1–I11 sınanır. Handler aktörleri: relayer, saldırgan, seçilmiş gas limitli griefer, revert eden veya yeniden giren alıcı, onaysız depositor, soğuk hesap hırsızı, kurtarma yarışçısı, **LINK ele geçirici**, **cosig yakma griefer'ı** (çöp cosig ile aynı lmsSig), **ikiz hesap açıcı**, **self-dealing aktörü** (iki cüzdan arasında `MAX_PRICE` döngüsü; global TVL invariant'ı), süresi geçmiş imzayı gönderen aktör.
6. **Sembolik analiz:** Halmos ile doğrulayıcının basamak ve checksum mantığı, ücret aritmetiği, Vault Guard yönlendirmesi ve kuyruk/veto/kurtarma durum makinesi.
7. **Statik analiz ve mutasyon:** Slither, Aderyn ve Gambit mutasyon testi. Hedef: mutantların %90'ından fazlasının öldürülmesi; kalan her mutant gerekçelendirilir.
8. **Sahtecilik demosu testleri:** Aynı yaprakta iki imzanın naif bir kontratta sahteciliğe izin verdiği, bizim kontratımızda ise reddedildiği gösterilir. Ek olarak kurtarma kitinin iki kez girilmesinin aynı baytı ürettiği ve takeover ile eski cihazın eşzamanlı imzalamasında `K`/+32 kuralının çakışmayı önlediği gösterilir.
9. **İstemci testleri:** Playwright ve sanal WebAuthn ile imza ile gönderim arasında çökme, eski yedekten geri yükleme ve devralma, iki sekme yarışı, iki cihaz yarışı, takeover sırasında eski cihazın çevrimiçi imzalaması, kurtarma kitinin iki cihazda girilmesi, ikinci chainId'de replay, iOS depolama silinmesi simülasyonu (Safari/WebKit, PWA ve PWA'sız), SharedWorker olmayan tarayıcıda kilit davranışı, LINK kontrolü ve kurtarma tatbikatı.
10. **Gas ve boyut:** CI'da gas snapshot'ları, en kötü durum digest bütçesi, 16 op × en kötü digest için blok gas limiti testi ve kontrat boyutu kontrolü.
11. **Zincire özgü testler:** Robinhood Chain fork'u ve testnet'inde SHA-256 precompile ve ArbSys (`arbBlockNumber`, `arbBlockHash`) davranışı, zaman damgası sınırları, `blockhash`/`arbBlockHash` = 0 yolu ve `finalizeStartingIndex` yeniden commit akışı, `MaxCodeSize`.
12. **Yayın aşamaları:**
    - Özel testnet.
    - **Herkese açık testnet (46630), 4+ hafta.** Pilot creator'lar, ücretli bug bounty, "Quantum Bounty" ve "Private-Key Challenge": bir PQ hesabını fonlayan ECDSA cüzdanının özel anahtarı açıklanır; fonların yine de güvende kaldığı gösterilir (beta hibrit modunda ortak imza cüzdanı farklı tutulur ve bu açıkça belirtilir). Olay müdahale tatbikatı.
    - **Tavanlı mainnet betası (4663):** sabit `ACCOUNT_DEPOSIT_CAP` (ör. 0,5–2 ETH), `GLOBAL_TVL_CAP` (ör. 25–100 ETH; tüm ECDSA girişlerini kapsar), `HOT_BALANCE_CAP`, `HOT_NFT_CAP`, `MAX_PRICE` (ör. 1 ETH), `COLLECTION_REVENUE_CAP`, **zorunlu hibrit AND**, `SUNSET_TS`. Sunset sonrası yeni `depositETH` ve yeni koleksiyon oluşturma durur. Mint, satış, royalty ve tüm çıkışlar global tavan içinde çalışmaya devam eder.
    - Tavanlar yalnızca harici denetim veya denetim yarışmasından sonra, **yeni bir vault sürümüyle** artırılır. Kullanıcılar PQ imzalı `MIGRATE` ile doğrudan v2'ye geçer.

---

## 11. MVP kapsamı ve sonraki fazlar

**MVP (v1-beta) içinde:**
- Kontratlar: `LMSVerifier`, `PQVault` (PoP'lu hesap açılışı, sıcak/soğuk çift ve Vault Guard, ETH defteri, saklama, iki taraflı LINK, list/cancel/buy, unvault/withdraw/transfer, ROTATE, deterministik kurtarma, soğuk hesap kuyruğu ve veto, relayer ücreti, global TVL tavanı, `MIGRATE` çıkış yolu), `CollectionFactory`, `PQCollection721`, `RoyaltySplitter`.
- Zincir dışı: izole web imzalayıcı (ayrı alan adı, iOS'ta PWA), açık kaynak CLI imzalayıcı, Next.js uygulaması (hesap, mint, kasam, listele/al, çıkar, kurtarma, tahliye sihirbazı, creator sihirbazı), açık kaynak relayer, indexer (olaylar → Postgres), IPFS + Arweave pinleme, bildirim izleyicisi, invariant izleyicisi ve olay müdahale runbook'u, "ne PQ / ne klasik" şeffaflık sayfası.

**MVP dışında:**
- Teklifler (v1.1)
- Koleksiyon çapı teklifler ve açık artırma
- Vasiler ve miras
- Harici ERC-721 kasası
- SLH-DSA, ML-DSA, Falcon
- Çok zincirli dağıtım
- Donanım imzalayıcı ve imzalı masaüstü/eklenti imzalayıcı

| Faz | Süre (yaklaşık) | Çıktı |
|---|---|---|
| F0 | 2–3 hafta | Spesifikasyon (kurtarma determinizmi, revert/tüketme kuralları dahil), LMSVerifier, ACVP/KAT vektörleri, diferansiyel test düzeneği, Python referansı |
| F1 | 3–4 hafta | PQVault çekirdeği (PoP'lu hesap, LINK, saklama, ETH, Vault Guard, TVL tavanı, kurtarma, kuyruk, MIGRATE) + invariant testleri + boyut ölçümü |
| F2 | 2–3 hafta | Fabrika, koleksiyon, marketplace, splitter, imzalayıcı (PWA, journal, devralma), relayer, indexer, izleyiciler |
| F3 | 4+ hafta | Herkese açık testnet betası, bug bounty, Quantum Bounty, pilot creator'lar, kurtarma ve olay müdahale tatbikatları |
| F4 | — | Tavanlı mainnet betası (sunset tarihli, zorunlu hibrit) |
| F5 | — | Teklifler (v1.1), sıcak hesap için günlük harcama limitleri |
| F6 | — | Harici denetim, ardından tavanları artıran v2 (MIGRATE ile geçiş): SLH-DSA-128-24 (durumsuz), vasiler, miras, etiketli harici ERC-721 kasası, çok zincirli dağıtım, Stylus üzerinden ML-DSA araştırması |

**Rakiplerden ve Qubit Cats'ten farkımız:**
1. Tek PQ hesabı, çok NFT ve ETH, toplu imza.
2. Para da PQ: gelir, royalty, mint geliri, ücretler.
3. Standart ve test vektörlü şema; durumsuz şemaya PQ imzalı göç yolu.
4. Anahtar tuzaklarının kaldırılması: zincirde nonce, güvenli geri yükleme, deterministik kurtarma, soğuk kasa, Vault Guard.
5. Denetimsiz beta için zorunlu hibrit güvenlik ve global TVL tavanı.
6. Tek koleksiyon değil launchpad: sahipsiz ve değiştirilemez koleksiyonlar, kasaya mint, PQ hesaplı allowlist.
7. Zorunlu marketplace royalty'si.
8. Provenance rozetleri.
9. Tek tıkla OpenSea'ye çıkış.
10. Açık kaynak CLI imzalayıcı ve relayer.
11. Dürüst şeffaflık sayfası ve yayınlanmış olay müdahale planı.

---

## 12. Açık sorular / kurucunun karar vermesi gerekenler

1. **Robinhood Chain doğrulamaları:** Ağ kimlikleri (4663/46630), kontrat dağıtımının izinsiz olup olmadığı, `MaxCodeSize` (PQVault 24 KB'ı aşabilir), **DA modu (L1 blob mu, AnyTrust/DAC mı)**, Stylus'un açık olup olmadığı, force inclusion gecikmesi, **zaman damgası sapma sınırları**, **ArbSys `arbBlockNumber`/`arbBlockHash` davranışı**, Timeboost veya öncelikli sıralama, zincir sahibi ve yükseltme yönetişimi, CreateX/Safe singleton factory'nin varlığı, Robinhood Wallet'ın dapp/kontrat çağrısı ve EIP-712 desteği, ~2,5 KB imzanın gerçek veri maliyeti.
2. **Şema:** Ölçülen LMS maliyeti kabul edilebilir değilse Keccak WOTS+ XMSS tarzına mı geçilecek (ucuz, standart dışı)? Yoksa v1'de doğrudan durumsuz SLH-DSA-128-24 mü kullanılacak (durum tuzağı yok, ama yeni ve incelenmemiş kod, taslak standart)?
3. **Ağaç yüksekliği:** H10 (1.024 imza) mı, düşük donanımlı telefonda daha hızlı anahtar üretimi için H8 mi? Sık depolama silinmesi (iOS) ve devralma başına ~33 yaprak maliyeti H8'i zorlaştırır.
4. **Hibrit AND ortak imza:** Beta'da zorunlu (önerimiz ve plan varsayımı). `recoveryCosigner` için ayrı cüzdan zorunlu mu, önerilen mi? Beta sonrası v2'de isteğe bağlı hale gelecek mi? Ek cüzdan penceresi ve kaybedilebilir ikinci anahtar maliyeti var.
5. **Ücretler:** İkincil %1 ve birincil %5 Robinhood Chain kitlesi için uygun mu? Beta vault'unda ücretler 0 mı olsun (sabit oldukları için sonradan değiştirilemez)? İlk creator'lara teşvik verilecek mi? Kasa içi işlemlere daha düşük ücret uygulanacak mı?
6. **Beta tavanları ve sunset:** `ACCOUNT_DEPOSIT_CAP`, `GLOBAL_TVL_CAP`, `HOT_BALANCE_CAP`, `HOT_NFT_CAP`, `MAX_PRICE`, `COLLECTION_REVENUE_CAP` ve sunset tarihi için kesin değerler. Global tavan dolduğunda ECDSA alımlarının revert etmesinin kullanıcı deneyimine etkisi.
7. **Sıcak/soğuk varsayılanları:** `exitDelay` (öneri ≥72 saat, zaman damgası kayması nedeniyle) ve `recoveryDelay` (öneri 8 gün, en az 5; ortak imzasız 30 gün) değerleri. Soğuk hesapta kurtarma kitinin baskın olmasının ve sıcak hesap tavanlarının kullanıcıya nasıl anlatılacağı.
8. **Relayer ekonomisi:** Sabit mi, gas'a endeksli ücret mi? Beta'da sübvansiyon olacak mı? Kaç bağımsız relayer? Olay müdahalesinde ücretsiz çıkış relay bütçesi.
9. **Reveal rastgeleliği:** Gelecekteki L2 bloğu tabanlı `startingIndex` ve yeniden commit yolu yeterli mi (sequencer ve bekleyen çağıranın etkisi açıklanır), yoksa VRF veya drand (ek klasik bağımlılık) mı?
10. **Teklifler:** MVP'de mi v1.1'de mi? Likidite için önemli, ama invariant yüzeyini büyütüyor.
11. **İmzalayıcı dağıtımı:** Ayrı alan adı + IPFS'e pinlenmiş sürüm yeterli mi? iOS'ta zorunlu PWA kurulumunun dönüşüm oranına etkisi. Masaüstü veya eklenti imzalayıcının ve donanım imzalayıcının zaman planı.
12. **Bağımsız inceleme:** Tam denetim olmasa da spesifikasyonu okuyacak bir kriptograf ve Python referansını yazacak ayrı bir kişi; bug bounty bütçesi ve tavan artırmadan önceki denetim zamanlaması.
13. **Hukuk ve düzenleme:** Türkiye'den (SPK kripto varlık hizmet sağlayıcı çerçevesi, MASAK) ücret alan bir NFT marketplace'i işletmek; Robinhood Chain ekosistem koşulları ve KYC gereksinimi; kurtarılamayan anahtarlar için kullanım koşulları; "kuantum korumalı" pazarlama metninin hukuki incelemesi.
14. **Faz 2 kapsamı:** Vasiler (M-of-N), miras/ölü adam anahtarı, harici ERC-721 kasası (yükseltilemezlik kontrolü + "PQ saklama, ihraççı klasik" etiketi), çok zincirli göç, kasa içi koleksiyon teklifleri ve açık artırmalar, v2 vault'unun v1 koleksiyonlarını ve provenance'ı tanıma biçimi.
