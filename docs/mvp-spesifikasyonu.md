# Qwaddle — MVP Spesifikasyonu (v1-beta)

Bu belge, `tasarim-plani.md` içindeki geniş tasarımın **ilk sürüm için daraltılmış** hâlidir. Kod bu belgeye göre yazılır. Burada olmayan her şey sonraki sürümlere kalır.

## 1. Kapsam kararları

| Konu | MVP kararı |
|---|---|
| Ağ | Robinhood Chain (EVM, Arbitrum Orbit). Geliştirme yerelde (anvil) ve testnet'te. |
| İmza şeması | **LMS** — RFC 8554 / NIST SP 800-208, `LMS_SHA256_M32_H10` + `LMOTS_SHA256_N32_W4`. Ağaç başına 1.024 imza. |
| Hesap modeli | Kullanıcı başına bir **PQ hesap**. Hesap birçok NFT ve bir ETH bakiyesi tutar. |
| Hibrit güvenlik (beta) | Her yetkili işlem **hem** geçerli LMS imzası **hem de** hesaba bağlı cüzdanın (`cosigner`) işlemi göndermesini (`msg.sender == cosigner`) ister. ECDSA tek başına kasadan varlık çıkaramaz; `execute` yolunda doğrulayıcıdaki bir hata da tek başına fon kaybettirmez. Kırılmış bir cüzdan anahtarı ise hesabı kilitleyebilir (cüzdanın nonce'unu ve gazını tüketerek); çıkış yolu kurtarmadır. İstisna: `startRecovery` cosigner istemez, yani kurtarma tek faktörlüdür (yalnızca kurtarma anahtarı); doğrulayıcı hatası veya sızmış kurtarma kodu bir kurtarma başlatabilir. Buna karşı koruma zaman kilidi, ana anahtarın `CANCEL_RECOVERY` iptali ve `ROTATE_RECOVERY` ile kurtarma anahtarının değiştirilmesidir. |
| Kurtarma | Ayrı bir **PQ kurtarma anahtarı** (ikinci LMS ağacı) + zaman kilidi. Kurtarma, cüzdan (cosigner) kaybında da çalışır. Normal anahtar kurtarmayı süre dolmadan iptal edebilir. |
| Launchpad | `QwaddleFactory`, sahipsiz ve değiştirilemez `QwaddleCollection` (ERC-721) kontratları üretir. Mint edilen NFT doğrudan alıcının PQ hesabına (vault) düşer. |
| Marketplace | Vault içi `list` / `cancel` / `buy`. Satıcı payı satıcının PQ bakiyesine yazılır; royalty ve platform ücreti kasada tutulmaz, aynı işlemde doğrudan ödeme cüzdanlarına gider. |
| Ücretler | Constructor'da sabitlenir, sonradan değişmez. Varsayılan öneri: ikincil satış %1, birincil mint %2,5, royalty koleksiyon başına en fazla %10. |
| Beta tavanları | Hesap başına mevduat tavanı ve global TVL tavanı (constructor'da sabit). Yalnızca `depositETH`'e uygulanır; satış, mint ve royalty gelirleri tavana takılmaz (aksi hâlde biri TVL'yi doldurarak tüm satışları durdurabilirdi). |
| Admin | Vault'ta **yok**: owner, upgrade, pause, rescue fonksiyonu yok. Fabrikada bir admin (ECDSA cüzdan) var: yalnızca launch kapısını yönetir (creator izin listesi, `openLaunches`, admin devri) ve "resmi" işaretini yalnızca ev hesabına (hesap #1, hazine) ödeme yapan koleksiyonlara verebilir. Fonlara ve vault'a dokunamaz. |
| Sonraya kalanlar | Sıcak/soğuk hesap çifti, işlem kuyruğu/veto, teklifler, sürüm göçü (MIGRATE), harici ERC-721 kabulü, relayer, royalty ayırıcı, çok zincirli dağıtım, SLH-DSA. |

## 2. LMS parametreleri

- `n = 32`, `w = 4`, `p = 67`, `ls = 4`, `h = 10`.
- Hash: SHA-256 (EVM `0x02` precompile).
- İmza boyutu: `4 + 4 + 32 + 67*32 + 4 + 10*32 = 2.508` bayt.
- Açık anahtar: `u32(lmsType) || u32(otsType) || I (16 bayt) || T[1] (32 bayt)` = 56 bayt.
- Anahtar türetme: RFC 8554 Ek A — `x_q[i] = H(I || u32(q) || u16(i) || u8(0xff) || SEED)`.
- `SEED` ve `I`, 32 baytlık bir sırdan alan ayrımlı SHA-256 ile türetilir. Ana anahtar ve kurtarma anahtarı **ayrı sırlardan** gelir: ana sır tarayıcıda parolayla şifreli (PBKDF2-SHA256 600.000 tur + AES-256-GCM) tutulur; kurtarma sırrı hesap açılırken bir kez gösterilir, kullanıcı kâğıda yazar ve hiçbir yerde saklanmaz.
  - `ctx = u8(purpose) || u256(chainId) || u256(vault) || u256(keyEpoch) || master`
  - `SEED = SHA256("qwaddle/lms/seed/v2" || ctx)`
  - `I = SHA256("qwaddle/lms/id/v2" || ctx)[0:16]`
  - `purpose`: `0x01` = ana anahtar, `0x02` = kurtarma anahtarı. Her (amaç, zincir, vault adresi, epoch) dörtlüsü bağımsız bir ağaç verir; kurtarma ağacı epoch 0 ile türetilir. Vault adresi türetmeye girdiği için aynı sır (ör. hazine sırrı) iki vault dağıtımında iki farklı ağaç verir; her vault yaprak sayacına sıfırdan başladığından ortak bir ağaç aynı yaprağı iki mesaja imzalatabilirdi. Sıfırlardan oluşan sır reddedilir.
- Rastgeleleştirici `C` deterministiktir: `C = H(I || u32(q) || u16(0xfffd) || u8(0xff) || SEED)`. Aynı yaprak aynı mesajı imzalarsa aynı imza çıkar; başarısız bir işlem aynı imzayla yeniden gönderilebilir.

## 3. Mesaj bağlama

LMS'in imzaladığı mesaj 32 baytlık bir digest'tir:

```
digest = keccak256(abi.encode(
  keccak256("QWADDLE_V2"), // alan etiketi
  block.chainid,
  address(vault),
  accountId,
  keyEpoch,              // anahtar her değiştiğinde artar
  q,                     // kullanılan yaprak (imzadaki q ile aynı olmalı)
  opType,
  deadline,              // bu zamandan (unix saniye) sonra imza geçersiz
  keccak256(opData)
))
```

## 4. Nonce (yaprak) kuralı

- Her hesap `nextLeaf` tutar. İmzadaki `q`, `q >= nextLeaf` ve `q < 1024` olmalı. İmza doğrulandığı anda `nextLeaf = q + 1` yazılır ve `LeafUsed` olayı çıkar; işlemin kendisi (ör. yetersiz bakiye, satılmış ilan) sonra başarısız olsa bile yaprak harcanmış sayılır. İşlem gövdesi kendi kendine yapılan bir çağrıda (`runOp`) try/catch içinde çalışır; başarısızlık `OpFailed(accountId, leaf, opType, reason)` olayıyla bildirilir ve `execute` `false` döner. Böylece zincirde görünen bir imzanın yaprağı ikinci bir mesaj için kullanılamaz.
- İstisna: işlem gövdesi gaz bittiği için başarısız olursa (`gasleft()` çağrı öncesinin 1/63'ünden azsa) tüm işlem `OutOfGas` ile geri alınır ve yaprak harcanmaz; böylece az gazla gönderilen bir işlem yaprağı boşa yakamaz. Uygulama gaz tahminine pay ekler.
- Her imza bir `deadline` taşır; süresi geçmiş imza `Expired` ile reddedilir. Uygulama en son blok zamanı + 60 dakika kullanır. Gönderilmemiş veya bekletilmiş bir imza bu süreden sonra kullanılamaz.
- İleri atlamaya izin verilir: eski bir yedek geri yüklense bile istemci zincirdeki `nextLeaf`'i okur ve daha önce kullanılmış bir yaprağı **asla** kullanamaz (kontrat reddeder).
- Ağaç dolmadan önce (900 kullanılmış imzadan itibaren arayüz uyarır) `ROTATE_KEY` ile yeni ağaca geçilir.
- İmza doğrulanmadan önce reddedilen işlemde (yanlış cosigner, süresi geçmiş, geçersiz yaprak veya imza) hiçbir şey tüketilmez.
- İstemci tarafı: imzalayıcı bir yaprağı imzadan önce yerel kayda yazar. Son imzalayan bu tarayıcıysa sırayla devam eder; aksi halde (yeni cihaz, silinmiş depolama, başka bir cihaz ileri imzalamış) `max(zincirdeki nextLeaf, kayıttaki en yüksek + 1) + 32` noktasından başlayan 128 yapraklık pencereden rastgele seçer. En üstteki 16 yaprak (1008..1023) anahtar döndürme için ayrılır; arayüz 900 kullanılmış imzadan itibaren uyarır. Kayıt indirilen anahtar dosyasına da yazılır; içe aktarılan kayda 16 yapraklık pay eklenir. İmza cüzdan onayından önce hiçbir isteğe girmez (sabit gaz limitleri); madenlenip yaprağı harcamadan geri alınan bir işlemin yaprağı hemen etkisiz bir işlemle emekliye ayrılır. Seçme, kayda yazma ve imzalama sekmeler arasında bir Web Lock altında yapılır.

## 5. Kontratlar

### 5.1 `LMSVerifier` (library)
- `verify(bytes pubKey, bytes32 message, bytes sig) → bool`. Saf; durum tutmaz. Sıkı ayrıştırma (tam uzunluk, sabit tipler).

### 5.2 `QwaddleVault`
Durum:
- `accounts[accountId]`: `pubKey` (I, T1), `recoveryPubKey`, `cosigner`, `nextLeaf`, `recoveryNextLeaf`, `keyEpoch`, `ethBalance`, `deposited`, bekleyen kurtarma (`newCosigner`, `newPubKey`, `readyAt`).
- `pendingCosigner[accountId]`: `SET_COSIGNER` ile önerilmiş, henüz kabul etmemiş cüzdan.
- `keyUsed[keccak256(I || T1)]`: hesap rolüne bağlanmış anahtarlar.
- `ownerAccount[collection][tokenId]` → accountId (0 = vault'ta değil).
- `listings[listingId]`: koleksiyon, tokenId, satıcı hesap, fiyat, aktif.
- Sabitler: `factory`, `treasuryAccountId`, `MARKET_FEE_BPS`, `ACCOUNT_DEPOSIT_CAP`, `GLOBAL_TVL_CAP`, `RECOVERY_DELAY`.

İmzasız fonksiyonlar:
- `openAccount(mainPub, recoveryPub, mainPop, recoveryPop) → accountId` — `msg.sender` cosigner olur. Her iki anahtar 0. yaprağıyla aynı mesajı imzalar: `openPopDigest(mainPub, recoveryPub, cosigner) = opDigest(0, 0, 0, OPEN, deadline 0, mainPub || recoveryPub || cosigner)` (sahiplik kanıtı). Kanıt iki anahtarı ve cüzdanı birlikte bağlar: başkasının ana anahtar kanıtı kendi kurtarma anahtarıyla veya başka bir cüzdanla kullanılamaz. Hesap numarası içermez: işlem öne geçilse (front-run) veya başarısız olsa bile **aynı imza** yeniden gönderilir. İstemci bir anahtarın 0. yaprağının imzaladığı digest'i kaydeder ve farklı bir digest imzalamayı reddeder. `nextLeaf = recoveryNextLeaf = 1`.
- Bir LMS açık anahtarı kontrat ömrü boyunca **yalnızca bir kez** bir hesap rolüne bağlanabilir (`keyUsed`, anahtar `keccak256(I || T1)`). Aynı anahtar iki hesapta olsaydı iki ayrı `nextLeaf` sayacı aynı yaprağı iki kez kullandırabilirdi. Kayıt yalnızca I üzerinden değil, tam açık anahtar üzerinden tutulur: bir kurbanın I değerini kopyalayan başka bir ağaç kurbanın anahtarını engelleyemez.
- Hesaba sonradan eklenen anahtarlar (`ROTATE_KEY`, `startRecovery`, `ROTATE_RECOVERY`) 0. yaprakla `keyPopDigest(accountId, opType, pub) = opDigest(accountId, 0, 0, opType, deadline 0, pub)` imzalar.
- `depositETH(accountId)` payable — tavanlara tabi (tavanlar yalnızca burada uygulanır).
- `depositNFT(collection, tokenId, accountId)` — yalnızca fabrika koleksiyonları; `msg.sender` NFT sahibi olmalı ve önce vault'a onay vermeli. Fabrika koleksiyonları vault'a düz `transferFrom`/`safeTransferFrom` ile gönderilen token'ı `NoDirectDeposit` ile reddeder (aksi hâlde token hiçbir hesaba yazılmadan vault'ta kalırdı).
- `acceptCosigner(accountId)` — `pendingCosigner` olarak önerilen cüzdan gönderir; cosigner ancak bu çağrıyla değişir.
- `holdingsCount(accountId)`, `holdingsPage(accountId, offset, limit)` — herkes bir hesaba NFT mint edip satabildiği için liste uzatılabilir; okuma sayfa sayfa yapılır.
- `buy(listingId, toAccountId)` payable — tam fiyat; NFT alıcı hesaba geçer, gelir satıcının PQ bakiyesine yazılır.
- `recordMint(...)` — yalnızca fabrika koleksiyonları çağırabilir.

İmzalı fonksiyonlar (`execute(accountId, opType, opData, deadline, sig) → bool`, `msg.sender == cosigner`; `q` imzanın ilk 4 baytından okunur; imza doğrulanınca yaprak harcanır, işlem gövdesi başarısız olursa `OpFailed` çıkar ve `false` döner):
- `WITHDRAW_ETH(to, amount)`
- `UNVAULT_NFT(collection, tokenId, to)` — NFT normal ERC-721 olarak çıkar, `everLeft` işareti kalıcı.
- `TRANSFER_NFT(collection, tokenId, toAccountId)`
- `LIST(collection, tokenId, price)` / `CANCEL(listingId)`
- `ROTATE_KEY(newPubKey, pop)` — yeni anahtarın PoP'u doğrulanır, `keyEpoch++`, `nextLeaf = 1`; bekleyen kurtarma iptal olur.
- `SET_COSIGNER(newCosigner)` — yalnızca önerir (`pendingCosigner`); yeni cüzdan `acceptCosigner` ile kabul edince değişir. Mevcut cosigner'ı önermek bekleyen öneriyi siler. Böylece bir hesap rızası olmayan bir adrese bağlanamaz.
- `CANCEL_RECOVERY()`
- `ROTATE_RECOVERY(newRecoveryPub, pop)` — kurtarma anahtarını değiştirir (`recoveryNextLeaf = 1`), bekleyen kurtarmayı iptal eder. Sızmış bir kurtarma kodu bununla geçersiz kılınır.

Kurtarma (kurtarma anahtarıyla imzalı, cosigner gerekmez):
- `startRecovery(accountId, newCosigner, newMainPub, newMainPop, deadline, recoverySig)` → `readyAt = now + RECOVERY_DELAY`. Yaprak numarası imzanın kendisinden okunur. Herkes gönderebilir (cüzdan kayıpsa da çalışır). Yaprak aralığı, yeni anahtarın ayrıştırılması, PoP'u ve kaydı imza doğrulamasından önce kontrol edilir; imza doğrulandıktan sonra işlem geri dönmez, yani zincirde görünen bir kurtarma imzasının yaprağı hep harcanmıştır.
- `finalizeRecovery(accountId)` → süre dolunca yalnızca `newCosigner` çağırabilir (rızası budur); cosigner ve ana anahtar değişir, `keyEpoch++`, `listingGen++` ile eski anahtarla açılmış tüm ilanlar geçersiz olur.
- Kurtarma tek faktörlüdür: kurtarma kodunu ele geçiren biri, sahip her seferinde iptal etmezse hesabı alabilir. Kod sızdıysa sahip `ROTATE_RECOVERY` ile yenisine geçmelidir.

### 5.3 `QwaddleFactory`, `QwaddleCollection`, `QwaddleRenderer`
- Fabrika admini bir koleksiyonu yalnızca `creatorAccountId == 1` (ev hesabı, hazine) ise "resmi" işaretler. Admin kendi hesabına gelir yönlendiren bir koleksiyona resmi işaret veremez.
- `createCollection(Config)` → yeni değiştirilemez ERC-721. `Config`: name (1-64), symbol (1-16), description (0-1000), baseURI, maxSupply, price, maxPerWallet, startTime, endTime, royaltyBps, creatorAccountId. Metinler yalnızca yazdırılabilir ASCII, `"` ve `\` yok (JSON'a olduğu gibi gömülür). `msg.sender`, `creatorAccountId` hesabının cosigner'ı olmalı.
- **URI modu** (baseURI dolu): `tokenURI = baseURI + id`. Baştan mühürlü.
- **Zincir üstü trait modu** (baseURI boş): yaratıcı `setPalette(rgb)` (1-255 renk, bir kez), `addCategory(name)` (en fazla 16), `addTraits(category, names, weights, layers)` (kategori başına en fazla 64; ağırlık 1-10.000; isim 1-32 karakter) çağırır, sonra `seal()`. Katman: 32x32, RLE (adet 1-255, renk indeksi; 0 = şeffaf), SSTORE2 ile saklanır, `PixelLayers.validate` ile tam 1024 piksel ve geçerli renk kontrol edilir. Mühürden önce mint yok, mühürden sonra değişiklik yok. Kurulum ve mühür hakkı, koleksiyonu açan cüzdana değil yaratıcı hesabın **güncel** cosigner'ına aittir; LMS imzalı bir cosigner değişikliği bu hakkı eski cüzdandan da alır.
- `mint(quantity, toAccountId)` payable — NFT vault'a mint edilir ve `toAccountId` hesabına yazılır. `maxPerWallet` yalnızca gönderen cüzdan başına sayılır (`mintedBy`); alıcı hesap başına limit yoktur, çünkü herkes herhangi bir hesaba mint edebilir ve hesap başı sayaç bir yabancının başkasının hakkını tüketmesine izin verirdi. Trait modunda commit-reveal L2 blok hash'leriyle çalışır: mint, hedefi bir sonraki L2 bloğu (`ArbSys.arbBlockNumber() + 1`) olan bir parti kaydeder; aynı L2 bloğundaki mint'ler aynı partiyi paylaşır. Parti bir kez kesinleşir: hedef bloktan sonraki 256 L2 bloğu içinde herhangi bir mint, ERC-721 transferi, vault transferi/listeleme/satışı ya da herkesin çağırabileceği `reveal(n)` tohumu `keccak(arbBlockHash(hedef), koleksiyon, parti)` olarak saklar. Bu pencerede kimse saklamazsa parti "kaçırılmış" sayılır ve token'ları sabit yedek trait'leri alır (her kategorinin en yaygın trait'i); ikinci çekiliş yoktur. `seedOf(id)` / `traitsOf(id)` / `tokenURI(id)` parti kesinleşene kadar `NotRevealed` ile geri döner; `isRevealed(id)` kesinleşip kesinleşmediğini söyler. Hedef bloktan sonra trait'ler herkese açık veriden hesaplanabildiği için vault, `isRevealed` false iken listelemeyi (`OP_LIST`) ve vault'tan çıkarmayı (`OP_UNVAULT_NFT`) reddeder (önce saklamayı dener; bu yalnızca mint bloğunda ve hedef blokta olur). Uygulama mint'ten hemen sonra `reveal` gönderir ve hedef blokta kalan etkisiz bir reveal'i tekrarlar. Gelir: platform payı hazineye, kalanı creator'ın PQ hesabına.
- `QwaddleRenderer` durumsuz: katmanları birleştirip yatay aynı renk dizilerini `<rect>` olarak yazan SVG ve base64 JSON metadata üretir (`tokenURI`, `imageOf`, `contractURI`). Sıcak yol assembly ile yazıldı; en kötü durum ~5,5M gaz (view).
- Bilinen sınır: blok hash'ini zincirin sequencer'ı üretir; sequencer'ın hash'i kendi lehine öğütmeyeceğine güvenilir.

## 6. Ne PQ, ne klasik

| Bileşen | Durum |
|---|---|
| Vault'taki NFT'ler, PQ hesap bakiyeleri (satış, mint geliri, royalty, ücret) | PQ (beta'da PQ **ve** cüzdan) |
| Anahtar değişimi, kurtarma | PQ (kurtarma yalnızca kurtarma anahtarıyla, tek faktör) |
| Fabrika admini (launch kapısı, resmi işaret) | Klasik (ECDSA); fonlara dokunamaz |
| Kullanıcının normal cüzdanı, vault'a giren ödemeler | Klasik |
| Vault'tan çıkmış NFT ve çekilmiş ETH | Klasik |
| Robinhood Chain sequencer'ı ve yükseltme anahtarları | Klasik (bizim kontrolümüzde değil) |
| Web arayüzünün dağıtımı (DNS, TLS, npm) | Klasik |

## 7. Test şartları

- RFC 8554 Ek F resmi test vektörleriyle JS ve Solidity doğrulaması.
- JS imzalayıcı ↔ Solidity doğrulayıcı diferansiyel testleri (rastgele mesajlar, tüm yaprak indeksleri örneklemi).
- Bozuk imza testleri (her bayt değişikliği reddedilmeli).
- Vault için birim ve invariant testleri: yaprak yeniden kullanımı reddi, cosigner olmadan işlem reddi, tavanlar, muhasebe toplamı = kontrat bakiyesi.
