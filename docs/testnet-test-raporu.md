# Qwaddle — Robinhood Chain Testnet Uçtan Uca Test Raporu (v4)

Tarih: 2026-12-07 · Ağ: Robinhood Chain testnet (chain id 46630) · Explorer: https://explorer.testnet.chain.robinhood.com

| Sözleşme | Adres |
|---|---|
| QwaddleVault (v4) | [0x36868f9f9ec643f7a4164896493bb5bb502dbba5](https://explorer.testnet.chain.robinhood.com/address/0x36868f9f9ec643f7a4164896493bb5bb502dbba5) |
| QwaddleFactory (v4) | [0x89479411ead06bf77ffc9b1a426e45ffbe7368b5](https://explorer.testnet.chain.robinhood.com/address/0x89479411ead06bf77ffc9b1a426e45ffbe7368b5) |
| Qwaddle Genesis (v4) | [0x94E665d3E68666aA8Fc223368B9Aa10ad8cf9530](https://explorer.testnet.chain.robinhood.com/address/0x94E665d3E68666aA8Fc223368B9Aa10ad8cf9530) |

Test hesapları (her biri ayrı EOA ve v4 için yeni üretilmiş rastgele LMS master'ları):

| Hesap | Vault hesap id | Cosigner cüzdanı (başlangıç) |
|---|---|---|
| A | 2 | [0xB21DF2A9B2A4a65f9Ade67eF33e610Ef37a80042](https://explorer.testnet.chain.robinhood.com/address/0xB21DF2A9B2A4a65f9Ade67eF33e610Ef37a80042) |
| B | 3 | [0x67A1e1eC430ce37242d49d06E268A0a7C91A8207](https://explorer.testnet.chain.robinhood.com/address/0x67A1e1eC430ce37242d49d06E268A0a7C91A8207) |
| C | 4 | [0x6dcDaC130ce2Ba994caF91C463Ed898d28420f2F](https://explorer.testnet.chain.robinhood.com/address/0x6dcDaC130ce2Ba994caF91C463Ed898d28420f2F) |
| D | 5 | [0x500b787e86cc6412cEBECd46462920FE15A83B5d](https://explorer.testnet.chain.robinhood.com/address/0x500b787e86cc6412cEBECd46462920FE15A83B5d) |
| E | 6 | [0x1DFb00cAA84a6E199d0125039fd40e1Cd98a9C2e](https://explorer.testnet.chain.robinhood.com/address/0x1DFb00cAA84a6E199d0125039fd40e1Cd98a9C2e) |
| F | 7 | [0x793C5E90FaaBC81F8b033FE1181eaf6ecFb7DfAe](https://explorer.testnet.chain.robinhood.com/address/0x793C5E90FaaBC81F8b033FE1181eaf6ecFb7DfAe) |
| G | 9 | [0x1E79B17935ea58f746f9f34B99ff566F3509FA79](https://explorer.testnet.chain.robinhood.com/address/0x1E79B17935ea58f746f9f34B99ff566F3509FA79) |
| H | 8 | [0x6D2bdF5338FB4d67a56496Ca4d1233c1d236896d](https://explorer.testnet.chain.robinhood.com/address/0x6D2bdF5338FB4d67a56496Ca4d1233c1d236896d) |
| Hazine | 1 | [0xaBb5585D7cF77feE095a57F55F899c537C929385](https://explorer.testnet.chain.robinhood.com/address/0xaBb5585D7cF77feE095a57F55F899c537C929385) |

**Özet:** 132/133 kontrol geçti. Zincire gönderilen işlem: 88 (beklenen revert: 19).

**Kalan kontroller:**

- `2-pending-list` D token #6'i mint eder ve hemen arkasından (aynı cüzdan, sıradaki nonce) listeler; mint L2 162021274, hedef L2 162021275, listeleme L2 162021276: beklenen listeleme hedef bloktan önce/hedef blokta, tx başarılı, OpFailed(NotRevealed), LeafUsed(1), listing yok, isRevealed(mint bloğu)=false, gerçekleşen tx success, OpFailed=yok, LeafUsed=1, Listed=1, activeListing=1, isRevealed(mint bloğu)=false, nextLeaf=2, beklenen token=6

Bu rapor **v4 dağıtımını** kapsar: trait rastgeleliği artık ArbSys L2 blok numarası ve hash'iyle çalışıyor (mint, `arbBlockNumber()+1` hedef bloğuna bağlanır; aynı L2 bloğundaki mint'ler bir batch'i paylaşır; batch hedef bloktan sonraki 256 L2 bloğu içinde bir kez saklanır, saklanmazsa yedek trait'leri alır). v1–v3 koşularının kısa özeti en alttaki "Geçmiş" bölümündedir.

## Yöntem

- Test `contracts/scripts/testnet-e2e.ts` ile (viem + `@qwaddle/pq-signer`) gerçek zincirde, Alchemy RPC üzerinden koşturuldu. Her imza gerçek bir LMS (RFC 8554, H10/W4) imzasıdır; digest'ler chain id 46630, canlı v4 vault adresi ve bir deadline içerir.
- 8 ayrı EOA ve 8 ayrı PQ hesabı (A–H). A–F önceki koşuların EOA'ları, G ve H v3 koşusunun EOA'larıdır; böylece cüzdanlarda kalan ETH önce kullanıldı (her birinde yalnızca ~0.0000104 ETH toz vardı, kalanı deployer gönderdi). Her hesap için **yeni** rastgele ana ve kurtarma master'ları üretildi; anahtarlar yalnızca izinleri 600 olan `~/.qwaddle-testnet/e2e-wallets-v4.json` dosyasında, durum `e2e-state-v4.json` dosyasında. Hiçbir anahtar ekrana basılmadı, repoya yazılmadı. v3 durum ve anahtar dosyalarına dokunulmadı; v3 sözleşmelerine işlem gönderilmedi.
- Beklenen her revert önce `eth_call` ile custom error adıyla doğrulandı; bunların 19'u ayrıca zincire gönderildi ve `status=reverted` olarak kaydedildi (tabloda tx bağlantısı olanlar).
- Leaf güvenliği: betik her (anahtar, leaf) çifti için imzalanan digest'i kaydeder ve aynı leaf ile farklı bir mesaj imzalamayı reddeder. Op gövdesine ulaşmaması gereken imzalar 900+ "yakma" leaf'leriyle atıldı.
- G hesabı uygulamanın kendi koduyla (`app/src/lib/session.ts`, `pq.ts`, `keystore.ts`, `signer.worker.ts`) yönetildi; tarayıcıya özgü parçalar (Web Worker, localStorage, `import.meta.env`, `/deployments` fetch'i) süreç içinde karşılandı.
- v4 Genesis için deployer cüzdanından 10 saniyede bir çalışan bir reveal keeper açıktı. Test sırasında keeper yalnızca bir `reveal()` gönderdi ([tx](https://explorer.testnet.chain.robinhood.com/tx/0xf481f0a1488401d700118c37028f4e9795626343cbe333cf04806c5d1f83177b)); diğer batch'leri testin kendi mint, transfer, listeleme ve `reveal()` işlemleri sakladı. Keeper deployer nonce'unu paylaştığı için betik deployer'dan gönderdiği işlemlerde nonce hatasında yeniden dener (gerek olmadı).
- Hazine geliri `scripts/treasury-ops.ts withdraw <deployer> all` ile **deployer'a** çekildi (iki kez: adım 13 ve ek deneme sonrası). Sahip cüzdanına (0x08b2…69b2) işlem gönderilmedi, o cüzdandan işlem yapılmadı. Fabrika admin rolüne dokunulmadı (admin = deployer, bekleyen admin = sahip cüzdanı, launch'lar kapalı; başta ve sonda doğrulandı).

## Bulgular ve gözlemler

Kontratlarda hata bulunmadı. 133 kontrolden 132'si geçti; kalan tek kontrol (`2-pending-list`) test düzeneğinin yarışı kaybetmesidir, aynı davranış ek denemede doğrulandı (aşağıda madde 1). Muhasebe değişmezi (bakiyeler toplamı = totalBalances = vault ETH bakiyesi) her adımda korundu.

| # | Önem | Konu | Açıklama |
|---|---|---|---|
| 1 | Bilgi (test düzeneği) | Bekleyen token'ı listeleme: ilk deneme yarışı kaybetti | İlk denemede D aynı cüzdandan, art arda iki nonce ile mint ve listeleme gönderdi. Mint L2 162021274'e, listeleme L2 162021276'ya düştü; hedef blok (162021275) geçtiği için vault önce seed'i sakladı ve listeleme **geçerli** oldu (bu doğru davranış: seed artık herkesçe biliniyor). Betik o listing'i hemen iptal etti. Ek denemede H, D'nin hesabına mint ederken D'nin cüzdanı aynı anda listeledi: listeleme hedef bloğa (L2 162022292) düştü ve vault `OpFailed(NotRevealed)` ile reddetti, leaf 3 yandı, listing oluşmadı ([mint](https://explorer.testnet.chain.robinhood.com/tx/0x43a23878a887caa23beca39d7a1f5e9796f59a6aca50882d2ea67144fc0567bf), [listeleme](https://explorer.testnet.chain.robinhood.com/tx/0x2d8ed6c7a1ac24aa67a8cef26cd1877c04777ecf919bcc7940f12b7a32b85b33)). Betik yanan leaf ile yeni mesaj imzalamayı reddetti, uygulamanın leaf seçicisi daha yüksek bir leaf verdi, zincir aynı imzanın tekrarını `BadLeaf` ile reddetti; batch saklandıktan sonra aynı token normal şekilde listelendi (sonra iptal edildi). Ek denemenin ilk turu (H'nin token #8 mint'i, [tx](https://explorer.testnet.chain.robinhood.com/tx/0x93fa0bead1aaf6c8bf6b86925a5eee8156a82e6337e530cbc8f9af3bf5f85eaa)) sayılmadı: D'nin cüzdanı önceki temizlikte süpürüldüğü için listeleme tx'i gas yetersizliğinden RPC'de reddedildi; o tur için imzalanan leaf kaydedildi ve hiç kullanılmadı. Not: `2-pending-guard` ve `2-pending-replay` kontrolleri ilk denemenin (geçerli listing oluşturan) leaf 1'i üzerindedir; NotRevealed ile yanan leaf için aynı kontroller `2b-guard` ve `2b-replay`'dir. |
| 2 | Bilgi | Reveal pratikte hızlı | C'nin mint'inden sonra hedef L2 bloğu, makbuz alındığında zaten oluşmuştu; o anda `traitsOf` hâlâ `NotRevealed`, `isRevealed` false idi. H'nin `reveal(10)` çağrısı batch'i sakladı; ikinci `reveal()` seed'i ve trait'leri değiştirmedi. Bu koşuda hiçbir batch 256 blok penceresini kaçırmadı (yedek trait yolu canlıda tetiklenmedi; yerel testlerde kapsanıyor). |
| 3 | Bilgi | Listeleme reddi yalnızca mint ve hedef blokta | Vault listelemeden önce seed'i saklamayı dener, bu yüzden `NotRevealed` reddi yalnızca mint bloğunda ve hedef blokta görülür. Bunu canlıda yakalamak için mint ve listelemenin aynı anda gönderilmesi gerekti (madde 1). Uygulama op'u imzalamadan önce `runOp` simülasyonu yaptığından normal kullanımda bu durumda leaf yakmaz. |
| 4 | Bilgi | Rotasyon bekleyen cosigner önerisini siler | D, B cüzdanını cosigner olarak önerdi; RotateKey sonrası `pendingCosigner` 0 oldu, B'nin `acceptCosigner` çağrısı zincirde `NotCosigner` ile revert etti. |
| 5 | Bilgi | Kurtarmanın tamamlanması canlıda test edilmedi | `RECOVERY_DELAY` 3 gün. Başlatma, erken tamamlama reddi, iptal ve iptal edilen anahtarın yeniden kullanılamaması canlıda doğrulandı; `finalizeRecovery`'nin başarılı yolu yalnızca yerel testlerde kapsanıyor. |
| 6 | Bilgi | Maliyet hesabında keeper | Net harcama hesabı deployer bakiyesini içerdiği için aynı sürede keeper'ın gönderdiği 1 `reveal()` ücreti (0.00000058319 ETH) de hesaba katıldı ve ayrıca gösterildi. İlk özet hesabında RPC'nin henüz güncellenmemiş bir bakiye döndürmesi yüzünden fark çıktı; özet birkaç saniye bekleyip yeniden hesaplandı ve tutarlı çıktı. |
| 7 | Bilgi | L1 ücreti | Bu testnette makbuzlardaki `gasUsedForL1` 0 geliyor. Mainnet'te imzalı her op (~2.5 KB calldata) ve hesap açma (~5 KB) için L1 veri ücreti eklenecek. |

## Son durum

- Vault hesapları: hazine 1; test hesapları A=2, B=3, C=4, D=5, E=6, F=7, H=8, G=9. Genesis'te 9 token mint edildi (hepsi bu testten: 7 ana akış + 2 ek deneme); başka kullanıcı mint'i yoktu.
- Açık listing'ler: #5 (D, token 6, 0.0008 ETH, rotasyondan sonra yeni anahtarla) ve #7 (E hesabı, token 3, 0.0009 ETH, cosigner devrinden sonra H cüzdanıyla). NFT'ler arayüz demosu için hesaplarda bırakıldı.
- E hesabının cosigner'ı H cüzdanı; D'nin anahtarı epoch 1, bekleyen cosigner önerisi yok; F'nin kurtarma anahtarı değişti, bekleyen recovery yok.
- Tüm test hesaplarının ve hazinenin vault bakiyesi 0. Test cüzdanlarındaki ETH deployer'a süpürüldü (her birinde ~0.0000104 ETH toz kaldı).
- **Toplam harcama yalnızca gas: 0.00025035549 ETH** (88 test işlemi) + keeper'ın 1 reveal()'ı 0.00000058319 ETH = **0.00025093868 ETH**. Mint ve satış için kullanılan ETH hazine süpürmeleri ve çekimlerle deployer'a döndü. Deployer bakiyesi 0.03336604092 → 0.03311510224 ETH.

## Geçmiş

- **v1** (vault `0xbe6cd289f96debfafa709908f20a75ca588daedf`): 97/97 kontrol geçti. Bulgu: anahtar rotasyonu açık listing'leri öldürmüyordu; v2'de düzeltildi.
- **v2** (vault `0xfe50c546331b55924966b32b98707bec89883591`): 103/103 kontrol geçti. Sonraki güvenlik incelemesi bu koşuların kapsamadığı sorunlar buldu (başarısız op'ta leaf'in yanmaması, deadline olmaması, kanıtların bağlanmaması, hazine anahtarının dağıtımlar arasında paylaşılması, vault'a düz transfer, mint anında görülebilen trait'ler); v3'te değişti.
- **v3** (vault `0x07595a9d1144a1e40d52b54269e39559881de890`): 123/123 kontrol geçti, 71 işlem, 0.00021 ETH gas. Bulgu: commit-reveal Solidity `block.number`/`blockhash()` kullanıyordu; Orbit zincirinde bunlar üst zincirin bloklarını izliyor. v4'te ArbSys L2 blok numarası ve hash'ine geçildi, saklanmamış token'ın listelenmesi ve vault'tan çıkarılması engellendi, `mintedTo` kaldırıldı, rotasyon bekleyen cosigner önerisini siler hale geldi. v3 sözleşmelerine ve durum dosyalarına bu koşuda dokunulmadı.


## 0. Fonlama — —

Önce cüzdanlarda önceki koşulardan kalan ETH kullanıldı (A–F: e2e-wallets.json, G ve H: v3 koşusunun EOA'ları); deployer yalnızca eksik kalanı gönderdi.

İşlemler:

- eth transfer `fund-A` — başarılı — gas 21000 — [0x2af430d2dc5dfbffcee05ed1ec36a2e4a84e7d7e7f15c59c3161d1db1c03d0ae](https://explorer.testnet.chain.robinhood.com/tx/0x2af430d2dc5dfbffcee05ed1ec36a2e4a84e7d7e7f15c59c3161d1db1c03d0ae)
- eth transfer `fund-B` — başarılı — gas 21000 — [0x83039d7d58c899f4675debd97586f960359456b7c93b770039dc41e3b952d7fa](https://explorer.testnet.chain.robinhood.com/tx/0x83039d7d58c899f4675debd97586f960359456b7c93b770039dc41e3b952d7fa)
- eth transfer `fund-C` — başarılı — gas 21000 — [0x038643d5c0029da80a04b043cc69b6effbe55056077de6ec4404b6734a905409](https://explorer.testnet.chain.robinhood.com/tx/0x038643d5c0029da80a04b043cc69b6effbe55056077de6ec4404b6734a905409)
- eth transfer `fund-D` — başarılı — gas 21000 — [0xeeacc86684173cd646fb3a20a7fd42ec75cdae8b474486d78128295f326203b8](https://explorer.testnet.chain.robinhood.com/tx/0xeeacc86684173cd646fb3a20a7fd42ec75cdae8b474486d78128295f326203b8)
- eth transfer `fund-E` — başarılı — gas 21000 — [0xec55ac88ea7b7e6e6a36152bc051096d129eb1ed01eef67bbcadabb7983ee02f](https://explorer.testnet.chain.robinhood.com/tx/0xec55ac88ea7b7e6e6a36152bc051096d129eb1ed01eef67bbcadabb7983ee02f)
- eth transfer `fund-F` — başarılı — gas 21000 — [0xd0c6e8c710e0bf378d92caf659c5d5f7d1c7e04e1e79da71b99ff7beaae9f932](https://explorer.testnet.chain.robinhood.com/tx/0xd0c6e8c710e0bf378d92caf659c5d5f7d1c7e04e1e79da71b99ff7beaae9f932)
- eth transfer `fund-G` — başarılı — gas 21000 — [0xe424f5f797912dcd3ddaf4431676bfc2c2a08bf1e8600da864168de44d85bba4](https://explorer.testnet.chain.robinhood.com/tx/0xe424f5f797912dcd3ddaf4431676bfc2c2a08bf1e8600da864168de44d85bba4)
- eth transfer `fund-H` — başarılı — gas 21000 — [0xc991580497ee82f76afd0f9fce159dbac1cb53addb7616574e887b15f3e74988](https://explorer.testnet.chain.robinhood.com/tx/0xc991580497ee82f76afd0f9fce159dbac1cb53addb7616574e887b15f3e74988)
- eth transfer `fund-H-retry-0` — başarılı — gas 21000 — [0xb6a02930d658f7441186c28a152578782b8bbecb1e28853891d897afd3a8a7a6](https://explorer.testnet.chain.robinhood.com/tx/0xb6a02930d658f7441186c28a152578782b8bbecb1e28853891d897afd3a8a7a6)
- eth transfer `fund-H-retry-2` — başarılı — gas 21000 — [0xad71d23e0f5dcb013a80decd867fbdcc4219f526c568bc06cbc8b488adbfaac4](https://explorer.testnet.chain.robinhood.com/tx/0xad71d23e0f5dcb013a80decd867fbdcc4219f526c568bc06cbc8b488adbfaac4)
- eth transfer `fund-D-retry-2` — başarılı — gas 21000 — [0x37af39142f2e289749efc69eee7d7a7195c66cbee002cda3809ed6cf5a06c165](https://explorer.testnet.chain.robinhood.com/tx/0x37af39142f2e289749efc69eee7d7a7195c66cbee002cda3809ed6cf5a06c165)

## 1. Hesap açma (yeni kanıt biçimi) — GEÇTİ

A–F ve H betikle, G uygulamanın kendi koduyla hesap açtı. Her hesap için yeni rastgele 32 baytlık ana ve kurtarma master'ları kullanıldı; ağaçlar v4 vault adresine bağlı. Her iki anahtar leaf 0 ile openPopDigest(ana, kurtarma, cosigner) imzalar.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| H'nin ana anahtar kanıtı, başka bir kurtarma anahtarı ve başka cosigner (B) ile | BadSignature | BadSignature | GEÇTİ | eth_call |
| A PQ hesap açar (hesap 2) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-A](https://explorer.testnet.chain.robinhood.com/tx/0x4e4af196cf5afe9ee217ed1c86c31b04ea748249cbb7a22a78b38864b301ee0a) |
| B PQ hesap açar (hesap 3) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-B](https://explorer.testnet.chain.robinhood.com/tx/0xe28726e4d83aa045a979590d92c91f42f582cbce3cc42215bc9afd44c8e13aef) |
| C PQ hesap açar (hesap 4) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-C](https://explorer.testnet.chain.robinhood.com/tx/0x4abda5b5f8522dd086e77f5b1d6aaa67f24a2de318f0d025c7cd810d8673cd03) |
| D PQ hesap açar (hesap 5) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-D](https://explorer.testnet.chain.robinhood.com/tx/0x28e9418e9e3482ed35676d4150684f00882385551c3e0e67e4d983187dd9a16a) |
| E PQ hesap açar (hesap 6) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-E](https://explorer.testnet.chain.robinhood.com/tx/0x0d09800a4ad95cbb34bde5b0e517905f97db914bd6f7a0e606a8eadd3aa134fc) |
| F PQ hesap açar (hesap 7) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-F](https://explorer.testnet.chain.robinhood.com/tx/0xe92f819d55364a8a02b155188bc6ea8b3961799f5b03affb8dc3a6cd0d0e0c9b) |
| H PQ hesap açar (hesap 8) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı | cosigner=true nextLeaf=1 rec=1 epoch=0 keyUsed=true | GEÇTİ | [open-H](https://explorer.testnet.chain.robinhood.com/tx/0x95d7c62afcf559233978a3e6506adbd375e5c87d8d59cc07acecbfeedd1d91f6) |
| B, A'nın (A cüzdanına bağlı) açılış kanıtlarını kendi cüzdanından gönderir | BadSignature | BadSignature | GEÇTİ | eth_call |
| Kayıtlı anahtarlarla tekrar hesap açma (A, aynı kanıtlar) | KeyAlreadyUsed, tx reverted | eth_call: KeyAlreadyUsed, tx reverted, gas 654074 | GEÇTİ | [1-reuse-key-tx](https://explorer.testnet.chain.robinhood.com/tx/0xebd3eb2af4ef99a52fe001e0eef5df29b8a94686f5d31b91a565cdf1ff7352c3) |

İşlemler:

- openAccount `open-A` — başarılı — gas 860268 — [0x4e4af196cf5afe9ee217ed1c86c31b04ea748249cbb7a22a78b38864b301ee0a](https://explorer.testnet.chain.robinhood.com/tx/0x4e4af196cf5afe9ee217ed1c86c31b04ea748249cbb7a22a78b38864b301ee0a)
- openAccount `open-B` — başarılı — gas 839271 — [0xe28726e4d83aa045a979590d92c91f42f582cbce3cc42215bc9afd44c8e13aef](https://explorer.testnet.chain.robinhood.com/tx/0xe28726e4d83aa045a979590d92c91f42f582cbce3cc42215bc9afd44c8e13aef)
- openAccount `open-C` — başarılı — gas 801558 — [0x4abda5b5f8522dd086e77f5b1d6aaa67f24a2de318f0d025c7cd810d8673cd03](https://explorer.testnet.chain.robinhood.com/tx/0x4abda5b5f8522dd086e77f5b1d6aaa67f24a2de318f0d025c7cd810d8673cd03)
- openAccount `open-D` — başarılı — gas 851826 — [0x28e9418e9e3482ed35676d4150684f00882385551c3e0e67e4d983187dd9a16a](https://explorer.testnet.chain.robinhood.com/tx/0x28e9418e9e3482ed35676d4150684f00882385551c3e0e67e4d983187dd9a16a)
- openAccount `open-E` — başarılı — gas 835086 — [0x0d09800a4ad95cbb34bde5b0e517905f97db914bd6f7a0e606a8eadd3aa134fc](https://explorer.testnet.chain.robinhood.com/tx/0x0d09800a4ad95cbb34bde5b0e517905f97db914bd6f7a0e606a8eadd3aa134fc)
- openAccount `open-F` — başarılı — gas 839283 — [0xe92f819d55364a8a02b155188bc6ea8b3961799f5b03affb8dc3a6cd0d0e0c9b](https://explorer.testnet.chain.robinhood.com/tx/0xe92f819d55364a8a02b155188bc6ea8b3961799f5b03affb8dc3a6cd0d0e0c9b)
- openAccount `open-H` — başarılı — gas 839235 — [0x95d7c62afcf559233978a3e6506adbd375e5c87d8d59cc07acecbfeedd1d91f6](https://explorer.testnet.chain.robinhood.com/tx/0x95d7c62afcf559233978a3e6506adbd375e5c87d8d59cc07acecbfeedd1d91f6)
- openAccount (revert) `1-reuse-key-tx` — revert (beklenen) — gas 654074 — [0xebd3eb2af4ef99a52fe001e0eef5df29b8a94686f5d31b91a565cdf1ff7352c3](https://explorer.testnet.chain.robinhood.com/tx/0xebd3eb2af4ef99a52fe001e0eef5df29b8a94686f5d31b91a565cdf1ff7352c3)

## 2. Mint, limitler ve commit-reveal — KALDI

Genesis mint'i (0.0014 ETH): B 2, A 3, D 1, C 1 adet. D, mint'inin hemen arkasından (sıradaki nonce, mint'ten önce imzalanmış op) token'ı listelemeye çalışır: hedef blok geçmeden listeleme NotRevealed ile reddedilmeli ve leaf yanmalı. A'nın 4. mint'i (cüzdan limiti) reddedilmeli; limit gönderen cüzdan başınadır (mintedBy). C'nin mint'i commit-reveal için en son yapıldı: hedef L2 bloğundan önce NotRevealed, sonra reveal() ile seed saklanır ve bir daha değişmez. Not: v4 için ayrıca bir reveal keeper (deployer cüzdanı, 10 sn'de bir) çalışıyor; bekleyen batch'leri o da saklayabilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Eksik ödeme (B, 1 adet, 0.0013 ETH) | WrongPayment | WrongPayment | GEÇTİ | eth_call |
| Fazla ödeme (B, 1 adet, 0.0015 ETH) | WrongPayment | WrongPayment | GEÇTİ | eth_call |
| D token #6'i mint eder ve hemen arkasından (aynı cüzdan, sıradaki nonce) listeler; mint L2 162021274, hedef L2 162021275, listeleme L2 162021276 | listeleme hedef bloktan önce/hedef blokta, tx başarılı, OpFailed(NotRevealed), LeafUsed(1), listing yok, isRevealed(mint bloğu)=false | tx success, OpFailed=yok, LeafUsed=1, Listed=1, activeListing=1, isRevealed(mint bloğu)=false, nextLeaf=2, beklenen token=6 | KALDI | [mint-D](https://explorer.testnet.chain.robinhood.com/tx/0xfe2f730a41c5a9694b64793389e31009abafb00243031662e9dc90ae50c3abed)<br>[list-D-pending](https://explorer.testnet.chain.robinhood.com/tx/0xec7d4cdf7dc75ac686db47c4ca9538ff563be2a31bf75efdd849e1c47a078c70) |
| Yakılan leaf 1 ile yeni bir mesaj (aynı token, başka fiyat) imzalanmak istenir; uygulamanın leaf seçicisi (keystore.nextSafeLeaf) | betik: LEAF REUSE BLOCKED; uygulama > 1 | betik: LEAF REUSE BLOCKED; uygulama: 18 (zincir nextLeaf 2) | GEÇTİ | eth_call |
| NotRevealed ile yakılan leaf 1 imzasının aynen tekrarı | BadLeaf, tx reverted | eth_call: BadLeaf, tx reverted, gas 125600 | GEÇTİ | [2-pending-replay-tx](https://explorer.testnet.chain.robinhood.com/tx/0x98f33e57a3ac65e55851b1b15cf796c8bd9dad5a1deb95aa6dc42de690d30abc) |
| A'nın 4. mint'i (cüzdan başı 3) | WalletLimit, tx reverted | eth_call: WalletLimit, tx reverted, gas 28453 | GEÇTİ | [2-walletlimit-tx](https://explorer.testnet.chain.robinhood.com/tx/0x243e2f10051ea8268b1710e9826ebf841310036a6eaaead45284204ba0722a03) |
| C'nin token #7'i: mint bloğunda (L2 162021294, Solidity block.number 12286753) traitsOf / seedOf / tokenURI / isRevealed | NotRevealed / NotRevealed / NotRevealed / false | NotRevealed / NotRevealed / NotRevealed / false | GEÇTİ | [mint-C](https://explorer.testnet.chain.robinhood.com/tx/0x30dcd1d8d9a0cb9cf44bfbb38c4a69a515df49d7aa6b9d4657188a193ee8afac) |
| Hedef blok (L2 162021295) oluştu, reveal() çağrılmadı: traitsOf(#7) | NotRevealed (seed henüz saklanmadı) | NotRevealed, isRevealed=false (0s until L2 block 162021295) | GEÇTİ | [mint-C](https://explorer.testnet.chain.robinhood.com/tx/0x30dcd1d8d9a0cb9cf44bfbb38c4a69a515df49d7aa6b9d4657188a193ee8afac) |
| H (mint etmeyen herhangi biri) reveal(10) çağırır | revealedBatches=4, batch seed saklı (missed=false), isRevealed=true, traitsOf okunur | H'nin tx'indeki Revealed: batch 3 (ilk token 7); revealedBatches 3 -> 4; seed=0xe312f2ec…, missed=false, isRevealed=true; traits=[0,2,0,4,6,4,1,1,8,6] | GEÇTİ | [reveal-H](https://explorer.testnet.chain.robinhood.com/tx/0x0daadcef62e42ad1eb16beca936d525f737ed471dcc22a145aae039b55e5d265) |
| İkinci reveal() sonrası seed ve trait'ler | değişmez | seed aynı=true; traits aynı=true | GEÇTİ | [reveal-H-again](https://explorer.testnet.chain.robinhood.com/tx/0x36be448b13b26ec7574ccd824c607d62545b3df38c5312ac1330d80170d2ad79) |
| A: 3 mint (token 3,4,5) | holdings=[3,4,5], ownerOf=vault, ownerAccount=2, mintedBy=3 | holdings=[3,4,5], ownerOf=vault, ownerAccount=2, mintedBy=3 | GEÇTİ | [mint-A](https://explorer.testnet.chain.robinhood.com/tx/0x795c9f3c2f290a6e48975e082a1b20e194032d17935b095b5a7cdf22807a6cbe) |
| B: 2 mint (token 1,2) | holdings=[1,2], ownerOf=vault, ownerAccount=3, mintedBy=2 | holdings=[1,2], ownerOf=vault, ownerAccount=3, mintedBy=2 | GEÇTİ | [mint-B](https://explorer.testnet.chain.robinhood.com/tx/0x6204cae3726faf4648059046b1f7a0d37db008e481fa16687aaa15df3740b057) |
| C: 1 mint (token 7) | holdings=[7], ownerOf=vault, ownerAccount=4, mintedBy=1 | holdings=[7], ownerOf=vault, ownerAccount=4, mintedBy=1 | GEÇTİ | [mint-C](https://explorer.testnet.chain.robinhood.com/tx/0x30dcd1d8d9a0cb9cf44bfbb38c4a69a515df49d7aa6b9d4657188a193ee8afac) |
| D: 1 mint (token 6) | holdings=[6], ownerOf=vault, ownerAccount=5, mintedBy=1 | holdings=[6], ownerOf=vault, ownerAccount=5, mintedBy=1 | GEÇTİ | [mint-D](https://explorer.testnet.chain.robinhood.com/tx/0xfe2f730a41c5a9694b64793389e31009abafb00243031662e9dc90ae50c3abed) |
| totalMinted artışı | +7 | 0 -> 7 | GEÇTİ | eth_call |
| Hazine (hesap 1, Genesis'in creator'ı) mint gelirinin tamamını alır | +9800000000000000 wei (ücret 245000000000000 + creator 9555000000000000) | +9800000000000000 wei | GEÇTİ | eth_call |
| tokenURI(3) eth_call | base64 JSON + SVG + trait'ler | name="Qwaddle Genesis #3", svg 24466 bayt, 10 trait: Background=Under the Ice; Body=Rockhopper; Belly=Plain; Feet=Pink; Neck=Fur Collar; Charm=Medal of Waddle; Eyes=Bright; Beak=Fish Tail; Headwear=Crystal Crest; Held Item=Expedition Flag | GEÇTİ | eth_call |
| Deneme 2: H, D'nin hesabına token #9 mint eder, D'nin cüzdanı aynı anda listeler (mint L2 162022291, hedef L2 162022292, listeleme L2 162022292, aynı blokta sıra -) | listeleme mint'ten sonra ve en geç hedef blokta, tx başarılı, OpFailed(NotRevealed), LeafUsed(3), listing yok | tx success, OpFailed=NotRevealed, LeafUsed=3, Listed=0, isRevealed(mint bloğu)=false, nextLeaf=4, beklenen token=9 | GEÇTİ | [mint-H-for-D-2](https://explorer.testnet.chain.robinhood.com/tx/0x43a23878a887caa23beca39d7a1f5e9796f59a6aca50882d2ea67144fc0567bf)<br>[list-D-pending-2](https://explorer.testnet.chain.robinhood.com/tx/0x2d8ed6c7a1ac24aa67a8cef26cd1877c04777ecf919bcc7940f12b7a32b85b33) |
| NotRevealed ile yakılan leaf 3 ile yeni bir mesaj (aynı token, başka fiyat) imzalanmak istenir; uygulamanın leaf seçicisi (keystore.nextSafeLeaf) | betik: LEAF REUSE BLOCKED; uygulama > 3 | betik: LEAF REUSE BLOCKED; uygulama: 20 (zincir nextLeaf 4) | GEÇTİ | eth_call |
| NotRevealed ile yakılan leaf 3 imzasının aynen tekrarı | BadLeaf, tx reverted | eth_call: BadLeaf, tx reverted, gas 125660 | GEÇTİ | [2b-replay-tx](https://explorer.testnet.chain.robinhood.com/tx/0x9bfab09c8a277af99d14b9177320af5d265029f492d11b2ee47e5e5033f6244c) |
| Batch saklandıktan sonra aynı token #9 listelenir | isRevealed=true, listing geçerli | isRevealed=true, #8 valid=true | GEÇTİ | [list-D-after-reveal-2](https://explorer.testnet.chain.robinhood.com/tx/0xba071cdcd35b30c0728bebd528f7298960988c615a1f48913a95d0bf5df6d336) |

İşlemler:

- mint x2 `mint-B` — başarılı — gas 465667 — [0x6204cae3726faf4648059046b1f7a0d37db008e481fa16687aaa15df3740b057](https://explorer.testnet.chain.robinhood.com/tx/0x6204cae3726faf4648059046b1f7a0d37db008e481fa16687aaa15df3740b057)
- mint x3 `mint-A` — başarılı — gas 544828 — [0x795c9f3c2f290a6e48975e082a1b20e194032d17935b095b5a7cdf22807a6cbe](https://explorer.testnet.chain.robinhood.com/tx/0x795c9f3c2f290a6e48975e082a1b20e194032d17935b095b5a7cdf22807a6cbe)
- mint x1 `mint-D` — başarılı — gas 295492 — [0xfe2f730a41c5a9694b64793389e31009abafb00243031662e9dc90ae50c3abed](https://explorer.testnet.chain.robinhood.com/tx/0xfe2f730a41c5a9694b64793389e31009abafb00243031662e9dc90ae50c3abed)
- execute List (OpFailed) `list-D-pending` — başarılı — gas 527315 — [0xec7d4cdf7dc75ac686db47c4ca9538ff563be2a31bf75efdd849e1c47a078c70](https://explorer.testnet.chain.robinhood.com/tx/0xec7d4cdf7dc75ac686db47c4ca9538ff563be2a31bf75efdd849e1c47a078c70)
- execute Cancel `cancel-D-pending` — başarılı — gas 350736 — [0xc8ffd0d85349a72b829daab0c9362ace0348a5fbb729fb3ddba7efce8a3d309c](https://explorer.testnet.chain.robinhood.com/tx/0xc8ffd0d85349a72b829daab0c9362ace0348a5fbb729fb3ddba7efce8a3d309c)
- execute (revert) `2-pending-replay-tx` — revert (beklenen) — gas 125600 — [0x98f33e57a3ac65e55851b1b15cf796c8bd9dad5a1deb95aa6dc42de690d30abc](https://explorer.testnet.chain.robinhood.com/tx/0x98f33e57a3ac65e55851b1b15cf796c8bd9dad5a1deb95aa6dc42de690d30abc)
- mint (revert) `2-walletlimit-tx` — revert (beklenen) — gas 28453 — [0x243e2f10051ea8268b1710e9826ebf841310036a6eaaead45284204ba0722a03](https://explorer.testnet.chain.robinhood.com/tx/0x243e2f10051ea8268b1710e9826ebf841310036a6eaaead45284204ba0722a03)
- mint x1 `mint-C` — başarılı — gas 266527 — [0x30dcd1d8d9a0cb9cf44bfbb38c4a69a515df49d7aa6b9d4657188a193ee8afac](https://explorer.testnet.chain.robinhood.com/tx/0x30dcd1d8d9a0cb9cf44bfbb38c4a69a515df49d7aa6b9d4657188a193ee8afac)
- reveal() `reveal-H` — başarılı — gas 58237 — [0x0daadcef62e42ad1eb16beca936d525f737ed471dcc22a145aae039b55e5d265](https://explorer.testnet.chain.robinhood.com/tx/0x0daadcef62e42ad1eb16beca936d525f737ed471dcc22a145aae039b55e5d265)
- reveal() (yine) `reveal-H-again` — başarılı — gas 27266 — [0x36be448b13b26ec7574ccd824c607d62545b3df38c5312ac1330d80170d2ad79](https://explorer.testnet.chain.robinhood.com/tx/0x36be448b13b26ec7574ccd824c607d62545b3df38c5312ac1330d80170d2ad79)
- mint x1 (deneme 1: D cüzdanında gas kalmadığı için listeleme gönderilemedi) `mint-H-for-D-0` — başarılı — gas 283627 — [0x93fa0bead1aaf6c8bf6b86925a5eee8156a82e6337e530cbc8f9af3bf5f85eaa](https://explorer.testnet.chain.robinhood.com/tx/0x93fa0bead1aaf6c8bf6b86925a5eee8156a82e6337e530cbc8f9af3bf5f85eaa)
- mint x1 `mint-H-for-D-2` — başarılı — gas 232327 — [0x43a23878a887caa23beca39d7a1f5e9796f59a6aca50882d2ea67144fc0567bf](https://explorer.testnet.chain.robinhood.com/tx/0x43a23878a887caa23beca39d7a1f5e9796f59a6aca50882d2ea67144fc0567bf)
- execute List (bekleyen token) `list-D-pending-2` — başarılı — gas 382653 — [0x2d8ed6c7a1ac24aa67a8cef26cd1877c04777ecf919bcc7940f12b7a32b85b33](https://explorer.testnet.chain.robinhood.com/tx/0x2d8ed6c7a1ac24aa67a8cef26cd1877c04777ecf919bcc7940f12b7a32b85b33)
- execute (revert) `2b-replay-tx` — revert (beklenen) — gas 125660 — [0x9bfab09c8a277af99d14b9177320af5d265029f492d11b2ee47e5e5033f6244c](https://explorer.testnet.chain.robinhood.com/tx/0x9bfab09c8a277af99d14b9177320af5d265029f492d11b2ee47e5e5033f6244c)
- execute List `list-D-after-reveal-2` — başarılı — gas 546271 — [0xba071cdcd35b30c0728bebd528f7298960988c615a1f48913a95d0bf5df6d336](https://explorer.testnet.chain.robinhood.com/tx/0xba071cdcd35b30c0728bebd528f7298960988c615a1f48913a95d0bf5df6d336)
- execute Cancel `cancel-D-after-reveal-2` — başarılı — gas 363928 — [0x40c5092b1914d0fb4cc796057ca7379e5640e5bd299e36b8ec6c2c4bfeb41d81](https://explorer.testnet.chain.robinhood.com/tx/0x40c5092b1914d0fb4cc796057ca7379e5640e5bd299e36b8ec6c2c4bfeb41d81)

## 3. Listeleme ve satın alma — GEÇTİ

A token'ını LMS imzası ve 30 dk deadline ile 0.0005 ETH'ye listeler, E kendi cüzdanından satın alır. Satıcı payı, hazine (ücret + royalty) ve NFT hareketi wei düzeyinde kontrol edildi.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A token #3'i 0.0005 ETH'ye listeler (listing 2, leaf 1, deadline +30 dk) | isListingValid=true | isListingValid=true | GEÇTİ | [list-X](https://explorer.testnet.chain.robinhood.com/tx/0x033e5e02bb37e7f85f81a5c82e12afbd66185bac35333cf8f88f35637672e91a) |
| Fazla msg.value ile satın alma (0.0006) | WrongPrice | WrongPrice | GEÇTİ | eth_call |
| Eksik msg.value ile satın alma (0.0004) | WrongPrice, tx reverted | eth_call: WrongPrice, tx reverted, gas 47061 | GEÇTİ | [3-price-low-tx](https://explorer.testnet.chain.robinhood.com/tx/0xe48f28a64a7966a9f5cfdfd54b6897cb30882af8ced11dcc828d0b35a6dc85ea) |
| A'nın vault bakiyesi | +470000000000000 wei (fiyat - %1 ücret - %5 royalty) | +470000000000000 wei | GEÇTİ | [buy-X](https://explorer.testnet.chain.robinhood.com/tx/0x54c8d5e64afcd2220db7a24f0ea61d69488193d36de75661f1ca308f5d9379cf) |
| Hazine ücret + royalty alır | +30000000000000 wei | +30000000000000 wei | GEÇTİ | [buy-X](https://explorer.testnet.chain.robinhood.com/tx/0x54c8d5e64afcd2220db7a24f0ea61d69488193d36de75661f1ca308f5d9379cf) |
| NFT #3 E'nin hesabına geçer, listing kapanır | ownerAccount=6, E'de var, A'da yok, isListingValid=false | ownerAccount=6, E=[3], A=[4,5], valid=false | GEÇTİ | [buy-X](https://explorer.testnet.chain.robinhood.com/tx/0x54c8d5e64afcd2220db7a24f0ea61d69488193d36de75661f1ca308f5d9379cf) |

İşlemler:

- execute List `list-X` — başarılı — gas 508332 — [0x033e5e02bb37e7f85f81a5c82e12afbd66185bac35333cf8f88f35637672e91a](https://explorer.testnet.chain.robinhood.com/tx/0x033e5e02bb37e7f85f81a5c82e12afbd66185bac35333cf8f88f35637672e91a)
- buy (revert) `3-price-low-tx` — revert (beklenen) — gas 47061 — [0xe48f28a64a7966a9f5cfdfd54b6897cb30882af8ced11dcc828d0b35a6dc85ea](https://explorer.testnet.chain.robinhood.com/tx/0xe48f28a64a7966a9f5cfdfd54b6897cb30882af8ced11dcc828d0b35a6dc85ea)
- buy `buy-X` — başarılı — gas 189201 — [0x54c8d5e64afcd2220db7a24f0ea61d69488193d36de75661f1ca308f5d9379cf](https://explorer.testnet.chain.robinhood.com/tx/0x54c8d5e64afcd2220db7a24f0ea61d69488193d36de75661f1ca308f5d9379cf)

## 4. Saldırılar — GEÇTİ

Her biri reddedilmeli. Önce eth_call ile custom error adı doğrulandı; işaretli olanlar ayrıca zincire gönderildi ve revert etti.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A'nın gerçek imzası, opData'da fiyat 0.0005 -> 0.0000001 değiştirilmiş | BadSignature, tx reverted | eth_call: BadSignature, tx reverted, gas 334172 | GEÇTİ | [4-tamper-price-tx](https://explorer.testnet.chain.robinhood.com/tx/0xf64ba2f7d0ebe6c1a2165e81c0bfece2033244a0d4b3f586f1807f025d35252c) |
| A'nın gerçek imzası, deadline +1 gün uzatılmış | BadSignature | BadSignature | GEÇTİ | eth_call |
| A'nın imzasında tek bir hex hanesi değiştirilmiş | BadSignature | BadSignature | GEÇTİ | eth_call |
| Aynı imza/veri başka op tipiyle (List imzası TransferNft olarak) | BadSignature | BadSignature | GEÇTİ | eth_call |
| B, A'nın geçerli imzalı op'unu kendi cüzdanından gönderir | NotCosigner, tx reverted | eth_call: NotCosigner, tx reverted, gas 125570 | GEÇTİ | [4-notcosigner-tx](https://explorer.testnet.chain.robinhood.com/tx/0xb5565ac0cab42a9fbd293fa2896eac859a0d9818d97ef1d3ee2215f35a54cc62) |
| A'nın imzası B'nin hesap id'siyle (B cüzdanından) | BadSignature | BadSignature | GEÇTİ | eth_call |
| A'nın zincire inmiş list imzasının aynen tekrarı | BadLeaf, tx reverted | eth_call: BadLeaf, tx reverted, gas 125570 | GEÇTİ | [4-replay-tx](https://explorer.testnet.chain.robinhood.com/tx/0x730ee91381438a3078fc8f02baebe4fc4938496c3055014fad15638e6e22e0be) |
| Kullanılmış leaf'in imzası başka op'a taşınır (withdraw) | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| Leaf 0 (hesap açılış kanıtı) ile op | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| Süresi geçmiş deadline (blok zamanı - 60 s, leaf 900) | Expired, tx reverted | eth_call: Expired, tx reverted, gas 124950 | GEÇTİ | [4-expired-tx](https://explorer.testnet.chain.robinhood.com/tx/0x06f7fbb91c750ad1284000d1935c068acf56ee75b839e248515664c009345e96) |
| Sahte imza (doğru biçim, rastgele hash'ler, leaf 52) | BadSignature, tx reverted | eth_call: BadSignature, tx reverted, gas 325597 | GEÇTİ | [4-forged-tx](https://explorer.testnet.chain.robinhood.com/tx/0x2e67bf2420f5eacb7f2ce370070607eea3ba82f9fcf5626ce491398843377da7) |
| Sahte imzalı tx sonrası A'nın nextLeaf'i | 2 (değişmez) | 2 | GEÇTİ | eth_call |
| chainId 31337 için imza (leaf 902) | BadSignature | BadSignature | GEÇTİ | eth_call |
| Başka vault adresi (v3 vault) için imza (leaf 904) | BadSignature | BadSignature | GEÇTİ | eth_call |
| keyEpoch+1 için imza (leaf 906) | BadSignature | BadSignature | GEÇTİ | eth_call |
| B, A'nın token #4'sini kendi hesabından listeler (eth_call, leaf 900) | execute false döner (op gövdesi NotHolder ile düşer), NFT yerinde | error=yok, sonuç=false, ownerAccount=2 | GEÇTİ | eth_call |
| B, A'nın token #4'sini kendi cüzdanına çıkarır (eth_call, leaf 902) | execute false döner (op gövdesi NotHolder ile düşer), NFT yerinde | error=yok, sonuç=false, ownerAccount=2 | GEÇTİ | eth_call |
| Koleksiyon olmayan çağıran recordMint | NotCollection | NotCollection | GEÇTİ | eth_call |
| Admin olmayan setCreatorAllowed | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| Admin olmayan openLaunches | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| Bekleyen admin olmayan cüzdan acceptAdmin | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| Allowlist dışı cüzdan createCollection | LaunchesClosed | LaunchesClosed | GEÇTİ | eth_call |
| Admin olmayan setCreatorAllowed zincirde | NotAdmin, tx reverted | eth_call: NotAdmin, tx reverted, gas 24116 | GEÇTİ | [4-allow-onchain-tx](https://explorer.testnet.chain.robinhood.com/tx/0xa1bed1044f48cf7bb27b0a5dac1f006dc491f0cb58456ae31d3658bbce611e91) |
| Fabrika durumu değişmedi | admin=deployer, pendingAdmin=sahip cüzdanı, launchesOpen=false, allowedCreator(A)=false | admin=deployer, pendingAdmin=sahip cüzdanı, launchesOpen=false, allowed=false | GEÇTİ | eth_call |

İşlemler:

- execute (revert) `4-tamper-price-tx` — revert (beklenen) — gas 334172 — [0xf64ba2f7d0ebe6c1a2165e81c0bfece2033244a0d4b3f586f1807f025d35252c](https://explorer.testnet.chain.robinhood.com/tx/0xf64ba2f7d0ebe6c1a2165e81c0bfece2033244a0d4b3f586f1807f025d35252c)
- execute (revert) `4-notcosigner-tx` — revert (beklenen) — gas 125570 — [0xb5565ac0cab42a9fbd293fa2896eac859a0d9818d97ef1d3ee2215f35a54cc62](https://explorer.testnet.chain.robinhood.com/tx/0xb5565ac0cab42a9fbd293fa2896eac859a0d9818d97ef1d3ee2215f35a54cc62)
- execute (revert) `4-replay-tx` — revert (beklenen) — gas 125570 — [0x730ee91381438a3078fc8f02baebe4fc4938496c3055014fad15638e6e22e0be](https://explorer.testnet.chain.robinhood.com/tx/0x730ee91381438a3078fc8f02baebe4fc4938496c3055014fad15638e6e22e0be)
- execute (revert) `4-expired-tx` — revert (beklenen) — gas 124950 — [0x06f7fbb91c750ad1284000d1935c068acf56ee75b839e248515664c009345e96](https://explorer.testnet.chain.robinhood.com/tx/0x06f7fbb91c750ad1284000d1935c068acf56ee75b839e248515664c009345e96)
- execute (revert) `4-forged-tx` — revert (beklenen) — gas 325597 — [0x2e67bf2420f5eacb7f2ce370070607eea3ba82f9fcf5626ce491398843377da7](https://explorer.testnet.chain.robinhood.com/tx/0x2e67bf2420f5eacb7f2ce370070607eea3ba82f9fcf5626ce491398843377da7)
- setCreatorAllowed (revert) `4-allow-onchain-tx` — revert (beklenen) — gas 24116 — [0xa1bed1044f48cf7bb27b0a5dac1f006dc491f0cb58456ae31d3658bbce611e91](https://explorer.testnet.chain.robinhood.com/tx/0xa1bed1044f48cf7bb27b0a5dac1f006dc491f0cb58456ae31d3658bbce611e91)

## 5. İptal ve OpFailed (leaf yakılması) — GEÇTİ

İmza doğrulandıktan sonra op gövdesi başarısız olursa tx başarılı olur, OpFailed çıkar ve leaf harcanır. Betiğin leaf koruması ve zincir aynı leaf'i tekrar kabul etmemeli.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Listeli token'ı tekrar listeleme (leaf 3) | tx başarılı, OpFailed(AlreadyListed), LeafUsed(3), nextLeaf 3 -> 4, eski listing aynı fiyatla geçerli | tx success, OpFailed(AlreadyListed), nextLeaf 3 -> 4, listing #3 valid=true price=2000000000000000 | GEÇTİ | [relist-Z-opfailed](https://explorer.testnet.chain.robinhood.com/tx/0x08a2f3378feef3f19db48e20b5e0f9a38a03b1565c62e73a4c3a30347e83c49a) |
| Betik, harcanan leaf 3 ile başka bir mesaj (Cancel) imzalamaya çalışır | LEAF REUSE BLOCKED | LEAF REUSE BLOCKED | GEÇTİ | eth_call |
| OpFailed ile harcanan leaf 3 imzasının tekrar gönderilmesi | BadLeaf, tx reverted | eth_call: BadLeaf, tx reverted, gas 125450 | GEÇTİ | [5-burned-replay-tx](https://explorer.testnet.chain.robinhood.com/tx/0x8d0b03624350fcf233f6dc5180efe3499ceacf5bbd97635c1127899005df9e70) |
| A listing #3'i iptal eder | active=false, isListingValid=false, activeListing=0 | active=false, valid=false, activeListing=0 | GEÇTİ | [list-Z](https://explorer.testnet.chain.robinhood.com/tx/0x2fdf447465dd0e8761fec8ac26426ae44353ca043daaec5f1c0e7eb39851e40c)<br>[cancel-Z](https://explorer.testnet.chain.robinhood.com/tx/0x2668b018fa39c23e77291bcc2cde3e98651fac6d7ec0e5ee1a402275ee14949c) |
| İptal edilmiş listing'i satın alma (eth_call, değer için gönderen deployer) | ListingInactive | ListingInactive | GEÇTİ | eth_call |

İşlemler:

- execute List `list-Z` — başarılı — gas 495741 — [0x2fdf447465dd0e8761fec8ac26426ae44353ca043daaec5f1c0e7eb39851e40c](https://explorer.testnet.chain.robinhood.com/tx/0x2fdf447465dd0e8761fec8ac26426ae44353ca043daaec5f1c0e7eb39851e40c)
- execute List (OpFailed) `relist-Z-opfailed` — başarılı — gas 389987 — [0x08a2f3378feef3f19db48e20b5e0f9a38a03b1565c62e73a4c3a30347e83c49a](https://explorer.testnet.chain.robinhood.com/tx/0x08a2f3378feef3f19db48e20b5e0f9a38a03b1565c62e73a4c3a30347e83c49a)
- execute (revert) `5-burned-replay-tx` — revert (beklenen) — gas 125450 — [0x8d0b03624350fcf233f6dc5180efe3499ceacf5bbd97635c1127899005df9e70](https://explorer.testnet.chain.robinhood.com/tx/0x8d0b03624350fcf233f6dc5180efe3499ceacf5bbd97635c1127899005df9e70)
- execute Cancel `cancel-Z` — başarılı — gas 334032 — [0x2668b018fa39c23e77291bcc2cde3e98651fac6d7ec0e5ee1a402275ee14949c](https://explorer.testnet.chain.robinhood.com/tx/0x2668b018fa39c23e77291bcc2cde3e98651fac6d7ec0e5ee1a402275ee14949c)

## 6. Transfer, unvault, doğrudan transfer, yeniden yatırma — GEÇTİ

B → C hesap içi transfer; C token'ı EOA'sına çıkarır; vault'a düz transferFrom reddedilir; approve + depositNFT ile geri konur.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| B token #1'yi C hesabına gönderir | ownerAccount=4 | ownerAccount=4, C=[1,7], B=[2] | GEÇTİ | [transfer-B-to-C](https://explorer.testnet.chain.robinhood.com/tx/0x985ae9bf757d98debdfce66ac97fca060a5bf9139fbbd5c1e9dbb2cf28a230e6) |
| C token #7'yi kendi EOA'sına çıkarır | ownerOf=C cüzdanı, everLeft=true, ownerAccount=0 | ownerOf=C, everLeft=true, ownerAccount=0 | GEÇTİ | [unvault-C](https://explorer.testnet.chain.robinhood.com/tx/0x3d68ab502c9c90afa4b137c48cf8bc85ea3056ea2711b38b7d1707b59d91f425) |
| C, token #7'yi transferFrom ile doğrudan vault adresine gönderir | NoDirectDeposit, tx reverted | eth_call: NoDirectDeposit, tx reverted, gas 23350 | GEÇTİ | [6-direct-transfer-tx](https://explorer.testnet.chain.robinhood.com/tx/0xa9c2c4554f6dda5cd315007caa656187509b18a4588f605a325a75c3b021728d) |
| Aynısı safeTransferFrom ile | NoDirectDeposit | NoDirectDeposit | GEÇTİ | eth_call |
| B, C'nin cüzdanındaki token'ı depositNFT ile kendi hesabına çekmeye çalışır (onay yok) | ERC721InsufficientApproval | ERC721InsufficientApproval | GEÇTİ | eth_call |
| Vault onaylıyken B, C'nin token'ını kendi hesabına depositNFT ile çeker | ERC721IncorrectOwner | ERC721IncorrectOwner | GEÇTİ | eth_call |
| C token #7'yi depositNFT ile geri koyar | ownerOf=vault, ownerAccount=4, holdings=[1,7] | ownerOf=vault, ownerAccount=4, holdings=[1,7] | GEÇTİ | [approve-C](https://explorer.testnet.chain.robinhood.com/tx/0xe31149492e6dc571e95a06b46e266ea59b05c7d39bbdf4c2f09ba0be29e05eb9)<br>[deposit-C](https://explorer.testnet.chain.robinhood.com/tx/0x754d2c97d36f0d53b6b41bbc59e5acae57b602db4825b32e590ebd6549fb1293) |

İşlemler:

- execute TransferNft `transfer-B-to-C` — başarılı — gas 434173 — [0x985ae9bf757d98debdfce66ac97fca060a5bf9139fbbd5c1e9dbb2cf28a230e6](https://explorer.testnet.chain.robinhood.com/tx/0x985ae9bf757d98debdfce66ac97fca060a5bf9139fbbd5c1e9dbb2cf28a230e6)
- execute UnvaultNft `unvault-C` — başarılı — gas 446093 — [0x3d68ab502c9c90afa4b137c48cf8bc85ea3056ea2711b38b7d1707b59d91f425](https://explorer.testnet.chain.robinhood.com/tx/0x3d68ab502c9c90afa4b137c48cf8bc85ea3056ea2711b38b7d1707b59d91f425)
- transferFrom (revert) `6-direct-transfer-tx` — revert (beklenen) — gas 23350 — [0xa9c2c4554f6dda5cd315007caa656187509b18a4588f605a325a75c3b021728d](https://explorer.testnet.chain.robinhood.com/tx/0xa9c2c4554f6dda5cd315007caa656187509b18a4588f605a325a75c3b021728d)
- ERC721 approve `approve-C` — başarılı — gas 48724 — [0xe31149492e6dc571e95a06b46e266ea59b05c7d39bbdf4c2f09ba0be29e05eb9](https://explorer.testnet.chain.robinhood.com/tx/0xe31149492e6dc571e95a06b46e266ea59b05c7d39bbdf4c2f09ba0be29e05eb9)
- depositNFT `deposit-C` — başarılı — gas 155062 — [0x754d2c97d36f0d53b6b41bbc59e5acae57b602db4825b32e590ebd6549fb1293](https://explorer.testnet.chain.robinhood.com/tx/0x754d2c97d36f0d53b6b41bbc59e5acae57b602db4825b32e590ebd6549fb1293)

## 7. ETH çekme — GEÇTİ

A satış gelirinin tamamını EOA'sına çeker.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A vault bakiyesinin tamamını (470000000000000 wei, satış geliri) EOA'sına çeker | vault -470000000000000, cüzdan +470000000000000 - gas(3483900000000), totalBalances -470000000000000 | vault -470000000000000, cüzdan 466516100000000, totalBalances -470000000000000 | GEÇTİ | [withdraw-A](https://explorer.testnet.chain.robinhood.com/tx/0x89c969696b11ff0a0696d9fefed43d0edbe52005be758da81db50d36b232d989) |

İşlemler:

- execute WithdrawEth `withdraw-A` — başarılı — gas 348390 — [0x89c969696b11ff0a0696d9fefed43d0edbe52005be758da81db50d36b232d989](https://explorer.testnet.chain.robinhood.com/tx/0x89c969696b11ff0a0696d9fefed43d0edbe52005be758da81db50d36b232d989)

## 8. Anahtar rotasyonu listing'leri öldürür — GEÇTİ

D listeler ve B cüzdanını cosigner olarak önerir, sonra RotateKey (keyPopDigest kanıtı). Eski listing ölür, bekleyen cosigner önerisi silinir (B artık kabul edemez), satın alma reddedilir, eski anahtar reddedilir, yeni anahtar çalışır.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| RotateKey, yeni anahtarın kanıtı başka amaç (RotateRecovery) için imzalanmış (eth_call, leaf 900) | execute false döner (op gövdesi BadSignature), anahtar değişmez | error=yok, sonuç=false | GEÇTİ | eth_call |
| D yeni anahtara döner (epoch 1, keyPopDigest kanıtı) | keyEpoch=1, nextLeaf=1, main.I=0x46a59e008c01489e5dfb5f7b7adf3933 | keyEpoch=1, nextLeaf=1, main.I=0x46a59e008c01489e5dfb5f7b7adf3933 | GEÇTİ | [rotate-D](https://explorer.testnet.chain.robinhood.com/tx/0xfa1a4111e0dbaee74d6fd7c9c8dc9664752df95d318b52cb89fb28f8896c6ffc) |
| Rotasyondan önce D, B cüzdanını cosigner olarak önerir; rotasyon öneriyi siler | önce pendingCosigner=B, sonra 0; cosigner hâlâ D | önce B, sonra 0x0000000000000000000000000000000000000000, cosigner=D | GEÇTİ | [propose-cosigner-D](https://explorer.testnet.chain.robinhood.com/tx/0x8a930b7241e65b481d3c8d93f81d7fe164545f958fd925317aa617d9fa289079)<br>[rotate-D](https://explorer.testnet.chain.robinhood.com/tx/0xfa1a4111e0dbaee74d6fd7c9c8dc9664752df95d318b52cb89fb28f8896c6ffc) |
| B, rotasyonla silinen öneriyi acceptCosigner ile kabul etmeye çalışır | NotCosigner, tx reverted | eth_call: NotCosigner, tx reverted, gas 31184 | GEÇTİ | [8-accept-dead-tx](https://explorer.testnet.chain.robinhood.com/tx/0x34b51055d791c44a63a418872088f2bdbda6e5eb21ee463c1cdf00c2333c2987) |
| Rotasyondan önceki listing #4 | isListingValid=false, listingGen 0 -> 1 | isListingValid=false, listingGen 0 -> 1 | GEÇTİ | [list-D-prerotate](https://explorer.testnet.chain.robinhood.com/tx/0x420916a6afa3d638124a8fee782a4cf111e71287fde81cfa32618651031550c5)<br>[rotate-D](https://explorer.testnet.chain.robinhood.com/tx/0xfa1a4111e0dbaee74d6fd7c9c8dc9664752df95d318b52cb89fb28f8896c6ffc) |
| E, rotasyon öncesi listing'i (#4) satın almaya çalışır | ListingInactive, tx reverted | eth_call: ListingInactive, tx reverted, gas 33570 | GEÇTİ | [8-buy-dead-tx](https://explorer.testnet.chain.robinhood.com/tx/0xabdf9222a9c056653fe49fe5c3888eaa91c146cb2991f898c591b0d1ec308c9b) |
| Eski anahtarla yeni epoch digest'i (leaf 902) | BadSignature | BadSignature | GEÇTİ | eth_call |
| Eski anahtarla eski epoch digest'i (leaf 904) | BadSignature | BadSignature | GEÇTİ | eth_call |
| Yeni anahtarla token #6 yeniden listelenir | yeni listing geçerli, eski geçersiz | #5 valid=true, #4 valid=false | GEÇTİ | [list-D-newkey](https://explorer.testnet.chain.robinhood.com/tx/0x62470e1f775bf512fc8a6b7794bf9194679b59dc5c8214487d25f3881811cea4) |

İşlemler:

- execute List `list-D-prerotate` — başarılı — gas 487405 — [0x420916a6afa3d638124a8fee782a4cf111e71287fde81cfa32618651031550c5](https://explorer.testnet.chain.robinhood.com/tx/0x420916a6afa3d638124a8fee782a4cf111e71287fde81cfa32618651031550c5)
- execute SetCosigner (öneri) `propose-cosigner-D` — başarılı — gas 349469 — [0x8a930b7241e65b481d3c8d93f81d7fe164545f958fd925317aa617d9fa289079](https://explorer.testnet.chain.robinhood.com/tx/0x8a930b7241e65b481d3c8d93f81d7fe164545f958fd925317aa617d9fa289079)
- execute RotateKey `rotate-D` — başarılı — gas 693000 — [0xfa1a4111e0dbaee74d6fd7c9c8dc9664752df95d318b52cb89fb28f8896c6ffc](https://explorer.testnet.chain.robinhood.com/tx/0xfa1a4111e0dbaee74d6fd7c9c8dc9664752df95d318b52cb89fb28f8896c6ffc)
- acceptCosigner (revert) `8-accept-dead-tx` — revert (beklenen) — gas 31184 — [0x34b51055d791c44a63a418872088f2bdbda6e5eb21ee463c1cdf00c2333c2987](https://explorer.testnet.chain.robinhood.com/tx/0x34b51055d791c44a63a418872088f2bdbda6e5eb21ee463c1cdf00c2333c2987)
- buy (revert) `8-buy-dead-tx` — revert (beklenen) — gas 33570 — [0xabdf9222a9c056653fe49fe5c3888eaa91c146cb2991f898c591b0d1ec308c9b](https://explorer.testnet.chain.robinhood.com/tx/0xabdf9222a9c056653fe49fe5c3888eaa91c146cb2991f898c591b0d1ec308c9b)
- execute List `list-D-newkey` — başarılı — gas 483374 — [0x62470e1f775bf512fc8a6b7794bf9194679b59dc5c8214487d25f3881811cea4](https://explorer.testnet.chain.robinhood.com/tx/0x62470e1f775bf512fc8a6b7794bf9194679b59dc5c8214487d25f3881811cea4)

## 9. Cosigner: öneri + kabul — GEÇTİ

E, H cüzdanını önerir (SET_COSIGNER), H acceptCosigner ile kabul eder. Kabulden önce H op gönderemez, başka cüzdan kabul edemez; kabulden sonra eski listing ölür, eski cüzdan reddedilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| E, H cüzdanını cosigner olarak önerir | pendingCosigner=H, cosigner hâlâ E, listing hâlâ geçerli | pending=H, cosigner=E, listing valid=true | GEÇTİ | [propose-cosigner-E](https://explorer.testnet.chain.robinhood.com/tx/0xff9e932f34cd5ff30c3703152c8fc89714e7ab4de407614e120ec779144234d3) |
| H, kabul etmeden E imzalı op gönderir | NotCosigner | NotCosigner | GEÇTİ | eth_call |
| B (önerilmeyen cüzdan) acceptCosigner çağırır | NotCosigner, tx reverted | eth_call: NotCosigner, tx reverted, gas 31215 | GEÇTİ | [9-wrong-accept-tx](https://explorer.testnet.chain.robinhood.com/tx/0x09f29c09fcbd9d1469bbeba3f2d5b97971c298a0811801edbabebd1904715459) |
| H kabul eder | cosignerOf(E)=H, pendingCosigner=0, accountsOf(H) 6 içerir, listing #6 ölür (listingGen +1) | cosigner=H, pending=0x0000000000000000000000000000000000000000, accountsOf(H)=[8,6], valid=false, listingGen 0 -> 1 | GEÇTİ | [accept-cosigner-H](https://explorer.testnet.chain.robinhood.com/tx/0xde8b5fd7b615b704547138def881be1c03a2268e03e6f7688d30ff0e2712bda4) |
| E'nin eski cüzdanı E imzalı op'u gönderir | NotCosigner, tx reverted | eth_call: NotCosigner, tx reverted, gas 125450 | GEÇTİ | [9-old-wallet-tx](https://explorer.testnet.chain.robinhood.com/tx/0x0c75b4b0ce50189978b7b513601829f9181d5779709bceeffe71b7cfe282765c) |
| H cüzdanı + E'nin LMS anahtarı: token #3 yeniden listelenir | başarılı, listing geçerli | #7 valid=true | GEÇTİ | [list-E-via-H](https://explorer.testnet.chain.robinhood.com/tx/0x78d63cccc4f8975f08eec2358d1df60b1fb5c109a960511061e27043bd1723bf) |

İşlemler:

- execute List `list-E-precosigner` — başarılı — gas 508308 — [0xbbc7aa51083b460d22d2b3836695a9f9b43c001278d01a3692960a5252bb2c21](https://explorer.testnet.chain.robinhood.com/tx/0xbbc7aa51083b460d22d2b3836695a9f9b43c001278d01a3692960a5252bb2c21)
- execute SetCosigner (öneri) `propose-cosigner-E` — başarılı — gas 366221 — [0xff9e932f34cd5ff30c3703152c8fc89714e7ab4de407614e120ec779144234d3](https://explorer.testnet.chain.robinhood.com/tx/0xff9e932f34cd5ff30c3703152c8fc89714e7ab4de407614e120ec779144234d3)
- acceptCosigner (revert) `9-wrong-accept-tx` — revert (beklenen) — gas 31215 — [0x09f29c09fcbd9d1469bbeba3f2d5b97971c298a0811801edbabebd1904715459](https://explorer.testnet.chain.robinhood.com/tx/0x09f29c09fcbd9d1469bbeba3f2d5b97971c298a0811801edbabebd1904715459)
- acceptCosigner `accept-cosigner-H` — başarılı — gas 81042 — [0xde8b5fd7b615b704547138def881be1c03a2268e03e6f7688d30ff0e2712bda4](https://explorer.testnet.chain.robinhood.com/tx/0xde8b5fd7b615b704547138def881be1c03a2268e03e6f7688d30ff0e2712bda4)
- execute (revert) `9-old-wallet-tx` — revert (beklenen) — gas 125450 — [0x0c75b4b0ce50189978b7b513601829f9181d5779709bceeffe71b7cfe282765c](https://explorer.testnet.chain.robinhood.com/tx/0x0c75b4b0ce50189978b7b513601829f9181d5779709bceeffe71b7cfe282765c)
- execute List (H cüzdanından) `list-E-via-H` — başarılı — gas 479163 — [0x78d63cccc4f8975f08eec2358d1df60b1fb5c109a960511061e27043bd1723bf](https://explorer.testnet.chain.robinhood.com/tx/0x78d63cccc4f8975f08eec2358d1df60b1fb5c109a960511061e27043bd1723bf)

## 10. Kurtarma anahtarı rotasyonu ve recovery — GEÇTİ

F kurtarma anahtarını ROTATE_RECOVERY ile değiştirir. Eski kurtarma anahtarı reddedilir; yeni anahtarla recovery başlar (B gönderir), ana anahtar iptal eder. RECOVERY_DELAY 3 gün olduğu için finalize bu koşuda test edilemedi.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| F kurtarma anahtarını değiştirir (ROTATE_RECOVERY, keyPopDigest kanıtı) | recovery.I=0xa188a089587fc9c14b0601c355c93d23, recoveryNextLeaf=1 | recovery.I=0xa188a089587fc9c14b0601c355c93d23, recoveryNextLeaf=1 | GEÇTİ | [rotate-recovery-F](https://explorer.testnet.chain.robinhood.com/tx/0xab8ed47f54d0505a4c34fed167dde5923e82539be2a7dbe9f99967b51c00ee5b) |
| Değiştirilen eski kurtarma anahtarıyla startRecovery (leaf 900) | BadSignature, tx reverted | eth_call: BadSignature, tx reverted, gas 640385 | GEÇTİ | [10-old-recovery-tx](https://explorer.testnet.chain.robinhood.com/tx/0xf37180042616b11e198da00991da9c1c71d9dbe0a86f73c8d5e47224c2bffbb9) |
| Yeni kurtarma anahtarı, süresi geçmiş deadline (leaf 900) | Expired | Expired | GEÇTİ | eth_call |
| F'nin yeni kurtarma anahtarıyla recovery başlar (leaf 1; B cüzdanı gönderir) | readyAt = blok zamanı + 259200s, newMain=0x99c354ecf08853dd18aed0f9dd29b190 | readyAt fark=259200s, newMain=0x99c354ecf08853dd18aed0f9dd29b190, recoveryNextLeaf=2 | GEÇTİ | [startrecovery-F](https://explorer.testnet.chain.robinhood.com/tx/0x2f6f743f58eccc7b800e12ac9e34611072e8b4edde3118c9ff0e257740a4d7ee) |
| Kullanılmış recovery imzasının tekrarı | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| Gecikme dolmadan finalizeRecovery (yeni cosigner F) | RecoveryNotReady | RecoveryNotReady | GEÇTİ | eth_call |
| İptalden sonra finalizeRecovery | NoRecovery | NoRecovery | GEÇTİ | eth_call |
| İptal edilen recovery'nin yeni ana anahtarıyla tekrar (leaf 902) | KeyAlreadyUsed | KeyAlreadyUsed | GEÇTİ | eth_call |
| F ana anahtarı recovery'yi iptal eder; son durum | readyAt=0, cosigner=F, epoch=0, recoveryNextLeaf=2 | readyAt=0, cosigner=F, epoch=0, recoveryNextLeaf=2 | GEÇTİ | [cancelrecovery-F](https://explorer.testnet.chain.robinhood.com/tx/0x24605ffd88194d005e032494be61d0b3e87eada788c8ffd87f02b65d30aa0205) |

İşlemler:

- execute RotateRecovery `rotate-recovery-F` — başarılı — gas 684328 — [0xab8ed47f54d0505a4c34fed167dde5923e82539be2a7dbe9f99967b51c00ee5b](https://explorer.testnet.chain.robinhood.com/tx/0xab8ed47f54d0505a4c34fed167dde5923e82539be2a7dbe9f99967b51c00ee5b)
- startRecovery (revert) `10-old-recovery-tx` — revert (beklenen) — gas 640385 — [0xf37180042616b11e198da00991da9c1c71d9dbe0a86f73c8d5e47224c2bffbb9](https://explorer.testnet.chain.robinhood.com/tx/0xf37180042616b11e198da00991da9c1c71d9dbe0a86f73c8d5e47224c2bffbb9)
- startRecovery `startrecovery-F` — başarılı — gas 716243 — [0x2f6f743f58eccc7b800e12ac9e34611072e8b4edde3118c9ff0e257740a4d7ee](https://explorer.testnet.chain.robinhood.com/tx/0x2f6f743f58eccc7b800e12ac9e34611072e8b4edde3118c9ff0e257740a4d7ee)
- execute CancelRecovery `cancelrecovery-F` — başarılı — gas 335526 — [0x24605ffd88194d005e032494be61d0b3e87eada788c8ffd87f02b65d30aa0205](https://explorer.testnet.chain.robinhood.com/tx/0x24605ffd88194d005e032494be61d0b3e87eada788c8ffd87f02b65d30aa0205)

## 11. Uygulama kodu (G hesabı) — GEÇTİ

G'nin bütün işlemleri app/src/lib/session.ts fonksiyonlarıyla yapıldı (Web Worker, localStorage, import.meta.env ve /deployments fetch'i yerine süreç içi karşılıkları; uygulama dosyalarında değişiklik yok). Uygulama, başarısız olacak bir op'u imzalamadan önce reddeder (preflight). OpFailed'e uygulama üzerinden ancak yarışla (iki sekme, aynı anda iki çekim) ulaşılır: ikinci çekim leaf'i yakar, istemci o leaf'i tekrar kullanmayı reddeder.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| G hesabını uygulamanın kendi koduyla açar (session.openAccount, hesap 9) | cosigner=G, nextLeaf=1, main.I = betiğin bağımsız türettiği anahtar | cosigner=true, nextLeaf=1, main.I eşleşir=true | GEÇTİ | [app-open-G](https://explorer.testnet.chain.robinhood.com/tx/0x5aa07b2f5ff0b8eab4641f47a8714dab5fbb1a354bdf728ac7fb041684310496) |
| G, session.depositETH ile 0.0002 ETH yatırır | balance=0.0002 ETH | balance=200000000000000 | GEÇTİ | [app-deposit-G](https://explorer.testnet.chain.robinhood.com/tx/0x3ad92c799ed5fc0296b70fba2ad1982f22012ab0e6e49cca7ddfc3e7a9495a0d) |
| session.execute: bakiyeden fazla çekim (0.0003, bakiye 0.0002) | imzalamadan önce reddedilir, leaf harcanmaz | "This would fail: Not enough balance in the PQ account. Nothing was signed."; nextLeaf 1 -> 1; yerel leaf kaydı 0 -> 0 | GEÇTİ | eth_call |
| İki eşzamanlı session.execute (her biri 0.00015 çeker, bakiye 0.0002) | biri başarılı; diğeri tx başarılı + OpFailed(InsufficientBalance), uygulama OpFailedError atar; bakiye 0.00005 | app-withdraw-1-G: leaf 1, tx success, OpFailed=yok; app-withdraw-2-G: leaf 2, tx success, OpFailed=InsufficientBalance; uygulama: ok / OpFailedError: The vault accepted the signature but the operation failed: Not enough balance in the PQ account. One-time key #2 is used up; nothing else changed.; bakiye 50000000000000 | GEÇTİ | [app-withdraw-1-G](https://explorer.testnet.chain.robinhood.com/tx/0x8c809f09bc478487b1f3a3b0010d546163c617d14e572f1ad96d8b35d075881d)<br>[app-withdraw-2-G](https://explorer.testnet.chain.robinhood.com/tx/0x3d4cd6c3c2eef916f85b8063b1c14394a962f30465188a17d1eab293aecceb77) |
| İstemci (keystore.claimLeaf, pq.signOp) OpFailed ile harcanan leaf 2'i tekrar kullanmayı reddeder | ikisi de hata, nextSafeLeaf > 2 | claimLeaf: "one-time key #2 was already used"; signOp: "one-time key #2 was already used"; nextSafeLeaf=3, zincir nextLeaf=3 | GEÇTİ | eth_call |
| Harcanan leaf 2'in imzası (aynı tx girdisi) tekrar gönderilir | BadLeaf, tx reverted | eth_call: BadLeaf, tx reverted, gas 125010 | GEÇTİ | [11-chain-refuses-tx](https://explorer.testnet.chain.robinhood.com/tx/0x5f24d9724b69898213d995a42ca98532e35872711a6f9ecf9ce093f572db4a9b) |
| session.execute ile kalan 0.00005 ETH çekilir | harcanan leaf'ten büyük leaf, bakiye 0, cüzdan +0.00005 - gas | leaf 3, bakiye 0, cüzdan 46348820000000 (gas 3651180000000) | GEÇTİ | [app-withdraw-G](https://explorer.testnet.chain.robinhood.com/tx/0xce9b7e4463ca6b0f2e3791a4caa8ea22efc9b9138e6ab5e90356318c7bf55eb9) |

İşlemler:

- app: openAccount `app-open-G` — başarılı — gas 847605 — [0x5aa07b2f5ff0b8eab4641f47a8714dab5fbb1a354bdf728ac7fb041684310496](https://explorer.testnet.chain.robinhood.com/tx/0x5aa07b2f5ff0b8eab4641f47a8714dab5fbb1a354bdf728ac7fb041684310496)
- app: depositETH `app-deposit-G` — başarılı — gas 55833 — [0x3ad92c799ed5fc0296b70fba2ad1982f22012ab0e6e49cca7ddfc3e7a9495a0d](https://explorer.testnet.chain.robinhood.com/tx/0x3ad92c799ed5fc0296b70fba2ad1982f22012ab0e6e49cca7ddfc3e7a9495a0d)
- app: execute `app-withdraw-1-G` — başarılı — gas 353168 — [0x8c809f09bc478487b1f3a3b0010d546163c617d14e572f1ad96d8b35d075881d](https://explorer.testnet.chain.robinhood.com/tx/0x8c809f09bc478487b1f3a3b0010d546163c617d14e572f1ad96d8b35d075881d)
- app: execute `app-withdraw-2-G` — başarılı — gas 355737 — [0x3d4cd6c3c2eef916f85b8063b1c14394a962f30465188a17d1eab293aecceb77](https://explorer.testnet.chain.robinhood.com/tx/0x3d4cd6c3c2eef916f85b8063b1c14394a962f30465188a17d1eab293aecceb77)
- execute (revert) `11-chain-refuses-tx` — revert (beklenen) — gas 125010 — [0x5f24d9724b69898213d995a42ca98532e35872711a6f9ecf9ce093f572db4a9b](https://explorer.testnet.chain.robinhood.com/tx/0x5f24d9724b69898213d995a42ca98532e35872711a6f9ecf9ce093f572db4a9b)
- app: execute `app-withdraw-G` — başarılı — gas 365118 — [0xce9b7e4463ca6b0f2e3791a4caa8ea22efc9b9138e6ab5e90356318c7bf55eb9](https://explorer.testnet.chain.robinhood.com/tx/0xce9b7e4463ca6b0f2e3791a4caa8ea22efc9b9138e6ab5e90356318c7bf55eb9)

## 12. Uygulamanın okuma yolları — GEÇTİ

app/src/lib/session.ts, market.ts ve home.ts okuma fonksiyonlarının sonuçları doğrudan sözleşme okumalarıyla karşılaştırıldı.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| session.holdings (holdingsCount + holdingsPage) her hesap için holdingsOf ile aynı | 8/8 eşleşir | 8/8 eşleşir | GEÇTİ | eth_call |
| market.activeListings, 1..listingCount isListingValid taramasıyla aynı | [5,7] | [5,7] | GEÇTİ | eth_call |
| market.tokenState + tokenTraits, 7 token için zincirle aynı | hepsi eşleşir | hepsi eşleşir | GEÇTİ | eth_call |
| market.readCollection + home.mintedBy | totalMinted=7, official=true, mintedBy uygulama/zincir eşit | totalMinted=7, official=true, price=1400000000000000, A=3/3 B=2/2 C=1/1 D=1/1 H=0/0 | GEÇTİ | eth_call |
| market.activity satış satırları = Sold olayları | 1 | 1 (toplam 17 satır) | GEÇTİ | eth_call |
| session.accountsOfWallet(H): H'nin cosigner olduğu hesaplar | [8, 6] | [8,6] | GEÇTİ | eth_call |
| session.accountsOfWallet(E): cosigner devrinden sonra E cüzdanı | [] (hesap H'ye geçti) | [] | GEÇTİ | eth_call |

## 13. Hazine geliri ve süpürme — GEÇTİ

Hazine (hesap 1) gelirinin tamamı scripts/treasury-ops.ts ile deployer'a çekildi (sahip cüzdanına değil).

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| scripts/treasury-ops.ts withdraw <deployer> all: hazine gelirinin tamamı (9830000000000000 wei) deployer'a (leaf 0) | hazine 0, deployer +9830000000000000 - gas(3476830000000), OpFailed yok | hazine 0, deployer 9826523170000000, OpFailed=0; çıktı: tx 0xbac4b46727218abb9a587bfaf9e47b01e08e357deee0cf7b76846dd3b4c02b1d \| withdrew 9830000000000000 wei to 0xaBb5585D7cF77feE095a57F55F899c537C929385 with leaf 0 | GEÇTİ | [treasury-sweep](https://explorer.testnet.chain.robinhood.com/tx/0xbac4b46727218abb9a587bfaf9e47b01e08e357deee0cf7b76846dd3b4c02b1d) |
| Hazinenin imzalı op'u başka cüzdandan (A) gönderilir | NotCosigner | NotCosigner | GEÇTİ | eth_call |

İşlemler:

- treasury-ops withdraw (execute WithdrawEth) `treasury-sweep` — başarılı — gas 347683 — [0xbac4b46727218abb9a587bfaf9e47b01e08e357deee0cf7b76846dd3b4c02b1d](https://explorer.testnet.chain.robinhood.com/tx/0xbac4b46727218abb9a587bfaf9e47b01e08e357deee0cf7b76846dd3b4c02b1d)
- treasury-ops withdraw (execute WithdrawEth) `treasury-sweep-2` — başarılı — gas 347753 — [0x7a3589a74422d1c3f0b2f69cfd1cb209e3b894cfe9f39065859b9af21a59e20c](https://explorer.testnet.chain.robinhood.com/tx/0x7a3589a74422d1c3f0b2f69cfd1cb209e3b894cfe9f39065859b9af21a59e20c)

## 14. Leaf muhasebesi — GEÇTİ

Her hesap için LeafUsed olayları ve on-chain sayaçlar karşılaştırıldı.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A (hesap 2): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=6, recoveryNextLeaf=1 | nextLeaf=6, recoveryNextLeaf=1, epoch=0, ana leaf'ler [1,2,3,4,5], kurtarma [], OpFailed=1 | GEÇTİ | eth_call |
| B (hesap 3): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=2, recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=0, ana leaf'ler [1], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |
| C (hesap 4): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=2, recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=0, ana leaf'ler [1], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |
| D (hesap 5): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=2, recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=1, ana leaf'ler [1,2,3,4,5,1], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |
| E (hesap 6): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=4, recoveryNextLeaf=1 | nextLeaf=4, recoveryNextLeaf=1, epoch=0, ana leaf'ler [1,2,3], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |
| F (hesap 7): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=3, recoveryNextLeaf=2 | nextLeaf=3, recoveryNextLeaf=2, epoch=0, ana leaf'ler [1,2], kurtarma [1], OpFailed=0 | GEÇTİ | eth_call |
| G (hesap 9): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=4, recoveryNextLeaf=1 | nextLeaf=4, recoveryNextLeaf=1, epoch=0, ana leaf'ler [1,2,3], kurtarma [], OpFailed=1 | GEÇTİ | eth_call |
| H (hesap 8): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=1, recoveryNextLeaf=1 | nextLeaf=1, recoveryNextLeaf=1, epoch=0, ana leaf'ler [], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |
| Hazine (hesap 1): her LeafUsed tam bir kez, nextLeaf = son leaf + 1 | nextLeaf=1, recoveryNextLeaf=0 | nextLeaf=1, recoveryNextLeaf=0, epoch=0, ana leaf'ler [0], kurtarma [], OpFailed=0 | GEÇTİ | eth_call |

## Muhasebe değişmezi — GEÇTİ

Ana adımlardan sonra: tüm hesap bakiyeleri toplamı == totalBalances == vault'un ETH bakiyesi.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Bakiye tutarlılığı (mint) | sum(balance) == totalBalances == vault ETH | sum=9800000000000000 total=9800000000000000 held=9800000000000000 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (buy) | sum(balance) == totalBalances == vault ETH | sum=10300000000000000 total=10300000000000000 held=10300000000000000 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (withdraw) | sum(balance) == totalBalances == vault ETH | sum=9830000000000000 total=9830000000000000 held=9830000000000000 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (app) | sum(balance) == totalBalances == vault ETH | sum=9830000000000000 total=9830000000000000 held=9830000000000000 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (treasury-before) | sum(balance) == totalBalances == vault ETH | sum=9830000000000000 total=9830000000000000 held=9830000000000000 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (treasury) | sum(balance) == totalBalances == vault ETH | sum=0 total=0 held=0 | GEÇTİ | eth_call |
| Bakiye tutarlılığı (pending-retry) | sum(balance) == totalBalances == vault ETH | sum=0 total=0 held=0 | GEÇTİ | eth_call |

## 15. Son durum ve maliyet — GEÇTİ

Cüzdanlar deployer'a süpürüldükten sonra net harcama ve yönetici durumu.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Net harcama: başlangıç - son (deployer + 8 cüzdan + vault'taki test/hazine bakiyesi) + hazineden süpürülen dış gelir (0 wei) | = testin gas ücreti 250355490000000 wei + aynı sürede deployer'dan giden keeper reveal() ücreti (1 tx), < 0.015 ETH | 250938680000000 wei (keeper 583190000000 wei) | GEÇTİ | eth_call |
| Son durum: fabrika admin rolüne dokunulmadı | admin=deployer, pendingAdmin=sahip cüzdanı, launchesOpen=false | admin=deployer, pendingAdmin=sahip cüzdanı, launchesOpen=false | GEÇTİ | eth_call |
| Sahip cüzdanından gönderilen ya da ona giden test işlemi | yok | yok | GEÇTİ | eth_call |

## Temizlik — —

Test cüzdanlarındaki artan ETH deployer'a geri gönderildi.

İşlemler:

- eth transfer `sweep-A-1` — başarılı — gas 21000 — [0x982bd73d9616d6ab275a7c5ac47506e4c00b0879a508f558ed283c6f21cddfe4](https://explorer.testnet.chain.robinhood.com/tx/0x982bd73d9616d6ab275a7c5ac47506e4c00b0879a508f558ed283c6f21cddfe4)
- eth transfer `sweep-B-1` — başarılı — gas 21000 — [0x201d5a704ef47885b6950511f8f2e9773751977b34a00d1f8f950a0253618758](https://explorer.testnet.chain.robinhood.com/tx/0x201d5a704ef47885b6950511f8f2e9773751977b34a00d1f8f950a0253618758)
- eth transfer `sweep-C-1` — başarılı — gas 21000 — [0xc2bd61410659ced957cfa8b6ab5a4812c18c329a27bbf5b04361bc032ff52737](https://explorer.testnet.chain.robinhood.com/tx/0xc2bd61410659ced957cfa8b6ab5a4812c18c329a27bbf5b04361bc032ff52737)
- eth transfer `sweep-D-1` — başarılı — gas 21000 — [0x07fd659a63560c3e1d8ac8f52c5b69485e4bf48b4fc0aaae24b69e579780c9c4](https://explorer.testnet.chain.robinhood.com/tx/0x07fd659a63560c3e1d8ac8f52c5b69485e4bf48b4fc0aaae24b69e579780c9c4)
- eth transfer `sweep-E-1` — başarılı — gas 21000 — [0xa10b2d23fa32f84c4fa8bbbd147886a4c3f262df742bd42fd39e17ecd47b0ad3](https://explorer.testnet.chain.robinhood.com/tx/0xa10b2d23fa32f84c4fa8bbbd147886a4c3f262df742bd42fd39e17ecd47b0ad3)
- eth transfer `sweep-F-1` — başarılı — gas 21000 — [0x29904e86c80eac46882ce091658786172491f357609c1d307441b382dd6e1c19](https://explorer.testnet.chain.robinhood.com/tx/0x29904e86c80eac46882ce091658786172491f357609c1d307441b382dd6e1c19)
- eth transfer `sweep-G-1` — başarılı — gas 21000 — [0xe712b59359b593cfa6cf6b1762ad7f889bbdc16672b99527d4207a2dcc444eac](https://explorer.testnet.chain.robinhood.com/tx/0xe712b59359b593cfa6cf6b1762ad7f889bbdc16672b99527d4207a2dcc444eac)
- eth transfer `sweep-H-1` — başarılı — gas 21000 — [0x56dfca225b988a48b28a2ff50f6f74c18783bec4eedd481c6de642b3f02b6036](https://explorer.testnet.chain.robinhood.com/tx/0x56dfca225b988a48b28a2ff50f6f74c18783bec4eedd481c6de642b3f02b6036)
- eth transfer `sweep-D-2` — başarılı — gas 21000 — [0x04af8d5c65126ecaa40e362a8953ead6c5307ca8a998ea86118561f7348c6c07](https://explorer.testnet.chain.robinhood.com/tx/0x04af8d5c65126ecaa40e362a8953ead6c5307ca8a998ea86118561f7348c6c07)
- eth transfer `sweep-H-2` — başarılı — gas 21000 — [0x6d01e41a77c77dd58aeda141e15937af810a9646c13340e6a57ab59b63f88836](https://explorer.testnet.chain.robinhood.com/tx/0x6d01e41a77c77dd58aeda141e15937af810a9646c13340e6a57ab59b63f88836)

## Gas ve maliyet

Gas fiyatı koşu boyunca 0.01 gwei idi. Makbuzlardaki `gasUsedForL1` alanı bu testnette 0 geliyor (L1 veri ücreti yansımıyor); mainnet'te calldata'sı büyük işlemlerde (imzalı op ~2.5 KB, hesap açma ~5 KB) L1 bileşeni eklenecektir.

| İşlem tipi | Adet | Gas (min–maks) | Ortalama gas | Ortalama ücret (ETH) |
|---|---|---|---|---|
| ERC721 approve | 1 | 48724–48724 | 48724 | 0.00000048724 |
| acceptCosigner (revert) | 2 | 31184–31215 | 31199 | 0.000000311995 |
| acceptCosigner | 1 | 81042–81042 | 81042 | 0.00000081042 |
| app: depositETH | 1 | 55833–55833 | 55833 | 0.00000055833 |
| app: execute | 3 | 353168–365118 | 358007 | 0.000003580076666666 |
| app: openAccount | 1 | 847605–847605 | 847605 | 0.00000847605 |
| buy (revert) | 2 | 33570–47061 | 40315 | 0.000000403155 |
| buy | 1 | 189201–189201 | 189201 | 0.00000189201 |
| depositNFT | 1 | 155062–155062 | 155062 | 0.00000155062 |
| eth transfer | 21 | 21000–21000 | 21000 | 0.00000021 |
| execute (revert) | 10 | 124950–334172 | 166302 | 0.000001663029 |
| execute Cancel | 3 | 334032–363928 | 349565 | 0.000003495653333333 |
| execute CancelRecovery | 1 | 335526–335526 | 335526 | 0.00000335526 |
| execute List (H cüzdanından) | 1 | 479163–479163 | 479163 | 0.00000479163 |
| execute List (OpFailed) | 2 | 389987–527315 | 458651 | 0.00000458651 |
| execute List (bekleyen token) | 1 | 382653–382653 | 382653 | 0.00000382653 |
| execute List | 6 | 483374–546271 | 504905 | 0.000005049051666666 |
| execute RotateKey | 1 | 693000–693000 | 693000 | 0.00000693 |
| execute RotateRecovery | 1 | 684328–684328 | 684328 | 0.00000684328 |
| execute SetCosigner (öneri) | 2 | 349469–366221 | 357845 | 0.00000357845 |
| execute TransferNft | 1 | 434173–434173 | 434173 | 0.00000434173 |
| execute UnvaultNft | 1 | 446093–446093 | 446093 | 0.00000446093 |
| execute WithdrawEth | 1 | 348390–348390 | 348390 | 0.0000034839 |
| mint (revert) | 1 | 28453–28453 | 28453 | 0.00000028453 |
| mint x1 (deneme 1: D cüzdanında gas kalmadığı için listeleme gönderilemedi) | 1 | 283627–283627 | 283627 | 0.00000283627 |
| mint x1 | 3 | 232327–295492 | 264782 | 0.00000264782 |
| mint x2 | 1 | 465667–465667 | 465667 | 0.00000465667 |
| mint x3 | 1 | 544828–544828 | 544828 | 0.00000544828 |
| openAccount (revert) | 1 | 654074–654074 | 654074 | 0.00000654074 |
| openAccount | 7 | 801558–860268 | 838075 | 0.000008380752857142 |
| reveal() (yine) | 1 | 27266–27266 | 27266 | 0.00000027266 |
| reveal() | 1 | 58237–58237 | 58237 | 0.00000058237 |
| setCreatorAllowed (revert) | 1 | 24116–24116 | 24116 | 0.00000024116 |
| startRecovery (revert) | 1 | 640385–640385 | 640385 | 0.00000640385 |
| startRecovery | 1 | 716243–716243 | 716243 | 0.00000716243 |
| transferFrom (revert) | 1 | 23350–23350 | 23350 | 0.0000002335 |
| treasury-ops withdraw (execute WithdrawEth) | 2 | 347683–347753 | 347718 | 0.00000347718 |

Toplam gas ücreti: **0.00025035549 ETH** (88 işlem).
Net harcama (başlangıçtaki deployer + 8 cüzdan bakiyesi eksi sondaki bakiyeler ve vault'ta kalanlar; hazineden süpürülen, testten gelmeyen gelir hariç): **0.00025093868 ETH**. Deployer: 0.03336604092 → 0.03311510224 ETH.
