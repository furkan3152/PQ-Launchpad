# Qwaddle — X paylaşımları (ilk iki post)

Bu dosyada Qwaddle hesabının ilk iki X paylaşımı var:

1. **Post 1 — "merhaba" / tanışma:** Qwaddle'ı ve maskotu Qelvin'i tanıtır.
2. **Post 2 — teknik:** PQ kasanın (vault) nasıl çalıştığını kısa bir thread ile anlatır.

Her post için: İngilizce ana metin (paylaşılacak olan), Türkçe çeviri (ekip içi anlaşma için, paylaşılmaz), eklenecek medya, alt metin ve 3 alternatif kanca (hook).

Karakter sayıları X'in sayımına göredir (emoji kullanılmadı; her tweet 280 sınırının altında). Metinlerde link yok; link eklenirse X her linki 23 karakter sayar, sınırı tekrar kontrol edin.

---

## Değişmez kurallar (her paylaşım için)

Paylaşmadan önce metni bu listeye karşı okuyun:

- **Söylenebilir:** Kasadaki (vault) varlıklar yalnızca post-kuantum imzayla (NIST SP 800-208 LMS, hash tabanlı) hareket ettirilebilir. Zincir, normal cüzdanlar ve kasa dışındaki varlıklar klasik kalır. Beta'da her işlem LMS imzası **ve** bağlı cüzdanı birlikte ister. Kod denetlenmemiş (unaudited) beta, testnet.
- **Söylenmez:** "first PQ launchpad / ilk", "quantum-proof", "fully quantum-safe / tamamen kuantuma dayanıklı", "unhackable", "audited".
- **Vaat yok:** fiyat, getiri, "floor", "100x", airdrop, whitelist ödülü, token, mainnet tarihi.
- Qelvin başka proje veya karakterlerle crossover yapmaz; başka markanın maskotu gibi gösterilmez.

---

## Post 1 — "gm, I'm Qelvin" (tanışma)

**Medya:** `brand/animations/hello.mp4` (1024x576, 11 sn, döngü)
GIF alternatifi: `brand/animations/hello.gif` (~3 MB). X, MP4'ü daha net gösterir; MP4 tercih edilir. Önizleme karesi: `brand/animations/hello-poster.png`.

### Ana metin (EN) — 259 karakter

```text
gm, I'm Qelvin.

A tiny penguin from absolute zero, guarding the Qwaddle vault.

Qwaddle is an NFT launchpad + marketplace on Robinhood Chain where vaulted NFTs only move with a post-quantum, hash-based signature.

Testnet beta. Slow waddle, no skipped steps.
```

### Türkçe çeviri

> gm, ben Qelvin.
>
> Mutlak sıfırdan gelen minik bir penguen; Qwaddle kasasını koruyorum.
>
> Qwaddle, Robinhood Chain üzerinde bir NFT launchpad + marketplace. Kasadaki NFT'ler yalnızca post-kuantum, hash tabanlı bir imzayla hareket ettirilebilir.
>
> Testnet beta. Yavaş yürüyüş, atlanan adım yok.

### Alt metin (EN, X'teki "Description" alanına)

```text
Pixel art animation: a small navy-and-white penguin with an ice-crystal crest and a purple scarf waddles across snowy ice under an aurora, waves, and says "gm, I'm Qelvin". The aurora pours its pixels down into the QWADDLE logo, and the penguin hops and says "NFTs in a PQ vault".
```

### Alternatif kancalar (ilk satırı değiştirmek için)

1. `Born at 0 Kelvin. Hired to guard a vault.` — *0 Kelvin'de doğdu, bir kasayı korumak için işe alındı.*
2. `Some penguins catch fish. Qelvin counts hashes.` — *Bazı penguenler balık tutar. Qelvin hash sayar.*
3. `New account, small penguin, one job: nothing leaves the vault without a hash-based signature.` — *Yeni hesap, küçük penguen, tek iş: hash tabanlı imza olmadan kasadan hiçbir şey çıkmaz.*

Kanca değişince geri kalan metin aynı kalabilir; toplamın 280'i geçmediğini kontrol edin (en uzun kanca, 3 numara, "gm, I'm Qelvin." satırının yerine geçerse metin ~337 olur; bu durumda "Slow waddle, no skipped steps." cümlesini çıkarın).

### İlk yanıt (isteğe bağlı, kendi postunun altına)

```text
Who is Qelvin: calm, curious, a bit stubborn. Can't walk fast, never skips a step. Wears a Bloch sphere amulet he calls the vault keychain.

Technical thread on how the vault works is next.
```

> Türkçe: Qelvin kim: sakin, meraklı, biraz inatçı. Hızlı yürüyemez, ama hiçbir adımı atlamaz. Boynunda "kasanın anahtarlığı" dediği bir Bloch küresi amuleti var. Kasanın nasıl çalıştığını anlatan teknik thread sırada.

---

## Post 2 — teknik: PQ kasa nasıl çalışır (4 tweet'lik thread)

**Medya:** `brand/animations/tech.mp4` (1024x576, 15 sn, döngü) — **yalnızca 1. tweet'e** eklenir.
GIF alternatifi: `brand/animations/tech.gif` (~1,5 MB). Önizleme karesi: `brand/animations/tech-poster.png`.

İsterseniz yalnızca 1. tweet'i tek post olarak da atabilirsiniz; tek başına anlamlıdır.

### 1/4 (EN) — 261 karakter

```text
Your wallet signs with ECDSA. A large enough quantum computer running Shor's algorithm could recover an ECDSA private key from its public key, and every key that has sent a tx is public.

So we built a vault where ECDSA alone can't move anything.

How it works:
```

> Türkçe: Cüzdanın ECDSA ile imzalıyor. Yeterince büyük bir kuantum bilgisayar Shor algoritmasıyla bir ECDSA özel anahtarını açık anahtarından bulabilir; işlem göndermiş her anahtarın açık anahtarı zaten zincirde görünür. Bu yüzden ECDSA'nın tek başına hiçbir şeyi hareket ettiremediği bir kasa yaptık. Nasıl çalışıyor:

### 2/4 (EN) — 257 karakter

```text
Vault accounts use LMS (NIST SP 800-208 / RFC 8554), a hash-based signature. Its security rests on SHA-256, not elliptic curves.

Each key is a Merkle tree of 1,024 one-time keys. The contract tracks the next leaf and rejects any leaf that was already used.
```

> Türkçe: Kasa hesapları LMS kullanır (NIST SP 800-208 / RFC 8554), hash tabanlı bir imza. Güvenliği eliptik eğrilere değil SHA-256'ya dayanır. Her anahtar, 1.024 tek kullanımlık anahtardan oluşan bir Merkle ağacıdır. Kontrat sıradaki yaprağı takip eder ve daha önce kullanılmış her yaprağı reddeder.

### 3/4 (EN) — 258 karakter

```text
Beta rule: every vault action needs BOTH a valid LMS signature AND your linked wallet sending the tx.

ECDSA alone: nothing moves.
A bug in our unaudited verifier alone: nothing moves.

Lost the wallet? A separate PQ recovery key takes over after a timelock.
```

> Türkçe: Beta kuralı: kasadaki her işlem HEM geçerli bir LMS imzası HEM de bağlı cüzdanının işlemi göndermesini ister. Tek başına ECDSA: hiçbir şey hareket etmez. Denetlenmemiş doğrulayıcımızdaki bir hata tek başına: hiçbir şey hareket etmez. Cüzdanı mı kaybettin? Ayrı bir PQ kurtarma anahtarı, zaman kilidinden sonra devralır.

### 4/4 (EN) — 267 karakter

```text
What is PQ: NFTs minted into the vault, vault balances (sales, mint revenue, royalties), key rotation, recovery.

What stays classical: the chain, your normal wallet, deposits on the way in, anything you withdraw.

Testnet beta. Unaudited code. Read before you trust.
```

> Türkçe: PQ olanlar: kasaya mint edilen NFT'ler, kasa bakiyeleri (satışlar, mint geliri, royalty'ler), anahtar değişimi, kurtarma. Klasik kalanlar: zincirin kendisi, normal cüzdanın, kasaya giren ödemeler, kasadan çektiğin her şey. Testnet beta. Denetlenmemiş kod. Güvenmeden önce oku.

### Alt metin (EN, 1. tweet'teki video için)

```text
Pixel art animation: an NFT gem is minted into an ice vault and an ice shield rises. A gold wallet key labelled ECDSA hits the shield alone and freezes. The penguin Qelvin lights up a chain of hash blocks and a cyan LMS key forms. The LMS key and the thawed wallet key go in together and the vault opens. End card: post-quantum vault, NIST SP 800-208 LMS, unaudited beta.
```

### Alternatif kancalar (1/4'ün ilk cümlesi yerine)

1. `ECDSA keys are a quantum-era problem. Our vault doesn't let ECDSA move anything on its own.` — *ECDSA anahtarları kuantum çağının sorunu. Kasamız ECDSA'nın tek başına hiçbir şeyi hareket ettirmesine izin vermiyor.*
2. `A gold key, an ice shield, and a chain of hashes. Here's what the animation is actually showing:` — *Altın bir anahtar, buzdan bir kalkan ve bir hash zinciri. Animasyonun gerçekte anlattığı şey:*
3. `Two signatures walk into a vault. Only one of them is post-quantum. Both are required.` — *İki imza bir kasaya girer. Yalnızca biri post-kuantum. İkisi de şart.*

Kanca kullanılırsa 1/4'ün geri kalanını kısaltın (ör. Shor cümlesini 2/4'ün başına taşıyın) ve 280 sınırını tekrar kontrol edin.

---

## Paylaşım ipuçları

**Sıra ve zamanlama**
- Önce profil hazır olsun: avatar `brand/logo/x-avatar-400.png`, kapak `brand/logo/x-banner-1500x500.png`, bio aşağıda.
- **Post 1** ilk gün, **Post 2** 1–2 gün sonra. Aynı gün atılacaksa arada en az 3–4 saat olsun.
- Saat: ABD ve Avrupa kripto kitlesinin örtüştüğü **13:00–16:00 UTC** (Türkiye saatiyle 16:00–19:00), Salı–Perşembe. Hafta sonu ve büyük piyasa haberlerinin olduğu saatlerden kaçının.
- İlk 30–60 dakika gelen her yanıta kısa ve dürüst cevap verin; "ne zaman mainnet / token var mı / airdrop var mı" sorularına vaat vermeyin: "testnet beta, şu an odak güvenlik" yeterli.

**Sabitlenmiş tweet (pinned)**
- Başlangıçta **Post 1**'i sabitleyin (marka ve maskot tanıtımı).
- Teknik thread daha çok etkileşim alırsa 1–2 hafta sonra **Post 2 thread'ini** sabitleyebilirsiniz.

**Medya**
- MP4'leri doğrudan yükleyin (H.264, yuv420p, 16:9 — X ile uyumlu). GIF, X'te yeniden sıkıştırılıp bulanıklaşabilir; MP4 tercih edin.
- Alt metni her zaman doldurun (yukarıdaki metinler).
- Görseller sadece nearest-neighbor büyütülmüş hâliyle paylaşılır; yeniden ölçeklemeyin.

**Hesap adı (handle) önerileri** — *uygunluk kontrol edilmedi*, açmadan önce X'te kontrol edin:
- `@qwaddle_xyz` (ilk tercih)
- `@qwaddle`
- `@qwaddlevault`
- `@qwaddle_app`
- Maskot için ayrı hesap gerekirse: `@qelvin_pq` (önerilmez; tek hesapta toplamak daha iyi).

**Görünen ad ve bio önerisi**
- Görünen ad: `Qwaddle` veya `Qwaddle (testnet beta)`
- Bio (EN, X bio sınırı 160 karakter; bu metin 149):

```text
NFT launchpad + marketplace on Robinhood Chain. Vaulted NFTs move only with a post-quantum LMS signature. Testnet beta, unaudited. Guarded by Qelvin.
```

**Hashtag**
- En fazla 1–2, sona: `#PostQuantum`, `#NFT`. Thread içine hashtag koymayın.

**Etiketleme (mention)**
- Robinhood Chain veya NIST gibi hesapları ortaklık izlenimi verecek şekilde etiketlemeyin; resmî bir ilişki yoksa sadece adlarını düz metin olarak yazın.
