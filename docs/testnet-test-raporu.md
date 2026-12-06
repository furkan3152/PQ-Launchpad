# Qwaddle — Robinhood Chain Testnet Uçtan Uca Test Raporu (v3)

Tarih: 2026-12-06 · Ağ: Robinhood Chain testnet (chain id 46630) · Explorer: https://explorer.testnet.chain.robinhood.com

| Sözleşme | Adres |
|---|---|
| QwaddleVault (v3) | [0x07595a9d1144a1e40d52b54269e39559881de890](https://explorer.testnet.chain.robinhood.com/address/0x07595a9d1144a1e40d52b54269e39559881de890) |
| QwaddleFactory (v3) | [0x72ac99e38d0ca119920be7247a0517c1d497f74b](https://explorer.testnet.chain.robinhood.com/address/0x72ac99e38d0ca119920be7247a0517c1d497f74b) |
| Qwaddle Genesis (v3) | [0xd2cAA438B0891506ee5165925bD40b84Cb9d53C1](https://explorer.testnet.chain.robinhood.com/address/0xd2cAA438B0891506ee5165925bD40b84Cb9d53C1) |

Test hesapları (her biri ayrı EOA ve v3 için yeni üretilmiş rastgele LMS master'ları):

| Hesap | Vault hesap id | Cosigner cüzdanı (başlangıç) |
|---|---|---|
| A | 3 | [0xB21DF2A9B2A4a65f9Ade67eF33e610Ef37a80042](https://explorer.testnet.chain.robinhood.com/address/0xB21DF2A9B2A4a65f9Ade67eF33e610Ef37a80042) |
| B | 4 | [0x67A1e1eC430ce37242d49d06E268A0a7C91A8207](https://explorer.testnet.chain.robinhood.com/address/0x67A1e1eC430ce37242d49d06E268A0a7C91A8207) |
| C | 5 | [0x6dcDaC130ce2Ba994caF91C463Ed898d28420f2F](https://explorer.testnet.chain.robinhood.com/address/0x6dcDaC130ce2Ba994caF91C463Ed898d28420f2F) |
| D | 6 | [0x500b787e86cc6412cEBECd46462920FE15A83B5d](https://explorer.testnet.chain.robinhood.com/address/0x500b787e86cc6412cEBECd46462920FE15A83B5d) |
| E | 7 | [0x1DFb00cAA84a6E199d0125039fd40e1Cd98a9C2e](https://explorer.testnet.chain.robinhood.com/address/0x1DFb00cAA84a6E199d0125039fd40e1Cd98a9C2e) |
| F | 8 | [0x793C5E90FaaBC81F8b033FE1181eaf6ecFb7DfAe](https://explorer.testnet.chain.robinhood.com/address/0x793C5E90FaaBC81F8b033FE1181eaf6ecFb7DfAe) |
| G | 10 | [0x1E79B17935ea58f746f9f34B99ff566F3509FA79](https://explorer.testnet.chain.robinhood.com/address/0x1E79B17935ea58f746f9f34B99ff566F3509FA79) |
| H | 9 | [0x6D2bdF5338FB4d67a56496Ca4d1233c1d236896d](https://explorer.testnet.chain.robinhood.com/address/0x6D2bdF5338FB4d67a56496Ca4d1233c1d236896d) |
| Hazine | 1 | [0xaBb5585D7cF77feE095a57F55F899c537C929385](https://explorer.testnet.chain.robinhood.com/address/0xaBb5585D7cF77feE095a57F55F899c537C929385) |

**Özet:** 123/123 kontrol geçti. Zincire gönderilen işlem: 71 (beklenen revert: 17).

Bu rapor **v3 dağıtımını** (güvenlik incelemesi sonrası sertleştirilmiş kontratlar) kapsar. v1 ve v2 koşularının kısa özeti en alttaki "Geçmiş" bölümündedir.

## Yöntem

- Test `contracts/scripts/testnet-e2e.ts` ile (viem + `@qwaddle/pq-signer`) gerçek zincirde koşturuldu. Her imza gerçek bir LMS (RFC 8554, H10/W4) imzasıdır; digest'ler `QWADDLE_V2` etiketi, chain id 46630, canlı v3 vault adresi ve bir deadline ile üretildi.
- 8 ayrı EOA ve 8 ayrı PQ hesabı (A–H) kullanıldı. A–F, önceki koşuların EOA'larıdır; G ve H yeni üretildi. Her hesap için **yeni** rastgele 32 baytlık ana ve kurtarma master'ları üretildi (v2 master'ları kullanılmadı; ağaçlar zaten vault adresini de içeriyor). Anahtarlar yalnızca yerel, izinleri 600 olan bir dosyada tutuldu; repoya yazılmadı, ekrana basılmadı. Durum dosyası `e2e-state-v3.json`; v2 durum dosyası olduğu gibi bırakıldı.
- Beklenen her revert önce `eth_call` ile custom error adıyla doğrulandı; bunların 17'si ayrıca zincire gönderildi ve `status=reverted` olarak kaydedildi (tabloda tx bağlantısı olanlar).
- Leaf güvenliği: betik her (anahtar, leaf) çifti için imzalanan digest'i kaydeder ve aynı leaf'le farklı bir mesaj imzalamayı reddeder. Bir anahtarın sıradaki leaf'i, zincirdeki sayaç ile kaydedilmiş en yüksek leaf + 1'in büyüğüdür. Op gövdesine hiç ulaşmaması gereken imzalar 900+ "yakma" leaf'leriyle atıldı.
- G hesabı baştan sona uygulamanın kendi koduyla (`app/src/lib/session.ts`, `pq.ts`, `keystore.ts`, `signer.worker.ts`) yönetildi. Tarayıcıya özgü parçalar süreç içinde karşılandı: Web Worker (aynı süreçte), localStorage (durum dosyasında), `import.meta.env` (yalnızca `app/src/lib` için bir yükleyici kancası) ve `/deployments/46630.json` fetch'i. Uygulama dosyalarında değişiklik yapılmadı. Okuma yolları için uygulamanın kendi okuma istemcisi (`chain.publicReader`) kullanıldı.
- Hazine geliri `scripts/treasury-ops.ts withdraw <deployer> all` ile **deployer'a** çekildi; sahip cüzdanına (0x08b2…69b2) hiçbir işlem gönderilmedi, o cüzdandan da işlem yapılmadı. Fabrika admin rolüne dokunulmadı (admin = deployer, bekleyen admin = sahip cüzdanı, launch'lar kapalı; başta ve sonda doğrulandı).

## Bulgular ve gözlemler

Kontratlarda hata bulunmadı; kapsanan tüm senaryolar wei düzeyinde beklendiği gibi çalıştı. Muhasebe değişmezi (bakiyeler toplamı = totalBalances = vault ETH bakiyesi) her adımda korundu. Notlar:

| # | Önem | Konu | Açıklama |
|---|---|---|---|
| 1 | Orta (tasarım notu) | Commit-reveal hedefi L2 bloğu değil | Robinhood Chain bir Arbitrum Orbit zinciri. Solidity'deki `block.number` üst zincirin blok numarasını döndürüyor (ölçüm: L2 blok 161857141'de `block.number` = 12284177), `blockhash()` da RPC'nin verdiği L2 blok hash'i değil, ArbOS'un kaydettiği bir değer (ölçümde `blockhash(n-1)` RPC'deki hash'ten farklı çıktı). Yani "sonraki blok" üst zincirin sonraki bloğu. Pratikte trait'ler mint'ten **19 saniye** sonra okunabildi ([mint](https://explorer.testnet.chain.robinhood.com/tx/0x02b6859c6b7931787f18042b44c1aea7a4334e5225a6d8e35aa5b3cefc9f71c8)). Mint'i yapan, hedef blok hash'ini mint anında bilemez; seed'in rastgeleliği sıralayıcının (sequencer) dürüstlüğüne dayanıyor (kontrat yorumunda da böyle yazıyor). Arayüzdeki "sonraki blokta açılır" metni bu gecikmeyi (saniyeler) karşılamalı. Mainnet'te üst zincir blok süresi farklıysa gecikme de değişir. |
| 2 | Bilgi | Uygulama OpFailed'i çoğunlukla önlüyor | `session.execute` op'u önce `runOp` simülasyonuyla deniyor ve başarısız olacaksa hiçbir şey imzalamıyor (doğrulandı: leaf harcanmadı). OpFailed'e uygulama üzerinden yalnızca yarışla ulaşılabildi: aynı anda başlatılan iki çekimin ikincisi leaf 2'yi yaktı ([tx](https://explorer.testnet.chain.robinhood.com/tx/0x66408b5d3deabe63fc1a960f7e79e7bb9acb1ff36e65e1f543072cdfe3fadb13)); uygulama `OpFailedError` verdi ve o leaf'i bir daha kullanmadı, zincir de aynı imzanın tekrarını `BadLeaf` ile reddetti. |
| 3 | Bilgi | Hazine süpürmesinde dış gelir | Test başlamadan hemen önce başka bir cüzdan (0x970E…6cc9, hesap 2) Genesis #1'i mint etti ([tx](https://explorer.testnet.chain.robinhood.com/tx/0xd44fbf333a9778473c92c69ca2d9ce04f04fe6b3bcbcb286c082e598477f614b)). Bu yüzden hazine süpürmesi testin 0.00983 ETH'lik gelirine ek olarak bu 0.0014 ETH'yi de deployer'a taşıdı (toplam 0.01123 ETH, [tx](https://explorer.testnet.chain.robinhood.com/tx/0x38b905a87536b055e8f466f6a71f756f794ce57b5ced3cf5640cd7b62ce0e5a2)). Gelirin sahip cüzdanına yönlendirilmesi sahibe bırakıldı. Net maliyet hesabında bu tutar dışarıda tutuldu. |
| 4 | Bilgi | Kurtarmanın tamamlanması canlıda test edilmedi | `RECOVERY_DELAY` 3 gün. Başlatma, erken tamamlama reddi, iptal ve iptal edilen anahtarın yeniden kullanılamaması canlıda doğrulandı; `finalizeRecovery`'nin başarılı yolu yalnızca yerel testlerde (`contracts/test/`) kapsanıyor. |
| 5 | Bilgi | İlk koşuda iki kontrol test düzeneği yüzünden kaldı | (a) "İptal edilmiş listing'i satın alma" eth_call'u, E'nin cüzdanında 0.002 ETH olmadığı için node tarafından bakiye hatasıyla reddedildi; kontrol, değer için gönderen deployer olacak şekilde tekrarlandı ve `ListingInactive` ile geçti. (b) Net maliyet kontrolü madde 3'teki dış geliri hesaba katmıyordu; formül düzeltilip yeniden hesaplandı. İkisi de kontrat davranışıyla ilgili değil. |
| 6 | Bilgi | L1 ücreti | Bu testnette makbuzlardaki `gasUsedForL1` 0 geliyor. Mainnet'te imzalı her op (~2.5 KB calldata) ve hesap açma (~5 KB) için L1 veri ücreti eklenecek. |

## Son durum

- Vault hesapları: hazine 1; test hesapları A=3, B=4, C=5, D=6, E=7, F=8, H=9, G=10 (hesap 2 başka bir kullanıcıya ait). NFT'ler arayüz demosu için hesaplarda bırakıldı.
- Açık listing'ler: #4 (D, token 7, 0.0008 ETH, rotasyondan sonra yeni anahtarla) ve #6 (E hesabı, token 4, 0.0009 ETH, cosigner devrinden sonra H cüzdanıyla).
- E hesabının cosigner'ı artık H cüzdanı. F'nin kurtarma anahtarı değişti, bekleyen recovery yok.
- Tüm test hesaplarının ve hazinenin vault bakiyesi 0. Test cüzdanlarındaki ETH deployer'a süpürüldü (her birinde ~0.00001 ETH toz kaldı).
- Testin toplam maliyeti yalnızca gas: **0.0002101156 ETH** (71 işlem). Mint ve satış için kullanılan ETH hazine süpürmesi ve çekimlerle deployer'a geri döndü. Deployer bakiyesi 0.0396174 → 0.0407864 ETH (madde 3'teki 0.0014 ETH dış gelir dahil).

## Geçmiş

- **v1** (vault `0xbe6cd289f96debfafa709908f20a75ca588daedf`): 97/97 kontrol geçti. Bulgu: anahtar rotasyonu açık listing'leri öldürmüyordu; v2'de düzeltildi.
- **v2** (vault `0xfe50c546331b55924966b32b98707bec89883591`): 103/103 kontrol geçti. Sonraki güvenlik incelemesi bu koşuların kapsamadığı sorunlar buldu (leaf'in başarısız op'ta yanmaması, deadline olmaması, kanıtların bağlanmaması, hazine anahtarının dağıtımlar arasında paylaşılması, tavanların satış/mint'i durdurabilmesi, vault'a düz transfer, mint anında görülebilen trait'ler). Bunlar v3'te değişti ve bu raporda canlıda doğrulandı.
- Eski koşuların durum dosyaları ve anahtarları ayrı dosyalarda (`-v1`, v2 için ekisiz `e2e-state.json`) saklanıyor; v2 durum dosyasına dokunulmadı.


## 0. Fonlama — —

Deployer'dan test cüzdanlarına yalnızca eksik kadar ETH gönderildi. A–F cüzdanlarında önceki koşulardan yalnızca ~0.0000104 ETH toz vardı; süpürülecek anlamlı bakiye yoktu.

İşlemler:

- eth transfer `fund-A` — başarılı — gas 21000 — [0xb668c45f62ebebf494809f6a0e4d7771c7ac9c351dfafb5d30e6bfd8674e4137](https://explorer.testnet.chain.robinhood.com/tx/0xb668c45f62ebebf494809f6a0e4d7771c7ac9c351dfafb5d30e6bfd8674e4137)
- eth transfer `fund-B` — başarılı — gas 21000 — [0xebe566b3145dab6ba54a0f95beb61de25e00cdb5f98773bff1b4b32fcb56b3f4](https://explorer.testnet.chain.robinhood.com/tx/0xebe566b3145dab6ba54a0f95beb61de25e00cdb5f98773bff1b4b32fcb56b3f4)
- eth transfer `fund-C` — başarılı — gas 21000 — [0xe9500caf9652a10cd8c58a99e652944f64367c9bc699b7b3058e0c8f23f3a51a](https://explorer.testnet.chain.robinhood.com/tx/0xe9500caf9652a10cd8c58a99e652944f64367c9bc699b7b3058e0c8f23f3a51a)
- eth transfer `fund-D` — başarılı — gas 21000 — [0x21defc0c4d2c30c464418e811306b376fe49a25da180b525ea3c13c406ac2dd8](https://explorer.testnet.chain.robinhood.com/tx/0x21defc0c4d2c30c464418e811306b376fe49a25da180b525ea3c13c406ac2dd8)
- eth transfer `fund-E` — başarılı — gas 21000 — [0x1baa7c6a3a407e5831ad0ad929a82edfa8c901b72136a2e2e5a6f7ca73c47556](https://explorer.testnet.chain.robinhood.com/tx/0x1baa7c6a3a407e5831ad0ad929a82edfa8c901b72136a2e2e5a6f7ca73c47556)
- eth transfer `fund-F` — başarılı — gas 21000 — [0x88a7c7d3421fe99d44ce2d015d0542b038e3468f38bed9128a12ac62afd5480a](https://explorer.testnet.chain.robinhood.com/tx/0x88a7c7d3421fe99d44ce2d015d0542b038e3468f38bed9128a12ac62afd5480a)
- eth transfer `fund-G` — başarılı — gas 21000 — [0xaac73e52e4cc0c4e80bce8b3e7e21d20d99eb8b1c37a1bb4bf7925341e4e32f0](https://explorer.testnet.chain.robinhood.com/tx/0xaac73e52e4cc0c4e80bce8b3e7e21d20d99eb8b1c37a1bb4bf7925341e4e32f0)
- eth transfer `fund-H` — başarılı — gas 21000 — [0x55af6bf50359b64252fa251786e7fe68db0abb06709e21d352aaf821d8cdab05](https://explorer.testnet.chain.robinhood.com/tx/0x55af6bf50359b64252fa251786e7fe68db0abb06709e21d352aaf821d8cdab05)

## 1. Hesap açma (yeni kanıt biçimi) — GEÇTİ

A–F ve H betikle, G uygulamanın kendi koduyla hesap açtı. Her hesap için yeni rastgele 32 baytlık ana ve kurtarma master'ları kullanıldı; ağaçlar v3 vault adresine bağlı. Her iki anahtar leaf 0 ile openPopDigest(ana, kurtarma, cosigner) imzalar.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| H'nin ana anahtar kanıtı, başka bir kurtarma anahtarı ve başka cosigner (B) ile | BadSignature | BadSignature | GEÇTİ | eth_call |
| A PQ hesap açar (hesap 3) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-A](https://explorer.testnet.chain.robinhood.com/tx/0x4b1b45d5609bd57813b89e4161afd98b7f4ace10efb794eba32b18cb1b123e3d) |
| B PQ hesap açar (hesap 4) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-B](https://explorer.testnet.chain.robinhood.com/tx/0xc46780a97c98a2c23a537bd9d569188de31edccfd7708bf0a00689877008741b) |
| C PQ hesap açar (hesap 5) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-C](https://explorer.testnet.chain.robinhood.com/tx/0x8b327b060d2c331631b40990bdb6fd096eefa26a30b96f194681bf13299773e7) |
| D PQ hesap açar (hesap 6) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-D](https://explorer.testnet.chain.robinhood.com/tx/0xec1e775c020e5d167f952402306cc0a2ab2a935bf3bf22c021415b3c880fb88d) |
| E PQ hesap açar (hesap 7) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-E](https://explorer.testnet.chain.robinhood.com/tx/0xa0b4328bf4a7098e838b0312e2586c0ac32642d9b26beb0e3ce17a37f034c7b0) |
| F PQ hesap açar (hesap 8) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-F](https://explorer.testnet.chain.robinhood.com/tx/0xf169609833450d416d6bd719d5614d0cc011f5e8980ae7808a4d59f358e3037d) |
| H PQ hesap açar (hesap 9) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-H](https://explorer.testnet.chain.robinhood.com/tx/0xf75f283206e9818c8f102af6a6291b77736e515653a9da40699ce5e342424a79) |
| B, A'nın (A cüzdanına bağlı) açılış kanıtlarını kendi cüzdanından gönderir | BadSignature | BadSignature | GEÇTİ | eth_call |
| Kayıtlı anahtarlarla tekrar hesap açma (A, aynı kanıtlar) | KeyAlreadyUsed, tx reverted | eth_call: KeyAlreadyUsed, tx reverted, gas 620546 | GEÇTİ | [1-reuse-key-tx](https://explorer.testnet.chain.robinhood.com/tx/0xb5608a721fc18f3b866dc717886df6442fff80b6991aee1c591e3987f8b37621) |

İşlemler:

- openAccount `open-A` — başarılı — gas 826740 — [0x4b1b45d5609bd57813b89e4161afd98b7f4ace10efb794eba32b18cb1b123e3d](https://explorer.testnet.chain.robinhood.com/tx/0x4b1b45d5609bd57813b89e4161afd98b7f4ace10efb794eba32b18cb1b123e3d)
- openAccount `open-B` — başarılı — gas 805851 — [0xc46780a97c98a2c23a537bd9d569188de31edccfd7708bf0a00689877008741b](https://explorer.testnet.chain.robinhood.com/tx/0xc46780a97c98a2c23a537bd9d569188de31edccfd7708bf0a00689877008741b)
- openAccount `open-C` — başarılı — gas 814185 — [0x8b327b060d2c331631b40990bdb6fd096eefa26a30b96f194681bf13299773e7](https://explorer.testnet.chain.robinhood.com/tx/0x8b327b060d2c331631b40990bdb6fd096eefa26a30b96f194681bf13299773e7)
- openAccount `open-D` — başarılı — gas 826752 — [0xec1e775c020e5d167f952402306cc0a2ab2a935bf3bf22c021415b3c880fb88d](https://explorer.testnet.chain.robinhood.com/tx/0xec1e775c020e5d167f952402306cc0a2ab2a935bf3bf22c021415b3c880fb88d)
- openAccount `open-E` — başarılı — gas 805791 — [0xa0b4328bf4a7098e838b0312e2586c0ac32642d9b26beb0e3ce17a37f034c7b0](https://explorer.testnet.chain.robinhood.com/tx/0xa0b4328bf4a7098e838b0312e2586c0ac32642d9b26beb0e3ce17a37f034c7b0)
- openAccount `open-F` — başarılı — gas 805791 — [0xf169609833450d416d6bd719d5614d0cc011f5e8980ae7808a4d59f358e3037d](https://explorer.testnet.chain.robinhood.com/tx/0xf169609833450d416d6bd719d5614d0cc011f5e8980ae7808a4d59f358e3037d)
- openAccount `open-H` — başarılı — gas 814125 — [0xf75f283206e9818c8f102af6a6291b77736e515653a9da40699ce5e342424a79](https://explorer.testnet.chain.robinhood.com/tx/0xf75f283206e9818c8f102af6a6291b77736e515653a9da40699ce5e342424a79)
- openAccount (revert) `1-reuse-key-tx` — revert (beklenen) — gas 620546 — [0xb5608a721fc18f3b866dc717886df6442fff80b6991aee1c591e3987f8b37621](https://explorer.testnet.chain.robinhood.com/tx/0xb5608a721fc18f3b866dc717886df6442fff80b6991aee1c591e3987f8b37621)

## 2. Mint, limitler ve commit-reveal — GEÇTİ

Genesis mint'i (0.0014 ETH): B 2, A 3, D 1, C 1 adet. A'nın 4. mint'i (cüzdan limiti) ve H'nin A'nın hesabına mint'i (hesap limiti) reddedilmeli. C'nin mint'i commit-reveal için en son yapıldı.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Eksik ödeme (B, 1 adet, 0.0013 ETH) | WrongPayment | WrongPayment | GEÇTİ | eth_call |
| Fazla ödeme (B, 1 adet, 0.0015 ETH) | WrongPayment | WrongPayment | GEÇTİ | eth_call |
| A'nın 4. mint'i (cüzdan başı 3) | WalletLimit, tx reverted | eth_call: WalletLimit, tx reverted, gas 28453 | GEÇTİ | [2-walletlimit-tx](https://explorer.testnet.chain.robinhood.com/tx/0x794d9bfec5ef6cfdbaac4f3cc1c20c6a18974b6b3b0c246eb8dc12e58228460a) |
| H (mintedBy=0) A'nın hesabına (mintedTo=3) 1 mint dener (hesap başı limit) | WalletLimit, tx reverted | eth_call: WalletLimit, tx reverted, gas 30725 | GEÇTİ | [2-accountlimit-tx](https://explorer.testnet.chain.robinhood.com/tx/0xda5e40ba0bd885bba5605f2f479a8b9722ae2266e93fc3518a1dcf0708f6d0b1) |
| C'nin token #8'i: mint bloğunda (L2 161857141, Solidity block.number 12284177) traitsOf / seedOf / tokenURI | NotRevealed / NotRevealed / NotRevealed | NotRevealed / NotRevealed / NotRevealed | GEÇTİ | [mint-C](https://explorer.testnet.chain.robinhood.com/tx/0x02b6859c6b7931787f18042b44c1aea7a4334e5225a6d8e35aa5b3cefc9f71c8) |
| Hedef blok geçtikten sonra traitsOf(#8) okunur (reveal() çağrılmadan) | trait dizisi döner | [1,4,0,0,0,0,0,1,1,6] (19s, 6 NotRevealed yoklaması, Solidity block.number 12284177 -> 12284179) | GEÇTİ | [mint-C](https://explorer.testnet.chain.robinhood.com/tx/0x02b6859c6b7931787f18042b44c1aea7a4334e5225a6d8e35aa5b3cefc9f71c8) |
| H (mint etmeyen herhangi biri) reveal(10) çağırır | Revealed olayı, revealedBatches=5, seed ve trait'ler değişmez | batch 1 (ilk token 2), batch 2 (ilk token 4), batch 3 (ilk token 7), batch 4 (ilk token 8); revealedBatches 1 -> 5; seed aynı=true; traits aynı=true | GEÇTİ | [reveal-H](https://explorer.testnet.chain.robinhood.com/tx/0x1be022aa2a086025bd76677c4620ef7a82750def014e31cc6e0ae5e55b26a310) |
| A: 3 mint (token 4,5,6) | holdings=[4,5,6], ownerOf=vault, ownerAccount=3, mintedBy=mintedTo=3 | holdings=[4,5,6], ownerOf=vault, ownerAccount=3, mintedBy=3, mintedTo=3 | GEÇTİ | [mint-A](https://explorer.testnet.chain.robinhood.com/tx/0xad4861e0aac52fcc4546a6c35257549910ce551eb47f496930c1b21ccc2a72cf) |
| B: 2 mint (token 2,3) | holdings=[2,3], ownerOf=vault, ownerAccount=4, mintedBy=mintedTo=2 | holdings=[2,3], ownerOf=vault, ownerAccount=4, mintedBy=2, mintedTo=2 | GEÇTİ | [mint-B](https://explorer.testnet.chain.robinhood.com/tx/0x9dcdaf2e2fe1e01352b1241300b63dc0e5ac3c6de431e9ae4145643d5cda8733) |
| C: 1 mint (token 8) | holdings=[8], ownerOf=vault, ownerAccount=5, mintedBy=mintedTo=1 | holdings=[8], ownerOf=vault, ownerAccount=5, mintedBy=1, mintedTo=1 | GEÇTİ | [mint-C](https://explorer.testnet.chain.robinhood.com/tx/0x02b6859c6b7931787f18042b44c1aea7a4334e5225a6d8e35aa5b3cefc9f71c8) |
| D: 1 mint (token 7) | holdings=[7], ownerOf=vault, ownerAccount=6, mintedBy=mintedTo=1 | holdings=[7], ownerOf=vault, ownerAccount=6, mintedBy=1, mintedTo=1 | GEÇTİ | [mint-D](https://explorer.testnet.chain.robinhood.com/tx/0xd831eadf03336cc4418ec7d4f35c94c513811d90ee1013a7b1a0df0262fa5455) |
| totalMinted artışı | +7 | 1 -> 8 | GEÇTİ | eth_call |
| Hazine (hesap 1, Genesis'in creator'ı) mint gelirinin tamamını alır | +9800000000000000 wei (ücret 245000000000000 + creator 9555000000000000) | +9800000000000000 wei | GEÇTİ | eth_call |
| tokenURI(4) eth_call | base64 JSON + SVG + trait'ler | name="Qwaddle Genesis #4", svg 21582 bayt, 10 trait: Background=Polar Dawn; Body=Adelie; Belly=Snowflake; Feet=Ice Skates; Neck=Bow Tie; Charm=Compass; Eyes=Side Eye; Beak=Coral; Headwear=Knit Beanie; Held Item=Lantern | GEÇTİ | eth_call |

İşlemler:

- mint x2 `mint-B` — başarılı — gas 489168 — [0x9dcdaf2e2fe1e01352b1241300b63dc0e5ac3c6de431e9ae4145643d5cda8733](https://explorer.testnet.chain.robinhood.com/tx/0x9dcdaf2e2fe1e01352b1241300b63dc0e5ac3c6de431e9ae4145643d5cda8733)
- mint x3 `mint-A` — başarılı — gas 544193 — [0xad4861e0aac52fcc4546a6c35257549910ce551eb47f496930c1b21ccc2a72cf](https://explorer.testnet.chain.robinhood.com/tx/0xad4861e0aac52fcc4546a6c35257549910ce551eb47f496930c1b21ccc2a72cf)
- mint x1 `mint-D` — başarılı — gas 312175 — [0xd831eadf03336cc4418ec7d4f35c94c513811d90ee1013a7b1a0df0262fa5455](https://explorer.testnet.chain.robinhood.com/tx/0xd831eadf03336cc4418ec7d4f35c94c513811d90ee1013a7b1a0df0262fa5455)
- mint (revert) `2-walletlimit-tx` — revert (beklenen) — gas 28453 — [0x794d9bfec5ef6cfdbaac4f3cc1c20c6a18974b6b3b0c246eb8dc12e58228460a](https://explorer.testnet.chain.robinhood.com/tx/0x794d9bfec5ef6cfdbaac4f3cc1c20c6a18974b6b3b0c246eb8dc12e58228460a)
- mint (revert) `2-accountlimit-tx` — revert (beklenen) — gas 30725 — [0xda5e40ba0bd885bba5605f2f479a8b9722ae2266e93fc3518a1dcf0708f6d0b1](https://explorer.testnet.chain.robinhood.com/tx/0xda5e40ba0bd885bba5605f2f479a8b9722ae2266e93fc3518a1dcf0708f6d0b1)
- mint x1 `mint-C` — başarılı — gas 312175 — [0x02b6859c6b7931787f18042b44c1aea7a4334e5225a6d8e35aa5b3cefc9f71c8](https://explorer.testnet.chain.robinhood.com/tx/0x02b6859c6b7931787f18042b44c1aea7a4334e5225a6d8e35aa5b3cefc9f71c8)
- reveal() `reveal-H` — başarılı — gas 143091 — [0x1be022aa2a086025bd76677c4620ef7a82750def014e31cc6e0ae5e55b26a310](https://explorer.testnet.chain.robinhood.com/tx/0x1be022aa2a086025bd76677c4620ef7a82750def014e31cc6e0ae5e55b26a310)

## 3. Listeleme ve satın alma — GEÇTİ

A token'ını LMS imzası ve 30 dk deadline ile 0.0005 ETH'ye listeler, E kendi cüzdanından satın alır. Satıcı payı, hazine (ücret + royalty) ve NFT hareketi wei düzeyinde kontrol edildi.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A token #4'i 0.0005 ETH'ye listeler (listing 1, leaf 1, deadline +30 dk) | isListingValid=true | isListingValid=true | GEÇTİ | [list-X](https://explorer.testnet.chain.robinhood.com/tx/0x533834a29554f69c2793ff4c579a4eef6d7d027e2cf2ff3349395b7453322c45) |
| Fazla msg.value ile satın alma (0.0006) | WrongPrice | WrongPrice | GEÇTİ | eth_call |
| Eksik msg.value ile satın alma (0.0004) | WrongPrice, tx reverted | eth_call: WrongPrice, tx reverted, gas 47061 | GEÇTİ | [3-price-low-tx](https://explorer.testnet.chain.robinhood.com/tx/0x8eeaf7db5d6847d9d280d52c6c0e664117d4e9fa98e96ba0ab62db4072e8319c) |
| A'nın vault bakiyesi | +470000000000000 wei (fiyat - %1 ücret - %5 royalty) | +470000000000000 wei | GEÇTİ | [buy-X](https://explorer.testnet.chain.robinhood.com/tx/0x86f59a065412b006c2bf0a0f7d1b23b125d8ae947da8b4ec50ff55d1b992beea) |
| Hazine ücret + royalty alır | +30000000000000 wei | +30000000000000 wei | GEÇTİ | [buy-X](https://explorer.testnet.chain.robinhood.com/tx/0x86f59a065412b006c2bf0a0f7d1b23b125d8ae947da8b4ec50ff55d1b992beea) |
| NFT #4 E'nin hesabına geçer, listing kapanır | ownerAccount=7, E'de var, A'da yok, isListingValid=false | ownerAccount=7, E=[4], A=[5,6], valid=false | GEÇTİ | [buy-X](https://explorer.testnet.chain.robinhood.com/tx/0x86f59a065412b006c2bf0a0f7d1b23b125d8ae947da8b4ec50ff55d1b992beea) |

İşlemler:

- execute List `list-X` — başarılı — gas 493172 — [0x533834a29554f69c2793ff4c579a4eef6d7d027e2cf2ff3349395b7453322c45](https://explorer.testnet.chain.robinhood.com/tx/0x533834a29554f69c2793ff4c579a4eef6d7d027e2cf2ff3349395b7453322c45)
- buy (revert) `3-price-low-tx` — revert (beklenen) — gas 47061 — [0x8eeaf7db5d6847d9d280d52c6c0e664117d4e9fa98e96ba0ab62db4072e8319c](https://explorer.testnet.chain.robinhood.com/tx/0x8eeaf7db5d6847d9d280d52c6c0e664117d4e9fa98e96ba0ab62db4072e8319c)
- buy `buy-X` — başarılı — gas 182768 — [0x86f59a065412b006c2bf0a0f7d1b23b125d8ae947da8b4ec50ff55d1b992beea](https://explorer.testnet.chain.robinhood.com/tx/0x86f59a065412b006c2bf0a0f7d1b23b125d8ae947da8b4ec50ff55d1b992beea)

## 4. Saldırılar — GEÇTİ

Her biri reddedilmeli. Önce eth_call ile custom error adı doğrulandı; işaretli olanlar ayrıca zincire gönderildi ve revert etti.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A'nın gerçek imzası, opData'da fiyat 0.0005 -> 0.0000001 değiştirilmiş | BadSignature, tx reverted | eth_call: BadSignature, tx reverted, gas 325742 | GEÇTİ | [4-tamper-price-tx](https://explorer.testnet.chain.robinhood.com/tx/0x2402f35733259db14a872c93c560aeaf07c286c8fee656e059dc4983278a3018) |
| A'nın gerçek imzası, deadline +1 gün uzatılmış | BadSignature | BadSignature | GEÇTİ | eth_call |
| A'nın imzasında tek bir hex hanesi değiştirilmiş | BadSignature | BadSignature | GEÇTİ | eth_call |
| Aynı imza/veri başka op tipiyle (List imzası TransferNft olarak) | BadSignature | BadSignature | GEÇTİ | eth_call |
| B, A'nın geçerli imzalı op'unu kendi cüzdanından gönderir | NotCosigner, tx reverted | eth_call: NotCosigner, tx reverted, gas 125420 | GEÇTİ | [4-notcosigner-tx](https://explorer.testnet.chain.robinhood.com/tx/0xbf23c0110105f25c429ad55297bd231c9227dc9b78f7c8b12310b1df5d696f86) |
| A'nın imzası B'nin hesap id'siyle (B cüzdanından) | BadSignature | BadSignature | GEÇTİ | eth_call |
| A'nın zincire inmiş list imzasının aynen tekrarı | BadLeaf, tx reverted | eth_call: BadLeaf, tx reverted, gas 125420 | GEÇTİ | [4-replay-tx](https://explorer.testnet.chain.robinhood.com/tx/0x9bc12c9ce3a05196fb629727a66e1f0ca5cb3ee78b8db3ee84a744433d8dfc3e) |
| Kullanılmış leaf'in imzası başka op'a taşınır (withdraw) | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| Leaf 0 (hesap açılış kanıtı) ile op | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| Süresi geçmiş deadline (blok zamanı - 60 s, leaf 900) | Expired, tx reverted | eth_call: Expired, tx reverted, gas 124980 | GEÇTİ | [4-expired-tx](https://explorer.testnet.chain.robinhood.com/tx/0xda874fe2bc59038cdb76b1e45766be392dfdf8dc0868d1b9ad3bff2e39bb53c0) |
| Sahte imza (doğru biçim, rastgele hash'ler, leaf 52) | BadSignature, tx reverted | eth_call: BadSignature, tx reverted, gas 338164 | GEÇTİ | [4-forged-tx](https://explorer.testnet.chain.robinhood.com/tx/0x488875e23a5b84cf5d0675592d8e7f461ea9c5bf3849582e92b0bebc0425a5d6) |
| Sahte imzalı tx sonrası A'nın nextLeaf'i | 2 (değişmez) | 2 | GEÇTİ | eth_call |
| chainId 31337 için imza (leaf 902) | BadSignature | BadSignature | GEÇTİ | eth_call |
| Başka vault adresi (v2 vault) için imza (leaf 904) | BadSignature | BadSignature | GEÇTİ | eth_call |
| keyEpoch+1 için imza (leaf 906) | BadSignature | BadSignature | GEÇTİ | eth_call |
| B, A'nın token #5'sini kendi hesabından listeler (eth_call, leaf 900) | execute false döner (op gövdesi NotHolder ile düşer), NFT yerinde | error=yok, sonuç=false, ownerAccount=3 | GEÇTİ | eth_call |
| B, A'nın token #5'sini kendi cüzdanına çıkarır (eth_call, leaf 902) | execute false döner (op gövdesi NotHolder ile düşer), NFT yerinde | error=yok, sonuç=false, ownerAccount=3 | GEÇTİ | eth_call |
| Koleksiyon olmayan çağıran recordMint | NotCollection | NotCollection | GEÇTİ | eth_call |
| Admin olmayan setCreatorAllowed | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| Admin olmayan openLaunches | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| Bekleyen admin olmayan cüzdan acceptAdmin | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| Allowlist dışı cüzdan createCollection | LaunchesClosed | LaunchesClosed | GEÇTİ | eth_call |
| Admin olmayan setCreatorAllowed zincirde | NotAdmin, tx reverted | eth_call: NotAdmin, tx reverted, gas 24116 | GEÇTİ | [4-allow-onchain-tx](https://explorer.testnet.chain.robinhood.com/tx/0x5348b80141795626bb9cf4bddf163577bbbfc274a6a4e6d5c80c8651286ab36d) |
| Fabrika durumu değişmedi | admin=deployer, pendingAdmin=sahip cüzdanı, launchesOpen=false, allowedCreator(A)=false | admin=deployer, pendingAdmin=sahip cüzdanı, launchesOpen=false, allowed=false | GEÇTİ | eth_call |

İşlemler:

- execute (revert) `4-tamper-price-tx` — revert (beklenen) — gas 325742 — [0x2402f35733259db14a872c93c560aeaf07c286c8fee656e059dc4983278a3018](https://explorer.testnet.chain.robinhood.com/tx/0x2402f35733259db14a872c93c560aeaf07c286c8fee656e059dc4983278a3018)
- execute (revert) `4-notcosigner-tx` — revert (beklenen) — gas 125420 — [0xbf23c0110105f25c429ad55297bd231c9227dc9b78f7c8b12310b1df5d696f86](https://explorer.testnet.chain.robinhood.com/tx/0xbf23c0110105f25c429ad55297bd231c9227dc9b78f7c8b12310b1df5d696f86)
- execute (revert) `4-replay-tx` — revert (beklenen) — gas 125420 — [0x9bc12c9ce3a05196fb629727a66e1f0ca5cb3ee78b8db3ee84a744433d8dfc3e](https://explorer.testnet.chain.robinhood.com/tx/0x9bc12c9ce3a05196fb629727a66e1f0ca5cb3ee78b8db3ee84a744433d8dfc3e)
- execute (revert) `4-expired-tx` — revert (beklenen) — gas 124980 — [0xda874fe2bc59038cdb76b1e45766be392dfdf8dc0868d1b9ad3bff2e39bb53c0](https://explorer.testnet.chain.robinhood.com/tx/0xda874fe2bc59038cdb76b1e45766be392dfdf8dc0868d1b9ad3bff2e39bb53c0)
- execute (revert) `4-forged-tx` — revert (beklenen) — gas 338164 — [0x488875e23a5b84cf5d0675592d8e7f461ea9c5bf3849582e92b0bebc0425a5d6](https://explorer.testnet.chain.robinhood.com/tx/0x488875e23a5b84cf5d0675592d8e7f461ea9c5bf3849582e92b0bebc0425a5d6)
- setCreatorAllowed (revert) `4-allow-onchain-tx` — revert (beklenen) — gas 24116 — [0x5348b80141795626bb9cf4bddf163577bbbfc274a6a4e6d5c80c8651286ab36d](https://explorer.testnet.chain.robinhood.com/tx/0x5348b80141795626bb9cf4bddf163577bbbfc274a6a4e6d5c80c8651286ab36d)

## 5. İptal ve OpFailed (leaf yakılması) — GEÇTİ

İmza doğrulandıktan sonra op gövdesi başarısız olursa tx başarılı olur, OpFailed çıkar ve leaf harcanır. Betiğin leaf koruması ve zincir aynı leaf'i tekrar kabul etmemeli.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Listeli token'ı tekrar listeleme (leaf 3) | tx başarılı, OpFailed(AlreadyListed), LeafUsed(3), nextLeaf 3 -> 4, eski listing aynı fiyatla geçerli | tx success, OpFailed(AlreadyListed), nextLeaf 3 -> 4, listing #2 valid=true price=2000000000000000 | GEÇTİ | [relist-Z-opfailed](https://explorer.testnet.chain.robinhood.com/tx/0x43f75ce38e922f12695adc1df4c1ba737672b6e8a3bb400a9c133f37a9843494) |
| Betik, harcanan leaf 3 ile başka bir mesaj (Cancel) imzalamaya çalışır | LEAF REUSE BLOCKED | LEAF REUSE BLOCKED | GEÇTİ | eth_call |
| OpFailed ile harcanan leaf 3 imzasının tekrar gönderilmesi | BadLeaf, tx reverted | eth_call: BadLeaf, tx reverted, gas 125450 | GEÇTİ | [5-burned-replay-tx](https://explorer.testnet.chain.robinhood.com/tx/0x0dd175ea5751a44f47f77428574997822f3f52052c1be3b05e8011ff59686ba0) |
| A listing #2'i iptal eder | active=false, isListingValid=false, activeListing=0 | active=false, valid=false, activeListing=0 | GEÇTİ | [list-Z](https://explorer.testnet.chain.robinhood.com/tx/0xcdb85d01e2ec9864ff80e3130dcaa3014a6e049943ee850f00d925f0ce222e37)<br>[cancel-Z](https://explorer.testnet.chain.robinhood.com/tx/0x7e0aa36a61609ef602d3105eff00440e60843588e89f7db88ad76332f45e7dfc) |
| İptal edilmiş listing'i satın alma (eth_call, değer için gönderen deployer) | ListingInactive | ListingInactive | GEÇTİ | eth_call |

İşlemler:

- execute List `list-Z` — başarılı — gas 484454 — [0xcdb85d01e2ec9864ff80e3130dcaa3014a6e049943ee850f00d925f0ce222e37](https://explorer.testnet.chain.robinhood.com/tx/0xcdb85d01e2ec9864ff80e3130dcaa3014a6e049943ee850f00d925f0ce222e37)
- execute List (OpFailed) `relist-Z-opfailed` — başarılı — gas 353602 — [0x43f75ce38e922f12695adc1df4c1ba737672b6e8a3bb400a9c133f37a9843494](https://explorer.testnet.chain.robinhood.com/tx/0x43f75ce38e922f12695adc1df4c1ba737672b6e8a3bb400a9c133f37a9843494)
- execute (revert) `5-burned-replay-tx` — revert (beklenen) — gas 125450 — [0x0dd175ea5751a44f47f77428574997822f3f52052c1be3b05e8011ff59686ba0](https://explorer.testnet.chain.robinhood.com/tx/0x0dd175ea5751a44f47f77428574997822f3f52052c1be3b05e8011ff59686ba0)
- execute Cancel `cancel-Z` — başarılı — gas 342426 — [0x7e0aa36a61609ef602d3105eff00440e60843588e89f7db88ad76332f45e7dfc](https://explorer.testnet.chain.robinhood.com/tx/0x7e0aa36a61609ef602d3105eff00440e60843588e89f7db88ad76332f45e7dfc)

## 6. Transfer, unvault, doğrudan transfer, yeniden yatırma — GEÇTİ

B → C hesap içi transfer; C token'ı EOA'sına çıkarır; vault'a düz transferFrom reddedilir; approve + depositNFT ile geri konur.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| B token #2'yi C hesabına gönderir | ownerAccount=5 | ownerAccount=5, C=[2,8], B=[3] | GEÇTİ | [transfer-B-to-C](https://explorer.testnet.chain.robinhood.com/tx/0x8804cc8be33ba351a1e728ee5670b6af38a30e357b83535d5217a2db1b2521a6) |
| C token #8'yi kendi EOA'sına çıkarır | ownerOf=C cüzdanı, everLeft=true, ownerAccount=0 | ownerOf=C, everLeft=true, ownerAccount=0 | GEÇTİ | [unvault-C](https://explorer.testnet.chain.robinhood.com/tx/0xa7db19568b3f086f760597a8c946508d3ef8cc8320c2131ede720753b9c977e6) |
| C, token #8'yi transferFrom ile doğrudan vault adresine gönderir | NoDirectDeposit, tx reverted | eth_call: NoDirectDeposit, tx reverted, gas 23350 | GEÇTİ | [6-direct-transfer-tx](https://explorer.testnet.chain.robinhood.com/tx/0x79728c593c39e0bcac8723d5fca73e5b3556c5ccc16b806f9d5669e095c7fd54) |
| Aynısı safeTransferFrom ile | NoDirectDeposit | NoDirectDeposit | GEÇTİ | eth_call |
| B, C'nin cüzdanındaki token'ı depositNFT ile kendi hesabına çekmeye çalışır (onay yok) | ERC721InsufficientApproval | ERC721InsufficientApproval | GEÇTİ | eth_call |
| Vault onaylıyken B, C'nin token'ını kendi hesabına depositNFT ile çeker | ERC721IncorrectOwner | ERC721IncorrectOwner | GEÇTİ | eth_call |
| C token #8'yi depositNFT ile geri koyar | ownerOf=vault, ownerAccount=5, holdings=[2,8] | ownerOf=vault, ownerAccount=5, holdings=[2,8] | GEÇTİ | [approve-C](https://explorer.testnet.chain.robinhood.com/tx/0x3a6177b5ea646627b10d1aeb424266db021e781d83b984e9f464e9001b7720d7)<br>[deposit-C](https://explorer.testnet.chain.robinhood.com/tx/0x41c038491d2c89c32e7907ef59fd6be325853f251fb6ec21d727071aea2f3769) |

İşlemler:

- execute TransferNft `transfer-B-to-C` — başarılı — gas 437808 — [0x8804cc8be33ba351a1e728ee5670b6af38a30e357b83535d5217a2db1b2521a6](https://explorer.testnet.chain.robinhood.com/tx/0x8804cc8be33ba351a1e728ee5670b6af38a30e357b83535d5217a2db1b2521a6)
- execute UnvaultNft `unvault-C` — başarılı — gas 439806 — [0xa7db19568b3f086f760597a8c946508d3ef8cc8320c2131ede720753b9c977e6](https://explorer.testnet.chain.robinhood.com/tx/0xa7db19568b3f086f760597a8c946508d3ef8cc8320c2131ede720753b9c977e6)
- transferFrom (revert) `6-direct-transfer-tx` — revert (beklenen) — gas 23350 — [0x79728c593c39e0bcac8723d5fca73e5b3556c5ccc16b806f9d5669e095c7fd54](https://explorer.testnet.chain.robinhood.com/tx/0x79728c593c39e0bcac8723d5fca73e5b3556c5ccc16b806f9d5669e095c7fd54)
- ERC721 approve `approve-C` — başarılı — gas 48746 — [0x3a6177b5ea646627b10d1aeb424266db021e781d83b984e9f464e9001b7720d7](https://explorer.testnet.chain.robinhood.com/tx/0x3a6177b5ea646627b10d1aeb424266db021e781d83b984e9f464e9001b7720d7)
- depositNFT `deposit-C` — başarılı — gas 149238 — [0x41c038491d2c89c32e7907ef59fd6be325853f251fb6ec21d727071aea2f3769](https://explorer.testnet.chain.robinhood.com/tx/0x41c038491d2c89c32e7907ef59fd6be325853f251fb6ec21d727071aea2f3769)

## 7. ETH çekme — GEÇTİ

A satış gelirinin tamamını EOA'sına çeker.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A vault bakiyesinin tamamını (470000000000000 wei, satış geliri) EOA'sına çeker | vault -470000000000000, cüzdan +470000000000000 - gas(3651420000000), totalBalances -470000000000000 | vault -470000000000000, cüzdan 466348580000000, totalBalances -470000000000000 | GEÇTİ | [withdraw-A](https://explorer.testnet.chain.robinhood.com/tx/0x29bcf990d97c7ec0a54f41940967fbec036b6d56e5733a9e6d44f5e2e48482e2) |

İşlemler:

- execute WithdrawEth `withdraw-A` — başarılı — gas 365142 — [0x29bcf990d97c7ec0a54f41940967fbec036b6d56e5733a9e6d44f5e2e48482e2](https://explorer.testnet.chain.robinhood.com/tx/0x29bcf990d97c7ec0a54f41940967fbec036b6d56e5733a9e6d44f5e2e48482e2)

## 8. Anahtar rotasyonu listing'leri öldürür — GEÇTİ

D listeler, sonra RotateKey (keyPopDigest kanıtı). Eski listing ölür, satın alma reddedilir, eski anahtar reddedilir, yeni anahtar çalışır.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| RotateKey, yeni anahtarın kanıtı başka amaç (RotateRecovery) için imzalanmış (eth_call, leaf 900) | execute false döner (op gövdesi BadSignature), anahtar değişmez | error=yok, sonuç=false | GEÇTİ | eth_call |
| D yeni anahtara döner (epoch 1, keyPopDigest kanıtı) | keyEpoch=1, nextLeaf=1, main.I=0x7fb45b368f0e9a1374309fc3e010c85d | keyEpoch=1, nextLeaf=1, main.I=0x7fb45b368f0e9a1374309fc3e010c85d | GEÇTİ | [rotate-D](https://explorer.testnet.chain.robinhood.com/tx/0x2d277cf5d7836d7ca8e00e3bbf7ab92d057f10b9e224f891b239fdd8abdebb3b) |
| Rotasyondan önceki listing #3 | isListingValid=false, listingGen 0 -> 1 | isListingValid=false, listingGen 0 -> 1 | GEÇTİ | [list-D-prerotate](https://explorer.testnet.chain.robinhood.com/tx/0xfa92a963587b12f1b749d42bc6fdaf8184fbd20f3b0e3ecb58466ced8fa09d13)<br>[rotate-D](https://explorer.testnet.chain.robinhood.com/tx/0x2d277cf5d7836d7ca8e00e3bbf7ab92d057f10b9e224f891b239fdd8abdebb3b) |
| E, rotasyon öncesi listing'i (#3) satın almaya çalışır | ListingInactive, tx reverted | eth_call: ListingInactive, tx reverted, gas 33570 | GEÇTİ | [8-buy-dead-tx](https://explorer.testnet.chain.robinhood.com/tx/0x2cbf39e18f8f7ac92e1b86bd5e239faf29f6c7b38ef0b0ec24a1e6369314a514) |
| Eski anahtarla yeni epoch digest'i (leaf 902) | BadSignature | BadSignature | GEÇTİ | eth_call |
| Eski anahtarla eski epoch digest'i (leaf 904) | BadSignature | BadSignature | GEÇTİ | eth_call |
| Yeni anahtarla token #7 yeniden listelenir | yeni listing geçerli, eski geçersiz | #4 valid=true, #3 valid=false | GEÇTİ | [list-D-newkey](https://explorer.testnet.chain.robinhood.com/tx/0xc4ac491cece4444b182a18d6105a3a559a21a80b6bcb9474762b0b75e33d4f1d) |

İşlemler:

- execute List `list-D-prerotate` — başarılı — gas 484430 — [0xfa92a963587b12f1b749d42bc6fdaf8184fbd20f3b0e3ecb58466ced8fa09d13](https://explorer.testnet.chain.robinhood.com/tx/0xfa92a963587b12f1b749d42bc6fdaf8184fbd20f3b0e3ecb58466ced8fa09d13)
- execute RotateKey `rotate-D` — başarılı — gas 711912 — [0x2d277cf5d7836d7ca8e00e3bbf7ab92d057f10b9e224f891b239fdd8abdebb3b](https://explorer.testnet.chain.robinhood.com/tx/0x2d277cf5d7836d7ca8e00e3bbf7ab92d057f10b9e224f891b239fdd8abdebb3b)
- buy (revert) `8-buy-dead-tx` — revert (beklenen) — gas 33570 — [0x2cbf39e18f8f7ac92e1b86bd5e239faf29f6c7b38ef0b0ec24a1e6369314a514](https://explorer.testnet.chain.robinhood.com/tx/0x2cbf39e18f8f7ac92e1b86bd5e239faf29f6c7b38ef0b0ec24a1e6369314a514)
- execute List `list-D-newkey` — başarılı — gas 455299 — [0xc4ac491cece4444b182a18d6105a3a559a21a80b6bcb9474762b0b75e33d4f1d](https://explorer.testnet.chain.robinhood.com/tx/0xc4ac491cece4444b182a18d6105a3a559a21a80b6bcb9474762b0b75e33d4f1d)

## 9. Cosigner: öneri + kabul — GEÇTİ

E, H cüzdanını önerir (SET_COSIGNER), H acceptCosigner ile kabul eder. Kabulden önce H op gönderemez, başka cüzdan kabul edemez; kabulden sonra eski listing ölür, eski cüzdan reddedilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| E, H cüzdanını cosigner olarak önerir | pendingCosigner=H, cosigner hâlâ E, listing hâlâ geçerli | pending=H, cosigner=E, listing valid=true | GEÇTİ | [propose-cosigner-E](https://explorer.testnet.chain.robinhood.com/tx/0xcbc7ccedac842c9534dd59f1c0935ecb376a25ff2932a063a9cfca5c914ea99f) |
| H, kabul etmeden E imzalı op gönderir | NotCosigner | NotCosigner | GEÇTİ | eth_call |
| B (önerilmeyen cüzdan) acceptCosigner çağırır | NotCosigner, tx reverted | eth_call: NotCosigner, tx reverted, gas 31215 | GEÇTİ | [9-wrong-accept-tx](https://explorer.testnet.chain.robinhood.com/tx/0xb9444d21e140ff9664b2097a1216014583cb53f8822eb4fd2c2895d8c81dbdd0) |
| H kabul eder | cosignerOf(E)=H, pendingCosigner=0, accountsOf(H) 7 içerir, listing #5 ölür (listingGen +1) | cosigner=H, pending=0x0000000000000000000000000000000000000000, accountsOf(H)=[9,7], valid=false, listingGen 0 -> 1 | GEÇTİ | [accept-cosigner-H](https://explorer.testnet.chain.robinhood.com/tx/0xdb8cfb6b6c2c7ff2ed715911c7d7182c7097d7d5d68a00ed20bb26852df5f120) |
| E'nin eski cüzdanı E imzalı op'u gönderir | NotCosigner, tx reverted | eth_call: NotCosigner, tx reverted, gas 125570 | GEÇTİ | [9-old-wallet-tx](https://explorer.testnet.chain.robinhood.com/tx/0xa424c3ee385da10154b2874f6606f309316bc783108a005274b8fc2d63d57961) |
| H cüzdanı + E'nin LMS anahtarı: token #4 yeniden listelenir | başarılı, listing geçerli | #6 valid=true | GEÇTİ | [list-E-via-H](https://explorer.testnet.chain.robinhood.com/tx/0x6d36de8fa97721937db46d8f056a4dbf6ee6beb5eb348dd58cc62996b5284b2b) |

İşlemler:

- execute List `list-E-precosigner` — başarılı — gas 480317 — [0xf02b4dcc3d967808a340dbdf39cc03435e86ad590a6696795659702303123c1b](https://explorer.testnet.chain.robinhood.com/tx/0xf02b4dcc3d967808a340dbdf39cc03435e86ad590a6696795659702303123c1b)
- execute SetCosigner (öneri) `propose-cosigner-E` — başarılı — gas 353654 — [0xcbc7ccedac842c9534dd59f1c0935ecb376a25ff2932a063a9cfca5c914ea99f](https://explorer.testnet.chain.robinhood.com/tx/0xcbc7ccedac842c9534dd59f1c0935ecb376a25ff2932a063a9cfca5c914ea99f)
- acceptCosigner (revert) `9-wrong-accept-tx` — revert (beklenen) — gas 31215 — [0xb9444d21e140ff9664b2097a1216014583cb53f8822eb4fd2c2895d8c81dbdd0](https://explorer.testnet.chain.robinhood.com/tx/0xb9444d21e140ff9664b2097a1216014583cb53f8822eb4fd2c2895d8c81dbdd0)
- acceptCosigner `accept-cosigner-H` — başarılı — gas 81042 — [0xdb8cfb6b6c2c7ff2ed715911c7d7182c7097d7d5d68a00ed20bb26852df5f120](https://explorer.testnet.chain.robinhood.com/tx/0xdb8cfb6b6c2c7ff2ed715911c7d7182c7097d7d5d68a00ed20bb26852df5f120)
- execute (revert) `9-old-wallet-tx` — revert (beklenen) — gas 125570 — [0xa424c3ee385da10154b2874f6606f309316bc783108a005274b8fc2d63d57961](https://explorer.testnet.chain.robinhood.com/tx/0xa424c3ee385da10154b2874f6606f309316bc783108a005274b8fc2d63d57961)
- execute List (H cüzdanından) `list-E-via-H` — başarılı — gas 472121 — [0x6d36de8fa97721937db46d8f056a4dbf6ee6beb5eb348dd58cc62996b5284b2b](https://explorer.testnet.chain.robinhood.com/tx/0x6d36de8fa97721937db46d8f056a4dbf6ee6beb5eb348dd58cc62996b5284b2b)

## 10. Kurtarma anahtarı rotasyonu ve recovery — GEÇTİ

F kurtarma anahtarını ROTATE_RECOVERY ile değiştirir. Eski kurtarma anahtarı reddedilir; yeni anahtarla recovery başlar (B gönderir), ana anahtar iptal eder. RECOVERY_DELAY 3 gün olduğu için finalize bu koşuda test edilemedi.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| F kurtarma anahtarını değiştirir (ROTATE_RECOVERY, keyPopDigest kanıtı) | recovery.I=0x5c1636a295e0b2626221f52a61d89c0a, recoveryNextLeaf=1 | recovery.I=0x5c1636a295e0b2626221f52a61d89c0a, recoveryNextLeaf=1 | GEÇTİ | [rotate-recovery-F](https://explorer.testnet.chain.robinhood.com/tx/0x3eecfda268af337f4be70729a2150e74b04cc104a64a5ff7be81ecee1c41608d) |
| Değiştirilen eski kurtarma anahtarıyla startRecovery (leaf 900) | BadSignature, tx reverted | eth_call: BadSignature, tx reverted, gas 632027 | GEÇTİ | [10-old-recovery-tx](https://explorer.testnet.chain.robinhood.com/tx/0xd570e593f678c433e945ed1870dbe2c43820aa3d2a907e1b040b2c1c04c818c6) |
| Yeni kurtarma anahtarı, süresi geçmiş deadline (leaf 900) | Expired | Expired | GEÇTİ | eth_call |
| F'nin yeni kurtarma anahtarıyla recovery başlar (leaf 1; B cüzdanı gönderir) | readyAt = blok zamanı + 259200s, newMain=0x45fcfcf52175945a8a9d21128d319b42 | readyAt fark=259200s, newMain=0x45fcfcf52175945a8a9d21128d319b42, recoveryNextLeaf=2 | GEÇTİ | [startrecovery-F](https://explorer.testnet.chain.robinhood.com/tx/0xaf82711e8c35fdd3a9a8abb1565d409687df05f393d5752bc3e56bcd7e73a99c) |
| Kullanılmış recovery imzasının tekrarı | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| Gecikme dolmadan finalizeRecovery (yeni cosigner F) | RecoveryNotReady | RecoveryNotReady | GEÇTİ | eth_call |
| İptalden sonra finalizeRecovery | NoRecovery | NoRecovery | GEÇTİ | eth_call |
| İptal edilen recovery'nin yeni ana anahtarıyla tekrar (leaf 902) | KeyAlreadyUsed | KeyAlreadyUsed | GEÇTİ | eth_call |
| F ana anahtarı recovery'yi iptal eder; son durum | readyAt=0, cosigner=F, epoch=0, recoveryNextLeaf=2 | readyAt=0, cosigner=F, epoch=0, recoveryNextLeaf=2 | GEÇTİ | [cancelrecovery-F](https://explorer.testnet.chain.robinhood.com/tx/0x1eb5e79a0aa067e4dc09c7f1cab6403aa10024997c9cfc7e631c8ffd1c8893cb) |

İşlemler:

- execute RotateRecovery `rotate-recovery-F` — başarılı — gas 646807 — [0x3eecfda268af337f4be70729a2150e74b04cc104a64a5ff7be81ecee1c41608d](https://explorer.testnet.chain.robinhood.com/tx/0x3eecfda268af337f4be70729a2150e74b04cc104a64a5ff7be81ecee1c41608d)
- startRecovery (revert) `10-old-recovery-tx` — revert (beklenen) — gas 632027 — [0xd570e593f678c433e945ed1870dbe2c43820aa3d2a907e1b040b2c1c04c818c6](https://explorer.testnet.chain.robinhood.com/tx/0xd570e593f678c433e945ed1870dbe2c43820aa3d2a907e1b040b2c1c04c818c6)
- startRecovery `startrecovery-F` — başarılı — gas 695366 — [0xaf82711e8c35fdd3a9a8abb1565d409687df05f393d5752bc3e56bcd7e73a99c](https://explorer.testnet.chain.robinhood.com/tx/0xaf82711e8c35fdd3a9a8abb1565d409687df05f393d5752bc3e56bcd7e73a99c)
- execute CancelRecovery `cancelrecovery-F` — başarılı — gas 335514 — [0x1eb5e79a0aa067e4dc09c7f1cab6403aa10024997c9cfc7e631c8ffd1c8893cb](https://explorer.testnet.chain.robinhood.com/tx/0x1eb5e79a0aa067e4dc09c7f1cab6403aa10024997c9cfc7e631c8ffd1c8893cb)

## 11. Uygulama kodu (G hesabı) — GEÇTİ

G'nin bütün işlemleri app/src/lib/session.ts fonksiyonlarıyla yapıldı (Web Worker, localStorage, import.meta.env ve /deployments fetch'i yerine süreç içi karşılıkları; uygulama dosyalarında değişiklik yok). Uygulama, başarısız olacak bir op'u imzalamadan önce reddeder (preflight). OpFailed'e uygulama üzerinden ancak yarışla (iki sekme, aynı anda iki çekim) ulaşılır: ikinci çekim leaf'i yakar, istemci o leaf'i tekrar kullanmayı reddeder.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| G hesabını uygulamanın kendi koduyla açar (session.openAccount, hesap 10) | cosigner=G, nextLeaf=1, main.I = betiğin bağımsız türettiği anahtar | cosigner=true, nextLeaf=1, main.I eşleşir=true | GEÇTİ | [app-open-G](https://explorer.testnet.chain.robinhood.com/tx/0xb164b8b29cde38284d40a495206d45897fe3aef84b793bf4011c2ce5fb8b6eee) |
| G, session.depositETH ile 0.0002 ETH yatırır | balance=0.0002 ETH | balance=200000000000000 | GEÇTİ | [app-deposit-G](https://explorer.testnet.chain.robinhood.com/tx/0xcb278de149a9358e92760849a0c004d8d101ded6afd4a4b1146857b5249ec65f) |
| session.execute: bakiyeden fazla çekim (0.0003, bakiye 0.0002) | imzalamadan önce reddedilir, leaf harcanmaz | "This would fail: Not enough balance in the PQ account. Nothing was signed."; nextLeaf 1 -> 1; yerel leaf kaydı 0 -> 0 | GEÇTİ | eth_call |
| İki eşzamanlı session.execute (her biri 0.00015 çeker, bakiye 0.0002) | biri başarılı; diğeri tx başarılı + OpFailed(InsufficientBalance), uygulama OpFailedError atar; bakiye 0.00005 | app-withdraw-1-G: leaf 1, tx success, OpFailed=yok; app-withdraw-2-G: leaf 2, tx success, OpFailed=InsufficientBalance; uygulama: ok / OpFailedError: The vault accepted the signature but the operation failed: Not enough balance in the PQ account. One-time key #2 is used up; nothing else changed.; bakiye 50000000000000 | GEÇTİ | [app-withdraw-1-G](https://explorer.testnet.chain.robinhood.com/tx/0xf47402e23ea47594148fa14e1bbe6f94c362762b45e78d2dd97a72b864df97cc)<br>[app-withdraw-2-G](https://explorer.testnet.chain.robinhood.com/tx/0x66408b5d3deabe63fc1a960f7e79e7bb9acb1ff36e65e1f543072cdfe3fadb13) |
| İstemci (keystore.claimLeaf, pq.signOp) OpFailed ile harcanan leaf 2'i tekrar kullanmayı reddeder | ikisi de hata, nextSafeLeaf > 2 | claimLeaf: "one-time key #2 was already used"; signOp: "one-time key #2 was already used"; nextSafeLeaf=3, zincir nextLeaf=3 | GEÇTİ | eth_call |
| Harcanan leaf 2'in imzası (aynı tx girdisi) tekrar gönderilir | BadLeaf, tx reverted | eth_call: BadLeaf, tx reverted, gas 125070 | GEÇTİ | [11-chain-refuses-tx](https://explorer.testnet.chain.robinhood.com/tx/0xd7e691e3ececa6b2e63df6eebbdb6fb90232f354e5b914611776d251dbcfbb07) |
| session.execute ile kalan 0.00005 ETH çekilir | harcanan leaf'ten büyük leaf, bakiye 0, cüzdan +0.00005 - gas | leaf 3, bakiye 0, cüzdan 46474250000000 (gas 3525750000000) | GEÇTİ | [app-withdraw-G](https://explorer.testnet.chain.robinhood.com/tx/0x263311d469d7aab0021606e5e7b1c68a1aee5726098923ee90dd2a09b8feee39) |

İşlemler:

- app: openAccount `app-open-G` — başarılı — gas 839223 — [0xb164b8b29cde38284d40a495206d45897fe3aef84b793bf4011c2ce5fb8b6eee](https://explorer.testnet.chain.robinhood.com/tx/0xb164b8b29cde38284d40a495206d45897fe3aef84b793bf4011c2ce5fb8b6eee)
- app: depositETH `app-deposit-G` — başarılı — gas 55833 — [0xcb278de149a9358e92760849a0c004d8d101ded6afd4a4b1146857b5249ec65f](https://explorer.testnet.chain.robinhood.com/tx/0xcb278de149a9358e92760849a0c004d8d101ded6afd4a4b1146857b5249ec65f)
- app: execute `app-withdraw-1-G` — başarılı — gas 348983 — [0xf47402e23ea47594148fa14e1bbe6f94c362762b45e78d2dd97a72b864df97cc](https://explorer.testnet.chain.robinhood.com/tx/0xf47402e23ea47594148fa14e1bbe6f94c362762b45e78d2dd97a72b864df97cc)
- app: execute `app-withdraw-2-G` — başarılı — gas 334836 — [0x66408b5d3deabe63fc1a960f7e79e7bb9acb1ff36e65e1f543072cdfe3fadb13](https://explorer.testnet.chain.robinhood.com/tx/0x66408b5d3deabe63fc1a960f7e79e7bb9acb1ff36e65e1f543072cdfe3fadb13)
- execute (revert) `11-chain-refuses-tx` — revert (beklenen) — gas 125070 — [0xd7e691e3ececa6b2e63df6eebbdb6fb90232f354e5b914611776d251dbcfbb07](https://explorer.testnet.chain.robinhood.com/tx/0xd7e691e3ececa6b2e63df6eebbdb6fb90232f354e5b914611776d251dbcfbb07)
- app: execute `app-withdraw-G` — başarılı — gas 352575 — [0x263311d469d7aab0021606e5e7b1c68a1aee5726098923ee90dd2a09b8feee39](https://explorer.testnet.chain.robinhood.com/tx/0x263311d469d7aab0021606e5e7b1c68a1aee5726098923ee90dd2a09b8feee39)

## 12. Uygulamanın okuma yolları — GEÇTİ

app/src/lib/session.ts, market.ts ve home.ts okuma fonksiyonlarının sonuçları doğrudan sözleşme okumalarıyla karşılaştırıldı.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| session.holdings (holdingsCount + holdingsPage) her hesap için holdingsOf ile aynı | 8/8 eşleşir | 8/8 eşleşir | GEÇTİ | eth_call |
| market.activeListings, 1..listingCount isListingValid taramasıyla aynı | [4,6] | [4,6] | GEÇTİ | eth_call |
| market.tokenState + tokenTraits, 7 token için zincirle aynı | hepsi eşleşir | hepsi eşleşir | GEÇTİ | eth_call |
| market.readCollection + home.mintedBy | totalMinted=8, official=true, mintedBy uygulama/zincir eşit | totalMinted=8, official=true, price=1400000000000000, A=3/3 B=2/2 C=1/1 D=1/1 H=0/0 | GEÇTİ | eth_call |
| market.activity satış satırları = Sold olayları | 1 | 1 (toplam 17 satır) | GEÇTİ | eth_call |
| session.accountsOfWallet(H): H'nin cosigner olduğu hesaplar | [9, 7] | [9,7] | GEÇTİ | eth_call |
| session.accountsOfWallet(E): cosigner devrinden sonra E cüzdanı | [] (hesap H'ye geçti) | [] | GEÇTİ | eth_call |

## 13. Hazine geliri ve süpürme — GEÇTİ

Hazine (hesap 1) gelirinin tamamı scripts/treasury-ops.ts ile deployer'a çekildi (sahip cüzdanına değil).

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| scripts/treasury-ops.ts withdraw <deployer> all: hazine gelirinin tamamı (11230000000000000 wei) deployer'a (leaf 0) | hazine 0, deployer +11230000000000000 - gas(3435700000000), OpFailed yok | hazine 0, deployer 11226564300000000, OpFailed=0; çıktı: tx 0x38b905a87536b055e8f466f6a71f756f794ce57b5ced3cf5640cd7b62ce0e5a2 \| withdrew 11230000000000000 wei to 0xaBb5585D7cF77feE095a57F55F899c537C929385 with leaf 0 | GEÇTİ | [treasury-sweep](https://explorer.testnet.chain.robinhood.com/tx/0x38b905a87536b055e8f466f6a71f756f794ce57b5ced3cf5640cd7b62ce0e5a2) |
| Hazinenin imzalı op'u başka cüzdandan (A) gönderilir | NotCosigner | NotCosigner | GEÇTİ | eth_call |

İşlemler:

- treasury-ops withdraw (execute WithdrawEth) `treasury-sweep` — başarılı — gas 343570 — [0x38b905a87536b055e8f466f6a71f756f794ce57b5ced3cf5640cd7b62ce0e5a2](https://explorer.testnet.chain.robinhood.com/tx/0x38b905a87536b055e8f466f6a71f756f794ce57b5ced3cf5640cd7b62ce0e5a2)

## 14. Leaf muhasebesi — GEÇTİ

Her hesap için LeafUsed olayları ve on-chain sayaçlar karşılaştırıldı.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A (hesap 3): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=6, recoveryNextLeaf=1 | nextLeaf=6, recoveryNextLeaf=1, epoch=0, ana leaf'ler [1,2,3,4,5], kurtarma [], OpFailed=1 | GEÇTİ | eth_call |
| B (hesap 4): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=2, recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=0, ana leaf'ler [1], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |
| C (hesap 5): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=2, recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=0, ana leaf'ler [1], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |
| D (hesap 6): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=2, recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=1, ana leaf'ler [1,2,1], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |
| E (hesap 7): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=4, recoveryNextLeaf=1 | nextLeaf=4, recoveryNextLeaf=1, epoch=0, ana leaf'ler [1,2,3], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |
| F (hesap 8): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=3, recoveryNextLeaf=2 | nextLeaf=3, recoveryNextLeaf=2, epoch=0, ana leaf'ler [1,2], kurtarma [1], OpFailed=0 | GEÇTİ | eth_call |
| G (hesap 10): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=4, recoveryNextLeaf=1 | nextLeaf=4, recoveryNextLeaf=1, epoch=0, ana leaf'ler [1,2,3], kurtarma [], OpFailed=1 | GEÇTİ | eth_call |
| H (hesap 9): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=1, recoveryNextLeaf=1 | nextLeaf=1, recoveryNextLeaf=1, epoch=0, ana leaf'ler [], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |
| Hazine (hesap 1): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=1, recoveryNextLeaf=0 | nextLeaf=1, recoveryNextLeaf=0, epoch=0, ana leaf'ler [0], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |

## Muhasebe değişmezi — GEÇTİ

Ana adımlardan sonra: tüm hesap bakiyeleri toplamı == totalBalances == vault'un ETH bakiyesi.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Bakiye tutarlılığı (mint) | sum(balance) == totalBalances == vault ETH | sum=11200000000000000 total=11200000000000000 held=11200000000000000 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (buy) | sum(balance) == totalBalances == vault ETH | sum=11700000000000000 total=11700000000000000 held=11700000000000000 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (withdraw) | sum(balance) == totalBalances == vault ETH | sum=11230000000000000 total=11230000000000000 held=11230000000000000 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (app) | sum(balance) == totalBalances == vault ETH | sum=11230000000000000 total=11230000000000000 held=11230000000000000 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (treasury-before) | sum(balance) == totalBalances == vault ETH | sum=11230000000000000 total=11230000000000000 held=11230000000000000 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (treasury) | sum(balance) == totalBalances == vault ETH | sum=0 total=0 held=0 | GEÇTİ | eth_call |

## 15. Son durum ve maliyet — GEÇTİ

Cüzdanlar deployer'a süpürüldükten sonra net harcama ve yönetici durumu.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Son durum: fabrika admin rolüne dokunulmadı | admin=deployer, pendingAdmin=sahip cüzdanı, launchesOpen=false | admin=deployer, pendingAdmin=sahip cüzdanı, launchesOpen=false | GEÇTİ | eth_call |
| Sahip cüzdanından gönderilen ya da ona giden test işlemi | yok | yok | GEÇTİ | eth_call |
| Net harcama: başlangıç - son (deployer + 8 cüzdan + vault'taki test/hazine bakiyesi) + hazineden süpürülen dış gelir (1400000000000000 wei) | = toplam gas ücreti 210115600000000 wei, < 0.02 ETH | 210115600000000 wei | GEÇTİ | eth_call |

## Temizlik — —

Test cüzdanlarındaki artan ETH deployer'a geri gönderildi.

İşlemler:

- eth transfer `sweep-A-1` — başarılı — gas 21000 — [0x8dd5a870ba2a29af15a3a9cfc63b5b14fd9507a3ba47231100d7e7f68e7b7f9c](https://explorer.testnet.chain.robinhood.com/tx/0x8dd5a870ba2a29af15a3a9cfc63b5b14fd9507a3ba47231100d7e7f68e7b7f9c)
- eth transfer `sweep-B-1` — başarılı — gas 21000 — [0x352b684bdb0535f5e927fa1c249674a62c32d789dafcd68280abcef5c62b7283](https://explorer.testnet.chain.robinhood.com/tx/0x352b684bdb0535f5e927fa1c249674a62c32d789dafcd68280abcef5c62b7283)
- eth transfer `sweep-C-1` — başarılı — gas 21000 — [0x1f86f631e9f283548f76ad82a70a0f213c185282854e69c0ba0d9a1c4ea3228b](https://explorer.testnet.chain.robinhood.com/tx/0x1f86f631e9f283548f76ad82a70a0f213c185282854e69c0ba0d9a1c4ea3228b)
- eth transfer `sweep-D-1` — başarılı — gas 21000 — [0x4c3ed1dfdaf2e349c8c29d7a0b22fa42ca53e79bf3dc1df287d1485cfdfb4fe5](https://explorer.testnet.chain.robinhood.com/tx/0x4c3ed1dfdaf2e349c8c29d7a0b22fa42ca53e79bf3dc1df287d1485cfdfb4fe5)
- eth transfer `sweep-E-1` — başarılı — gas 21000 — [0xa6e491d9bc49915c44cbc2842b7f66ca5f0b55948096a31f2743d5faa69405dd](https://explorer.testnet.chain.robinhood.com/tx/0xa6e491d9bc49915c44cbc2842b7f66ca5f0b55948096a31f2743d5faa69405dd)
- eth transfer `sweep-F-1` — başarılı — gas 21000 — [0xc9ca321b7da5dff3ad06db40fa9bde73dcc852f034b9e954c67b7430e8456215](https://explorer.testnet.chain.robinhood.com/tx/0xc9ca321b7da5dff3ad06db40fa9bde73dcc852f034b9e954c67b7430e8456215)
- eth transfer `sweep-G-1` — başarılı — gas 21000 — [0x389bd2bfc93836e629b98a5ba4420055af7434012e5436bc333ece1c35d4de38](https://explorer.testnet.chain.robinhood.com/tx/0x389bd2bfc93836e629b98a5ba4420055af7434012e5436bc333ece1c35d4de38)
- eth transfer `sweep-H-1` — başarılı — gas 21000 — [0x118291073e01cd8f2ad82d524f6f5d97786ebe01a1652330fb592530a78f0075](https://explorer.testnet.chain.robinhood.com/tx/0x118291073e01cd8f2ad82d524f6f5d97786ebe01a1652330fb592530a78f0075)

## Gas ve maliyet

Gas fiyatı koşu boyunca 0.01 gwei idi. Makbuzlardaki `gasUsedForL1` alanı bu testnette 0 geliyor (L1 veri ücreti yansımıyor); mainnet'te calldata'sı büyük işlemlerde (imzalı op ~2.5 KB, hesap açma ~5 KB) L1 bileşeni eklenecektir.

| İşlem tipi | Adet | Gas (min–maks) | Ortalama gas | Ortalama ücret (ETH) |
|---|---|---|---|---|
| ERC721 approve | 1 | 48746–48746 | 48746 | 0.00000048746 |
| acceptCosigner (revert) | 1 | 31215–31215 | 31215 | 0.00000031215 |
| acceptCosigner | 1 | 81042–81042 | 81042 | 0.00000081042 |
| app: depositETH | 1 | 55833–55833 | 55833 | 0.00000055833 |
| app: execute | 3 | 334836–352575 | 345464 | 0.000003454646666666 |
| app: openAccount | 1 | 839223–839223 | 839223 | 0.00000839223 |
| buy (revert) | 2 | 33570–47061 | 40315 | 0.000000403155 |
| buy | 1 | 182768–182768 | 182768 | 0.00000182768 |
| depositNFT | 1 | 149238–149238 | 149238 | 0.00000149238 |
| eth transfer | 16 | 21000–21000 | 21000 | 0.00000021 |
| execute (revert) | 8 | 124980–338164 | 176977 | 0.00000176977 |
| execute Cancel | 1 | 342426–342426 | 342426 | 0.00000342426 |
| execute CancelRecovery | 1 | 335514–335514 | 335514 | 0.00000335514 |
| execute List (H cüzdanından) | 1 | 472121–472121 | 472121 | 0.00000472121 |
| execute List (OpFailed) | 1 | 353602–353602 | 353602 | 0.00000353602 |
| execute List | 5 | 455299–493172 | 479534 | 0.000004795344 |
| execute RotateKey | 1 | 711912–711912 | 711912 | 0.00000711912 |
| execute RotateRecovery | 1 | 646807–646807 | 646807 | 0.00000646807 |
| execute SetCosigner (öneri) | 1 | 353654–353654 | 353654 | 0.00000353654 |
| execute TransferNft | 1 | 437808–437808 | 437808 | 0.00000437808 |
| execute UnvaultNft | 1 | 439806–439806 | 439806 | 0.00000439806 |
| execute WithdrawEth | 1 | 365142–365142 | 365142 | 0.00000365142 |
| mint (revert) | 2 | 28453–30725 | 29589 | 0.00000029589 |
| mint x1 | 2 | 312175–312175 | 312175 | 0.00000312175 |
| mint x2 | 1 | 489168–489168 | 489168 | 0.00000489168 |
| mint x3 | 1 | 544193–544193 | 544193 | 0.00000544193 |
| openAccount (revert) | 1 | 620546–620546 | 620546 | 0.00000620546 |
| openAccount | 7 | 805791–826752 | 814176 | 0.000008141764285714 |
| reveal() | 1 | 143091–143091 | 143091 | 0.00000143091 |
| setCreatorAllowed (revert) | 1 | 24116–24116 | 24116 | 0.00000024116 |
| startRecovery (revert) | 1 | 632027–632027 | 632027 | 0.00000632027 |
| startRecovery | 1 | 695366–695366 | 695366 | 0.00000695366 |
| transferFrom (revert) | 1 | 23350–23350 | 23350 | 0.0000002335 |
| treasury-ops withdraw (execute WithdrawEth) | 1 | 343570–343570 | 343570 | 0.0000034357 |

Toplam gas ücreti: **0.0002101156 ETH** (71 işlem).
Net harcama (başlangıçtaki deployer + 8 cüzdan bakiyesi eksi sondaki bakiyeler ve vault'ta kalanlar; hazineden süpürülen, testten gelmeyen gelir hariç): **0.0002101156 ETH**. Deployer: 0.03961739582 → 0.04078644022 ETH.
