# Qwaddle belgeleri

Qwaddle, Robinhood Chain üzerinde çalışan bir NFT pazar yeri ve launchpad'dir. Ürünler ve satış gelirleri, onları yalnızca post-kuantum bir imza (LMS, RFC 8554) ile normal cüzdanınızın birlikte onayıyla hareket ettiren bir kasada (vault) durur.

> **Denetlenmemiş beta.** Kontratlar harici bir güvenlik incelemesinden geçmedi. Yalnızca kaybetmeyi göze alabileceğiniz tutarlar kullanın. Testnet'te (zincir kimliği 46630) yalnızca test fonları kullanın.

Bu belge önce koleksiyonerler, sonra yaratıcılar, sonra teknik okuyucular için yazıldı. Aşağıdaki her sayı kontratlardan, uygulama kodundan veya (Pebbles için) Qwaddle sunucusunun kurallarından alındı. Dağıtım sırasında belirlenen değerler için uygulamadaki Docs sayfası (İngilizce) zincirden canlı okunan değeri de gösterir. Bu dosya `docs/qwaddle-docs.md` ile aynı yapıdadır.

## İçindekiler

1. [Qwaddle nedir](#1-qwaddle-nedir)
2. [Tek resimde nasıl çalışır](#2-tek-resimde-nasıl-çalışır)
3. [Başlarken](#3-başlarken)
4. [Genesis](#4-genesis)
5. [Pebbles](#5-pebbles)
6. [Testnet](#6-testnet)
7. [Pazar yeri](#7-pazar-yeri)
8. [Fayda, hazine ve launchpad](#8-fayda-hazine-ve-launchpad)
9. [Güvenlik modeli](#9-güvenlik-modeli)
10. [Teknik başvuru](#10-teknik-başvuru)
11. [SSS](#11-sss)

## 1. Qwaddle nedir

Qwaddle, bir EVM zinciri olan Robinhood Chain üzerinde piksel sanatı NFT'ler için bir pazar yeri ve launchpad'dir. Ürün basabilir (mint), listeleyebilir, satın alabilir ve gönderebilirsiniz; yaratıcılar kendi koleksiyonlarını başlatabilir (bkz. [Launchpad durumu](#launchpad-durumu)).

**Neden var.** Normal kripto cüzdanları ECDSA ile imzalar. Shor algoritmasını çalıştıran yeterince büyük bir kuantum bilgisayar, teoride bir ECDSA özel anahtarını açık anahtarından çıkarabilir; işlem göndermiş her cüzdan da açık anahtarını yayımlamış olur. LMS (RFC 8554) gibi hash tabanlı imzalar yalnızca bir hash fonksiyonunun (burada SHA-256) güvenliğine dayanır. Hash fonksiyonlarına karşı bilinen en iyi kuantum saldırısı olan Grover algoritması yalnızca sınırlı (karekök düzeyinde) bir hızlanma sağlar ve 256 bitlik bir hash bunu karşılayacak boyuttadır. Hiçbir sistem gelecekteki her saldırıya karşı koruma vaat edemez; LMS, Shor algoritmasının hedef aldığı belirli zayıflığı ortadan kaldırır.

**Hibrit tasarım.** Qwaddle cüzdanınızın yerini almaz. Cüzdanınız işlemleri göndermeye ve gas ödemeye devam eder; böylece her şey normal EVM araçlarıyla uyumlu kalır. Bunun üzerine, kasa hesabınızdan bir ürünü veya ETH'yi dışarı çıkaran her işlem, tarayıcınızda üretilen tek kullanımlık bir LMS imzası da gerektirir. Beta süresince kasa ikisini birden ister.

## 2. Tek resimde nasıl çalışır

```text
  TARAYICINIZ              ROBINHOOD CHAIN
 +--------------+        +-----------------+
 | PQ anahtarı  |--imza->|   QwaddleVault  |
 | (LMS), 1.024 |        |                 |
 | yaprak       |        |  PQ #N hesabı   |
 +--------------+   tx   |  - NFT'ler      |
 | Cüzdan       |------->|  - ETH bakiyesi |
 | (eş imzacı,  |        |  - listelemeler |
 |  gas öder)   |        +--------+--------+
 +--------------+                 |
                      mint/satış ödemeleri
                                  v
                     ödeme cüzdanları (ücretler,
                     mint geliri, telif)
```

| Parça | Nedir | Neyi korur |
|---|---|---|
| **Cüzdan (eş imzacı, cosigner)** | Normal EVM cüzdanınız. Her işlemi gönderir ve gas öder. | Her kasa işlemini o göndermek zorunda olduğu için, çalınmış bir PQ anahtar dosyası tek başına hiçbir şeyi hareket ettiremez. |
| **PQ anahtarı** | Tarayıcınızda, şifrenizle şifrelenmiş olarak saklanan bir sırdan üretilen LMS anahtarı (RFC 8554, H10/W4). 1.024 tek kullanımlık imza yaprağı vardır. | Hesabınızdan bir şey çıkaran her işlemi imzalamak zorunda olduğu için, kırılmış veya çalınmış bir cüzdan anahtarı tek başına hiçbir şeyi hareket ettiremez. |
| **Kasa hesabı (PQ #N)** | QwaddleVault kontratı içindeki hesabınız; PQ #1, PQ #2 diye numaralanır. | NFT'lerinizi, ETH bakiyenizi (yatırmalar ve satış gelirleri) ve listelemelerinizi tutar. |
| **Kurtarma kodu** | İkinci bir LMS anahtarı; bir kez, 64 karakterlik bir kod olarak gösterilir. | Cüzdanı veya anahtarı kaybederseniz, bir bekleme süresinden sonra hesabı yeni bir cüzdana ve anahtara taşıyabilir. |

Satın alma, mint ve yatırma yalnızca cüzdan ister, çünkü bunlar kasaya yalnızca bir şey koyar. Bir şey çıkarmak (listeleme, gönderme, çekme, yakma) PQ anahtarını da ister.

## 3. Başlarken

### Cüzdanınızı bağlayın ve ağı ekleyin

1. Uygulamayı açın ve **Connect wallet**'a tıklayın. EVM zincirlerini destekleyen her tarayıcı cüzdanı çalışır.
2. Uygulama cüzdandan Robinhood Chain'e geçmesini ister (zincir kimliği 4663; testnet 46630). Cüzdan ağı tanımıyorsa uygulama, herkese açık RPC ile (`https://rpc.mainnet.chain.robinhood.com`, testnet `https://rpc.testnet.chain.robinhood.com`) ağı eklemesini ister.
3. Gas için Robinhood Chain üzerinde biraz ETH'ye ihtiyacınız var. Testnet'te ücretsiz test ETH'sini bir faucet'ten alın (bkz. [Testnet](#6-testnet)).

### PQ hesabı oluşturun

**Vault**'u açın ve üç adımı izleyin.

1. **Bir şifre belirleyin** (10 karakter veya daha uzun). Anahtarınızı bu tarayıcıda AES-256-GCM ile şifreler; şifreleme anahtarı şifrenizden PBKDF2-SHA256 ile (600.000 tekrar) türetilir. Şifre tarayıcınızdan hiç çıkmaz ve sıfırlanamaz.
2. **Kurtarma kodunu kaydedin.** Dörderli gruplar halinde 64 onaltılık karakterdir, **bir kez** gösterilir ve hiçbir yerde saklanmaz. Kağıda yazın ve çevrimdışı saklayın.
3. **Hesabı açın.** Tarayıcı LMS anahtarınızı oluşturur (birkaç saniye), iki anahtar da onlara sahip olduğunuzu kanıtlayan bir imza atar ve cüzdanınız tek bir işlem gönderir. Ardından şifreli anahtar dosyanız otomatik olarak iner. Bu dosyayı yedek olarak saklayın.

PQ anahtarınız tarayıcıda üretilir ve hiçbir sunucuya gönderilmez.

### Kilidi açma ve kilitleme

- **Kilidi açma:** **Vault**'u açın ve şifrenizi girin. Açılmış anahtar yalnızca bu sekmenin belleğinde yaşar.
- **Kilitleme:** **Lock vault**'a tıklayın, cüzdanın bağlantısını kesin veya sayfayı yenileyin. Cüzdanınızda hesap değiştirmek de sayfayı yeniler.

### İkinci bir cihaz kullanın

Diğer cihazda aynı cüzdanı bağlayın, **Vault**'u açın, **Import key file**'ı seçin, anahtar dosyanızı seçin ve şifresini girin. Anahtar dosyası hangi tek kullanımlık yaprakların kullanıldığının kaydını taşır. Başka bir cihaz henüz zincire ulaşmamış bir şey imzalamış olabileceği için, içe aktarılan kayda 16 yapraklık bir pay eklenir; bir anahtarın kaydı olmayan (ya da başka bir cihazın kendisini geçtiğini gören) cihaz ise zincirdeki sayacın 32 üstünden başlayan 128 yapraklık bir pencereden rastgele bir yaprak seçer.

### Neleri güvende tutmalı

| Saklayın | Neden |
|---|---|
| Cüzdan kurtarma ifadesi (seed phrase) | Cüzdan her kasa işlemini göndermek zorundadır ve mint ile satın almaları öder. |
| Anahtar dosyası ve şifre | Birlikte PQ anahtarınızı açarlar. Hiçbiri tek başına işe yaramaz. |
| Kurtarma kodu (kağıtta, çevrimdışı) | Anahtar dosyasını, şifreyi veya cüzdanı kaybederseniz tek geri dönüş yoludur. |

Kurtarma kodunu veya şifreyi asla paylaşmayın ve başka hiçbir siteye yazmayın.

## 4. Genesis

Genesis (Qwaddle Genesis, sembol QWG) ana (house) koleksiyondur: 32x32 ızgarada çizilmiş ve tamamen zincir üstünde saklanan piksel penguenler.

| Kural | Değer |
|---|---|
| Arz | Toplam 3.333: 333'lük rezerv (ekip + ücretsiz mint) ve halka açık mint için 3.000; ücretsiz mint bittiğinde basılmamış her ücretsiz mint yeri de halka açık mint'e eklenir |
| Rezerv | 333 ürün, ücretsiz: 111'i ekip için, 111'i testnet kazananlarının ücretsiz mint'i için ve 111'i etkinlik bütçesi (Genesis WL sahipleri ücretsiz mint'te bundan basar; kalanı sonraki topluluk etkinlikleri için ekipte kalır). Bkz. [Rezerv ve ücretsiz mint](#rezerv-ve-ücretsiz-mint). |
| Fiyat | Ürün başına 0,0014 ETH; koleksiyon oluşturulurken ETH cinsinden sabitlenir. USD değeri ETH fiyatıyla değişir. Uygulamadaki Docs sayfası gerçek fiyatı zincirden okur. |
| Limit | Halka açık mint'te cüzdan başına 3 (gönderen cüzdan adresine göre sayılır). Ücretsiz mint bu limite sayılmaz. Tek bir mint işlemi en fazla 20 ürün taşıyabilir. |
| Telif (royalty) | Qwaddle pazar yerindeki her yeniden satışın %5'i |
| Mint aşamaları | Ekip, ardından Ücretsiz mint · Testnet kazananları ve WL (zincire yazılı sabit bir pencere), ardından koleksiyonun başlangıç zamanından itibaren Halka açık; bitiş zamanı yoktur. Bkz. [Mainnet lansman takvimi](#mainnet-lansman-takvimi). |
| Resmi rozet | Genesis, fabrika yöneticisi (admin) tarafından ana hesap (PQ #1) için oluşturulur; bu onu resmi yapar. |

Basılan ürünler doğrudan kasa hesabınıza gider; bu yüzden mint için bir PQ hesabına (ve kilidi açık bir kasaya) ihtiyacınız var.

### Mainnet lansman takvimi

Genesis, **18 Aralık Cuma** günü OpenSea'deki mint sayfaları gibi üç aşamada basılır. Tüm saatler UTC'dir. Ücretsiz mint penceresi (13:30–14:30) ve halka açık başlangıç (14:30) kontrata yazılıdır ve ücretsiz mint başladıktan sonra değiştirilemez; 13:00'teki ekip mint'i ekibin planıdır (kontrat, ana hesabın eş imzacısının rezervi mühürden sonra, ücretsiz mint bitene kadar herhangi bir zamanda basmasına izin verir).

| Aşama | Ne zaman (UTC) | Arz | Fiyat ve limit |
|---|---|---|---|
| Ekip | Cuma 18 Aralık, 13:00 | rezervin kalanı (333 eksi ücretsiz mint listesi): 111 ekip + WL'nin kullanmadığı etkinlik bütçesi, ana hesap PQ #1'e basılır | ücretsiz, ekip basar |
| Ücretsiz mint · Testnet kazananları ve WL | Cuma 18 Aralık, 13:30–14:30 | testnet Pebbles 1. sezonunun ilk 111 cüzdanı ve onaylanan Genesis WL cüzdanları | ücretsiz, cüzdan başına 1 |
| Halka açık | Cuma 18 Aralık, 14:30'dan itibaren | 3.000 + 14:30'a kadar basılmamış her ücretsiz mint yeri | 0,0014 ETH, cüzdan başına en fazla 3 |

Öncesinde: testnet Pebbles 1. sezonu Perşembe 17 Aralık 20:00 UTC'de biter (bkz. [Pebbles](#5-pebbles)); o andaki ilk 111 cüzdan, onaylanan [Genesis WL](#/wl) cüzdanlarıyla birlikte ücretsiz mint listesini oluşturur.

**Basılmamış ücretsiz mint yerlerine ne olur.** Ücretsiz mint 14:30 UTC'de bittiğinde kontrat, o ana kadar basılmamış her rezerv ürününü ek bir işlem gerekmeden kendiliğinden halka açık mint'e bırakır: bunlar diğer halka açık ürünler gibi, aynı fiyatla ve aynı cüzdan başına 3 limitiyle satılır. Örneğin yalnızca 50 kazanan basarsa halka açık mint 3.061 ürün satabilir. Toplam hiçbir zaman 3.333'ü geçmez. Ekibin payından 14:30'a kadar basılmamış kısım için de aynısı geçerlidir. Ücretsiz mint bittikten sonra mint sayfası kesin halka açık sayıyı gösterir.

### Rezerv ve ücretsiz mint

Rezerv, 3.333 ürünün 333'üdür ve toplam arzın içindendir. Ücretsiz mint bitene kadar halka açık mint, rezervin henüz basılmamış kısmına her zaman yer bırakır; ücretsiz mint bittiği andan itibaren o kısım halka açık mint'e aittir (yukarıya bakın). Yalnızca ana hesabın koleksiyonlarında rezerv olabilir; miktarı koleksiyon mühürlenmeden önce sabitlenir ve sonra asla değiştirilemez.

- **Ekip:** ana hesabın eş imzacı (cosigner) cüzdanı tarafından `reserveMint` ile ücretsiz basılır, her zaman ana hesap PQ #1'e: 111'i ekip için, artı 111'lik etkinlik bütçesinden Genesis WL'nin kullanmadığı kısım. Bu etkinlik ürünleri daha sonra topluluk etkinliklerinde dağıtılır; her dağıtım PQ #1'den sıradan bir kasa transferidir ve eş imzacı cüzdanının yanında PQ #1'in LMS imzasını da gerektirir.
- **Ücretsiz mint · Testnet kazananları ve WL:** 1. sezon sonunda testnet Pebbles'ı en yüksek 111 cüzdan ile Genesis WL kampanyasında onaylanan cüzdanlar (etkinlik bütçesinden). Listedeki her cüzdan, iki yoldan da hak kazansa **bir** ürünü ücretsiz ve bir kez basabilir.
- **Ücretsiz mint nasıl çalışır:** liste, cüzdan adreslerinden oluşan bir Merkle ağacıdır. Ana hesabın eş imzacısı bunun kökünü (root) pencereyle birlikte `setClaims(root, start, end)` ile yayımlar (başlangıç 13:30 UTC, bitiş 14:30 UTC). Bu pencerede listedeki bir cüzdan kendi Merkle kanıtıyla (proof) `claimReserve(proof, accountId)` çağırır; bağlı cüzdanınız listedeyse qwaddle.app'teki Genesis mint kutusu kanıtınızı bulur ve "Mint 1 free Genesis" butonunu gösterir; Qwaddle sunucusu da her kanıtı yayımlar (`https://rpc.qwaddle.app/pebbles/claim/<snapshot>/<wallet>`). Kontrat, gönderen cüzdanın listede olduğunu ve ücretsiz ürününü daha önce basmadığını kontrol eder, ardından seçtiğiniz PQ hesabına bir ürün basar. Ürünü almak için mainnet'te bir PQ hesabınız olmalı ve listedeki cüzdan adresini kullanmalısınız (testnet Pebbles listesi için: testnet hesabınızın işlemlerini gönderen cüzdan). Ücretsiz mint ETH gerektirmez (ETH gönderilirse reddeder, yalnızca gas ödersiniz) ve cüzdan başına 3 limitine sayılmaz; yani bir kazanan halka açık mint'te yine 3 basabilir. 14:30 UTC'den sonra ücretsiz mint kalıcı olarak kapanır; kaçıran bir kazanan halka açık aşamada yine basabilir.
- **Aynı özellik çekilişi:** ekip ve ücretsiz mint ürünleri özelliklerini diğer her mint'le aynı açığa çıkarma adımından (mint'ten sonraki blok) alır; kimse bunları seçemez veya önceden göremez.

**Güven ödünleşimi, açıkça.** PQ #1'e basılmış ürünlerin taşınması LMS imzalı bir transfer gerektirir. Rezervin **basılmamış** kısmı farklıdır: ana hesabın eş imzacı cüzdanı sıradan bir ECDSA anahtarıdır ve ücretsiz mint 13:30 UTC'de başlayana kadar ücretsiz mint listesini ve penceresini `setClaims` ile tek başına ayarlayabilir, değiştirebilir veya iptal edebilir. O zamana kadar bu anahtarı kontrol eden kişi listeye istediği cüzdanları koyabilir ve bunların her biri pencere içinde basılmamış rezervden bir ürün basabilir. Pencereyi 13:30 UTC'den önce iptal de edebilir; pencere yoksa halka açık mint'e hiçbir şey bırakılmaz ve basılmamış rezerv bunun yerine eş imzacının `reserveMint`'ine açık kalır. 13:30 UTC'den itibaren liste ve pencere kesinleşir: kimse değiştiremez ve 14:30 UTC'de basılmamış rezerv kendiliğinden halka açık mint'e geçer. Kontrat ekip mint'leri ile ücretsiz mint listesi arasındaki bölüşümü de zorunlu kılmaz: yalnızca ekip mint'leri ile ücretsiz mint'lerin toplamını 333 ile sınırlar ve ekip ücretsiz mint bitene kadar basabilir; yani aynı anahtar PQ #1'e kendi payından fazla basıp kazananlara daha az yer bırakabilir. Bu riski küçük tutmak için ekip tam payını (333 eksi yayımlanan ücretsiz mint listesi) ücretsiz mint açılmadan önce, 13:00 UTC'de basar ve eş imzacı anahtarını soğuk (çevrimdışı) tutar. Her liste değişikliği `ClaimsSet` olayı, her ekip mint'i `ReserveMinted` olayı, her ücretsiz mint de `ReserveClaimed` olayı olarak herkese açıktır.

### Zincir üstü piksel özellikleri

Her Genesis ürününün 10 kategorinin her birinde bir özelliği vardır: Background, Body, Belly, Feet, Neck, Charm, Eyes, Beak, Headwear ve Held Item. Görsel ve metadata kontratların kendisi tarafından üretilir. Yaratıcı koleksiyonu mühürledikten sonra hiç kimse sanatı, özellikleri veya ağırlıklarını değiştiremez.

### Açığa çıkarma (reveal) adımı

Özellikler, mint'inizden **sonraki** zincir bloğunun hash'inden çekilir. Bu, sizin dahil hiç kimsenin sonucu mint işleminin içinde seçmesini engeller.

- **Neden biraz sürer:** o sonraki blok oluşana kadar sonucu kimse bilmez. Sonuç kaydedilene kadar ürün "Revealing" gösterir.
- **Nasıl kaydedilir:** mint'ten hemen sonra uygulama sonucu kaydeden ikinci bir işlemi, `reveal`'i onaylamanızı ister. Koleksiyondaki sonraki herhangi bir mint, transfer, listeleme veya satış da sonucu kaydeder ve `reveal`'i herkes çağırabilir.
- **Ne kadar sürede:** sonuç mint'ten sonraki 256 zincir bloğu içinde kaydedilmelidir (zincir yoğunken yaklaşık bir dakika). Uygulamayı kapattıysanız ürünü açın ve **Reveal now**'a tıklayın.
- **Yedek (fallback):** 256 blok içinde hiçbir şey kaydetmezse ürün yedek özellikleri alır: her kategorinin en yaygın özelliği (eşitlikte önce gelen). İkinci bir çekiliş yoktur; bu yüzden beklemek asla daha nadir bir ürün kazandırmaz.
- Bir ürün açığa çıkarken listelenemez ve kasadan çekilemez. Bu, özellikleri bilinmeden önce kimsenin onu sabit fiyattan almasını engeller.

### Nadirlik

Her özelliğin bir ağırlığı vardır; bir özelliğin şansı, ağırlığının kategorisinin toplam ağırlığına bölümüdür. Uygulama ürünleri, özelliklerinin her birinin ne kadar olasılık dışı olduğunu toplayarak sıralar (−log(şans) toplamı); 1. sıra en nadir olandır. Sıralar en az 100 ürün ve arzın %10'u basılana kadar (veya arzın tamamı çıkana kadar) gizlidir.

Her kategorideki en nadir özellik (`brand/genesis/traits.json`, dağıtımın yüklediği dosya):

| Kategori | Özellik sayısı | En nadir özellik | Şans |
|---|---|---|---|
| Background | 11 | Absolute Zero | %1,5 |
| Body | 10 | Aurora, Starlit | her biri %2,5 |
| Belly | 10 | Glow Core | %1,5 |
| Feet | 10 | Golden | %1 |
| Neck | 9 | Hash Chain | %3 |
| Charm | 9 | Medal of Waddle | %3 |
| Eyes | 11 | Qubit Glow | %1 |
| Beak | 9 | Golden | %1,5 |
| Headwear | 13 | Frost Crown | %0,3 |
| Held Item | 12 | Merkle Kite | yaklaşık %1 (10.150'de 100) |

Yedek özellikler: Aurora Night, Emperor, Plain, Orange, None, None, Bright, Classic, None, None (yukarıdaki sırayla).

## 5. Pebbles

Pebbles 🪨 Qwaddle'ın puanlarıdır (penguenler birbirine çakıl taşı hediye eder). Bir token değildir: yalnızca Qwaddle sunucusunun veritabanında tutulur, gönderilemez veya satılamaz ve kendi başına bir değeri yoktur.

### Pebbles nasıl hesaplanır

Qwaddle sunucusu zincirdeki kasa ve fabrika olaylarını okur ve Pebbles'ı yalnızca bu olaylardan verir. Yalnızca web sitesinde yaptığınız hiçbir şey (tıklama, ziyaret, oturum açma) Pebbles kazandırmaz. Pebbles bir cüzdana aittir: olay anında PQ hesabının eş imzacı cüzdanına. Günler, blok zamanının UTC günleridir.

| İşlem | Pebbles | Sınırlar |
|---|---|---|
| PQ hesabı açma | +50 | cüzdan başına bir kez |
| Mint | ürün başına +10 | cüzdan başına günde 30 ürün; ücretsiz rezerv mint'leri ve ücretsiz mint'ler asla sayılmaz |
| Ürün listeleme | +2 | cüzdan başına günde 10 listeleme |
| Alım veya satım | alıcıya +15, satıcıya +15 | aşağıdaki wash trading karşıtı kurallara bakın |
| Koleksiyon başlatma | +200 | ilk 3 launch'ınız |
| Koleksiyonunuzun başka bir cüzdan tarafından mint edilmesi | ürün başına +2 | koleksiyon başına 500 Pebbles |
| Launch kredisi için Genesis ürünü yakma | +20 | |
| Davet (referral) | davet edene +100, davet edilen cüzdana +25 | aşağıya bakın |

**Wash trading karşıtı kurallar.** Alıcı ile satıcı aynı hesap veya aynı cüzdan olduğunda (kendi kendine işlem), fiyat 0,0001 ETH'nin altında olduğunda veya alımı satıcının cüzdanı ödediğinde satış hiçbir şey kazandırmaz. Bir cüzdan çifti arasında (her iki yönde) günde en fazla 3 satış Pebbles kazandırır ve bir cüzdan günde en fazla 300 işlem Pebbles'ı kazanır.

**Davetler.** Her cüzdanın bir davet kodu vardır. Yeni bir cüzdan, PQ hesabını açmadan önce veya açtıktan sonraki 24 saat içinde, cüzdanıyla bir mesaj imzalayarak (işlem yok, gas yok) bir kez ve bir davet edene bağlanır. Davet edilen cüzdan bir PQ hesabı açıp **ve** bir mint (ücretsiz rezerv mint'leri ve ücretsiz mint'ler sayılmaz) ya da yıkama karşıtı kurallardan geçen bir alım satım yaptığında davet eden +100, davet edilen +25 alır. Bir davet edene en fazla 25 davet edilen cüzdan için ödeme yapılır; sonrakiler yine kendi +25'lerini alır. Kendi kendini davet ve döngüler reddedilir.

**Hariç tutma.** Ekip, wash trading yaptığını veya sybil çiftliği (tek kişinin birçok cüzdanı) işlettiğini tespit ettiği cüzdanları sıralamadan ve ücretsiz mint listesinden çıkarabilir.

### Testnet 1. sezon ve ücretsiz Genesis mint'i

1. sezon, testnet'te **Perşembe 17 Aralık, 20:00 UTC**'ye kadar kazanılan Pebbles'ı sayar. O anda 1. sezon Pebbles'ı en yüksek 111 cüzdanın her biri, Cuma 18 Aralık 13:30–14:30 UTC'deki mainnet ücretsiz mint'inde bir ücretsiz Genesis basabilir (bkz. [Rezerv ve ücretsiz mint](#rezerv-ve-ücretsiz-mint)). O bir saatte basmayan kazanan, 14:30 UTC'den itibaren halka açık aşamada yine basabilir; basılmayan yer halka açık mint'e geçer. Eşitlikte o toplama önce ulaşan öne geçer. Bitişten sonraki testnet etkinliği tüm zamanların toplamlarında görünür ama 1. sezonu değiştirmez.

### Mainnet'te Pebbles

Mainnet işlemleri de aynı kurallarla Pebbles kazandırır. Mainnet Pebbles'ı için duyurulmuş bir kullanım yoktur.

Pebbles sıralaması ve her cüzdanın toplamı Qwaddle sunucusu tarafından `https://rpc.qwaddle.app/pebbles/` adresinde sunulur.

## 6. Testnet

Robinhood Chain testnet'i (zincir kimliği 46630) kontratların önceki sürümünü (ücretsiz mint penceresi olmadan, tek halka açık aşama) çalıştırır ve kendi uygulaması [qwaddle-testnet.onrender.com](https://qwaddle-testnet.onrender.com) adresindedir. Qwaddle'ı denemek için kullanın; 1. sezon bitişine kadar 1. sezon Pebbles'ı da kazandırır.

- **Genesis test mint'i:** şu anda açık, mainnet ile aynı kurallar (3.333 arz, 0,0014 test ETH, cüzdan başına en fazla 3). 333'lük testnet rezervi zaten basıldı.
- **Launch'lar:** herkese açık. Bir launch 10 Genesis ürünü yakmaya mal olur (bkz. [Yakarak launch](#yakarak-launch-burn-to-launch)).
- **Partner koleksiyonlar:** Qwaddle ekibi tarafından değil, bağımsız yaratıcılar tarafından yapılmış koleksiyonlar.

**Mainnet açılışından sonra.** 1. sezon kesim anında (17 Aralık Perşembe, 20:00 UTC) sona erdi. 18 Aralık Cuma'daki mainnet açılışından sonra (ücretsiz mint 13:30 UTC, halka açık mint 14:30 UTC) testnet pratik için çalışmaya devam eder: mint, launch'lar ve pazar yeri eskisi gibi çalışır, testnet Pebbles'ı tüm zamanlar toplamına sayılmaya devam eder. Yeni bir sezon duyurulmadı.

**Test ETH'si almak.** Testnet ETH'si bir faucet'ten ücretsiz alınır:

- [Resmi Robinhood Chain faucet'i](https://faucet.testnet.chain.robinhood.com/)
- [Alchemy](https://www.alchemy.com/faucets/robinhood-testnet) (24 saatte 0,1 ETH; cüzdanda en az 0,001 mainnet ETH bakiyesi gerekir)
- [QuickNode](https://faucet.quicknode.com/robinhood/testnet)
- [Chainstack](https://faucet.chainstack.com/robinhood-chain-testnet-faucet)

**Testnet ETH'sinin değeri yoktur** ve testnet'teki hiçbir şey (ürünler, bakiyeler, testnet Genesis) mainnet'e taşınmaz. İkisi arasındaki tek bağlantı yukarıda anlatılan 1. sezon ücretsiz mint listesidir. Bir testnet adresine asla gerçek fon göndermeyin ve asla testnet ETH'si satın almayın.

## 7. Pazar yeri

Tüm alım satımlar kasanın içinde, PQ hesapları arasında olur. Aşağıdaki her işlem kaç tek kullanımlık imza kullandığını gösterir.

| İşlem | Kim onaylar | Tek kullanımlık imza |
|---|---|---|
| Mint | Cüzdan (fiyatı öder) | 0 |
| Satın alma | Cüzdan (listelenen fiyatın tam tutarını öder) | 0 |
| Hesabınıza ETH yatırma | Cüzdan | 0 |
| Cüzdanınızdan NFT yatırma | Cüzdan (onay, sonra yatırma) | 0 |
| Ürün listeleme | PQ anahtarı + cüzdan | 1 |
| Listelemeyi iptal etme | PQ anahtarı + cüzdan | 1 |
| Başka bir PQ hesabına ürün gönderme | PQ anahtarı + cüzdan | 1 |
| ETH çekme | PQ anahtarı + cüzdan | 1 |
| NFT'yi bir cüzdana çekme | PQ anahtarı + cüzdan | 1 |
| Bir Genesis ürününü launch kredisi için yakma | PQ anahtarı + cüzdan | 1 |
| Launch kredilerini kurma (launch'tan önce) | PQ anahtarı + cüzdan | 1 |

### Listeleme ve iptal

ETH cinsinden bir fiyat belirleyin (0'dan büyük). Her ürünün tek bir aktif listelemesi olabilir. Ürün açığa çıkmış olmalıdır. Listeleme, ürün satıldığında, iptal ettiğinizde veya ürün hesabınızdan çıktığında biter. Anahtarınızı döndürdüğünüzde, eş imzacı cüzdanınızı değiştirdiğinizde veya bir kurtarmayı tamamladığınızda listelemeler de geçersiz olur; sonrasında yeniden listeleyin.

### Satın alma

Alıcı listelenen fiyatın tam tutarını cüzdandan öder. Ürün alıcının PQ hesabına geçer. Ücretler ve telif fiyatın içinden çıkar; alıcı gas dışında ek bir şey ödemez.

### PQ hesapları arasında gönderme

Alıcı PQ hesap numarasını girin. Ürün kasanın içinde hareket eder ve post-kuantum imzalar altında kalır. Transferler geri alınamaz; numarayı kontrol edin.

### Kasa hesabınızdaki ETH

Hesap bakiyeniz yatırdığınız ETH'yi ve satış gelirlerinizi tutar. **Withdraw** onu bağlı cüzdana (varsayılan) ya da başka bir normal cüzdan adresine gönderir. Bir kontrat adresi, bağlı cüzdanın kendisi değilse, hiçbir şey imzalanmadan reddedilir: kontrat alıcı, imza herkese açık hale geldikten sonra işlemi zincirde başarısız kılabilir. Bir kontrata ödeme yapmak için cüzdanınıza çekin ve oradan iletin. Aynı kural bir NFT'yi kasadan çıkarırken de geçerlidir.

### NFT'yi cüzdanınıza taşıma ve geri getirme

- **Cüzdana çekme:** NFT cüzdanınızda normal bir ERC-721 token'a dönüşür. Bundan sonra yalnızca cüzdanınızın ECDSA anahtarıyla korunur, PQ anahtarınızla değil. Kontrat ayrıca ürünün kasadan çıktığını kaydeder ve bu kayıt kalır.
- **Geri yatırma:** **Vault**'tan, **In your wallet** sekmesinden onu bir PQ hesabına yatırın (onay, sonra yatırma). Bir Qwaddle NFT'yi kasa adresine düz bir transferle göndermek reddedilir; yatırma düğmesini kullanın.

### Ücretler ve telifler

| Ne | Oran | Kim öder | Nereye gider |
|---|---|---|---|
| Pazar ücreti | Satış fiyatının %1'i | Satıcı (fiyatın içinden) | Protokol ödeme cüzdanı |
| Yaratıcı telifi | Koleksiyon başına belirlenir, %0 ile %10 arası. Genesis: %5 | Satıcı (fiyatın içinden) | Koleksiyonun ödeme cüzdanı |
| Satıcının payı | Fiyat eksi ücret eksi telif | | Satıcının PQ hesap bakiyesi |
| Mint'lerde birincil ücret | Mint ödemesinin %2,5'i | Mint ödemesinin içinden | Protokol ödeme cüzdanı |
| Mint geliri | Mint ödemesi eksi birincil ücret | | Koleksiyonun ödeme cüzdanı |

- Ücretler ve telifler wei'ye aşağı yuvarlanır. Kalan satıcıya (satışlar) veya koleksiyona (mint'ler) gider.
- Oranlar kasa dağıtılırken sabitlenir ve o dağıtım için asla değiştirilemez. Kontrat her ücret için en fazla %10'a ve telifler için en fazla %10'a izin verir. Yukarıdaki %1 ve %2,5 dağıtım varsayılanlarıdır; uygulamadaki sayfa canlı değerleri gösterir.
- **Örnek:** bir Genesis ürünü 1 ETH'ye satılır. Pazar ücreti 0,01 ETH, telif 0,05 ETH'dir ve satıcının hesabına 0,94 ETH yazılır.
- **Kasa gelir tutmaz.** Ücretler, mint geliri ve telifler aynı mint veya satış işleminin içinde doğrudan normal cüzdanlara gönderilir. Yalnızca satıcının payı kasada, satıcının kendi hesabında kalır.
- Bir ödeme cüzdanı bir satış ödemesini reddederse o tutar satıcıya yazılır; böylece hiçbir ödeme adresi satışları engelleyemez. Protokol cüzdanı bir mint ücretini reddederse ücret koleksiyonun ödeme cüzdanına gider. Koleksiyonun ödeme cüzdanı reddederse o koleksiyonun mint'leri başarısız olur.

## 8. Fayda, hazine ve launchpad

### Launchpad durumu

Yukarıdaki kutu güncel durumu gösterir. Yeni bir dağıtımda başka yaratıcılara launch, yönetici açana kadar kapalıdır; kapalıyken yalnızca yönetici ve yaratıcı izin listesindeki cüzdanlar koleksiyon oluşturabilir. Launch'ları açmak tek yönlü bir anahtardır: bir kez açıldığında herkes launch yapabilir ve yeniden kapatılamaz.

### Yakarak launch (burn to launch)

Bir koleksiyon başlatmak için yaratıcı Genesis ürünleri yakar. Bir PQ hesabından yakılan her Genesis ürünü o hesaba **bir launch kredisi** verir ve bir launch varsayılan olarak **10 kredi** harcar (canlı değer uygulamadaki Docs sayfasında ve Create'te gösterilir). Yönetici cüzdanı kredisiz launch yapar.

Kontratların uyguladığı kurallar:

- **Ne yakılabilir:** yalnızca launch pass olarak ayarlanmış koleksiyonun (Genesis) ürünleri, yalnızca kendi kasa hesabınızdan ve yalnızca ürünün özellikleri açığa çıktıktan sonra. Cüzdanınızdaki bir Genesis ürünü önce kasaya yatırılmalıdır. Ürün listelenmişse listeleme kapatılır.
- **Nasıl:** ürünü açın ve **Burn for a launch credit**'i kullanın. Diğer kasa işlemleri gibidir: PQ imzanızı ve eş imzacı cüzdanınızı gerektirir. Pencere bir kutuyu işaretlemenizi ve BURN yazmanızı ister.
- **Geri alınamaz:** ürün yok edilir, kimliği bir daha asla basılmaz (basılan sayısı azalmaz) ve karşılığında ETH almazsınız. Ürün sayfası ardından "This item was burned" der.
- **Krediler:** PQ hesabına aittir, satılamaz veya taşınamaz ve Qwaddle'da launch yapmak dışında hiçbir değeri yoktur.
- **Kurma (arming):** bir launch yalnızca PQ anahtarınızın onun için **kurduğu** kredileri harcar (Create'in istediği bir ek kasa imzası). Eş imzacı cüzdanınız tek başına kredi harcayamaz. Launch, ihtiyaç duymadığı kurulmuş kredileri geri verir. Yeni bir eş imzacı önermek veya bir kurtarma başlatmak kurulmuş kredileri çözer.
- **Başarısız bir launch kredilerini korur.** Launch kapısının reddettiği bir launch kredileri kurulu bırakır.
- **Launch kapısı yine geçerlidir.** Launch size kapalıyken krediler kullanılamaz. Yakma yine çalışır; bu yüzden Create ve yakma penceresi önce sizi uyarır.
- **Yönetici maliyeti (0 ile 100 kredi arası) değiştirebilir, launch pass'i değiştirebilir veya yakmayı istediği an, gecikmesiz kapatabilir.** Elinizdeki krediler korunur, ama sonraki bir launch o an geçerli olan maliyeti öder; bu yüzden yetmeyebilir. Yalnızca launch'a hazır olduğunuzda yakın. Bu iki ayar, yöneticinin yakarak launch üzerindeki tek yetkisidir; yönetici kimsenin ürünlerini veya kredilerini hareket ettiremez.

### Hazine ve ana hesap

PQ #1 ana (house) kasa hesabıdır. Genesis koleksiyonunun yaratıcı hesabıdır (koleksiyon kontratının kendisinin sahibi yoktur) ve ürün tutabilir, ama hiçbir ücret, mint geliri veya telif almaz: bunlar [Ücretler ve telifler](#ücretler-ve-telifler) bölümünde anlatılan ödeme cüzdanlarına gider. Her hesap gibi ürün listeleyip satabilir; kendi satışlarının net gelirleri kasa bakiyesine yazılır.

**Treasury** sayfası (alt bilgi bağlantısı veya `#/treasury`) salt okunurdur ve cüzdan gerektirmez. Üzerindeki her rakam kontrat durumundan ve kontrat olaylarından (event) gelir:

- protokol ödeme cüzdanı, Genesis ödeme cüzdanı, bekleyen bir ödeme değişikliği ve değişiklik geçmişi;
- kasanın `Payout` olaylarından ödenen gelir (Genesis mint geliri, birincil ücret, pazar ücreti, Genesis telifleri) ve reddedilen ödemeler ile nereye gittikleri;
- PQ #1'in tuttukları, PQ #1'e yapılan satın almalar, PQ #1'in satışları ve net gelirleri, ve ondan yapılan çekimler.

Ana hesap, her hesap gibi pazarda ürün alıp satabilir. Ekibin planı, ücret gelirinin yaklaşık yarısını PQ #1'e Genesis ürünleri almak için kullanmaktır; PQ #1'e yapılan her satın alma ve onun her satışı Treasury sayfasında listelenir, böylece herkes kontrol edebilir. Kontratlar bu planı zorunlu kılmaz; ekibin mevcut politikasıdır ve değişebilir. Bir teklif, herhangi bir fiyat veya getiri için bir söz ya da bir yatırım değildir.

### Protokol ödeme cüzdanını değiştirme

Yalnızca fabrika yöneticisi değiştirebilir ve yalnızca iki adımda: bir öneri, ardından en az **48 saat** sonra uygulama. Bekleyen değişiklik herkese açıktır. Yönetici veya mevcut ödeme cüzdanı onu iptal edebilir ve yönetici değişikliği onu siler.

### Yaratıcılar için (launch yapabildiğinizde)

- **Create**'i kullanın. Bir PQ hesabına ihtiyacınız var; koleksiyonu oluşturan cüzdan o hesabın eş imzacısı olmalı ve hesabın yeterli launch kredisi olmalıdır (bkz. [Yakarak launch](#yakarak-launch-burn-to-launch)).
- **Sanat:** bir palet ve en fazla 16 kategoride, her birinde en fazla 64 özellik olan 32x32 piksel katmanlar yükleyin (ağırlıklar 1 ile 10.000 arası), sonra mühürleyin. Ya da bir base URI ile mevcut metadata'yı gösterin. Launch'tan sonra koleksiyonun sahibi yoktur ve değiştirilemez.
- **Ayarlar:** arz, fiyat, cüzdan başına limit, başlangıç ve bitiş zamanı, %0 ile %10 arası telif.
- **Ödemeler:** mint geliri (birincil ücret düşülerek) ve telifler doğrudan koleksiyonu oluşturan cüzdana gönderilir. Hesabın mevcut eş imzacısı onları başka bir cüzdana yönlendirebilir. Ödeme adresi olarak normal bir cüzdan kullanın.
- **İsim kuralları:** isim en fazla 64 karakter, sembol en fazla 16, açıklama en fazla 1.000; `"` ve `\` içermeyen yazdırılabilir ASCII.

## 9. Güvenlik modeli

### Post-kuantum imzanın korudukları

Kasanın içindeki her şey: NFT'leriniz, ETH bakiyeniz ve listelemeleriniz. Beta süresince dışarı bir şey çıkaran her işlem hem geçerli bir LMS imzası hem de eş imzacı cüzdanınızdan bir işlem gerektirir. Hiçbiri tek başına varlıklarınızı hareket ettiremez.

### Korumadıkları

- **Cüzdanınız.** ECDSA anahtarı işlemleri gönderir, gas öder, mint ve satın almaları öder. Cüzdanın kendisinde tutulan ETH ve NFT'ler yalnızca o anahtarla korunur.
- **Bir cüzdana çekilmiş NFT'ler** ve başka bir pazar yerindeki her satış.
- **Zincirin kendisi.** Robinhood Chain bir Arbitrum Orbit zinciridir (kontratlar ArbSys precompile'ını okur). Zincir, köprüsü ve altyapısı klasik kriptografiye dayanır.
- **Sıralayıcı (sequencer).** İşlemleri sıralar ve blokları üretir. Özelliklerin çekildiği blok hash'lerini etkileyebilir; etkilemeyeceğine güvenilir.
- **Web sitesi.** Uygulama işlemlerinizi tarayıcınızda oluşturur ve imzalar. Şifrenize sahip, kurcalanmış bir ön yüz sizden başka bir şeyi onaylamanızı isteyebilir ve cüzdanınız PQ anahtarının ne imzaladığını çözümleyemez. Resmi siteyi kullanın.
- **Yönetici ve ödeme anahtarları.** Fabrika yöneticisi anahtarı, ödeme cüzdanları ve dağıtıcı ECDSA anahtarlarıdır. Yönetici kullanıcı fonlarına, NFT'lere, listelemelere veya mevcut koleksiyonlara dokunamaz; launch kapısını, yaratıcı izin listesini, yakarak launch ayarlarını (launch pass ve launch başına yakma, 0 ile 100 arası) ve (48 saatlik gecikmeyle) protokol ödeme cüzdanını kontrol eder.
- **Ana hesabın eş imzacı cüzdanı** (bir ECDSA anahtarı) ücretsiz mint başlayana kadar Genesis ücretsiz mint listesini ayarlayabilir, değiştirebilir veya iptal edebilir; bu yüzden o zamana kadar rezervin basılmamış kısmını kimin basabileceğini tek başına o belirler (bkz. [Rezerv ve ücretsiz mint](#rezerv-ve-ücretsiz-mint)). Ücretsiz mint başladıktan sonra liste kesinleşir. PQ #1'deki veya başka birinin hesabındaki ürünleri taşıyamaz.

### Tek kullanımlık yapraklar ve uygulamanın onları neden izlediği

Bir LMS anahtarının 1.024 yaprağı vardır ve her yaprak yalnızca bir mesaj imzalayabilir. Aynı yaprakla iki farklı mesaj imzalamak anahtarı zayıflatır. Bu yüzden:

- kasa, imza doğrulanır doğrulanmaz yaprağı harcar, işlem ardından başarısız olsa bile;
- uygulama bir yaprağı imzalamadan **önce** kullanılmış olarak kaydeder. Son imzalayan cihaz sıradaki yaprakla devam eder. Diğer her durumda (yeni cihaz, anahtarın kaydı olmayan cihaz veya başka bir cihaz onu geçmişse) zincirdeki sayaç ile kaydından büyük olanın 32 üstünden başlayan 128 yapraklık bir pencereden rastgele bir yaprak seçer; böylece iki cihaz aynı yaprağa denk gelmez;
- tarayıcı destekliyorsa sekmeler sırayla çalışır, böylece iki sekme aynı yaprağı seçemez;
- indirilen bir anahtar dosyası bu kayıtları diğer cihazlara taşır; içe aktarılan kayda 16 yapraklık bir pay eklenir;
- imza, işlemi cüzdanınızda onaylamadan önce hiçbir yere gönderilmez: her kontrol (simülasyon, gaz tahmini, alıcı kontrolü) önce imzasız çalışır ve işlem sabit bir gaz limitiyle gönderilir. Cüzdanda reddederseniz yaprak o cihazda kullanılmış sayılır, başka bir şey olmaz;
- imzalı bir işlem kasa yaprağı harcamadan önce geri alınarak madenlenirse (imza herkese açık olur), uygulama hemen o yaprağı etkisiz bir işlemle emekliye ayıran bir işlem daha ister.

Her anahtarın 0. yaprağı yalnızca sahiplik kanıtını imzalar. En üstteki 16 yaprak anahtar döndürme için ayrılır: sıradan işlemler onları asla kullanmaz, böylece anahtar her zaman döndürülebilir. Hesabınızdaki imza göstergesi 900 kullanılmış imzadan itibaren (yaklaşık %12 kaldığında) uyarır ve anahtarı döndürmeyi önerir.

### Anahtar döndürme

**Rotate key** (Vault, Security sekmesi) hesabı aynı sırdan üretilmiş 1.024 yapraklık yeni bir ağaca taşır. Bir imza kullanır. Ürünleriniz ve bakiyeniz kalır, ama açık listelemeler biter. Gösterge bitmeden döndürün.

### Gecikmeli kurtarma

Cüzdanı, anahtar dosyasını veya şifreyi kaybederseniz:

1. Hesabı kontrol etmesi gereken cüzdanı bağlayın, kurtarma kodunu girin ve yeni anahtar için bir şifre seçin.
2. Kurtarma gecikmesini bekleyin (dağıtım varsayılanlarında 3 gün; Security sekmesi canlı değeri gösterir; kontrat 1 saat ile 90 gün arasına izin verir).
3. O cüzdandan tamamlayın. Hesap artık yeni cüzdana ve anahtara sahiptir; açık listelemeler biter.

Gecikme süresince mevcut anahtar ve cüzdan kurtarmayı iptal edebilir. Bekleyen bir kurtarma Security sekmesinin üstünde görünür. Kurtarma başlatmak yalnızca kurtarma kodunu gerektirir; bu yüzden bekler ve iptal edilebilir.

### Eş imzacı cüzdanı değiştirme

Değişikliği mevcut cüzdandan PQ anahtarınızla imzalayın; ardından yeni cüzdan kabul etmelidir. Açık listelemeler biter.

### Beta sınırları

- ETH yatırmaları hesap başına ve tüm kasa için sınırlıdır (dağıtım varsayılanları: hesap başına 5 ETH, toplam 100 ETH; uygulamadaki sayfa canlı değerleri gösterir). Satış gelirleri sınırlı değildir; böylece kimse kasayı doldurarak satın almaları engelleyemez.
- Kasanın sahibi, yükseltme yolu, duraklatma ve kurtarma (rescue) fonksiyonu yoktur.
- Denetlenmemiş beta: kontratlar harici bir güvenlik incelemesinden geçmedi.

### Kontratları kendiniz doğrulayın

[Bölüm 10](#dağıtımlar)'deki adresleri explorer'da açın (mainnet: `https://robinhoodchain.blockscout.com`, testnet: `https://explorer.testnet.chain.robinhood.com`). Kaynak kod orada doğrulanmışsa depodaki `contracts/src` ile karşılaştırın. Kontratlar Solidity 0.8.28 ile, optimizer açık ve 200 run, EVM sürümü cancun ile derlenir.

## 10. Teknik başvuru

### Kontratlar

| Kontrat | Rol |
|---|---|
| `QwaddleVault` | PQ hesapları, NFT saklama, ETH bakiyeleri, listelemeler ve satışlar, ödemeler, kurtarma, launch kredileri (yakarak launch). Sahibi yoktur; fabrika yöneticisi yalnızca launch pass'i ve launch başına yakma sayısını ayarlayabilir. |
| `QwaddleFactory` | Launchpad: koleksiyon oluşturur, launch kapısı ve yaratıcı izin listesi, 48 saatlik zaman kilidiyle protokol ödeme cüzdanı. Yalnızca onun koleksiyonları kasaya girebilir. |
| `QwaddleCollectionDeployer` | Koleksiyonun oluşturma kodunu tutar (fabrikayı kontrat boyut sınırının altında tutmak için). Fabrikanın kendisi dağıtır; yalnızca fabrika kullanabilir. |
| `QwaddleCollection` | Launch başına sahipsiz bir ERC-721. Doğrudan kasaya basar; açığa çıkarma adımlı zincir üstü özellikler veya bir base URI. Yalnızca kasa `burn` çağırabilir. |
| `QwaddleRenderer` | SVG görseli ve JSON metadata'yı zincir üstünde oluşturur. |
| `LMSVerifier` | Kütüphane: SHA-256 precompile ile RFC 8554 doğrulaması; kasa yalnızca H10/W4 kabul eder. |
| `PixelLayers` | Kütüphane: 32x32 run-length kodlu piksel katmanlarını kontrol eder ve saklar. |

### İşlem türleri

| Kod | Ad | `opData` | Nasıl gönderilir |
|---|---|---|---|
| 1 | `OP_OPEN` | ana pub ‖ kurtarma pub ‖ eş imzacı (packed) | `openAccount` (0. yaprak kanıtları) |
| 2 | `OP_WITHDRAW_ETH` | `(address to, uint256 amount)` | `execute` |
| 3 | `OP_UNVAULT_NFT` | `(address collection, uint256 tokenId, address to)` | `execute` |
| 4 | `OP_TRANSFER_NFT` | `(address collection, uint256 tokenId, uint256 toAccount)` | `execute` |
| 5 | `OP_LIST` | `(address collection, uint256 tokenId, uint256 price)` | `execute` |
| 6 | `OP_CANCEL` | `(uint256 listingId)` | `execute` |
| 7 | `OP_ROTATE_KEY` | `(bytes newPub, bytes pop)` | `execute` |
| 8 | `OP_SET_COSIGNER` | `(address newCosigner)` | `execute`, sonra `acceptCosigner` |
| 9 | `OP_CANCEL_RECOVERY` | boş | `execute` |
| 10 | `OP_START_RECOVERY` | `(address newCosigner, bytes newMainPub)` | `startRecovery` (kurtarma anahtarı) |
| 11 | `OP_ROTATE_RECOVERY` | `(bytes newPub, bytes pop)` | `execute` |
| 12 | `OP_BURN_NFT` | `(address collection, uint256 tokenId)` | `execute` |
| 13 | `OP_ARM_LAUNCH` | `(uint256 n)`: kurulu krediler `n` olur (0 çözer) | `execute` |

`execute(accountId, opType, opData, deadline, sig)` hesabın eş imzacısı tarafından `deadline`'dan önce gönderilmelidir. Yaprak indeksi imzadan okunur. İmza doğrulandıktan sonra işlemin kendisi başarısız olursa yaprak harcanmış kalır ve kasa `OpFailed` yayar.

### İmza biçimi

- LMS parametre seti `LMS_SHA256_M32_H10` (tür 6) ve `LMOTS_SHA256_N32_W4` (tür 3): 2^10 = 1.024 yaprak.
- Açık anahtar: 56 bayt = LMS türü (4) ‖ LM-OTS türü (4) ‖ I (16) ‖ T[1] kök (32).
- İmza: 2.508 bayt = q (4) ‖ LM-OTS türü (4) ‖ C (32) ‖ 67 × 32 baytlık y ‖ LMS türü (4) ‖ 10 × 32 baytlık yol.
- Bir açık anahtar, hiçbir zaman birden fazla hesap rolünü destekleyemez.
- Anahtarlar 32 baytlık bir sırdan gelir: her (amaç, zincir kimliği, kasa adresi, anahtar dönemi) kendi ağacını alır; böylece bir anahtar zincirler, dağıtımlar, roller veya döndürmeler arasında asla paylaşılmaz.

### Özet (digest) ve alan ayrımı

İmzalanan her işlem şu 32 baytlık mesajı imzalar:

```text
keccak256(abi.encode(
  DOMAIN_TAG,        // keccak256("QWADDLE_V2")
  block.chainid,
  kasa adresi,
  accountId,
  keyEpoch,          // döndürme ve kurtarmada artar
  leaf,
  opType,
  deadline,          // uygulama varsayılanı: son blok + 60 dakika
  keccak256(opData)
))
```

Bu nedenle bir imza başka bir zincirde, başka bir kasa dağıtımında, başka bir hesapta, bir anahtar değişikliğinden sonra veya süresi geçtikten sonra tekrar oynatılamaz. Sahiplik kanıtları `openPopDigest` (iki anahtarı ve eş imzacıyı adlandırır) ve `keyPopDigest` (hesabı ve amacı adlandırır) kullanır.

### Olaylar (events)

| Kontrat | Olaylar |
|---|---|
| `QwaddleVault` | `AccountOpened`, `Deposited`, `Withdrawn`, `Credited`, `NftDeposited`, `NftMinted`, `NftMoved`, `NftUnvaulted`, `Listed`, `ListingClosed`, `Sold`, `Payout`, `PayoutFailed`, `CollectionPayoutChanged`, `LeafUsed`, `KeyRotated`, `CosignerProposed`, `CosignerChanged`, `RecoveryKeyRotated`, `OpFailed`, `RecoveryStarted`, `RecoveryCancelled`, `RecoveryFinalized`, `LaunchCreditEarned`, `LaunchArmed`, `LaunchCreditsUsed`, `LaunchPassSet`, `LaunchBurnCostChanged` |
| `QwaddleFactory` | `CollectionCreated`, `CreatorAllowed`, `LaunchesOpened`, `AdminTransferStarted`, `AdminTransferred`, `ProtocolPayoutProposed`, `ProtocolPayoutCancelled`, `ProtocolPayoutChanged` |
| `QwaddleCollection` | ERC-721 `Transfer` / `Approval` / `ApprovalForAll`, `TraitsSealed`, `Revealed`, `ReserveSet`, `ReserveMinted`, `ClaimsSet`, `ReserveClaimed` |

`Payout` türleri: 1 mint geliri, 2 birincil ücret, 3 pazar ücreti, 4 telif. `Credited` nedenleri: 1 satış geliri, 5 satıcıya yazılan reddedilmiş bir ücret veya telif.

### Dağıtımlar

| Ağ | Zincir kimliği | Vault | Factory | Dağıtım bloğu |
|---|---|---|---|---|
| Robinhood Chain | 4663 | `0xf663a71fc2a8d7a3a5dab78c982a96edcef4fb3f` | `0xc3e8bb6a3f6617750a483edc44faec8aa4c8874f` | 134849618 |
| Robinhood Chain testnet | 46630 | `0xe5b97f1965675396013f85b3981834671ea613e0` | `0xa8355ccd4bef22884b4dd6d81d09ac2a173fa612` | 162695430 |

Mainnet Genesis: `0x99FD6E50C10464Ea22D24977939eB9E0f79a669A`. Testnet Genesis: `0x2A72481Eb6ede67186C68eceeB96685352bF30AC`.

Uygulama bunları `app/public/deployments/<chainId>.json` dosyasından okur; uygulamadaki Docs sayfası kullandığı adresleri [Kontratları kendiniz doğrulayın](#kontratları-kendiniz-doğrulayın) bölümünde gösterir. Yukarıdaki testnet dağıtımı önceki kontrat sürümünü çalıştırır (tek halka açık aşamalı Genesis, 333'lük rezervi zaten basılmış). Mainnet dağıtımı, Cuma 18 Aralık'taki lansman için bu belgede anlatılan sürümü çalıştırır (333 rezerv, 13:30–14:30 UTC ücretsiz mint penceresi ve basılmamış yerlerin halka açık mint'e kendiliğinden bırakılması). Önceki mainnet deneme dağıtımları kapatıldı: onların Genesis mint'leri geri çevrilir.

### Bir imzayı kendiniz doğrulayın

`contracts/scripts/verify-user-tx.ts` gerçek işlemleri bağımsız olarak yeniden kontrol eder: calldata'yı çözer, imzalanan özeti zincir dışında yeniden oluşturur ve `@qwaddle/pq-signer`'daki LMS doğrulayıcısını üzerinde çalıştırır (ayrıca 1 bitlik bir değişikliğin imzayı geçersiz kıldığını kontrol eder).

```text
cd contracts
RPC_URL=<rpc url> npx tsx scripts/verify-user-tx.ts <txHash> [...]
```

`RPC_URL` olmadan herkese açık testnet RPC'sini kullanır.

## 11. SSS

**Şifremi kaybettim.**
Anahtar dosyası şifre olmadan çözülemez ve kimse şifreyi sıfırlayamaz. Hesabı yeni bir anahtara taşımak için kurtarma kodunu kullanın (Vault, Security sekmesi, Recover an account). Kurtarma gecikmesinden sonra tamamlanır.

**Anahtar dosyamı kaybettim.**
Bu tarayıcıda hâlâ varsa hiçbir şey kaybolmadı: her zamanki gibi kilidi açın ve yeni bir yedek indirin. Yoksa kurtarma kodunu kullanın.

**Kurtarma kodumu kaybettim.**
Hesabınız anahtar dosyası, şifre ve cüzdanla çalışmaya devam eder. Kontrat mevcut anahtarın kurtarma anahtarını değiştirmesine izin verir, ama uygulamada bunun için henüz bir ekran yok. O zamana kadar anahtar dosyası yedeğini ve şifreyi özellikle güvende tutun.

**Cüzdanım ele geçirildi.**
Bir cüzdan anahtarı tek başına kasanızdan hiçbir şey çıkaramaz: bunun için PQ anahtarınız da gerekir. Cüzdanı hâlâ kontrol ediyorsanız eş imzacıyı yeni bir cüzdana değiştirin (Security sekmesi). Erişimi kaybettiyseniz kurtarma kodunuzla yeni bir cüzdandan kurtarma başlatın. Cüzdanın kendisinde tutulan ETH ve NFT'ler kasa tarafından korunmaz. Hem cüzdan hem de anahtar dosyanız ve şifresi ele geçirildiyse saldırgan sizin gibi davranabilir; taşıyabildiğinizi taşıyın ve bir kurtarma başlatın.

**NFT'm "Revealing" gösteriyor.**
Özellikleri mint'ten sonraki bloktan çekilir ve henüz kaydedilmedi. Ürünü açıp **Reveal now**'a tıklayın veya koleksiyonda herhangi bir mint, transfer, listeleme ya da satışı bekleyin. 256 blok içinde hiçbir şey kaydetmezse yedek özellikleri alır.

**Mint yaparken neden iki onay var?**
İlk işlem mint'tir. İkincisi, sonraki bloktan çekilen özellikleri kaydeden reveal'dir. Atlayabilirsiniz; mint her durumda geçerlidir, ama o zaman ürünün yedek özelliklerden kaçınmak için 256 blok içinde açığa çıkarılması gerekir.

**OpenSea'de listeleyebilir miyim?**
Yalnızca kasanın dışında. NFT'yi cüzdanınıza çekin; o zaman Robinhood Chain'i destekleyen her pazar yerinin işlem yapabileceği normal bir ERC-721 token olur. Kasadan çıktığında post-kuantum koruma biter ve kontratlar diğer pazar yerleri için telif bilgisi yayımlamaz. İstediğiniz zaman geri yatırabilirsiniz.

**Bir launch kredisinin değeri var mı?**
Hayır. Krediler yalnızca bir PQ hesabının Qwaddle'da koleksiyon başlatmasını sağlar. Satılamaz, taşınamaz, ETH'ye veya ürüne geri çevrilemez ve yönetici bir launch'ın kaç kredi gerektirdiğini değiştirebilir.

**Ücretsiz mint listesinde miyim?**
Cüzdanınız Perşembe 17 Aralık 20:00 UTC'de testnet Pebbles'ı en yüksek 111 cüzdan arasındaysa, evet. Cuma 18 Aralık 13:30 ile 14:30 UTC arasında aynı cüzdanı mainnet'te bağlayın, yoksa bir PQ hesabı açın ve ücretsiz Genesis'inizi basın. Listedeki her cüzdan bir ürünü, bir kez, yalnızca gas ödeyerek basabilir. 14:30 UTC'den sonra ücretsiz mint biter ve basılmamış yerler halka açık mint'e geçer; halka açık aşamada yine basabilirsiniz.

**Genesis WL'ye nasıl girerim?**
Perşembe 17 Aralık 20:00 UTC'den önce qwaddle.app'te [Genesis WL](#/wl) sayfasını açın: X'te @QwaddlePad'i takip edin, Genesis WL gönderisini beğenip repostlayın ve yanıtlayın, WL kartınızı oluşturup paylaşın, ardından iki gönderi linkini gönderip cüzdanınızla tek bir mesaj imzalayın. Ekip her başvuruyu inceler. WL sahipleri Cuma 18 Aralık 13:30–14:30 UTC'deki ücretsiz mint'te aynı cüzdanla bir Genesis'i ücretsiz basar.

**Pebbles'ın bir değeri var mı?**
Hayır. Qwaddle sunucusunun tuttuğu puanlardır, token değildir; satılamaz ve gönderilemez. Testnet 1. sezon Pebbles'ı ilk 111 ücretsiz mint listesini belirler; mainnet Pebbles'ı için duyurulmuş bir kullanım yoktur.

**Qwaddle kuantuma karşı tam güvenli (quantum-proof) mi?**
Hiçbir sistem bunu vaat edemez. Qwaddle, kasanızdan bir şey çıkaran her işlem için hash tabanlı bir LMS imzası ister; bu yüzden cüzdanınızın ECDSA anahtarını tek başına kırmak (örneğin Shor algoritmasıyla) içeridekileri hareket ettirmeye yetmez. Cüzdanınız, zincir ve web sitesi hâlâ klasik kriptografiye dayanır (bkz. [Güvenlik modeli](#9-güvenlik-modeli)).

**Qwaddle'ı kullanmak güvenli mi?**
Denetlenmemiş bir betadır. Tasarım belirli riskleri azaltmayı amaçlar, tüm riskleri ortadan kaldırmayı değil. Yalnızca kaybetmeyi göze alabileceğiniz tutarlar kullanın.
