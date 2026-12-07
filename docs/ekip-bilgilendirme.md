# Qwaddle — Ekip Bilgilendirme Belgesi

> **Kime:** Qwaddle ekibindeki herkes. Teknik olmayan arkadaşlar 1, 2, 4, 7, 8 ve 10. bölümleri okuyarak sistemi baştan sona anlayabilir. Geliştiriciler belgenin tamamını okumalı.
> **Kaynaklar:** Kodun uyacağı tek doğru kaynak [`mvp-spesifikasyonu.md`](./mvp-spesifikasyonu.md). Geniş tasarım ve gerekçeler [`tasarim-plani.md`](./tasarim-plani.md) içinde. Bu belge ikisini sade bir dille anlatır; çelişki görürseniz MVP spesifikasyonu geçerlidir.
> **Durum:** v1-beta, **denetimden geçmemiş** kod. Tarih: 2026-12-06.

---

## İçindekiler

1. [Qwaddle nedir, neden var?](#1-qwaddle-nedir-neden-var)
2. [Temel kavramlar sözlüğü](#2-temel-kavramlar-sözlüğü)
3. [Mimari genel bakış](#3-mimari-genel-bakış)
4. [Uçtan uca akışlar](#4-uçtan-uca-akışlar)
5. [LMS imzası nasıl çalışır?](#5-lms-imzası-nasıl-çalışır)
6. [Mesaj bağlama ve tekrar (replay) koruması](#6-mesaj-bağlama-ve-tekrar-replay-koruması)
7. [Güvenlik modeli](#7-güvenlik-modeli)
8. [Ücretler ve gelir akışı](#8-ücretler-ve-gelir-akışı)
9. [Repo yapısı ve geliştirici rehberi](#9-repo-yapısı-ve-geliştirici-rehberi)
10. [Yol haritası ve SSS](#10-yol-haritası-ve-sss)

---

## 1. Qwaddle nedir, neden var?

### 1.1 Qwaddle nedir?

Qwaddle, Robinhood Chain (Arbitrum Orbit tabanlı bir EVM ağı) üzerinde çalışan bir **NFT launchpad'i ve buna bağlı bir marketplace'tir**. Creator'lar birkaç tıkla kendi NFT koleksiyonlarını yayınlar; koleksiyoncular bu NFT'leri mint eder, alır, satar. Arayüz piksel sanat tarzındadır, ama asıl fark arka plandadır: mint edilen her NFT ve kasa içindeki satışlarda satıcıya düşen paylar, **kuantum sonrası (post-quantum, PQ) bir imzayla korunan bir kasada (vault)** tutulur.

Pratikte şöyle çalışır: Her kullanıcı bir kez bir **PQ hesap** açar. Bu hesap, tek ve değiştirilemez bir akıllı kontrat olan `QwaddleVault` içinde yaşar. Hesaptaki NFT'ler ve ETH bakiyesi ancak **NIST SP 800-208'de tanımlı LMS (hash tabanlı) imza** ile hareket ettirilebilir. Beta sürümünde buna ek olarak, hesaba bağlı normal cüzdanın da (MetaMask, Robinhood Wallet vb.) işlemi göndermesi gerekir. Kullanıcı bir NFT'yi istediği an kasadan çıkarıp normal bir ERC-721 olarak OpenSea gibi yerlerde kullanabilir; o andan sonra NFT klasik güvenliğe döner. Kısacası: **kasadaki varlıklar yalnızca post-quantum imzayla hareket eder; zincirin kendisi, normal cüzdanlar ve kasa dışındaki varlıklar klasik kalır.**

### 1.2 Neden var? Kuantum tehdidi sade anlatımla

Bugün neredeyse bütün blokzincir cüzdanları **ECDSA** (eliptik eğri imzası, secp256k1) kullanır. ECDSA'nın güvenliği, "açık anahtardan gizli anahtarı bulmak" probleminin klasik bilgisayarlar için pratikte çözülemez olmasına dayanır.

**Shor algoritması** bu varsayımı kırar. Yeterince büyük ve hataya dayanıklı bir kuantum bilgisayar, Shor ile bir açık anahtardan gizli anahtarı hesaplayabilir. Böyle bir makine bugün yok ve ne zaman geleceği belirsiz, ama:

- Bir Ethereum adresi bir kez işlem gönderdiğinde **açık anahtarı zincirde herkese görünür** hale gelir. O gün geldiğinde bu adreslerin gizli anahtarı hesaplanabilir.
- "Şimdi topla, sonra kır" mantığı: zincir verisi kalıcıdır, saldırgan bugünden bekleyebilir.
- Varlıkları güvenli bir şemaya taşımak zaman alır; hazırlığa erken başlamak gerekir.

**Hash tabanlı imzalar neden dayanıklı?** LMS gibi şemalar yalnızca bir **hash fonksiyonunun** (bizde SHA-256) güvenliğine dayanır. Shor algoritması hash fonksiyonlarına uygulanmaz, çünkü hash fonksiyonlarında Shor'un yararlandığı türden bir cebirsel yapı (eliptik eğri veya çarpanlara ayırma gibi) yoktur. Bir hash'i tersine çevirmenin bilinen en iyi kuantum yöntemi hâlâ kaba kuvvet aramasıdır.

**Grover etkisi:** Kuantum bilgisayarlar kaba kuvvet aramasını **Grover algoritması** ile hızlandırabilir, ama en fazla karekök kadar. Yani 256 bitlik bir hash'in tersini bulmak klasik olarak ~2²⁵⁶ adım iken kuantumda ~2¹²⁸ adım olur. 2¹²⁸ hâlâ ulaşılamaz kabul edilir. Bu yüzden LMS'te 32 baytlık (256 bit) hash çıktısı (`n = 32`) kullanıyoruz: Grover sonrası da yaklaşık 128 bitlik güvenlik payı kalır.

| | ECDSA (bugünkü cüzdanlar) | LMS (Qwaddle kasası) |
|---|---|---|
| Neye dayanır? | Eliptik eğri ayrık logaritma problemi | Yalnızca hash fonksiyonu (SHA-256) |
| Shor algoritması | **Kırar** (açık anahtardan gizli anahtar) | Uygulanamaz |
| Grover algoritması | — | Güvenliği yarıya indirir (256 → ~128 bit), hâlâ yeterli |
| Standart | SEC 2 / Ethereum | RFC 8554, NIST SP 800-208 |
| İmza boyutu | 65 bayt | 2.508 bayt |
| Durum | Durumsuz (aynı anahtar sınırsız imza) | **Durumlu**: her yaprak yalnızca bir kez kullanılır (bkz. §5) |

> **Dürüstlük kuralı (pazarlama dahil herkes için):** "İlk PQ launchpad", "kuantum geçirmez (quantum-proof)", "tamamen kuantum güvenli" **demiyoruz**. Doğru ifade: *"Kasadaki varlıklar yalnızca post-quantum (NIST SP 800-208 LMS, hash tabanlı) imzayla hareket ettirilebilir. Zincir, normal cüzdanlar ve kasa dışındaki varlıklar klasik kalır. Kod denetlenmemiş beta sürümüdür."* Ayrıca "FIPS doğrulanmış" veya "NIST onaylı ürün" de demiyoruz: biz NIST'in standartlaştırdığı algoritmayı *kullanıyoruz*, ürünümüz bir sertifika almadı.

---

## 2. Temel kavramlar sözlüğü

| Kavram | Sade anlatım | Teknik not |
|---|---|---|
| **PQ hesap** | Kasanın içinde kullanıcıya ait "kuantum sonrası hesap". NFT'leri ve ETH bakiyesini tutar. Kullanıcı başına bir tane. | `accounts[accountId]` kaydı; `pubKey`, `recoveryPubKey`, `cosigner`, `nextLeaf`, `keyEpoch`, `ethBalance` vb. |
| **Vault (kasa)** | Herkesin PQ hesabının tutulduğu tek akıllı kontrat. NFT'leri fiziksel olarak o tutar. | `QwaddleVault`; değiştirilemez, admin'siz. |
| **Cosigner (ortak imzacı)** | PQ hesaba bağlı normal cüzdan. Beta'da her yetkili işlemi bu cüzdanın göndermesi gerekir. Tek başına kasadan varlık çıkaramaz; kırılırsa hesabı kilitleyebilir (bkz. §7.2). | `msg.sender == cosigner` kontrolü. Hesabı açan cüzdan cosigner olur. |
| **LMS** | Kasayı koruyan hash tabanlı imza türü. Kuantum bilgisayarların kırabildiği matematiğe dayanmaz. | RFC 8554 / NIST SP 800-208; `LMS_SHA256_M32_H10` + `LMOTS_SHA256_N32_W4`. |
| **Yaprak (leaf) / nonce** | Her PQ anahtarı 1.024 "tek kullanımlık imza hakkından" oluşur. Her işlem bir hak (yaprak) harcar. Aynı yaprak iki kez kullanılmamalı. | Yaprak indeksi `q` (0–1023). Zincirde `nextLeaf` tutulur; `q >= nextLeaf` zorunlu. |
| **keyEpoch (anahtar dönemi)** | Anahtarın "kaçıncı sürüm" olduğunu gösteren sayaç. Anahtar her değiştiğinde 1 artar. | Digest'e girer; eski anahtarla atılmış imzaları geçersiz kılar. |
| **Ana anahtar** | Günlük işlemleri imzalayan PQ anahtarı (1.024 yapraklık bir LMS ağacı). | `purpose = 0x01`. Açık anahtar 56 bayt: `lmsType ‖ otsType ‖ I ‖ T[1]`. |
| **Kurtarma anahtarı** | Ayrı tutulan ikinci bir PQ anahtarı. Cüzdan veya ana anahtar kaybolursa hesabı, bir bekleme süresinden sonra yeni anahtara/cüzdana devretmeye yarar. MVP'de sonradan değiştirilemez. | `purpose = 0x02`, ayrı LMS ağacı ve ayrı `recoveryNextLeaf`. `RECOVERY_DELAY` zaman kilidi. |
| **PoP (sahiplik kanıtı)** | Hesap açarken "bu anahtar gerçekten bende" demek için atılan ilk imza. | Ağacın 0. yaprağıyla `OPEN` imzası; hesap `nextLeaf = 1` ile başlar. |
| **Digest** | İmzalanan şeyin 32 baytlık "parmak izi". Zincir, hesap, işlem türü gibi her şey içine karıştırılır. | `keccak256(abi.encode("QWADDLE_V1", chainid, vault, accountId, keyEpoch, q, opType, keccak256(opData)))`. |
| **Vault'a koyma (deposit)** | Normal cüzdandaki bir Qwaddle NFT'sini kasaya koymak. | `depositNFT(collection, tokenId, accountId)`; yalnızca fabrika koleksiyonları. |
| **Unvault (kasadan çıkarma)** | NFT'yi kasadan çıkarıp normal bir cüzdana göndermek. O andan itibaren klasik güvenlik. | `UNVAULT_NFT` op'u; NFT'de kalıcı `everLeft` işareti kalır. |
| **Launchpad** | Creator'ların kendi koleksiyonunu yayınladığı bölüm. | `QwaddleFactory`. |
| **Factory (fabrika)** | Yeni koleksiyon kontratlarını üreten kontrat. Kasa yalnızca bu fabrikanın ürettiği koleksiyonları tanır. | `createCollection(...)`. |
| **Collection (koleksiyon)** | Bir NFT serisinin ERC-721 kontratı. Sahibi yoktur, sonradan değiştirilemez. | `QwaddleCollection` (OpenZeppelin tabanlı ERC-721). |
| **Mint** | Koleksiyondan yeni bir NFT basmak. Qwaddle'da NFT doğrudan alıcının PQ hesabına (kasaya) düşer. | `mint(quantity, toAccountId)` payable → vault'a `recordMint`. |
| **Listing (ilan)** | Kasadaki bir NFT'yi belirli bir fiyattan satışa koymak. | `LIST` op'u → `listings[listingId]`. `CANCEL` ile iptal. |
| **Royalty (telif)** | Her ikincil satıştan creator'a giden pay. Kasa içi satışlarda zorunlu. | Koleksiyon başına sabit, en fazla %10 (`royaltyBps ≤ 1000`). |
| **Treasury hesabı** | Qwaddle'ın kendi PQ hesabı (#1), Genesis'in sahibi. Gelir almaz; ücretler protokol cüzdanına doğrudan gider. | Hesap 1 (constructor'da açılır). |
| **Op (işlem türü)** | İmzalı işlemlerin adı: `WITHDRAW_ETH`, `UNVAULT_NFT`, `TRANSFER_NFT`, `LIST`, `CANCEL`, `ROTATE_KEY`, `SET_COSIGNER`, `CANCEL_RECOVERY`, `ROTATE_RECOVERY`. | `opType` + `opData`, `execute(...)` ile gönderilir. |
| **ROTATE (anahtar yenileme)** | Yaprakları bitmeye yaklaşan anahtarı yepyeni bir anahtarla değiştirmek. | `ROTATE_KEY(newPubKey)`, `keyEpoch++`. |
| **Tavanlar** | Beta'da riski sınırlamak için hesap başına ve toplamda kasaya girebilecek ETH sınırı. | `ACCOUNT_DEPOSIT_CAP`, `GLOBAL_TVL_CAP`; sonradan değiştirilemez. |
| **TVL** | Kasada kilitli toplam değer (Total Value Locked). | Global tavanla sınırlı. |

---

## 3. Mimari genel bakış

### 3.1 Bileşen diyagramı

```
┌──────────────────────────── KULLANICININ CİHAZI (tarayıcı) ────────────────────────────┐
│                                                                                         │
│  ┌───────────────────────────┐          ┌──────────────────────────────────────────┐    │
│  │  Qwaddle piksel arayüzü    │  istek   │  PQ imzalayıcı (packages/pq-signer)       │    │
│  │  (app/)                    │ ───────► │  - ana sır / kurtarma sırrı (şifreli)     │    │
│  │  koleksiyonlar, kasam,     │ ◄─────── │  - LMS ağacı kurma (WebWorker)            │    │
│  │  listele/al, kurtarma      │  imza    │  - yaprak takibi, digest üretimi, imza    │    │
│  └────────────┬──────────────┘          └──────────────────────────────────────────┘    │
│               │ tx gönder (imza + opData)                                               │
│  ┌────────────▼──────────────┐                                                          │
│  │ Normal cüzdan (cosigner)   │  MetaMask / Robinhood Wallet — ECDSA, klasik             │
│  └────────────┬──────────────┘                                                          │
└───────────────┼─────────────────────────────────────────────────────────────────────────┘
                │ EVM işlemi (msg.sender = cosigner)
┌───────────────▼──────────────────── ROBINHOOD CHAIN (EVM, Arbitrum Orbit) ──────────────┐
│                                                                                          │
│   ┌────────────────────┐   createCollection   ┌───────────────────────────────┐          │
│   │  QwaddleFactory     │ ───────────────────► │ QwaddleCollection (ERC-721)    │ × N      │
│   │  (kayıt: isCollection)                    │ sahipsiz, değiştirilemez        │          │
│   └─────────┬──────────┘                      └───────────┬───────────────────┘          │
│             │ "bu koleksiyon bizim mi?"                    │ mint → NFT'yi vault'a basar   │
│             ▼                                              ▼   + recordMint(...)          │
│   ┌──────────────────────────────────────────────────────────────────────────────┐       │
│   │  QwaddleVault  (değiştirilemez, admin yok)                                    │       │
│   │  - PQ hesaplar (pubKey, recoveryPubKey, cosigner, nextLeaf, keyEpoch, bakiye)  │       │
│   │  - NFT sahiplik defteri: ownerAccount[collection][tokenId]                     │       │
│   │  - listings, buy, ücret/royalty dağıtımı, tavanlar, kurtarma                   │       │
│   │  - execute(...) ──► LMSVerifier.verify(pubKey, digest, sig)                    │       │
│   └───────────────────────────────────────┬──────────────────────────────────────┘       │
│                                           │ staticcall                                    │
│                               ┌───────────▼───────────┐     ┌──────────────────────┐     │
│                               │ LMSVerifier (library)  │ ──► │ SHA-256 precompile    │     │
│                               │ saf, durumsuz          │     │ (adres 0x02)          │     │
│                               └───────────────────────┘     └──────────────────────┘     │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Kontratlar ve sorumlulukları

| Kontrat | Ne yapar? | Ne yapmaz? |
|---|---|---|
| `LMSVerifier` (library) | `verify(pubKey, message, sig) → bool`. RFC 8554'e göre imzayı doğrular. Sıkı ayrıştırma: tam uzunluk (2.508 bayt), sabit `lmsType`/`otsType`. | Durum tutmaz, para tutmaz, kimseyi tanımaz. |
| `QwaddleVault` | PQ hesapları açar; ETH ve NFT'leri tutar; imzalı işlemleri (`execute`) doğrular ve uygular; listeleme/satın alma; ücret, royalty ve tavanlar; kurtarma. | Owner, upgrade, pause, rescue fonksiyonu **yoktur**. Kimse kullanıcının varlığını PQ imzası olmadan hareket ettiremez. |
| `QwaddleFactory` | `createCollection(...)` ile yeni koleksiyon kontratı üretir ve kaydeder. Vault, yalnızca bu kayıttaki koleksiyonları kabul eder. | Koleksiyonları sonradan değiştiremez. |
| `QwaddleCollection` (ERC-721) | Fiyat, arz, cüzdan başı limit, başlangıç/bitiş zamanı ve royalty'si sabit bir koleksiyon. `mint(quantity, toAccountId)` ile NFT'yi doğrudan vault'a basar ve geliri vault üzerinden aynı işlemde koleksiyonun ödeme cüzdanına gönderir. | Owner'ı yok; `setBaseURI` yok; koleksiyonda para birikmez. |

### 3.3 İstemci: tarayıcıdaki imzalayıcı

- **Ana sır üretimi:** Tarayıcının güvenli rastgele sayı üreticisi (CSPRNG) ile 32 bayt. Asla cüzdan imzasından veya cüzdan kelimelerinden (mnemonic) türetilmez; aksi hâlde PQ güvenliği ECDSA seviyesine düşer.
- **Anahtar türetme (MVP §2):**
  - `SEED = SHA256("qwaddle/lms/seed" ‖ purpose ‖ chainId ‖ sır)`
  - `I = SHA256("qwaddle/lms/id" ‖ purpose ‖ chainId ‖ sır)[0:16]`
  - `x_q[i] = H(I ‖ u32(q) ‖ u16(i) ‖ u8(0xff) ‖ SEED)` (RFC 8554 Ek A)
  - `chainId` türetmeye girdiği için her zincirde **tamamen farklı** bir anahtar oluşur.
- **Ağaç kurma:** Ağaç başına 1.024 yaprak × 67 zincir × 15 hash ≈ 1 milyon SHA-256. Hesap açılırken iki ağaç (ana + kurtarma) kurulur, yani yaklaşık 2 milyon hash. WebWorker'da yapılır (tahmini birkaç saniye, cihaza bağlı).
- **Yaprak disiplini:** İmzalayıcı her imzadan önce zincirdeki `nextLeaf` ve `keyEpoch` değerini okur, aynı yaprağı asla iki farklı mesaj için kullanmaz (bkz. §5.4).
- **Saklama:** Sırlar düz metin olarak saklanmaz; parola tabanlı güçlü şifreleme (tasarım planında Argon2id) ile şifrelenir. Kullanıcıdan yedek dosyası ve kurtarma kiti alması istenir.
- **Gösterdiğini imzala:** İmzalayıcı, imzalayacağı işlemi kendisi çözüp kullanıcıya gösterir (ör. "0x12…ab adresine 0,4 ETH çek").

### 3.4 Zincir

| Konu | Değer |
|---|---|
| Ağ | Robinhood Chain (EVM, Arbitrum Orbit tabanlı L2) |
| Ağ kimliği | Üçüncü taraf kaynaklara göre testnet 46630, mainnet 4663 — resmî dokümandan ve testnet'te doğrulanacak |
| Geliştirme | Yerelde `anvil`, sonra herkese açık testnet |
| Kullanılan özellik | SHA-256 precompile (`0x02`) — LMS doğrulamasının neredeyse tamamı bu |
| Gas | İşlemi gönderen cüzdan öder (MVP'de relayer yok). Rakamlar testnet'te ölçülecek; tasarım planındaki değerler tahmindir. |

---

## 4. Uçtan uca akışlar

Her akış için üç soru: **Kullanıcı ne görür? Zincirde ne olur? PQ neyi korur?**

İmzalı tüm işlemler aynı kalıptan geçer:

```
kullanıcı onaylar ─► imzalayıcı: digest = f(chainid, vault, accountId, keyEpoch, q, opType, deadline, opData)
                 ─► LMS imzası (q. yaprak)
                 ─► cüzdan (cosigner) tx gönderir: execute(accountId, opType, opData, deadline, sig)
                 ─► vault: msg.sender == cosigner? süre dolmadı mı? q >= nextLeaf? q < 1024? LMS geçerli?
                 ─► hayır: revert, hiçbir şey tüketilmez
                 ─► evet: nextLeaf = q + 1 (yaprak harcandı), sonra işlemi uygula
                          işlem başarısız olursa (ör. yetersiz bakiye): OpFailed olayı, yaprak yine harcanmış
```

### 4.1 Hesap açma (anahtar üretimi, yedek, PoP)

| | |
|---|---|
| **Kullanıcı ne görür?** | "Kasanı oluştur" ekranı. Cüzdanını bağlar. Kısa bir "anahtar üretiliyor" animasyonu. Ardından **zorunlu yedek adımları**: şifreli yedek dosyasını indirme ve kurtarma kitini kaydetme/yazdırma, kitten rastgele birkaç kelimeyi yeniden yazarak doğrulama. Son olarak cüzdanda tek bir işlem onayı. |
| **Zincirde ne olur?** | `openAccount(pubKey, recoveryPubKey, popSig)` çağrılır. Vault PoP imzasını doğrular, hesabı oluşturur, `msg.sender`'ı **cosigner** olarak kaydeder, `nextLeaf = 1` (0. yaprak PoP'ta harcandı), `keyEpoch` başlangıç değerinde (0) başlar ve `accountId` döner. Mevcut kod taslağı kurtarma anahtarı için de aynı şekilde 0. yaprakla bir PoP ister (`recoveryNextLeaf = 1`); spesifikasyon bu noktada güncellenmeli. |
| **PQ neyi korur?** | PoP sayesinde başkasının açık anahtarıyla sahte hesap açılamaz (o anahtarla imza atamaz). Hesap açıldığı andan itibaren içine giren her varlık LMS imzası olmadan hareket edemez. |

```mermaid
sequenceDiagram
    actor K as Kullanıcı
    participant A as Arayüz
    participant S as PQ imzalayıcı
    participant W as Cüzdan (cosigner)
    participant V as QwaddleVault
    K->>A: "Kasanı oluştur"
    A->>S: anahtar üret
    S->>S: ana sır + kurtarma sırrı (CSPRNG)
    S->>S: iki LMS ağacı kur (WebWorker)
    S-->>K: yedek dosyası + kurtarma kiti
    K->>S: kiti doğrula (rastgele kelimeler)
    S->>S: PoP = LMS imzası (0. yaprak, OPEN)
    S-->>A: pubKey, recoveryPubKey, popSig
    A->>W: openAccount(...) işlemini onayla
    W->>V: openAccount(pubKey, recoveryPubKey, popSig)
    V->>V: PoP doğrula, cosigner = msg.sender, nextLeaf = 1
    V-->>A: accountId (olay)
```

> **Neden yedek zorunlu?** Admin yok. Anahtarı ve kurtarma kitini kaybeden kullanıcının varlıklarını **hiç kimse** geri getiremez; biz de dahil.

### 4.2 Koleksiyon oluşturma (launchpad)

| | |
|---|---|
| **Kullanıcı ne görür?** | Creator sihirbazı: ad, sembol, görsellerin/metadata'nın yüklenmesi (baseURI), arz, fiyat, cüzdan başı limit, başlangıç/bitiş zamanı, royalty oranı. Önizleme ve "Yayınla" butonu; cüzdanda tek onay. |
| **Zincirde ne olur?** | `QwaddleFactory.createCollection(name, symbol, baseURI, maxSupply, price, maxPerWallet, startTime, endTime, royaltyBps, creatorAccountId)` yeni bir `QwaddleCollection` kontratı dağıtır ve kaydeder. Tüm parametreler kalıcıdır. |
| **PQ neyi korur?** | Koleksiyon ayarları değişmez. Mint geliri ve royalty bilinçli olarak kasada tutulmaz (denetlenmemiş beta): koleksiyonun ödeme cüzdanına (varsayılan: oluşturan cüzdan) aynı işlemde gider; bu cüzdanı yalnızca creator hesabının cosigner'ı değiştirebilir. Koleksiyon dağıtımı normal bir ECDSA işlemidir (klasik). |

Creator'ın önce bir PQ hesabı olması gerekir (`creatorAccountId`).

### 4.3 Mint

| | |
|---|---|
| **Kullanıcı ne görür?** | Koleksiyon sayfasında adet seçer, "Mint" der, cüzdanında ödemeyi onaylar. NFT birkaç saniye içinde "Kasam" sayfasında "kasada" rozetiyle görünür. |
| **Zincirde ne olur?** | `collection.mint(quantity, toAccountId)` ödemeyle çağrılır. Koleksiyon zaman/arz/limit kontrollerini yapar, NFT'yi **vault adresine** basar ve vault'ta `recordMint(...)` ile `toAccountId`'ye kaydettirir. Ödeme ayrılır ve aynı işlemde doğrudan gönderilir: platform payı protokol cüzdanına, kalanı koleksiyonun ödeme cüzdanına (bkz. bölüm 8). Kasada gelir tutulmaz. |
| **PQ neyi korur?** | NFT hiçbir an normal bir cüzdanda durmaz; doğuştan kasadadır. Mint geliri bilinçli olarak kasada tutulmaz (denetlenmemiş beta): creator'ın normal cüzdanına gider ve klasik güvenliktedir. **Klasik kalan kısım:** ödeme, alıcının normal cüzdanından (ECDSA) gelir. |

```mermaid
sequenceDiagram
    actor K as Koleksiyoncu
    participant W as Cüzdan
    participant C as QwaddleCollection
    participant V as QwaddleVault
    K->>W: mint(2, accountId) + ödeme onayı
    W->>C: mint(2, accountId) {value}
    C->>C: zaman / arz / limit kontrolü
    C->>V: NFT'leri vault'a bas
    C->>V: recordMint(...) — yalnızca fabrika koleksiyonu çağırabilir
    V->>V: ownerAccount[col][id] = accountId
    V-->>V: %2,5 → protokol cüzdanı ; kalan → koleksiyon cüzdanı (aynı işlemde, doğrudan)
```

### 4.4 Vault'a NFT koyma (deposit)

| | |
|---|---|
| **Kullanıcı ne görür?** | Kasadan daha önce çıkardığı bir Qwaddle NFT'sini "Kasaya koy" ile geri koyar. Cüzdanda iki onay: izin (`approve`) ve yatırma. |
| **Zincirde ne olur?** | `depositNFT(collection, tokenId, accountId)`: vault, koleksiyonun fabrika koleksiyonu olduğunu ve `msg.sender`'ın NFT sahibi olduğunu kontrol eder, NFT'yi kendine çeker ve hesaba yazar. `everLeft` işareti silinmez (geçmiş korunur). |
| **PQ neyi korur?** | NFT kasaya girdiği andan itibaren PQ korumasındadır. Kasaya girene kadarki yolculuk klasiktir. MVP yalnızca Qwaddle fabrikasının koleksiyonlarını kabul eder. |

**ETH yatırma:** `depositETH(accountId)` ile herhangi bir cüzdan bir PQ hesabına ETH yatırabilir (imzasız). Hesap başına ve global tavanlar aşılırsa işlem reddedilir. Yatırılan ETH, hesabın PQ bakiyesine yazılır ve yalnızca `WITHDRAW_ETH` ile çıkar.

### 4.5 Listeleme

| | |
|---|---|
| **Kullanıcı ne görür?** | Kasadaki NFT'yi seçer, fiyat girer. İmzalayıcı "Koleksiyon X #12'yi 0,3 ETH'ye listele" özetini gösterir; kullanıcı imzalayıcıda onaylar, sonra cüzdanında işlemi gönderir. |
| **Zincirde ne olur?** | `execute(accountId, q, LIST, opData(collection, tokenId, price), sig)`. Vault cosigner'ı, yaprağı ve LMS imzasını kontrol eder; `listings[listingId]` kaydını oluşturur; `nextLeaf = q + 1`. İptal için aynı yoldan `CANCEL(listingId)`. |
| **PQ neyi korur?** | İlanı yalnızca hesabın sahibi açabilir/kapatabilir. NFT ilan süresince kasada kalır; alıcı ödeme yapana kadar hiçbir yere gitmez. |

### 4.6 Satın alma

| | |
|---|---|
| **Kullanıcı ne görür?** | İlandaki "Satın al" butonu, cüzdanda ödeme onayı. NFT "Kasam"a düşer. |
| **Zincirde ne olur?** | `buy(listingId, toAccountId)` tam fiyatla çağrılır (imzasız). Vault ilanın aktif olduğunu ve ödemenin tam olduğunu kontrol eder, NFT'nin sahipliğini `toAccountId`'ye geçirir, fiyatı böler: kalan → satıcının PQ bakiyesi; platform ücreti → protokol cüzdanı ve royalty → koleksiyonun ödeme cüzdanı, aynı işlemde doğrudan (reddedilirse satıcıya yazılır). İlan kapanır. |
| **PQ neyi korur?** | NFT kasadan hiç çıkmadan el değiştirir. Satıcının parası **PQ bakiyesine** yazılır; normal cüzdana otomatik gitmez. Ödemenin kendisi alıcının normal cüzdanından gelir (klasik). |

```mermaid
sequenceDiagram
    actor S as Satıcı
    participant SI as İmzalayıcı (satıcı)
    participant SW as Satıcı cüzdanı
    participant V as QwaddleVault
    actor A as Alıcı
    participant AW as Alıcı cüzdanı
    S->>SI: #12'yi 0,3 ETH'ye listele
    SI->>SI: digest(LIST, q=7) → LMS imzası
    SI->>SW: execute(...) gönder
    SW->>V: execute(acct, 7, LIST, data, sig)
    V->>V: cosigner? q>=nextLeaf? LMS ok? → listing oluştur, nextLeaf=8
    A->>AW: Satın al
    AW->>V: buy(listingId, aliciHesap) {0,3 ETH}
    V->>V: NFT → alıcı hesabı; ücret/royalty/satıcı bakiyeleri
```

### 4.7 Gelir çekme (WITHDRAW_ETH)

| | |
|---|---|
| **Kullanıcı ne görür?** | "Bakiyem" ekranında "Çek" butonu, miktar ve hedef adres (varsayılan: kendi cüzdanı). İmzalayıcı özeti ve uyarıyı gösterir: "Çekilen ETH artık kuantum korumasında değildir." |
| **Zincirde ne olur?** | `execute(..., WITHDRAW_ETH, (to, amount), sig)`. Hedef adres ve miktar imzaya bağlıdır. Bakiye düşer, ETH `to` adresine gönderilir. |
| **PQ neyi korur?** | Çekim yalnızca LMS imzasıyla mümkündür; hedef adres imzanın içinde olduğu için kimse yolda değiştiremez. Para cüzdana ulaştığı anda klasik güvenliğe geçer. |

### 4.8 Vault'tan çıkarma (UNVAULT_NFT)

| | |
|---|---|
| **Kullanıcı ne görür?** | NFT detayında "Kasadan çıkar" butonu ve belirgin uyarı: "Bu NFT kuantum korumasından çıkıyor; normal bir ERC-721 olarak cüzdanına gidecek." |
| **Zincirde ne olur?** | `execute(..., UNVAULT_NFT, (collection, tokenId, to), sig)`. NFT `to` adresine normal ERC-721 olarak transfer edilir. Token'da kalıcı `everLeft` ("en az bir kez kasadan çıktı") işareti kalır. NFT'nin aktif bir ilanı varsa ilan otomatik olarak kapanır (mevcut kod taslağı; `TRANSFER_NFT` için de aynısı geçerli). |
| **PQ neyi korur?** | Çıkış kararı PQ imzalıdır. Çıktıktan sonra NFT tamamen klasiktir; OpenSea, DeFi vb. ile uyumludur. İstenirse 4.4 ile geri konabilir. |

### 4.9 Hesaplar arası transfer (TRANSFER_NFT)

| | |
|---|---|
| **Kullanıcı ne görür?** | "Başka bir Qwaddle hesabına gönder" ve alıcının hesap kimliği. |
| **Zincirde ne olur?** | `execute(..., TRANSFER_NFT, (collection, tokenId, toAccountId), sig)`. Yalnızca vault içindeki sahiplik defteri değişir; NFT fiziksel olarak vault'ta kalır. |
| **PQ neyi korur?** | Transferin tamamı PQ korumalı. NFT bir an bile klasik cüzdana uğramaz. Alıcı hesap var olmalı; yanlış veya var olmayan bir kimliğe yazılamaz. |

### 4.10 Anahtar yenileme (ROTATE_KEY)

| | |
|---|---|
| **Kullanıcı ne görür?** | Yaprak sayacı (ör. "1.024 imzadan 1.003'ü kullanıldı"). 1.000'i geçince arayüz uyarır: "Anahtarını yenile." Tek tıkla yenileme; yeni yedek önerisi. |
| **Zincirde ne olur?** | Eski anahtarla imzalı `execute(..., ROTATE_KEY, newPubKey, sig)`. Yeni ağacın sahipliği yeni ağacın 0. yaprağıyla kanıtlanır. `keyEpoch++`, açık anahtar değişir, yaprak sayacı yeni ağaç için baştan başlar. Spesifikasyon bunu `nextLeaf = 0` olarak yazar ve 0. yaprağın PoP'ta tüketildiğini söyler; yani pratikte normal işlemler 1. yapraktan devam eder (kod taslağı doğrudan `nextLeaf = 1` yazar). Kurtarma anahtarı bu işlemle değişmez. Yeni ağaç aynı ana sırdan (sonraki epoch ile) türetilir: döndürme eski ağacın yapraklarını emekliye ayırır ama sızmış bir ana sırrı geçersiz kılmaz; bunun için kurtarma ile yeni bir sır gerekir. |
| **PQ neyi korur?** | Anahtar değişimi PQ imzalıdır. `keyEpoch` digest'e girdiği için eski anahtarla atılmış hiçbir imza artık geçerli olamaz. |

```mermaid
sequenceDiagram
    participant S as İmzalayıcı
    participant W as Cüzdan
    participant V as QwaddleVault
    S->>S: yeni ağaç kur (yeni sır veya yeni türetme)
    S->>S: yeni ağacın 0. yaprağıyla PoP
    S->>S: eski ağaçla ROTATE_KEY imzası (q = nextLeaf)
    S->>W: execute(..., ROTATE_KEY, newPubKey + PoP, sig)
    W->>V: execute(...)
    V->>V: eski imza + yeni PoP doğrula
    V->>V: pubKey = yeni, keyEpoch++, nextLeaf = 1 (0. yaprak PoP'ta harcandı)
```

### 4.11 Kurtarma

Kurtarma, **kurtarma anahtarıyla** imzalanır ve **cosigner gerektirmez**; bu yüzden cüzdan kaybında da çalışır. İki adımlıdır ve arada bir bekleme süresi (`RECOVERY_DELAY`) vardır. Bekleme süresinde kurtarmayı durdurabilen tek şey `CANCEL_RECOVERY`'dir ve bu normal bir imzalı işlem olduğu için **hem ana anahtar hem cosigner cüzdan** gerekir. `finalizeRecovery` süre dolunca yalnızca yeni cosigner cüzdan tarafından çağrılabilir (cüzdanın rızası budur); `keyEpoch` artar, yeni ana anahtar devreye girer, hesabın açık ilanları geçersiz olur. Kurtarma tek faktörlüdür: kurtarma kodunu ele geçiren biri, sahip her seferinde iptal etmezse hesabı alabilir. Bu yüzden kurtarma anahtarı `ROTATE_RECOVERY` (ana anahtar + cosigner) ile değiştirilebilir; bu işlem bekleyen kurtarmayı da iptal eder ve eski kodu geçersiz kılar.

```
 startRecovery(accountId, newCosigner, newPubKey, pop, deadline, sig)   finalizeRecovery(accountId) (yeni cosigner gönderir)
 ───────────●───────────────── RECOVERY_DELAY ─────────────────────●────────────────►
            │   bu sürede ana anahtar + cosigner, CANCEL_RECOVERY   │ cosigner ve ana anahtar
            │   ile kurtarmayı iptal edebilir                       │ değişir, açık ilanlar iptal
```

| Senaryo | Ne yapılır? | Sonuç |
|---|---|---|
| **Cüzdan (cosigner) kaybı**, PQ anahtarları duruyor | Kurtarma kitiyle `startRecovery(newCosigner = yeni cüzdan, newPubKey)` → süre dolunca `finalizeRecovery`. | Hesap yeni cüzdana bağlanır. (Cüzdan kayıpken `SET_COSIGNER` kullanılamaz çünkü o da cosigner'ın göndermesini ister. Cüzdan duruyorsa `SET_COSIGNER` yeni cüzdanı yalnızca önerir; yeni cüzdan `acceptCosigner` ile kabul edince geçerli olur.) |
| **Ana PQ anahtarı kaybı**, cüzdan duruyor | Kurtarma kitiyle `startRecovery(newCosigner = aynı cüzdan, newPubKey = yeni anahtar)` → `finalizeRecovery`. | Hesap yeni ana anahtarla devam eder. |
| **İkisi birden kayıp** | Kurtarma kiti yeterlidir: yeni cüzdan + yeni anahtar. | Hesap kurtarılır. |
| **Kurtarma kiti çalındı** | Saldırgan `startRecovery` başlatabilir. Zincirde `RecoveryStarted` olayı oluşur; arayüz bunu gösterir (e-posta/push bildirim servisi MVP kapsamında değil, planlanıyor). Kullanıcı süre dolmadan `CANCEL_RECOVERY` gönderir. Kurtarma anahtarı MVP'de değiştirilemediği için saldırgan kurtarmayı tekrar tekrar başlatabilir; kalıcı çözüm, yeni bir PQ hesap açıp NFT'leri `TRANSFER_NFT` ile (kasadan çıkmadan) oraya taşımak ve ETH'yi çekmek ya da yeni hesaba aktarmaktır. | Kullanıcı süreyi izlediği ve ana anahtar + cüzdanı elinde olduğu sürece varlık korunur. İzlemezse veya cüzdanı da kayıpsa süre sonunda hesap saldırgana geçer. |
| **Yalnızca kurtarma kiti kayıp**, ana anahtar ve cüzdan duruyor | Hesap çalışmaya devam eder, ama yedek yolu kalmamıştır. | Yeni bir PQ hesap (yeni kit ile) açıp varlıkları `TRANSFER_NFT` ile taşımak önerilir. |
| **Ana anahtar + kurtarma kiti kayıp** | Hiçbir şey yapılamaz. | Varlıklar kalıcı olarak kilitli kalır. Admin yok; biz de kurtaramayız. |

> **Geliştiriciler için açık nokta:** MVP spesifikasyonundaki türetme formülü her iki `purpose` için de aynı `master` girdisini kullanıyor gibi yazılmış. Öyle uygulanırsa ana sırrı kaybeden kurtarma anahtarını da kaybeder, ana sırrı çalan da kurtarma anahtarını ele geçirir. Kurtarma anahtarının işe yaraması için **ayrı üretilen ve ayrı (tercihen çevrimdışı) saklanan bir sırdan** türetilmesi gerekir (tasarım planı §3.3'teki `recoverySeed`). Spesifikasyon bu noktada netleştirilmeli; netleşene kadar imzalayıcı iki ayrı 32 baytlık sır üretmeli.

```mermaid
sequenceDiagram
    actor K as Kullanıcı (kurtarma kiti)
    participant S as İmzalayıcı
    participant X as Herhangi bir cüzdan
    participant V as QwaddleVault
    K->>S: kurtarma kitini gir
    S->>S: kurtarma ağacından imza (recoveryNextLeaf)
    S->>X: startRecovery(...) gönder
    X->>V: startRecovery(acct, q, newCosigner, newPubKey, sig)
    V->>V: kurtarma imzası doğrula, readyAt = now + RECOVERY_DELAY
    Note over V: Bekleme süresi: ana anahtar + cosigner CANCEL_RECOVERY ile iptal edebilir
    X->>V: finalizeRecovery(acct)
    V->>V: cosigner ve ana anahtar değişir, açık ilanlar iptal
```

---

## 5. LMS imzası nasıl çalışır?

LMS iki katmandan oluşur: alt katmanda **tek kullanımlık Winternitz imzaları (LM-OTS)**, üst katmanda bunları tek bir açık anahtarda toplayan bir **Merkle ağacı**.

### 5.1 Winternitz zincirleri (LM-OTS, w = 4)

Fikir: Bir gizli değeri art arda hash'lersek bir "zincir" elde ederiz. Zincirde ileri gitmek kolay (hash'le), geri gitmek imkânsızdır (hash ters çevrilemez).

`w = 4` bit demek, her zincirin 0'dan 15'e kadar **16 basamağı** var demektir:

```
gizli x ──H──► H¹(x) ──H──► H²(x) ── … ──H──► H¹⁵(x) = y   (açık uç)
 basamak 0       1             2                  15
```

**İmzalama:** İmzalanacak 32 baytlık özet (`Q`) 4'er bitlik parçalara bölünür: 256 / 4 = **64 basamak**, her biri 0–15 arası bir sayı. Her basamak için ayrı bir zincir vardır. Basamağın değeri `a` ise imzaya o zincirin `Hᵃ(x)` değeri konur.

**Doğrulama:** Doğrulayıcı imzadaki değeri alıp `15 − a` kez daha hash'ler. Sonuç açık uç `y` ile eşleşmelidir.

Küçük bir örnek (yalnızca 4 basamak gösteriliyor):

```
mesaj basamakları:    a₀=5        a₁=0        a₂=15       a₃=9
imzaya konan:         H⁵(x₀)      x₁          H¹⁵(x₂)     H⁹(x₃)
doğrulayıcı hash'ler: +10 kez     +15 kez     +0 kez      +6 kez
ulaşılması gereken:   y₀          y₁          y₂          y₃
```

**Sağlama toplamı (checksum):** Saldırgan imzadaki `H⁵(x₀)`'ı bir kez daha hash'leyerek `H⁶(x₀)` elde edebilir, yani bir basamağı **büyütebilir**. Bunu engellemek için tüm basamakların "15'e uzaklığı" toplanır (en fazla 64 × 15 = 960, 10 bit) ve bu toplam da 3 ek basamak olarak imzalanır. Bir mesaj basamağını büyütmek toplamı küçültür; toplamı küçültmek ise bir checksum basamağını küçültmeyi gerektirir, bu da hash'i tersine çevirmek demektir. Sonuç: **64 + 3 = 67 zincir** (`p = 67`).

Ayrıca her hash çağrısına `I` (anahtar kimliği), `q` (yaprak no), `i` (zincir no), `j` (basamak no) eklenir. Bu "ayar (tweak)" değerleri sayesinde bir zincirdeki hash başka bir yerde işe yaramaz; çoklu hedef saldırılarına karşı korur.

### 5.2 Neden tek kullanımlık?

Aynı zincir seti ile iki farklı mesaj imzalanırsa, saldırgan her zincir için iki imzadan **daha düşük basamaklı** olanı görür. Her zincirde iki değerden daha geride olanından (küçük basamaklı olandan) ileri hash'leyerek, her basamağı iki mesajdaki değerlerin küçüğüne eşit ya da ondan büyük olan (checksum basamakları dahil) yeni mesajların imzasını üretebilir.

```
1. mesaj basamağı:  a = 3    →   H³(x) açıkta
2. mesaj basamağı:  a = 11   →   H¹¹(x) açıkta
saldırgan artık 3..15 arasındaki her basamak için imza üretebilir (H³'ten ileri hash'leyerek)
```

Bu yüzden **bir yaprak = bir imza** kuralı mutlaktır. Aynı yaprakla iki farklı digest imzalamak, o yapraktan sahte imza üretilmesine kapı açar.

### 5.3 Merkle ağacı (h = 10 → 1.024 yaprak)

1.024 tek kullanımlık anahtarı tek bir açık anahtarda toplamak için Merkle ağacı kullanılır. Her yaprak bir LM-OTS açık anahtarının hash'idir; her üst düğüm iki çocuğunun hash'idir; en tepedeki kök `T[1]` hesabın açık anahtarıdır (`lmsType`, `otsType` ve `I` ile birlikte 56 bayt).

Küçültülmüş örnek (h = 3, 8 yaprak). Yaprak q = 5 ile imza atılıyor. Düğümler RFC 8554'teki gibi numaralanır: kök `T[1]`, `T[r]`'nin çocukları `T[2r]` ve `T[2r+1]`, yapraklar `T[8]`–`T[15]` (yaprak q = `T[8 + q]`).

```
                          T[1]  ◄── açık anahtar (kök)
                  ┌────────┴────────┐
                *T[2]*             T[3]
              ┌──┴──┐           ┌──┴──┐
            T[4]   T[5]       T[6]  *T[7]*
            ┌┴┐    ┌┴┐        ┌┴┐    ┌┴┐
q:          0  1   2  3     *4*  5   6  7      ◄── yapraklar
                                 ▲
                                 └── imzayı atan yaprak q = 5 (T[13])

*...* = imzada taşınan kimlik doğrulama yolu: [T[12] (yaprak 4), T[7], T[2]]

Doğrulayıcı: LM-OTS imzasından yaprak 5'in açık anahtarını, oradan T[13]'ü hesaplar
           → T[12] ile birleştirip T[6]'yı → T[7] ile birleştirip T[3]'ü
           → T[2] ile birleştirip T[1]'i bulur; sonuç açık anahtardaki T[1] ile aynı olmalı
```

Qwaddle'da `h = 10`: yolda 10 kardeş düğüm (10 × 32 bayt) taşınır.

**İmza boyutu:**

| Parça | Bayt |
|---|---|
| `q` (yaprak no) | 4 |
| `otsType` | 4 |
| `C` (rastgeleleştirici) | 32 |
| 67 zincir değeri × 32 | 2.144 |
| `lmsType` | 4 |
| Doğrulama yolu 10 × 32 | 320 |
| **Toplam** | **2.508** |

**Parametreler:** `n = 32`, `w = 4`, `p = 67`, `ls = 4`, `h = 10`, hash = SHA-256 (EVM `0x02` precompile).

### 5.4 Yaprak (nonce) kuralı ve ileri atlama

Zincir her hesap için `nextLeaf` tutar:

```
imzadaki q geçerli mi?   nextLeaf <= q < 1024
imza doğrulanınca:        nextLeaf = q + 1 (işlem sonra başarısız olsa da)
imza doğrulanmadan red:   hiçbir şey değişmez (yaprak tüketilmez)
işlem gazı biterse:       tüm tx geri alınır (OutOfGas), yaprak tüketilmez
```

**İleri atlamaya (skip-ahead) izin verilir.** Örnek:

```
zincirde nextLeaf = 40
eski bir yedek geri yüklendi; yedekteki yerel sayaç "25" diyor
imzalayıcı her imzadan önce zinciri okur → 40 görür → 40'tan (veya daha ilerisinden) imzalar
25..39 arası yaprakları kullanmaya çalışsa bile kontrat reddeder (q < nextLeaf)
```

İleri atlama ayrıca şunu sağlar: Zincire inmemiş eski bir imza (ör. q = 41) varken q = 45 ile yeni bir işlem inerse, 41'deki imza kalıcı olarak geçersiz olur.

**Zincirin koruyamadığı tek şey:** Henüz zincire inmemiş bir yaprakla **iki farklı** mesaj imzalamak. Bu yüzden imzalayıcı:
- bir yaprağı, imza dışarı çıkmadan önce yerel kayda (tarayıcı depolaması) yazar; başarısız veya düşmüş bir işlemin yaprağı bir daha kullanılmaz, yeniden deneme bir sonraki yaprakla imzalar;
- yaprak seçme, kayda yazma ve imzalama adımlarını sekmeler arasında bir Web Lock altında yapar, böylece aynı tarayıcıdaki iki sekme aynı yaprağı seçemez (farklı cihazlar arasında kilit yoktur);
- yaprak kaydını indirilen anahtar dosyasına da yazar; dosya içe aktarılınca kayıt 16 yaprak payla birleştirilir;
- kaydı olmayan bir anahtarda (yeni cihaz, silinmiş depolama) zincirdeki `nextLeaf`'in 16 yaprak ilerisinden başlar;
- bir anahtarın 0. yaprağının (sahiplik kanıtı) imzaladığı digest'i kaydeder ve farklı bir digest imzalamayı reddeder.

Kontrat tarafında da imza doğrulandığı anda yaprak harcanır (işlem başarısız olsa bile), her imza bir son geçerlilik zamanı (`deadline`) taşır ve süresi geçmiş imza reddedilir. Bu yüzden zincirde görünen bir imzanın yaprağı ikinci bir mesajda kullanılamaz. Hiç zincire inmemiş bir imza (düşmüş işlem) için koruma istemcidir: başka bir cihazda yukarıdaki 16 yapraklık pay.

**Ağaç dolarken:** `nextLeaf` 1.000'i geçince arayüz `ROTATE_KEY` uyarısı verir (bkz. §4.10).

---

## 6. Mesaj bağlama ve tekrar (replay) koruması

LMS'in imzaladığı şey 32 baytlık bir digest'tir:

```solidity
digest = keccak256(abi.encode(
  "QWADDLE_V1",          // alan etiketi
  block.chainid,
  address(vault),
  accountId,
  keyEpoch,              // anahtar her değiştiğinde artar
  q,                     // kullanılan yaprak (imzadaki q ile aynı olmalı)
  opType,
  keccak256(opData)
))
```

LMS içinde bu digest ayrıca `Q = H(I ‖ q ‖ D_MESG ‖ C ‖ digest)` ile bir kez daha hash'lenir (RFC 8554).

| Alan | Hangi saldırıyı engeller? |
|---|---|
| `"QWADDLE_V1"` | Başka bir protokol veya ileride bizim başka bir sürümümüz için atılmış imzanın burada kullanılması. |
| `block.chainid` | Testnet'te atılmış imzanın mainnet'te (veya başka bir EVM zincirinde) tekrar oynatılması. Ayrıca anahtarlar zincir başına farklı türetilir. |
| `address(vault)` | Aynı zincirdeki başka bir vault kontratında (ör. ileride v2) tekrar oynatılması. |
| `accountId` | Bir hesap için atılmış imzanın başka bir hesapta kullanılması. |
| `keyEpoch` | Anahtar yenilendikten veya kurtarmadan sonra eski anahtarla atılmış imzaların kullanılması. |
| `q` | İmzanın başka bir yaprak numarasıyla gönderilmesi; imzadaki `q` ile digest'teki `q` eşit olmalı. Ayrıca `q >= nextLeaf` kuralı aynı imzanın iki kez çalışmasını engeller. |
| `opType` | Bir işlem türü için atılan imzanın başka bir işlem türüne (ör. LIST imzasının WITHDRAW olarak) yorumlanması. |
| `keccak256(opData)` | Hedef adres, miktar, fiyat, tokenId gibi ayrıntıların yolda değiştirilmesi. |

**Ek katman — cosigner (beta):** İmza herkese görünür olsa bile, işlemi yalnızca hesaba bağlı cüzdan gönderebilir (`msg.sender == cosigner`). Mempool'daki bir imzayı kopyalayan biri onu kendi cüzdanından gönderemez.

**Sıkı ayrıştırma:** Doğrulayıcı imzanın tam 2.508 bayt olmasını, tiplerin sabit değerlerde olmasını ister. Fazla veya eksik bayt reddedilir; böylece "aynı imzanın farklı kodlanmış hâli" gibi oyunlar mümkün olmaz.

---

## 7. Güvenlik modeli

### 7.1 Ne PQ, ne klasik?

| Bileşen | Durum | Açıklama |
|---|---|---|
| Vault'taki NFT'ler | **PQ** (beta'da PQ **ve** cüzdan) | Hareket için LMS imzası şart; ECDSA tek başına varlık çıkaramaz. Kırılmış bir cüzdan anahtarı hesabı kilitleyebilir (bkz. 7.2). |
| PQ hesap bakiyeleri (yatırılan ETH, satıcı payı) | **PQ** (beta'da PQ **ve** cüzdan) | Çekim yalnızca LMS imzasıyla. |
| Mint geliri, royalty, platform ücretleri | Klasik | Kasada tutulmaz; aynı işlemde normal cüzdanlara gider (denetlenmemiş beta). |
| Anahtar değişimi, kurtarma | **PQ** | Kurtarma yalnızca PQ kurtarma anahtarıyla, zaman kilitli. Tek faktördür: cosigner gerekmez. |
| Fabrika admini (launch kapısı, "resmi" işareti) | Klasik | ECDSA cüzdan. Kasadaki fonlara ve vault'a dokunamaz. Protokol ödeme cüzdanını yalnızca 48 saatlik açık zaman kilidiyle değiştirebilir. Resmi işareti yalnızca hesap #1 adına, o hesabın cosigner'ı olarak oluşturduğu koleksiyonlara verir. Kuantum saldırgan bu rolü ele geçirebilir. |
| Kullanıcının normal cüzdanı | Klasik | MetaMask, Robinhood Wallet vb. (ECDSA). |
| Vault'a giren ödemeler (mint, satın alma, ETH yatırma) | Klasik | Para kasaya ulaşana kadar ECDSA'ya bağlı. |
| Vault'tan çıkmış NFT, çekilmiş ETH | Klasik | Normal ERC-721 / ETH. Arayüz uyarır. |
| Koleksiyon dağıtımı (creator'ın işlemi) | Klasik | Normal ECDSA işlemi; dağıtım sonrası koleksiyon değiştirilemez. |
| Robinhood Chain sequencer'ı ve zincir yükseltme anahtarları | Klasik | Bizim kontrolümüzde değil; en büyük artık güven noktası. |
| Web arayüzünün dağıtımı (DNS, TLS, npm paketleri, barındırma) | Klasik | Pratikte en zayıf halka olabilir (bkz. 7.4). |

### 7.2 Hibrit kural (PQ + cüzdan) ve nedeni

Beta'da her yetkili işlem **iki şart** ister:

1. Geçerli bir LMS imzası (PQ), **ve**
2. İşlemin hesaba bağlı cüzdan tarafından gönderilmesi (`msg.sender == cosigner`).

| Saldırganın elindeki | Ne yapabilir? |
|---|---|
| Yalnızca cüzdan anahtarı (bugün bir hırsız, ileride bir kuantum saldırgan) | Kasadan varlık çıkaramaz — LMS imzası olmadan `execute` geçmez. Ama cüzdanın nonce'unu ve gazını tüketerek hesabın işlemlerini engelleyebilir (kilitleme). Çıkış yolu kurtarmadır: kurtarma cosigner istemez. |
| Yalnızca PQ anahtarı (ör. çalınmış yedek + parola) | Bugün **hiçbir şey** — işlemi cosigner göndermeli. Cüzdan anahtarları kırılabilir hâle geldiğinde (kuantum saldırgan) bu satır bir alttaki satıra dönüşür: PQ anahtarı + parola yeterli olur. |
| Yalnızca doğrulayıcıdaki bir hata (LMSVerifier bug'ı) | Normal işlemlerde (`execute`) tek başına fon kaybı yok, çünkü cosigner şartı var. **Ama** kurtarma yolu cosigner istemez: sahte bir kurtarma imzası üretilebilirse saldırgan `startRecovery` başlatabilir. Bu yolu koruyan şey bekleme süresi ve kullanıcının `CANCEL_RECOVERY` göndermesidir. |
| Cüzdan + PQ anahtarı birlikte | Her şeyi. Bu yüzden ikisi aynı yerde zayıf korunmamalı. |
| Kurtarma kiti | Kurtarma başlatabilir; kullanıcı bekleme süresi içinde iptal etmezse hesabı alır. Kit sızdıysa kullanıcı `ROTATE_RECOVERY` ile kurtarma anahtarını değiştirmeli; eski kit o andan sonra geçersizdir. |

**Neden?** Kodumuz **denetlenmemiş**. LMS doğrulayıcısında gözden kaçan bir hata, tek başına tüm kasayı riske atabilirdi. İkinci şart, normal işlemler için bu riski "aynı anda hem hata hem cüzdan ele geçirme" seviyesine çıkarır. Kurtarma yolunda ise koruma cosigner değil, zaman kilidi + iptaldir; bu yüzden spesifikasyondaki "doğrulayıcı hatası tek başına fon kaybettirmez" cümlesi yalnızca kullanıcının bekleme süresini izlemesi şartıyla doğrudur. (Tasarım planı bu boşluğu kurtarma için ayrı bir ECDSA ortak imzası veya daha uzun gecikme ile kapatıyor; MVP'de yok.) Kuantum tehdidi açısından: kuantum saldırgan cüzdanı kırsa bile LMS imzası üretemez, yani varlıkları taşıyamaz; ama hesabı kilitleyebilir ve o andan sonra koruma yalnızca LMS anahtarlarına (ve parolaya) kalır. Denetim ve olgunlaşma sonrası, sonraki bir vault sürümünde bu kuralın gevşetilmesi değerlendirilecek.

### 7.3 Admin yokluğu ve tavanlar

- **Vault'ta admin yok:** Owner, upgrade, pause, rescue fonksiyonu yok. Ekibimiz dahil kimse kullanıcı varlıklarını donduramaz, taşıyamaz, "kurtaramaz". Fabrikada bir admin var (ECDSA cüzdan): yalnızca launch kapısını yönetir (creator izin listesi, `openLaunches`, admin devri) ve "resmi" işaretini yalnızca hesap #1 adına oluşturulan koleksiyonlara verir; ayrıca protokol ödeme cüzdanını 48 saatlik açık zaman kilidiyle değiştirebilir.
  - **Artısı:** Ekibin anahtarı çalınsa bile kullanıcı varlıklarına dokunulamaz; ekibe güvenmek gerekmez (koda ve zincirin kendisine güven yine gerekir).
  - **Eksisi:** Bir hata bulunursa kontrat yamanamaz. Çözüm yeni bir vault sürümü dağıtmak ve kullanıcıların varlıklarını taşımasıdır. MVP'de doğrudan PQ imzalı göç (`MIGRATE`) yok; taşıma kasadan çıkarıp yeni kasaya koyarak yapılır ve bu geçiş sırasında varlık kısa süre klasik güvenlikte olur.
- **Tavanlar** (constructor'da sabit, değiştirilemez):
  - `ACCOUNT_DEPOSIT_CAP` — hesap başına mevduat tavanı.
  - `GLOBAL_TVL_CAP` — tüm kasa için toplam tavan.
  - Tavanlar yalnızca `depositETH`'e uygulanır. Satıcı payları tavana takılmaz (mint geliri ve royalty zaten kasaya girmez); aksi hâlde biri TVL'yi doldurarak tüm satışları ve ücretli mintleri durdurabilirdi. Bu yüzden bir hesabın bakiyesi satış geliriyle tavanı aşabilir.
  - Amaç: Denetimsiz kodda olası en büyük kaybı sınırlamak. Tavan artırmak = yeni sürüm dağıtmak.
- **Royalty tavanı:** Koleksiyon başına en fazla %10.

### 7.4 Bilinen sınırlar ve riskler

| Risk | Açıklama | Önlem / durum |
|---|---|---|
| **Denetimsiz beta** | Kontratlar harici denetimden geçmedi. | Küçük ve değiştirilemez kontratlar, hibrit kural, tavanlar, resmî test vektörleri, diferansiyel ve invariant testler. Kullanıcıya açıkça "denetlenmemiş beta" denir. |
| **İstemci (tarayıcı) güvenliği** | PQ sırrı kullanıcının cihazında. Zararlı eklenti, ele geçirilmiş bir npm paketi veya sahte site sırrı çalabilir ya da kullanıcıya yanlış işlem imzalatabilir. | Sırlar şifreli saklanır; imzalayıcı işlemi kendisi çözüp gösterir; bağımlılıklar kilitli ve az tutulur. Hibrit kural sayesinde yalnızca PQ sırrı yetmez. |
| **Yaprak yeniden kullanımı** | Aynı yaprakla iki farklı mesaj imzalanırsa sahtecilik mümkün olur; zincir bunu tek başına engelleyemez. | İmzalayıcıda yerel kayıt, tek aktif imzalayıcı, zincirden `nextLeaf` okuma, ileri atlama. |
| **Anahtar + kit kaybı** | Kurtarılamaz. | Zorunlu yedek adımları, kit doğrulama, açık uyarılar. |
| **Kurtarma kiti hırsızlığı** | Saldırgan kurtarma başlatabilir, iptal edilse de tekrar başlatabilir. | `RECOVERY_DELAY` + `CANCEL_RECOVERY` (ana anahtar + cüzdan gerekir) + arayüzde uyarı. Kullanıcı izlemeli ve varlıklarını yeni bir hesaba taşımalı. |
| **Kurtarma yolunda doğrulayıcı hatası** | Kurtarma cosigner istemediği için hibrit kural bu yolu korumaz. | Zaman kilidi + iptal; resmî test vektörleri ve diferansiyel testler. |
| **Zincir anahtarları** | Robinhood Chain sequencer'ı ve yükseltme anahtarları klasik. Zincir yükseltmesi teorik olarak her durumu değiştirebilir; SHA-256 precompile'ı da zincir yazılımı uygular. | Bizim kontrolümüzde değil; şeffaflık sayfasında açıkça yazılır. |
| **Klasik girişler** | Ödemeler normal cüzdandan gelir. Cüzdanı ele geçiren biri gelecekteki ödemeleri yönlendirebilir. | Kasadaki mevcut varlıklara dokunamaz. |
| **Kasa dışı varlıklar** | Unvault edilen NFT ve çekilen ETH klasiktir. | Arayüzde açık uyarı; `everLeft` geçmiş işareti. |
| **İmza boyutu / gas** | Her PQ işlem ~2,5 KB veri taşır. | Maliyet testnet'te ölçülecek. |

---

## 8. Ücretler ve gelir akışı

Ücretler constructor'da sabitlenir ve **sonradan değişmez**. Aşağıdakiler MVP spesifikasyonundaki varsayılan önerilerdir.

**Doğrudan ödeme (direct payout):** Kontratlar harici olarak denetlenmedi (denetlenmemiş beta), bu yüzden **kasada hiçbir gelir tutulmaz**. Mint geliri, platform ücretleri ve royalty'ler mint ya da satış işleminin içinde, aynı işlemde doğrudan normal EVM cüzdanlarına gönderilir. Kasada yalnızca kullanıcıların kendi parası kalır (yatırdıkları ETH ve sattıkları NFT'lerin satıcı payı).

| Kalem | Oran | Kim öder? | Nereye gider? |
|---|---|---|---|
| Birincil mint ücreti | %2,5 | Mint fiyatından kesilir | Protokol cüzdanı (`factory.protocolPayout`, sahibin normal cüzdanı), doğrudan |
| Mint gelirinin kalanı | %97,5 | — | Koleksiyonun ödeme cüzdanı (`vault.collectionPayout`), doğrudan. Genesis için sahibin normal cüzdanı |
| İkincil satış (marketplace) ücreti | %1 | Satış fiyatından kesilir | Protokol cüzdanı, doğrudan |
| Royalty | Koleksiyona göre, en fazla %10 | Satış fiyatından kesilir | Koleksiyonun ödeme cüzdanı, doğrudan |
| Satıcı payı | Fiyat − %1 − royalty | — | Satıcının PQ hesabı (kasada, kullanıcının kendi parası) |
| Gas | Ağın ücreti | İşlemi gönderen cüzdan | Ağa (bize değil) |

Yuvarlama: ücret ve royalty aşağı yuvarlanır; mintte artık (dust) koleksiyon cüzdanına, satışta satıcıya gider.

**Örnek 1 — mint:** Fiyat 0,02 ETH, 3 adet = 0,06 ETH

| | ETH |
|---|---|
| Ödenen | 0,0600 |
| Protokol cüzdanı (%2,5) | 0,0015 |
| Koleksiyonun ödeme cüzdanı | 0,0585 |

**Örnek 2 — ikincil satış:** Fiyat 1 ETH, royalty %5

| | ETH |
|---|---|
| Alıcının ödediği | 1,00 |
| Protokol cüzdanı (%1) | 0,01 |
| Koleksiyonun ödeme cüzdanı (royalty %5) | 0,05 |
| Satıcının PQ bakiyesi | 0,94 |

```
          mint ödemesi (klasik)                       satış ödemesi (klasik)
                 │                                             │
                 ▼                                             ▼
        ┌──────────────────┐                         ┌──────────────────┐
        │ QwaddleCollection │──recordMint──▶ vault    │   QwaddleVault    │
        └────────┬─────────┘                         └────────┬─────────┘
       %2,5      │      %97,5                    %1   │ royalty │  kalan
      ┌──────────┴──────────┐               ┌─────────┼─────────┼──────────┐
      ▼                     ▼               ▼         ▼                    ▼
 [protokol cüzdanı] [koleksiyon cüzdanı] [protokol] [koleksiyon]      [satıcı PQ]
      └─── aynı işlemde doğrudan gönderilir (event Payout) ───┘        kasada, LMS + cosigner ile çekilir
```

Ödeme cüzdanları:
- **Protokol cüzdanı** deploy sırasında `PROTOCOL_PAYOUT` ile ayarlanır (mainnet'te sahibin normal cüzdanı). Fabrika admini bunu yalnızca **48 saatlik açık bir zaman kilidiyle** değiştirebilir (`proposeProtocolPayout`, en az 48 saat sonra `executeProtocolPayout`, arada `cancelProtocolPayout` ile iptal). Bekleyen değişiklik herkese görünür (`pendingProtocolPayout`, `protocolPayoutReadyAt`). Böylece çalınan bir admin anahtarı geliri anında yönlendiremez. `cancelProtocolPayout` çağrısını admin **veya o anki protokol ödeme cüzdanı** yapabilir; admin rolünü devralan (`acceptAdmin`) bekleyen değişikliği de siler. Bu sayede anahtarı çalan kişi admin rolünü başka adrese taşısa bile ödeme cüzdanı değişikliği iptal edebilir. Bu veto yalnızca ödeme cüzdanı admin anahtarından **farklı** bir anahtarsa gerçek bir korumadır; ikisi aynı anahtarsa 48 saat yalnızca uyarı süresidir.
- **Koleksiyon cüzdanı** varsayılan olarak koleksiyonu oluşturan cüzdandır; yalnızca creator hesabının o anki cosigner'ı `setCollectionPayout` ile değiştirebilir. Genesis için deploy betiği bunu hemen sahibin cüzdanına (`GENESIS_PAYOUT`, varsayılan `PROTOCOL_PAYOUT`) çevirir. Bu değişikliğin **bekleme süresi yoktur**: creator hesabının cosigner anahtarı (ECDSA) çalınırsa, o koleksiyonun mint geliri ve royalty'leri sahibi LMS imzasıyla cosigner'ı değiştirene kadar hemen başka cüzdana yönlendirilebilir. Varsayılan mainnet kurulumunda (Genesis ödeme cüzdanı = devir cüzdanı = cosigner) bu ek bir risk getirmez, çünkü o anahtarın sahibi geliri zaten alır; ödeme cüzdanı cosigner'dan ayrı, daha soğuk bir cüzdansa bu bilinçli bir ödünleşimdir. Deploy betiği devirden önce `vault.collectionPayout(genesis)` değerini zincirde kontrol eder ve deployer anahtarına gidiyorsa durur (yeniden başlatma yolunda da).
- Ödemeler bir cüzdana gider; cüzdanın ETH'yi reddetmesi durumunda: mintte platform ücreti koleksiyon cüzdanına eklenir, koleksiyon cüzdanı reddederse mint geri alınır (yalnızca o creator'ın kendi koleksiyonu etkilenir). Satışta reddedilen ücret ya da royalty satıcının PQ bakiyesine yazılır (event `PayoutFailed`); yani hiçbir ödeme adresi bir satışı engelleyemez. Her ödeme çağrısı sabit 100.000 gas alır ve gönderen düşük gas limitiyle ödemeyi başarısız kılamaz.
- Hazine hesabı (PQ #1) Genesis'in sahibi olan ev hesabı olarak kalır; gelir almaz, ama floor'dan alınan NFT'leri tutabilir.

---

## 9. Repo yapısı ve geliştirici rehberi

### 9.1 Planlanan yapı

> Kod yazımı başladı: `contracts/src` altında `LMSVerifier.sol`, `QwaddleVault.sol` ve arayüz dosyaları, `packages/pq-signer` altında imzalayıcı ilk taslak olarak var. Aşağıdaki yapının geri kalanı **planlıdır**; kod geldikçe bu bölüm güncellenecek.

```
PQ-Launchpad/
├── contracts/                 # Foundry projesi (planlı)
│   ├── src/
│   │   ├── LMSVerifier.sol        # saf LMS doğrulama kütüphanesi
│   │   ├── QwaddleVault.sol       # hesaplar, saklama, execute, marketplace, kurtarma
│   │   ├── QwaddleFactory.sol     # koleksiyon fabrikası
│   │   └── QwaddleCollection.sol  # ERC-721 (OpenZeppelin tabanlı)
│   ├── test/                      # birim, fuzz, invariant, vektör testleri
│   └── script/                    # dağıtım betikleri (anvil, testnet)
├── packages/
│   └── pq-signer/             # TypeScript LMS imzalayıcı (planlı)
│       ├── src/               # türetme, ağaç kurma, imza, digest, yaprak takibi
│       └── test/              # RFC 8554 vektörleri, diferansiyel testler
├── app/                       # piksel arayüz (planlı)
├── docs/                      # spesifikasyon, tasarım, bu belge
└── brand/                     # logo, maskot, renkler, sosyal medya görselleri
```

### 9.2 Geliştirme ortamı (planlı komutlar)

```bash
# Kontratlar (planlı)
cd contracts
forge build
forge test -vvv
forge test --match-contract LMSVerifierTest     # yalnızca doğrulayıcı
forge snapshot                                  # gas ölçümü
anvil                                           # yerel zincir

# İmzalayıcı (planlı)
cd packages/pq-signer
npm install
npm test

# Arayüz (planlı)
cd app
npm install
npm run dev
```

### 9.3 Nasıl test ediyoruz?

| Test türü | Ne kanıtlar? | Nerede |
|---|---|---|
| **RFC 8554 Ek F resmî vektörleri** | JS imzalayıcı ve Solidity doğrulayıcı standarda uyuyor. (Ek F vektörleri HSS biçiminde ve farklı parametrelerde olabilir; iç LMS imzaları ayrıştırılarak kullanılır.) | `packages/pq-signer/test`, `contracts/test` |
| **Diferansiyel testler** | TS imzalayıcının ürettiği imzalar Solidity doğrulayıcıdan geçiyor: rastgele mesajlar, yaprak indekslerinden örneklem (0, 1, 511, 1022, 1023 dahil). Foundry FFI ile. | `contracts/test` |
| **Bozuk imza testleri** | İmzanın herhangi bir baytı değişirse, kısaltılırsa veya uzatılırsa reddediliyor. | `contracts/test` |
| **Digest eşitliği** | TS'nin hesapladığı digest ile Solidity'nin hesapladığı digest bayt bayt aynı. | her iki taraf |
| **Vault birim testleri** | Yaprak yeniden kullanımı reddi, `q >= 1024` reddi, cosigner olmadan işlem reddi, tavanlar, ücret/royalty hesabı, kurtarma zaman kilidi ve iptali. | `contracts/test` |
| **Invariant testleri** | Muhasebe toplamı = kontrat bakiyesi; vault'taki her NFT tam bir hesaba kayıtlı; `nextLeaf` hiç geri gitmez. | `contracts/test` |

**Geliştirici kuralları (özet):**
- Kriptografik kodda "kendi fikrimizi" eklemiyoruz; RFC 8554'ü harfiyen uyguluyoruz. Sapma = test vektörü kırılması.
- Mock veya sahte imza yok; testler gerçek LMS imzalarıyla çalışır.
- Ana sır asla loglanmaz, asla ağ üzerinden gönderilmez.
- Vault'a admin/owner/pause eklenmez. Bu bir tasarım kararıdır, unutulmuş bir özellik değil. Fabrikadaki admin yalnızca launch kapısını yönetir ve fonlara dokunamaz.
- Bir yaprakla imza üretildiyse, aynı yaprakla farklı bir digest **asla** imzalanmaz.

---

## 10. Yol haritası ve SSS

### 10.1 Yol haritası

| Aşama | İçerik |
|---|---|
| **F0 — Temel** | Spesifikasyonun dondurulması, `LMSVerifier`, TS imzalayıcı, test vektörleri, diferansiyel test düzeneği. |
| **F1 — Kasa** | `QwaddleVault` çekirdeği: hesap açma (PoP), ETH/NFT saklama, `execute`, kurtarma, tavanlar + invariant testleri. |
| **F2 — Launchpad + Market** | `QwaddleFactory`, `QwaddleCollection`, list/cancel/buy, piksel arayüz. |
| **F3 — Testnet betası** | Herkese açık testnet, pilot creator'lar, hata ödül programı, kurtarma tatbikatları, gas ölçümleri. |
| **F4 — Tavanlı mainnet betası** | Sabit tavanlar, zorunlu hibrit kural, "denetlenmemiş beta" etiketi. |
| **Sonraki sürümler** | Sıcak/soğuk hesap çifti, işlem kuyruğu ve veto, teklifler, doğrudan PQ imzalı sürüm göçü (`MIGRATE`), harici ERC-721 kabulü, relayer (gassız işlem), royalty ayırıcı, çok zincirli dağıtım, durumsuz hash tabanlı imza (SLH-DSA) araştırması, harici denetim ve ardından tavanların artırılması. |

### 10.2 Ekip için SSS

**1. Qwaddle "kuantum geçirmez" mi?**
Hayır, böyle söylemiyoruz. Doğru ifade: kasadaki varlıklar yalnızca post-quantum (NIST SP 800-208 LMS, hash tabanlı) imzayla hareket ettirilebilir. Zincir, normal cüzdanlar ve kasa dışındaki varlıklar klasik kalır. Kod denetlenmemiş beta sürümüdür.

**2. Bugün kuantum bilgisayar yokken bu neden önemli?**
Zincir verisi kalıcıdır ve açık anahtarlar zaten görünürdür. Varlıkları güvenli bir yapıya taşımak zaman alır; altyapıyı tehdit gelmeden kurmak gerekir. Ayrıca beta'daki hibrit kural sayesinde kullanıcı bugün de ek bir koruma katmanı kazanır: cüzdanı çalınsa bile kasadaki varlıklar yalnızca cüzdan anahtarıyla hareket ettirilemez.

**3. Kullanıcı neden hâlâ MetaMask'a ihtiyaç duyuyor?**
Üç sebep: (a) Robinhood Chain'de işlem göndermek ve gas ödemek için bir EVM cüzdanı gerekir, (b) ödemeler bu cüzdandan gelir, (c) beta'da cüzdan ikinci güvenlik şartıdır (cosigner). Cüzdan tek başına kasadan varlık çıkaramaz; ele geçirilirse hesabın işlemlerini engelleyebilir, o durumda kurtarma kullanılır.

**4. Kullanıcı kurtarma kitini ve anahtarını kaybederse biz yardım edebilir miyiz?**
Hayır. Admin yetkisi yok; tasarım gereği hiç kimse (biz dahil) varlıkları hareket ettiremez. Destek ekibi bunu kullanıcıya açıkça ve baştan anlatmalı.

**5. NFT'mi OpenSea'de satabilir miyim?**
Evet, önce kasadan çıkarırsın (UNVAULT). Çıkan NFT normal bir ERC-721'dir ve klasik güvenliktedir. Kasa içi satışlarda royalty zorunludur; dış pazarlarda royalty o pazarın politikasına bağlıdır.

**6. 1.024 imza bitince ne olur?**
Bitmeden önce (1.000 civarında) arayüz anahtar yenilemeyi (ROTATE) önerir. Yenileme tek bir işlemdir; hesap, NFT'ler ve bakiye aynı kalır, sadece anahtar değişir. Normal bir kullanıcı için 1.024 işlem uzun süre yeter.

**7. Satın almak için PQ imza gerekiyor mu?**
Hayır. Satın alma (`buy`) imzasızdır, normal cüzdandan ödenir. NFT doğrudan `toAccountId` ile belirtilen PQ hesaba düşer; bu yüzden NFT'nin gideceği bir PQ hesap (normalde alıcının kendi hesabı) önceden açılmış olmalı.

**8. Neden her işlem bu kadar büyük (2,5 KB)?**
Hash tabanlı imzalar doğası gereği büyüktür; güvenliklerini "zor matematik" yerine çok sayıda hash'e dayandırırlar. Bunun bedeli imza boyutu ve biraz daha fazla gas'tır. Gerçek maliyeti testnet'te ölçeceğiz.

**9. Neden ML-DSA veya SLH-DSA değil de LMS?**
LMS standart (RFC 8554, NIST SP 800-208), test vektörleri mevcut, doğrulayıcısı küçük ve EVM'deki SHA-256 precompile ile uygun maliyetli. ML-DSA ve tam SLH-DSA bugün EVM'de çok pahalı. LMS'in dezavantajı durumlu olması (yaprak takibi); bunu zincirde tutulan sayaç ve istemci disipliniyle yönetiyoruz. Durumsuz alternatifler sonraki sürümlerde araştırılacak.

**10. Biri imzamı mempool'da görüp kopyalarsa ne olur?**
Hiçbir şey. İmza tek bir zincire, kasaya, hesaba, anahtar dönemine, yaprağa ve işlem içeriğine bağlıdır; ayrıca beta'da işlemi yalnızca hesabın cüzdanı gönderebilir. Aynı imza ikinci kez çalışmaz çünkü yaprak tüketilmiştir.

**11. Ekip platform ücretlerini nasıl çeker?**
Çekmesine gerek yoktur: kontratlar denetlenmediği için platform ücretleri ve Genesis geliri kasada tutulmaz, her mint ve satışta aynı işlemde doğrudan sahibin normal cüzdanına (protokol cüzdanı) gider. Hazine hesabı (#1) Genesis'in sahibi olarak kalır; anahtar yedekleri ve kurtarma kiti yine güvenli biçimde saklanmalıdır.

**12. Bir bug bulunursa kontratı güncelleyebilir miyiz?**
Hayır. Kontratlar değiştirilemez. Yeni bir sürüm dağıtılır ve kullanıcılar varlıklarını taşır. Bu yüzden tavanlar düşük tutulur ve test kapsamı çok geniştir.

**13. Testnet'te atılan bir imza mainnet'te kullanılabilir mi?**
Hayır. `chainid` hem digest'e hem anahtar türetmeye girer; her zincirde farklı anahtar ve farklı digest oluşur.

**14. Pazarlamada ne diyebiliriz, ne diyemeyiz?**
Diyebiliriz: "Kasadaki NFT'ler ve gelirler yalnızca NIST SP 800-208 LMS (hash tabanlı, post-quantum) imzayla hareket ettirilebilir; zincir, normal cüzdanlar ve kasa dışındaki varlıklar klasik kalır." "Kasa kontratında admin anahtarı yok." "Denetlenmemiş beta." Diyemeyiz: "ilk PQ launchpad", "kuantum geçirmez", "tamamen kuantum güvenli", "FIPS doğrulanmış", "risksiz".

**15. Kurtarma bekleme süresi neden var?**
Kurtarma kiti çalınırsa saldırgan hesabı ele geçirmeye çalışabilir. Bekleme süresi, gerçek sahibe `CANCEL_RECOVERY` ile (ana anahtar + cüzdan) durdurma fırsatı verir. Kit sızdıysa iptal yetmez (saldırgan yeniden başlatabilir); sahip `ROTATE_RECOVERY` ile yeni bir kurtarma anahtarına geçmelidir. Bu yüzden kullanıcıların hesaplarını düzenli kontrol etmesi ve ana anahtarla cüzdanı ayrı ayrı güvende tutması önemlidir.

## Güncelleme: marketplace arayüzü ve zincir üstü trait'ler

- Arayüz artık bir marketplace düzeninde: Explore (öne çıkan, "Minting now", koleksiyon tablosu), koleksiyon sayfası (trait filtreleri, sıralama, Activity), item sayfası (trait'ler ve çıkma şansları, al/sat/gönder/unvault), Create stüdyosu ve Vault. Cüzdan bağlamadan gezilebiliyor.
- Kullanıcılar ilk günden kendi koleksiyonlarını çıkarabiliyor: PNG yükleyerek ya da yerleşik piksel editörüyle 32x32 trait katmanları hazırlayıp ağırlık veriyor, önizliyor ve tek akışta yayınlıyor. Sanat ve metadata kontratta, `seal()` sonrası değişmiyor.
- Yeni kontratlar: `PixelLayers` (RLE doğrulama + SSTORE2) ve `QwaddleRenderer` (zincir üstü SVG + JSON). `QwaddleCollection` iki modlu (URI / trait).
- İlk koleksiyon Qwaddle Genesis: 10 katman, 104 trait (`brand/genesis/`).
- Logo "Ice Hole" oldu; X kapağı, profil fotoğrafı, bio ve iki yeni animasyon (`colony`, `build`) `brand/` altında.
- Genel tanıtım: [`qwaddle-genel-tanitim.md`](qwaddle-genel-tanitim.md).
