# Qwaddle — MVP Spesifikasyonu (v1-beta)

Bu belge, `tasarim-plani.md` içindeki geniş tasarımın **ilk sürüm için daraltılmış** hâlidir. Kod bu belgeye göre yazılır. Burada olmayan her şey sonraki sürümlere kalır.

## 1. Kapsam kararları

| Konu | MVP kararı |
|---|---|
| Ağ | Robinhood Chain (EVM, Arbitrum Orbit). Geliştirme yerelde (anvil) ve testnet'te. |
| İmza şeması | **LMS** — RFC 8554 / NIST SP 800-208, `LMS_SHA256_M32_H10` + `LMOTS_SHA256_N32_W4`. Ağaç başına 1.024 imza. |
| Hesap modeli | Kullanıcı başına bir **PQ hesap**. Hesap birçok NFT ve bir ETH bakiyesi tutar. |
| Hibrit güvenlik (beta) | Her yetkili işlem **hem** geçerli LMS imzası **hem de** hesaba bağlı cüzdanın (`cosigner`) işlemi göndermesini (`msg.sender == cosigner`) ister. ECDSA tek başına hiçbir şey yapamaz; `execute` yolunda doğrulayıcıdaki bir hata da tek başına fon kaybettirmez. İstisna: `startRecovery` cosigner istemez, bu yüzden doğrulayıcı hatası bir kurtarma başlatabilir; buna karşı koruma zaman kilidi ve ana anahtarın `CANCEL_RECOVERY` iptalidir. |
| Kurtarma | Ayrı bir **PQ kurtarma anahtarı** (ikinci LMS ağacı) + zaman kilidi. Kurtarma, cüzdan (cosigner) kaybında da çalışır. Normal anahtar kurtarmayı süre dolmadan iptal edebilir. |
| Launchpad | `QwaddleFactory`, sahipsiz ve değiştirilemez `QwaddleCollection` (ERC-721) kontratları üretir. Mint edilen NFT doğrudan alıcının PQ hesabına (vault) düşer. |
| Marketplace | Vault içi `list` / `cancel` / `buy`. Satış geliri, royalty ve platform ücreti PQ bakiyelerine yazılır. |
| Ücretler | Constructor'da sabitlenir, sonradan değişmez. Varsayılan öneri: ikincil satış %1, birincil mint %2,5, royalty koleksiyon başına en fazla %10. |
| Beta tavanları | Hesap başına mevduat tavanı ve global TVL tavanı (constructor'da sabit). |
| Admin | **Yok.** Owner, upgrade, pause, rescue fonksiyonu yok. |
| Sonraya kalanlar | Sıcak/soğuk hesap çifti, işlem kuyruğu/veto, teklifler, sürüm göçü (MIGRATE), harici ERC-721 kabulü, relayer, royalty ayırıcı, çok zincirli dağıtım, SLH-DSA. |

## 2. LMS parametreleri

- `n = 32`, `w = 4`, `p = 67`, `ls = 4`, `h = 10`.
- Hash: SHA-256 (EVM `0x02` precompile).
- İmza boyutu: `4 + 4 + 32 + 67*32 + 4 + 10*32 = 2.508` bayt.
- Açık anahtar: `u32(lmsType) || u32(otsType) || I (16 bayt) || T[1] (32 bayt)` = 56 bayt.
- Anahtar türetme: RFC 8554 Ek A — `x_q[i] = H(I || u32(q) || u16(i) || u8(0xff) || SEED)`.
- `SEED` ve `I`, 32 baytlık bir sırdan alan ayrımlı SHA-256 ile türetilir. Ana anahtar ve kurtarma anahtarı **ayrı sırlardan** gelir: ana sır tarayıcıda parolayla şifreli (PBKDF2-SHA256 600.000 tur + AES-256-GCM) tutulur; kurtarma sırrı hesap açılırken bir kez gösterilir, kullanıcı kâğıda yazar ve hiçbir yerde saklanmaz.
  - `ctx = u8(purpose) || u256(chainId) || u256(keyEpoch) || master`
  - `SEED = SHA256("qwaddle/lms/seed/v1" || ctx)`
  - `I = SHA256("qwaddle/lms/id/v1" || ctx)[0:16]`
  - `purpose`: `0x01` = ana anahtar, `0x02` = kurtarma anahtarı. Her (amaç, zincir, epoch) üçlüsü bağımsız bir ağaç verir; kurtarma ağacı epoch 0 ile türetilir.
- Rastgeleleştirici `C` deterministiktir: `C = H(I || u32(q) || u16(0xfffd) || u8(0xff) || SEED)`. Aynı yaprak aynı mesajı imzalarsa aynı imza çıkar; başarısız bir işlem aynı imzayla yeniden gönderilebilir.

## 3. Mesaj bağlama

LMS'in imzaladığı mesaj 32 baytlık bir digest'tir:

```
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

## 4. Nonce (yaprak) kuralı

- Her hesap `nextLeaf` tutar. İmzadaki `q`, `q >= nextLeaf` ve `q < 1024` olmalı. Başarılı işlemden sonra `nextLeaf = q + 1`.
- İleri atlamaya izin verilir: eski bir yedek geri yüklense bile istemci zincirdeki `nextLeaf`'i okur ve daha önce kullanılmış bir yaprağı **asla** kullanamaz (kontrat reddeder).
- Ağaç dolmadan önce (`nextLeaf` 1.000'i geçince arayüz uyarır) `ROTATE_KEY` ile yeni ağaca geçilir.
- Geçersiz işlemde (revert) hiçbir şey tüketilmez.

## 5. Kontratlar

### 5.1 `LMSVerifier` (library)
- `verify(bytes pubKey, bytes32 message, bytes sig) → bool`. Saf; durum tutmaz. Sıkı ayrıştırma (tam uzunluk, sabit tipler).

### 5.2 `QwaddleVault`
Durum:
- `accounts[accountId]`: `pubKey` (I, T1), `recoveryPubKey`, `cosigner`, `nextLeaf`, `recoveryNextLeaf`, `keyEpoch`, `ethBalance`, `deposited`, bekleyen kurtarma (`newCosigner`, `newPubKey`, `readyAt`).
- `ownerAccount[collection][tokenId]` → accountId (0 = vault'ta değil).
- `listings[listingId]`: koleksiyon, tokenId, satıcı hesap, fiyat, aktif.
- Sabitler: `factory`, `treasuryAccountId`, `MARKET_FEE_BPS`, `ACCOUNT_DEPOSIT_CAP`, `GLOBAL_TVL_CAP`, `RECOVERY_DELAY`.

İmzasız fonksiyonlar:
- `openAccount(mainPub, recoveryPub, mainPop, recoveryPop) → accountId` — `msg.sender` cosigner olur. Her iki anahtar 0. yaprağıyla `popDigest(pub, cosigner) = opDigest(0, 0, 0, OPEN, pub || cosigner)` imzalar (sahiplik kanıtı). PoP hesap numarası içermez: işlem öne geçilse (front-run) veya başarısız olsa bile **aynı imza** yeniden gönderilir, 0. yaprak asla iki farklı mesajı imzalamaz. `nextLeaf = recoveryNextLeaf = 1`.
- Bir LMS anahtarı (I değeri) kontrat ömrü boyunca **yalnızca bir kez** kaydedilebilir (`keyIdUsed`). Aynı anahtar iki hesapta olsaydı iki ayrı `nextLeaf` sayacı aynı yaprağı iki kez kullandırabilirdi.
- `depositETH(accountId)` payable — tavanlara tabi.
- `depositNFT(collection, tokenId, accountId)` — yalnızca fabrika koleksiyonları; `msg.sender` NFT sahibi olmalı.
- `buy(listingId, toAccountId)` payable — tam fiyat; NFT alıcı hesaba geçer, gelir satıcının PQ bakiyesine yazılır.
- `recordMint(...)` — yalnızca fabrika koleksiyonları çağırabilir.

İmzalı fonksiyonlar (`execute(accountId, opType, opData, sig)`, `msg.sender == cosigner`; `q` imzanın ilk 4 baytından okunur):
- `WITHDRAW_ETH(to, amount)`
- `UNVAULT_NFT(collection, tokenId, to)` — NFT normal ERC-721 olarak çıkar, `everLeft` işareti kalıcı.
- `TRANSFER_NFT(collection, tokenId, toAccountId)`
- `LIST(collection, tokenId, price)` / `CANCEL(listingId)`
- `ROTATE_KEY(newPubKey, pop)` — yeni anahtarın PoP'u doğrulanır, `keyEpoch++`, `nextLeaf = 1`; bekleyen kurtarma iptal olur.
- `SET_COSIGNER(newCosigner)`
- `CANCEL_RECOVERY()`

Kurtarma (kurtarma anahtarıyla imzalı, cosigner gerekmez):
- `startRecovery(accountId, newCosigner, newMainPub, newMainPop, recoverySig)` → `readyAt = now + RECOVERY_DELAY`. Yaprak numarası imzanın kendisinden okunur. Herkes gönderebilir (cüzdan kayıpsa da çalışır).
- `finalizeRecovery(accountId)` → süre dolunca (herkes çağırabilir) cosigner ve ana anahtar değişir, `keyEpoch++`, `listingGen++` ile eski anahtarla açılmış tüm ilanlar geçersiz olur.

### 5.3 `QwaddleFactory`, `QwaddleCollection`, `QwaddleRenderer`
- `createCollection(Config)` → yeni değiştirilemez ERC-721. `Config`: name (1-64), symbol (1-16), description (0-1000), baseURI, maxSupply, price, maxPerWallet, startTime, endTime, royaltyBps, creatorAccountId. Metinler yalnızca yazdırılabilir ASCII, `"` ve `\` yok (JSON'a olduğu gibi gömülür). `msg.sender`, `creatorAccountId` hesabının cosigner'ı olmalı.
- **URI modu** (baseURI dolu): `tokenURI = baseURI + id`. Baştan mühürlü.
- **Zincir üstü trait modu** (baseURI boş): yaratıcı `setPalette(rgb)` (1-255 renk, bir kez), `addCategory(name)` (en fazla 16), `addTraits(category, names, weights, layers)` (kategori başına en fazla 64; ağırlık 1-10.000; isim 1-32 karakter) çağırır, sonra `seal()`. Katman: 32x32, RLE (adet 1-255, renk indeksi; 0 = şeffaf), SSTORE2 ile saklanır, `PixelLayers.validate` ile tam 1024 piksel ve geçerli renk kontrol edilir. Mühürden önce mint yok, mühürden sonra değişiklik yok.
- `mint(quantity, toAccountId)` payable — NFT vault'a mint edilir ve `toAccountId` hesabına yazılır. Trait modunda her token için `seedOf[id]` sabitlenir; `traitsOf(id)` ağırlıklı seçimi tohumdan hesaplar. Gelir: platform payı hazineye, kalanı creator'ın PQ hesabına.
- `QwaddleRenderer` durumsuz: katmanları birleştirip yatay aynı renk dizilerini `<rect>` olarak yazan SVG ve base64 JSON metadata üretir (`tokenURI`, `imageOf`, `contractURI`). Sıcak yol assembly ile yazıldı; en kötü durum ~5,5M gaz (view).
- Bilinen sınır: rastgelelik önceki blok hash'i + prevrandao + mint eden adresten gelir; mint eden işlemi geri çevirerek kendi trait'ini etkileyebilir.

## 6. Ne PQ, ne klasik

| Bileşen | Durum |
|---|---|
| Vault'taki NFT'ler, PQ hesap bakiyeleri (satış, mint geliri, royalty, ücret) | PQ (beta'da PQ **ve** cüzdan) |
| Anahtar değişimi, kurtarma | PQ |
| Kullanıcının normal cüzdanı, vault'a giren ödemeler | Klasik |
| Vault'tan çıkmış NFT ve çekilmiş ETH | Klasik |
| Robinhood Chain sequencer'ı ve yükseltme anahtarları | Klasik (bizim kontrolümüzde değil) |
| Web arayüzünün dağıtımı (DNS, TLS, npm) | Klasik |

## 7. Test şartları

- RFC 8554 Ek F resmi test vektörleriyle JS ve Solidity doğrulaması.
- JS imzalayıcı ↔ Solidity doğrulayıcı diferansiyel testleri (rastgele mesajlar, tüm yaprak indeksleri örneklemi).
- Bozuk imza testleri (her bayt değişikliği reddedilmeli).
- Vault için birim ve invariant testleri: yaprak yeniden kullanımı reddi, cosigner olmadan işlem reddi, tavanlar, muhasebe toplamı = kontrat bakiyesi.
