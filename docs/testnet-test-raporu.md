# Qwaddle — Robinhood Chain Testnet Uçtan Uca Test Raporu

Tarih: 2026-12-06 · Ağ: Robinhood Chain testnet (chain id 46630) · Explorer: https://explorer.testnet.chain.robinhood.com

| Sözleşme | Adres |
|---|---|
| QwaddleVault | [0xfe50c546331b55924966b32b98707bec89883591](https://explorer.testnet.chain.robinhood.com/address/0xfe50c546331b55924966b32b98707bec89883591) |
| QwaddleFactory | [0x6dfa68b4b8b81e361e0368c7f25413ed144b7cfc](https://explorer.testnet.chain.robinhood.com/address/0x6dfa68b4b8b81e361e0368c7f25413ed144b7cfc) |
| Qwaddle Genesis | [0xeCD1952991Af6d9DE47Ef3ea89482ed8A6adED03](https://explorer.testnet.chain.robinhood.com/address/0xeCD1952991Af6d9DE47Ef3ea89482ed8A6adED03) |

Test hesapları (her biri ayrı cüzdan ve ayrı rastgele LMS master'ları):

| Hesap | Vault hesap id | Cosigner cüzdanı |
|---|---|---|
| A | 2 | [0xB21DF2A9B2A4a65f9Ade67eF33e610Ef37a80042](https://explorer.testnet.chain.robinhood.com/address/0xB21DF2A9B2A4a65f9Ade67eF33e610Ef37a80042) |
| B | 3 | [0x67A1e1eC430ce37242d49d06E268A0a7C91A8207](https://explorer.testnet.chain.robinhood.com/address/0x67A1e1eC430ce37242d49d06E268A0a7C91A8207) |
| C | 4 | [0x6dcDaC130ce2Ba994caF91C463Ed898d28420f2F](https://explorer.testnet.chain.robinhood.com/address/0x6dcDaC130ce2Ba994caF91C463Ed898d28420f2F) |
| D | 5 | [0x500b787e86cc6412cEBECd46462920FE15A83B5d](https://explorer.testnet.chain.robinhood.com/address/0x500b787e86cc6412cEBECd46462920FE15A83B5d) |
| E | 6 | [0x1DFb00cAA84a6E199d0125039fd40e1Cd98a9C2e](https://explorer.testnet.chain.robinhood.com/address/0x1DFb00cAA84a6E199d0125039fd40e1Cd98a9C2e) |
| F | 7 | [0x793C5E90FaaBC81F8b033FE1181eaf6ecFb7DfAe](https://explorer.testnet.chain.robinhood.com/address/0x793C5E90FaaBC81F8b033FE1181eaf6ecFb7DfAe) |
| Hazine | 1 | [0xaBb5585D7cF77feE095a57F55F899c537C929385](https://explorer.testnet.chain.robinhood.com/address/0xaBb5585D7cF77feE095a57F55F899c537C929385) |

**Özet:** 103/103 kontrol geçti.

Bu rapor **v2 dağıtımını** kapsar: rotasyon ve cosigner değişimi artık açık listing'leri öldürüyor, Genesis fiyatı 0.0014 ETH. v1 sonuçları için en alttaki "v1 koşusu" bölümüne bakın.

> **Durum notu (güvenlik incelemesi sonrası):** Bu rapor eski kontrat sürümünün testnet koşusudur. Sonraki güvenlik incelemesi bu koşunun yakalamadığı sorunlar buldu ve kontratlar değişti; testnet yeniden dağıtılacak ve bu rapordaki adresler, işlem biçimleri ve bazı beklenen sonuçlar artık geçerli değil. Değişenler:
> - İmza doğrulanınca yaprak harcanır; işlem gövdesi başarısız olursa `OpFailed` olayı çıkar, tx revert etmez. Aşağıdaki "status=reverted" beklentilerinin bir kısmı (imza doğrulandıktan sonra başarısız olan işlemler) yeni sürümde başarılı tx + `OpFailed` olur.
> - `execute` ve `startRecovery` bir `deadline` alır; digest etiketi `QWADDLE_V2`.
> - Hesap açma kanıtı ana anahtarı, kurtarma anahtarını ve cosigner'ı birlikte bağlar (`openPopDigest`); sonradan eklenen anahtarlar `keyPopDigest` kullanır. Anahtar kaydı tam açık anahtar üzerinden tutulur (`keyUsed`).
> - `SET_COSIGNER` iki adımlıdır (`acceptCosigner`); `finalizeRecovery`'yi yalnızca yeni cosigner çağırabilir; kurtarma anahtarı `ROTATE_RECOVERY` ile değiştirilebilir.
> - Anahtar türetmesi vault adresini içerir; hazine anahtarı her dağıtım için ayrı bir ağaçtır (bulgu 1).
> - Tavanlar yalnızca `depositETH`'e uygulanır; TVL dolu olsa da satış ve mint çalışır (bulgu 2).
> - `maxPerWallet` hem cüzdan hem alıcı hesap başına sayılır (bulgu 3); vault'a düz `transferFrom` reddedilir (bulgu 4).
> - Trait'ler commit-reveal ile belirlenir: `traitsOf`/`tokenURI` mint'ten sonraki blok geçene kadar `NotRevealed` döner.
> - Fabrika admini "resmi" işaretini yalnızca hazine hesabına (#1) ödeme yapan koleksiyonlara verir.
>
> "Sözleşme hatası bulunmadı" cümlesi yalnızca bu koşunun kapsadığı senaryolar için geçerliydi. Yerelde aynı senaryolar ve inceleme bulguları `contracts/test/SecurityScenarios.ts` ve `contracts/test/SecurityRegressions.ts` içinde test ediliyor.

## Yöntem

- Test `contracts/scripts/testnet-e2e.ts` ile (viem + `@qwaddle/pq-signer`) gerçek zincirde koşturuldu. Her imza gerçek bir LMS (RFC 8554, H10/W4) imzasıdır; digest'ler chain id 46630 ve canlı v2 vault adresiyle üretildi.
- v1'deki 6 test cüzdanının (A–F) EOA'ları yeniden kullanıldı. Her cüzdan için **yeni** rastgele 32 baytlık ana ve kurtarma LMS master'ları üretildi. Anahtarlar yalnızca yerel, izinleri 600 olan bir dosyada tutuldu; repoya yazılmadı. v1 durum ve anahtar dosyaları `-v1` ekiyle saklandı.
- Beklenen her revert önce `eth_call` (simulateContract) ile custom error adıyla doğrulandı. 10 tanesi ayrıca zincire gönderildi ve `status=reverted` olarak kaydedildi.
- Leaf güvenliği: betik her (anahtar, leaf) çifti için imzalanan digest'i kaydeder ve aynı leaf'le farklı bir mesaj imzalamayı reddeder. Bu kayıt v1'den devralındı. Hazine anahtarı v1 ile aynı olduğu için, v1'de kullanılan leaf 0 v2'de atlandı ve hazine v2'de leaf 1'den başladı (bkz. bulgu 1). Başarısız olması beklenen, zincire gitmeyen imzalar 900+ leaf'lerle atıldı; normal sıra bu leaf'lere hiç ulaşmaz.

## Bulgular

**Sözleşme hatası bulunmadı.** Tüm senaryolar wei düzeyinde doğrulandı. Muhasebe değişmezi (bakiyeler toplamı = totalBalances = vault ETH bakiyesi) her adımda korundu. v2 değişikliği (senaryo 13) beklendiği gibi çalışıyor.

| # | Önem | Konu | Açıklama / öneri |
|---|---|---|---|
| 1 | Orta (operasyonel) | Hazine LMS anahtarı v1 ve v2'de aynı | v2 vault'u, v1 ile aynı hazine ana anahtarıyla dağıtıldı. Anahtar türetmesi chain id ve epoch'a bağlı, vault adresine bağlı değil. v1'de leaf 0 harcandı; v2 ise zincirde `nextLeaf=0` gösteriyor. Leaf'i zincirden okuyan bir araç (örneğin admin arayüzü) v2'de leaf 0'ı tekrar imzalarsa, aynı one-time leaf iki farklı mesajı imzalamış olur ve bu, LM-OTS güvenliğini zayıflatır. Bu testte leaf 0 atlandı (v2 hazine nextLeaf'i 0 → 2). Öneri: hazine leaf'lerini tüm dağıtımlar boyunca zincir dışında takip etmek (veya en az v1'de kullanılan en yüksek leaf + 1'den başlamak). Mainnet için yeni bir master ya da epoch kullanmak. Arayüzde hazine imzalamadan önce bu kontrolü zorunlu kılmak. |
| 2 | Düşük | Hesap bakiye limiti yalnızca `depositETH`'te | `ACCOUNT_BALANCE_CAP` satış, mint ve royalty kredilerine uygulanmıyor; bunlara yalnızca `GLOBAL_TVL_CAP` uygulanıyor. Toplam TVL limite ulaşırsa çekim yapılana kadar mint ve buy `CapExceeded` ile durur. Bu, beta sigortası olarak bilinçli bir tercih; hazine düzenli çekim yapmalı. |
| 3 | Bilgi | Cüzdan başı mint limiti `msg.sender` bazlı | Limit PQ hesap başına değil, cüzdan başınadır. Birden çok cüzdanla aşılabilir (tasarım gereği). |
| 4 | Bilgi | Vault'a doğrudan gönderilen NFT kurtarılamaz | `depositNFT` dışında vault'a gönderilen bir token hiçbir hesaba atanmaz; kurtarma fonksiyonu yok. Arayüzde uyarı verilmeli. |
| 5 | Bilgi | Recovery yeni anahtarı kalıcı yakılır | İptal edilen recovery'nin yeni anahtarı tekrar kullanılamaz (`KeyAlreadyUsed` doğrulandı). Güvenli bir davranış; istemci her denemede yeni bir anahtar türetmeli. |

v1 raporundaki "rotasyon listing'leri öldürmüyor" bulgusu v2'de giderildi. Ayrıca `SetCosigner` artık listing'leri öldürüyor (senaryo 13).

## Anomaliler

- Bu testnette Arbitrum makbuzlarındaki `gasUsedForL1` tüm işlemlerde 0 geldi; L1 veri ücreti yansımıyor. Mainnet maliyeti daha yüksek olacaktır (her imzalı op ~2.5 KB, hesap açma ~5 KB calldata).
- Değer taşıyan `eth_call` simülasyonları, çağıran cüzdanda o değer kadar bakiye olmasını gerektiriyor (node bakiye kontrolü yapıyor). v2 betiği bu yüzden ilgili cüzdanları simülasyondan önce dolduruyor.
- OpenZeppelin ERC721, vault onayı yokken `depositNFT` ile başkasının token'ını çekme girişimini `ERC721InsufficientApproval`, onay varken `ERC721IncorrectOwner` ile reddediyor. İkisi de doğru bir reddir.
- RPC kaynaklı bir hata veya yeniden deneme gerekmedi.

## İşlem başına gerçek maliyet (gas fiyatı 0.01 gwei, L1 ücreti 0, Genesis fiyatı 0.0014 ETH)

| İşlem | Gas | Gas ücreti (ETH) | Kullanıcının toplam ödediği (ETH) |
|---|---|---|---|
| openAccount | 814k–856k | ~0.0000083 | ~0.0000083 (yalnızca gas) |
| mint x1 | 255,164 | 0.00000255 | 0.00140255 |
| mint x2 | 393,458 | 0.00000393 | 0.00280393 |
| mint x3 | 531,753–600,153 | 0.0000053–0.0000060 | ~0.0042057 |
| execute List | 458k–504k | ~0.0000048 | ~0.0000048 (yalnızca gas) |
| buy (0.001 ETH listing) | 182,869 | 0.00000183 | 0.00100183 |
| execute Cancel | ~345k | ~0.0000034 | yalnızca gas |
| execute TransferNft | 423k–431k | ~0.0000043 | yalnızca gas |
| execute UnvaultNft | 425,206 | 0.0000043 | yalnızca gas |
| execute WithdrawEth | 351k–360k | ~0.0000035 | yalnızca gas |
| execute RotateKey | 688,973 | 0.0000069 | yalnızca gas |
| execute SetCosigner | 379,320 | 0.0000038 | yalnızca gas |
| startRecovery | 715k–723k | ~0.0000072 | yalnızca gas |

Mint'te gas, fiyattan bağımsızdır: ilk token ~255k gas, her ek token ~138k gas. Toplam maliyetin %99.8'inden fazlası mint fiyatıdır. Her imzalı `execute` çağrısının yaklaşık 300k gas'ı LMS doğrulamasından gelir. Bir mint'in 0.0014 ETH'lik geliri hazineye şöyle bölünür: %2.5 platform ücreti (0.000035) ve 0.001365 creator payı. Genesis'in creator'ı hazine olduğu için mint gelirinin tamamı hazineye gider.

## Son durum (v2)

- Vault hesapları: 1 hazine + A–F (A=2, B=3, C=4, D=5, E=6, F=7). NFT'ler UI demosu için hesaplarda bırakıldı.
- UI demosu için açık listing'ler:
  - #5: A, token 3, 0.0012 ETH.
  - #7: D, token 7, 0.003 ETH. Rotasyondan sonra yeni anahtarla açıldı.
  - #9: E, token 1, 0.0025 ETH. Cosigner değişiminden sonra F cüzdanıyla açıldı.
- Launch'lar kapalı ve admin deployer olarak kaldı; ikisi de testte doğrulandı.
- Test cüzdanlarındaki ETH deployer'a geri süpürüldü; her cüzdanda ~0.00001 ETH toz bırakıldı.

## v1 koşusu (önceki dağıtım)

İlk koşu v1 dağıtımına karşı yapıldı (vault `0xbe6cd289f96debfafa709908f20a75ca588daedf`, factory `0x8975e72c700a7cabf13ccdfdb46b263cf977ddb5`, Genesis `0x313aEB59804Fc03973be5B8E834edBFFc2122c15`, fiyat 0.0007 ETH). Senaryo 1–12 orada da **97/97** geçti. O koşunun bulgusu, `_rotate`'in `listingGen`'i artırmamasıydı; rotasyondan önce açılan listing'ler geçerli kalıyordu. v2'deki değişiklikler:

- `_rotate` ve `_setCosigner` artık `listingGen += 1` yapıyor; anahtar veya cosigner cüzdanı değişince açık listing'ler ölüyor.
- Genesis fiyatı 0.0007 → 0.0014 ETH oldu. Arz (3333) ve cüzdan başı limit (3) aynı kaldı.

Bu koşuya, değişikliği doğrulayan senaryo 13 eklendi. v1'in test durumu ve anahtarları ayrı dosyalarda (`-v1` eki) saklanıyor.


## 0. Fonlama — —

Deployer'dan test cüzdanlarına ETH gönderimi.

İşlemler:

- eth transfer `fund-A` — başarılı — gas 21000 — [0x8791b5c75b914d2e9cabe95db7ed14b070e60a99ec49d2a9f18aa222db916a27](https://explorer.testnet.chain.robinhood.com/tx/0x8791b5c75b914d2e9cabe95db7ed14b070e60a99ec49d2a9f18aa222db916a27)
- eth transfer `fund-B` — başarılı — gas 21000 — [0xf4b71e3f07d1c370896797406c0dac4c794eff7a043efad7e6c8e044391cea6e](https://explorer.testnet.chain.robinhood.com/tx/0xf4b71e3f07d1c370896797406c0dac4c794eff7a043efad7e6c8e044391cea6e)
- eth transfer `fund-C` — başarılı — gas 21000 — [0xe45891011b239f4180eb2d7b8aeba3c45530a1f6c4337d1d6823ad7f6767d051](https://explorer.testnet.chain.robinhood.com/tx/0xe45891011b239f4180eb2d7b8aeba3c45530a1f6c4337d1d6823ad7f6767d051)
- eth transfer `fund-D` — başarılı — gas 21000 — [0xb02ec7b99e8fecb3035bd0ee8272ba7c48b84245be8a736004ea2fd8e219b76e](https://explorer.testnet.chain.robinhood.com/tx/0xb02ec7b99e8fecb3035bd0ee8272ba7c48b84245be8a736004ea2fd8e219b76e)
- eth transfer `fund-E` — başarılı — gas 21000 — [0x4af6f943666782175938caab9cd84be6fa486fb0e44f942fbe710762892b7efe](https://explorer.testnet.chain.robinhood.com/tx/0x4af6f943666782175938caab9cd84be6fa486fb0e44f942fbe710762892b7efe)
- eth transfer `fund-F` — başarılı — gas 21000 — [0x51489b8cc58466f5f2ec1cfef6014c9b293df84b53eb53ca2ef54e7df4b6f022](https://explorer.testnet.chain.robinhood.com/tx/0x51489b8cc58466f5f2ec1cfef6014c9b293df84b53eb53ca2ef54e7df4b6f022)
- eth transfer `topup-E-1` — başarılı — gas 21000 — [0xd270a544bae3922ab163435052346b2e5e2db51632428c432a02999ea8c08b40](https://explorer.testnet.chain.robinhood.com/tx/0xd270a544bae3922ab163435052346b2e5e2db51632428c432a02999ea8c08b40)
- eth transfer `topup-C-1` — başarılı — gas 21000 — [0x35d06d5ff5cd03e6c4f3b042b5f7fec70157211125d87945dfa16e16c1169d11](https://explorer.testnet.chain.robinhood.com/tx/0x35d06d5ff5cd03e6c4f3b042b5f7fec70157211125d87945dfa16e16c1169d11)

## 1. Hesap açma — GEÇTİ

A–F cüzdanları rastgele 32 baytlık master'lardan türetilen LMS anahtarlarıyla, leaf 0 proof-of-possession imzalarıyla PQ hesap açar. Kayıtlı anahtarın tekrar kullanımı ve başka cosigner'a bağlı PoP reddedilmeli.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A PQ hesap açar (id 2) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-A](https://explorer.testnet.chain.robinhood.com/tx/0xac1d236c90f178e97acb4f0859f0a044f49b24317f1a76719d8eb76e2b819e29) |
| B PQ hesap açar (id 3) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-B](https://explorer.testnet.chain.robinhood.com/tx/0x9c35e6b9856d38198dcdab64c2ea1770d26b9b55bfa7f1b5f8724db5329ff04a) |
| C PQ hesap açar (id 4) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-C](https://explorer.testnet.chain.robinhood.com/tx/0xc816de92dc83692f438f39a34f490353a41be9b0a643040efa47a3f175604676) |
| D PQ hesap açar (id 5) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-D](https://explorer.testnet.chain.robinhood.com/tx/0x696892962917e76d0e0b1d819a8015f1622267e3a9154a8271a956de54c8016f) |
| E PQ hesap açar (id 6) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-E](https://explorer.testnet.chain.robinhood.com/tx/0x62bfbcf524556204fd6c8d06aaf8370a307162ced6929115be8d427927c18b46) |
| F PQ hesap açar (id 7) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-F](https://explorer.testnet.chain.robinhood.com/tx/0x24c63cc2c13f8a66cf698ffb8bf92551916d73287d83b51da993dffd4b11b5f1) |
| Kayıtlı anahtarla tekrar hesap açma | KeyAlreadyUsed | KeyAlreadyUsed | GEÇTİ | eth_call |
| Başka cosigner'a bağlı PoP (B, A'nın PoP'unu kullanır) | BadSignature | BadSignature | GEÇTİ | eth_call |
| Kayıtlı anahtar: zincirde gönderilen tx | status=reverted | status=reverted | GEÇTİ | [1-reuse-key-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x5c92bd22ed017352c50a24648dd85966d834ca8f872614b5f377839acd2beeaa) |

İşlemler:

- openAccount `open-A` — başarılı — gas 826667 — [0xac1d236c90f178e97acb4f0859f0a044f49b24317f1a76719d8eb76e2b819e29](https://explorer.testnet.chain.robinhood.com/tx/0xac1d236c90f178e97acb4f0859f0a044f49b24317f1a76719d8eb76e2b819e29)
- openAccount `open-B` — başarılı — gas 839354 — [0x9c35e6b9856d38198dcdab64c2ea1770d26b9b55bfa7f1b5f8724db5329ff04a](https://explorer.testnet.chain.robinhood.com/tx/0x9c35e6b9856d38198dcdab64c2ea1770d26b9b55bfa7f1b5f8724db5329ff04a)
- openAccount `open-C` — başarılı — gas 814196 — [0xc816de92dc83692f438f39a34f490353a41be9b0a643040efa47a3f175604676](https://explorer.testnet.chain.robinhood.com/tx/0xc816de92dc83692f438f39a34f490353a41be9b0a643040efa47a3f175604676)
- openAccount `open-D` — başarılı — gas 822578 — [0x696892962917e76d0e0b1d819a8015f1622267e3a9154a8271a956de54c8016f](https://explorer.testnet.chain.robinhood.com/tx/0x696892962917e76d0e0b1d819a8015f1622267e3a9154a8271a956de54c8016f)
- openAccount `open-E` — başarılı — gas 856082 — [0x62bfbcf524556204fd6c8d06aaf8370a307162ced6929115be8d427927c18b46](https://explorer.testnet.chain.robinhood.com/tx/0x62bfbcf524556204fd6c8d06aaf8370a307162ced6929115be8d427927c18b46)
- openAccount `open-F` — başarılı — gas 826715 — [0x24c63cc2c13f8a66cf698ffb8bf92551916d73287d83b51da993dffd4b11b5f1](https://explorer.testnet.chain.robinhood.com/tx/0x24c63cc2c13f8a66cf698ffb8bf92551916d73287d83b51da993dffd4b11b5f1)
- openAccount (revert) `1-reuse-key-onchain` — revert (beklenen) — gas 620645 — [0x5c92bd22ed017352c50a24648dd85966d834ca8f872614b5f377839acd2beeaa](https://explorer.testnet.chain.robinhood.com/tx/0x5c92bd22ed017352c50a24648dd85966d834ca8f872614b5f377839acd2beeaa)

## 2. Mint ve limitler — GEÇTİ

Genesis mint'i (0.0014 ETH), cüzdan başı 3 limiti, yanlış ödeme, vault holdings/ownerOf, hazine geliri ve on-chain tokenURI.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A'nın 4. mint'i | WalletLimit | WalletLimit | GEÇTİ | eth_call |
| 4. mint zincirde gönderildi | status=reverted, ETH iade | status=reverted | GEÇTİ | [2-walletlimit-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x087641c2466dd3bbbeaa59089dac859ec08e48ed86900558f09baff46dfb6bda) |
| Eksik ödeme (B, 1 adet, 0.0013 ETH) | WrongPayment | WrongPayment | GEÇTİ | eth_call |
| Fazla ödeme (B, 1 adet, 0.0015 ETH) | WrongPayment | WrongPayment | GEÇTİ | eth_call |
| A vault holdings + ownerOf (token 1,2,3) | holdings=[1,2,3], ownerOf=vault, ownerAccount=2 | holdings=[1,2,3], ownerOf=0xFe50c546331b55924966b32B98707Bec89883591, ownerAccount=2 | GEÇTİ | eth_call |
| B vault holdings + ownerOf (token 4,5) | holdings=[4,5], ownerOf=vault, ownerAccount=3 | holdings=[4,5], ownerOf=0xFe50c546331b55924966b32B98707Bec89883591, ownerAccount=3 | GEÇTİ | eth_call |
| C vault holdings + ownerOf (token 6) | holdings=[6], ownerOf=vault, ownerAccount=4 | holdings=[6], ownerOf=0xFe50c546331b55924966b32B98707Bec89883591, ownerAccount=4 | GEÇTİ | eth_call |
| D vault holdings + ownerOf (token 7,8,9) | holdings=[7,8,9], ownerOf=vault, ownerAccount=5 | holdings=[7,8,9], ownerOf=0xFe50c546331b55924966b32B98707Bec89883591, ownerAccount=5 | GEÇTİ | eth_call |
| totalMinted artışı | 9 | 9 | GEÇTİ | eth_call |
| Hazine bakiyesi tüm mint gelirini alır (fee %2.5 + creator payı) | +12600000000000000 wei (fee 315000000000000 + creator 12285000000000000) | +12600000000000000 wei | GEÇTİ | eth_call |
| tokenURI(1) eth_call | base64 JSON + SVG image + traits | name="Qwaddle Genesis #1", svg 20588 bayt, 10 trait: Background=Midnight Sun; Body=Emperor; Belly=Plain; Feet=Snow Boots; Neck=Forest Scarf; Charm=None; Eyes=Bright; Beak=Classic; Headwear=None; Held Item=Ice Axe | GEÇTİ | eth_call |

İşlemler:

- mint x3 `mint-A` — başarılı — gas 600153 — [0x9947711144b186679610ea0e99ed614ae65d56e894b3c5d27d1767a3d6f4de0d](https://explorer.testnet.chain.robinhood.com/tx/0x9947711144b186679610ea0e99ed614ae65d56e894b3c5d27d1767a3d6f4de0d)
- mint (revert) `2-walletlimit-onchain` — revert (beklenen) — gas 28430 — [0x087641c2466dd3bbbeaa59089dac859ec08e48ed86900558f09baff46dfb6bda](https://explorer.testnet.chain.robinhood.com/tx/0x087641c2466dd3bbbeaa59089dac859ec08e48ed86900558f09baff46dfb6bda)
- mint x2 `mint-B` — başarılı — gas 393458 — [0x25b2f5e7dd3ee703b1c69db4fb74fcc2d6a6ece14fd5f021796e4a879ea861cb](https://explorer.testnet.chain.robinhood.com/tx/0x25b2f5e7dd3ee703b1c69db4fb74fcc2d6a6ece14fd5f021796e4a879ea861cb)
- mint x1 `mint-C` — başarılı — gas 255164 — [0xdcae298efed17cd2c0f9f66edf730bcf628ac259f086687bdf67a3c7d464493e](https://explorer.testnet.chain.robinhood.com/tx/0xdcae298efed17cd2c0f9f66edf730bcf628ac259f086687bdf67a3c7d464493e)
- mint x3 `mint-D` — başarılı — gas 531753 — [0xdb942a77b10bbb3c5d1465430b96aaca1b9df0fac3c551b4221badd7e26c0d2b](https://explorer.testnet.chain.robinhood.com/tx/0xdb942a77b10bbb3c5d1465430b96aaca1b9df0fac3c551b4221badd7e26c0d2b)

## 3. Listeleme ve satın alma — GEÇTİ

A token X'i 0.001 ETH'ye listeler, E satın alır. Satıcı payı, hazine (pazar ücreti + royalty) ve NFT hareketi wei düzeyinde kontrol edilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A token #1'i 0.001 ETH'ye listeler (listing 1) | isListingValid=true | isListingValid=true | GEÇTİ | [list-X](https://explorer.testnet.chain.robinhood.com/tx/0xe6aa0c574d933fcd0c3ede70ab95497bb25a44f7d924b75c0a1cafef7b5b3ed8) |
| A'nın vault bakiyesi | +940000000000000 wei (fiyat - %1 - %5) | +940000000000000 wei | GEÇTİ | [buy-X](https://explorer.testnet.chain.robinhood.com/tx/0xc426a2ed4b4494921735beefecdd4079d5352bd946a11e7a2572bbdafbef250f) |
| Hazine fee + royalty alır | +60000000000000 wei (10000000000000 + 50000000000000) | +60000000000000 wei | GEÇTİ | [buy-X](https://explorer.testnet.chain.robinhood.com/tx/0xc426a2ed4b4494921735beefecdd4079d5352bd946a11e7a2572bbdafbef250f) |
| E'nin vault bakiyesi değişmez (cüzdandan ödedi) | +0 | +0 | GEÇTİ | eth_call |
| NFT #1 E'nin hesabına geçer | ownerAccount=6, E holdings içerir, A içermez | ownerAccount=6, E=[1], A=[3,2] | GEÇTİ | eth_call |
| Satılan listing kapanır | isListingValid=false | isListingValid=false | GEÇTİ | eth_call |

İşlemler:

- execute List `list-X` — başarılı — gas 503910 — [0xe6aa0c574d933fcd0c3ede70ab95497bb25a44f7d924b75c0a1cafef7b5b3ed8](https://explorer.testnet.chain.robinhood.com/tx/0xe6aa0c574d933fcd0c3ede70ab95497bb25a44f7d924b75c0a1cafef7b5b3ed8)
- buy `buy-X` — başarılı — gas 182869 — [0xc426a2ed4b4494921735beefecdd4079d5352bd946a11e7a2572bbdafbef250f](https://explorer.testnet.chain.robinhood.com/tx/0xc426a2ed4b4494921735beefecdd4079d5352bd946a11e7a2572bbdafbef250f)

## 4. Saldırılar — GEÇTİ

Her biri başarısız olmalı. Önce eth_call (simulateContract) ile custom error doğrulanır; bir kısmı zincire de gönderilip revert ettiği gösterilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| (b) A'nın imzası, opData'da fiyat değiştirilmiş (0.001 -> 0.0000001) | BadSignature | BadSignature | GEÇTİ | eth_call |
| (ek) Aynı imza başka op tipiyle (List imzası TransferNft olarak) | BadSignature | BadSignature | GEÇTİ | eth_call |
| (c) B, A'nın geçerli imzalı op'unu kendi cüzdanından gönderir | NotCosigner | NotCosigner | GEÇTİ | eth_call |
| (c) zincirde gönderildi | status=reverted | status=reverted | GEÇTİ | [4c-notcosigner-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x55ec3d03b5ae7ce240e6ce337d911c11e496b11c73871efdba70f7ad596b563c) |
| (ek) A'nın imzası B'nin hesap id'si ile (B cüzdanından) | BadSignature | BadSignature | GEÇTİ | eth_call |
| (h) Eksik msg.value ile satın alma (0.0009) | WrongPrice | WrongPrice | GEÇTİ | eth_call |
| (h) Fazla msg.value ile satın alma (0.0011) | WrongPrice | WrongPrice | GEÇTİ | eth_call |
| (h) yanlış msg.value zincirde gönderildi | status=reverted | status=reverted | GEÇTİ | [4h-wrongvalue-onchain](https://explorer.testnet.chain.robinhood.com/tx/0xf9816b2d91f78cc11c8190c2d5a3ce458207ca3d7462546341c72087ab3e4227) |
| (a) A'nın kullanılmış list imzasının aynen tekrarı | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| (a) tekrar zincirde gönderildi | status=reverted | status=reverted | GEÇTİ | [4a-replay-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x094952249564f213d2ebbe4d3b7db7fccf92e736c40f1f189e3e9a57b8c3d0d9) |
| (d) nextLeaf'ten düşük leaf ile yeni op (eski leaf imzası, withdraw) | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| (d) leaf 0 (PoP imzası) ile op | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| (e) keyEpoch+1 ile imza (leaf 900) | BadSignature | BadSignature | GEÇTİ | eth_call |
| (e) chainId 31337 için imza (leaf 901) | BadSignature | BadSignature | GEÇTİ | eth_call |
| (e) farklı vault adresi için imza (leaf 902) | BadSignature | BadSignature | GEÇTİ | eth_call |
| (ek) Bakiyeden fazla withdraw (geçerli imza, leaf 903) | InsufficientBalance | InsufficientBalance | GEÇTİ | eth_call |
| (f) B, A'nın token #2'sini kendi hesabından listeler | NotHolder | NotHolder | GEÇTİ | eth_call |
| (f) B, A'nın token #2'sini kendi hesabından transfer eder | NotHolder | NotHolder | GEÇTİ | eth_call |
| (f) B, A'nın token #2'sini kendi cüzdanına unvault eder | NotHolder | NotHolder | GEÇTİ | eth_call |
| (g) A listeler (#2), token B'ye transfer edilir, E eski listing'i almaya çalışır | ListingInactive | ListingInactive | GEÇTİ | eth_call |
| (g) transfer sonrası durum | isListingValid=false, ownerAccount=3, tx reverted | isListingValid=false, ownerAccount=3, tx reverted | GEÇTİ | [list-Y](https://explorer.testnet.chain.robinhood.com/tx/0x5fe45d301044fd970d28297537eec28a9c0b458458b398e1cb46c52788b00ea5)<br>[transfer-Y-to-B](https://explorer.testnet.chain.robinhood.com/tx/0x0bb306b7cc3f73294683a5b59448bc0ac7aebf860f545ea9a0cf8ba462520a15)<br>[4g-stale-onchain](https://explorer.testnet.chain.robinhood.com/tx/0xcef317f7fb227ab0dd37b52045321db632b1d4967c6f2730467c3026b1da932f) |
| (i) Fabrikaya ait olmayan çağıran recordMint | NotCollection | NotCollection | GEÇTİ | eth_call |
| (i) Fabrikaya ait olmayan koleksiyonla depositNFT | NotCollection | NotCollection | GEÇTİ | eth_call |
| (i) recordMint zincirde gönderildi | status=reverted | status=reverted | GEÇTİ | [4i-recordmint-onchain](https://explorer.testnet.chain.robinhood.com/tx/0xc6e14b53ad209b40353a84afb1723368c0b107c8b7e2e866d55e47ce96ed3460) |
| (j) Admin olmayan setCreatorAllowed | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| (j) Admin olmayan openLaunches | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| (ek) Admin olmayan transferAdmin | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| (ek) Bekleyen admin yokken acceptAdmin | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| (j) Allowlist dışı cüzdan createCollection | LaunchesClosed | LaunchesClosed | GEÇTİ | eth_call |
| (j) setCreatorAllowed zincirde gönderildi; durum değişmedi | reverted, allowedCreator(A)=false, launchesOpen=false, admin=deployer | reverted, allowed=false, open=false, admin=true | GEÇTİ | [4j-allow-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x4538538976d79aa9a4bd6a0616aea85ee2ad9722f6cc487dd4e4896f3c1dc9d1) |

İşlemler:

- execute (revert) `4c-notcosigner-onchain` — revert (beklenen) — gas 125130 — [0x55ec3d03b5ae7ce240e6ce337d911c11e496b11c73871efdba70f7ad596b563c](https://explorer.testnet.chain.robinhood.com/tx/0x55ec3d03b5ae7ce240e6ce337d911c11e496b11c73871efdba70f7ad596b563c)
- buy (revert) `4h-wrongvalue-onchain` — revert (beklenen) — gas 47084 — [0xf9816b2d91f78cc11c8190c2d5a3ce458207ca3d7462546341c72087ab3e4227](https://explorer.testnet.chain.robinhood.com/tx/0xf9816b2d91f78cc11c8190c2d5a3ce458207ca3d7462546341c72087ab3e4227)
- execute (revert) `4a-replay-onchain` — revert (beklenen) — gas 125130 — [0x094952249564f213d2ebbe4d3b7db7fccf92e736c40f1f189e3e9a57b8c3d0d9](https://explorer.testnet.chain.robinhood.com/tx/0x094952249564f213d2ebbe4d3b7db7fccf92e736c40f1f189e3e9a57b8c3d0d9)
- execute List `list-Y` — başarılı — gas 503538 — [0x5fe45d301044fd970d28297537eec28a9c0b458458b398e1cb46c52788b00ea5](https://explorer.testnet.chain.robinhood.com/tx/0x5fe45d301044fd970d28297537eec28a9c0b458458b398e1cb46c52788b00ea5)
- execute TransferNft `transfer-Y-to-B` — başarılı — gas 431361 — [0x0bb306b7cc3f73294683a5b59448bc0ac7aebf860f545ea9a0cf8ba462520a15](https://explorer.testnet.chain.robinhood.com/tx/0x0bb306b7cc3f73294683a5b59448bc0ac7aebf860f545ea9a0cf8ba462520a15)
- buy (revert) `4g-stale-onchain` — revert (beklenen) — gas 29177 — [0xcef317f7fb227ab0dd37b52045321db632b1d4967c6f2730467c3026b1da932f](https://explorer.testnet.chain.robinhood.com/tx/0xcef317f7fb227ab0dd37b52045321db632b1d4967c6f2730467c3026b1da932f)
- recordMint (revert) `4i-recordmint-onchain` — revert (beklenen) — gas 32440 — [0xc6e14b53ad209b40353a84afb1723368c0b107c8b7e2e866d55e47ce96ed3460](https://explorer.testnet.chain.robinhood.com/tx/0xc6e14b53ad209b40353a84afb1723368c0b107c8b7e2e866d55e47ce96ed3460)
- setCreatorAllowed (revert) `4j-allow-onchain` — revert (beklenen) — gas 24183 — [0x4538538976d79aa9a4bd6a0616aea85ee2ad9722f6cc487dd4e4896f3c1dc9d1](https://explorer.testnet.chain.robinhood.com/tx/0x4538538976d79aa9a4bd6a0616aea85ee2ad9722f6cc487dd4e4896f3c1dc9d1)

## 5. İptal ve fiyat düzenleme — GEÇTİ

Listing iptali ve iptal + yeniden listeleme ile fiyat düzenleme.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Zaten listeli token'ı tekrar listeleme | AlreadyListed | AlreadyListed | GEÇTİ | eth_call |
| A listing #3'i iptal eder | active=false, isListingValid=false | active=false, isListingValid=false | GEÇTİ | [list-Z](https://explorer.testnet.chain.robinhood.com/tx/0xb3dd3b780f7d2d84879aa59501ebe80d0f5f66516fa862121ac4137169fc31ff)<br>[cancel-Z](https://explorer.testnet.chain.robinhood.com/tx/0xcdb812c3e75d65a46a4226ad4d91806a1959ef7d7e87fe394287b3bf824010bf) |
| İptal edilmiş listing'i satın alma | ListingInactive | ListingInactive | GEÇTİ | eth_call |
| İptal edilmiş listing'i tekrar iptal (geçerli imza) | ListingInactive | ListingInactive | GEÇTİ | eth_call |
| Fiyat düzenleme: #4 (0.0015) iptal, #5 (0.0012) yeni | eski geçersiz, yeni geçerli, price=0.0012, activeListing=5 | eski valid=false, yeni valid=true, price=1200000000000000, activeListing=5 | GEÇTİ | [relist-Z](https://explorer.testnet.chain.robinhood.com/tx/0x22731da70dee73b3438361b85a9c7a5c7641f2c22d66926de0d23a15f3a968d5)<br>[edit-cancel-Z](https://explorer.testnet.chain.robinhood.com/tx/0xbd91ecb761c7812363d2631284a038a4d7950d0035d56641b96f4ed103ff3153)<br>[edit-relist-Z](https://explorer.testnet.chain.robinhood.com/tx/0x66883345a8a9634e8c716bcf74f5b5e256262a2325b8b7fb4b60341b6359f9c9) |

İşlemler:

- execute List `list-Z` — başarılı — gas 474183 — [0xb3dd3b780f7d2d84879aa59501ebe80d0f5f66516fa862121ac4137169fc31ff](https://explorer.testnet.chain.robinhood.com/tx/0xb3dd3b780f7d2d84879aa59501ebe80d0f5f66516fa862121ac4137169fc31ff)
- execute Cancel `cancel-Z` — başarılı — gas 344705 — [0xcdb812c3e75d65a46a4226ad4d91806a1959ef7d7e87fe394287b3bf824010bf](https://explorer.testnet.chain.robinhood.com/tx/0xcdb812c3e75d65a46a4226ad4d91806a1959ef7d7e87fe394287b3bf824010bf)
- execute List `relist-Z` — başarılı — gas 474229 — [0x22731da70dee73b3438361b85a9c7a5c7641f2c22d66926de0d23a15f3a968d5](https://explorer.testnet.chain.robinhood.com/tx/0x22731da70dee73b3438361b85a9c7a5c7641f2c22d66926de0d23a15f3a968d5)
- execute Cancel `edit-cancel-Z` — başarılı — gas 344727 — [0xbd91ecb761c7812363d2631284a038a4d7950d0035d56641b96f4ed103ff3153](https://explorer.testnet.chain.robinhood.com/tx/0xbd91ecb761c7812363d2631284a038a4d7950d0035d56641b96f4ed103ff3153)
- execute List `edit-relist-Z` — başarılı — gas 495132 — [0x66883345a8a9634e8c716bcf74f5b5e256262a2325b8b7fb4b60341b6359f9c9](https://explorer.testnet.chain.robinhood.com/tx/0x66883345a8a9634e8c716bcf74f5b5e256262a2325b8b7fb4b60341b6359f9c9)

## 6. Transfer, unvault, yeniden yatırma — GEÇTİ

B → C hesap içi transfer; C token'ı cüzdanına çıkarır (everLeft), approve + depositNFT ile geri koyar.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| B token #4'yi C hesabına transfer eder | ownerAccount=4 | ownerAccount=4, C=[6,4], B=[2,5] | GEÇTİ | [transfer-B-to-C](https://explorer.testnet.chain.robinhood.com/tx/0xf8ef0ecdf1978d00eff7797679e354951de37aa3365f31a8f9645e6b070eef26) |
| C token #6'yi cüzdanına çıkarır | ownerOf=C cüzdanı, everLeft=true, ownerAccount=0 | ownerOf=C, everLeft=true, ownerAccount=0 | GEÇTİ | [unvault-C](https://explorer.testnet.chain.robinhood.com/tx/0xd0b44641de86cad9d188a3ea68b0558557e4375b8cf7ff033cf7b58ece3da104) |
| (ek) B, C'nin cüzdanındaki token'ı depositNFT ile çekmeye çalışır (vault onaysız) | ERC721InsufficientApproval | ERC721InsufficientApproval | GEÇTİ | eth_call |
| (ek) Vault onaylıyken B, C'nin token'ını kendi hesabına depositNFT | ERC721IncorrectOwner | ERC721IncorrectOwner | GEÇTİ | eth_call |
| C token #6'yi depositNFT ile geri koyar | ownerOf=vault, ownerAccount=4, holdings=[4,6] | ownerOf=vault, ownerAccount=4, holdings=[4,6] | GEÇTİ | [approve-C](https://explorer.testnet.chain.robinhood.com/tx/0x9d79bc7e5ecb909b2f188441d5e7492d97f2132a2a86808ab8a81c7cf0b3e8d5)<br>[deposit-C](https://explorer.testnet.chain.robinhood.com/tx/0x3bc536e2de01bddbae6d3f5ee140f1caa17894e61cf715deac86e295f88502d5) |

İşlemler:

- execute TransferNft `transfer-B-to-C` — başarılı — gas 423289 — [0xf8ef0ecdf1978d00eff7797679e354951de37aa3365f31a8f9645e6b070eef26](https://explorer.testnet.chain.robinhood.com/tx/0xf8ef0ecdf1978d00eff7797679e354951de37aa3365f31a8f9645e6b070eef26)
- execute UnvaultNft `unvault-C` — başarılı — gas 425206 — [0xd0b44641de86cad9d188a3ea68b0558557e4375b8cf7ff033cf7b58ece3da104](https://explorer.testnet.chain.robinhood.com/tx/0xd0b44641de86cad9d188a3ea68b0558557e4375b8cf7ff033cf7b58ece3da104)
- ERC721 approve `approve-C` — başarılı — gas 48752 — [0x9d79bc7e5ecb909b2f188441d5e7492d97f2132a2a86808ab8a81c7cf0b3e8d5](https://explorer.testnet.chain.robinhood.com/tx/0x9d79bc7e5ecb909b2f188441d5e7492d97f2132a2a86808ab8a81c7cf0b3e8d5)
- depositNFT `deposit-C` — başarılı — gas 149177 — [0x3bc536e2de01bddbae6d3f5ee140f1caa17894e61cf715deac86e295f88502d5](https://explorer.testnet.chain.robinhood.com/tx/0x3bc536e2de01bddbae6d3f5ee140f1caa17894e61cf715deac86e295f88502d5)

## 7. ETH çekme — GEÇTİ

A vault bakiyesinin yarısını cüzdanına çeker; tutarlar gas dahil birebir kontrol edilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A vault bakiyesinden 470000000000000 wei çeker | vault -470000000000000, cüzdan +470000000000000 - gas(3512890000000), totalBalances -470000000000000 | vault -470000000000000, cüzdan 466487110000000, totalBalances -470000000000000 | GEÇTİ | [withdraw-A](https://explorer.testnet.chain.robinhood.com/tx/0x459dec97f0ddcb92b18e76417cc9fe3dd9b300caa1f3f4943cf8b13239213d71) |

İşlemler:

- execute WithdrawEth `withdraw-A` — başarılı — gas 351289 — [0x459dec97f0ddcb92b18e76417cc9fe3dd9b300caa1f3f4943cf8b13239213d71](https://explorer.testnet.chain.robinhood.com/tx/0x459dec97f0ddcb92b18e76417cc9fe3dd9b300caa1f3f4943cf8b13239213d71)

## 8. Anahtar rotasyonu — GEÇTİ

D yeni anahtara (epoch 1, PoP) geçer; eski anahtar reddedilir, yeni anahtar çalışır.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| D yeni anahtara döner (epoch 1, PoP) | keyEpoch=1, nextLeaf=1, main.I=0x6c885d9e223c6519f87c509a44654771 | keyEpoch=1, nextLeaf=1, main.I=0x6c885d9e223c6519f87c509a44654771 | GEÇTİ | [rotate-D](https://explorer.testnet.chain.robinhood.com/tx/0x6c37fac34564614afb70a6474727d13fae24aa058e1af9b91c68eb78124cbdfc) |
| Eski anahtarla (yeni epoch digest'i) op | BadSignature | BadSignature | GEÇTİ | eth_call |
| Eski anahtarla (eski epoch digest'i) op | BadSignature | BadSignature | GEÇTİ | eth_call |
| Yeni anahtarla op (token #7 listelenir) | başarılı, listing geçerli | listing #7 valid=true | GEÇTİ | [list-D-newkey](https://explorer.testnet.chain.robinhood.com/tx/0xf3807a73d8b8141fb35f3054c2c3b7f2bd65dcfce8e98ec2b423ac3849fa2d1c) |

İşlemler:

- execute RotateKey `rotate-D` — başarılı — gas 688973 — [0x6c37fac34564614afb70a6474727d13fae24aa058e1af9b91c68eb78124cbdfc](https://explorer.testnet.chain.robinhood.com/tx/0x6c37fac34564614afb70a6474727d13fae24aa058e1af9b91c68eb78124cbdfc)
- execute List `list-D-newkey` — başarılı — gas 457667 — [0xf3807a73d8b8141fb35f3054c2c3b7f2bd65dcfce8e98ec2b423ac3849fa2d1c](https://explorer.testnet.chain.robinhood.com/tx/0xf3807a73d8b8141fb35f3054c2c3b7f2bd65dcfce8e98ec2b423ac3849fa2d1c)

## 9. Cosigner değişimi — GEÇTİ

E cosigner'ını F'nin cüzdanına taşır; eski cüzdan reddedilir, F cüzdanı + E anahtarı çalışır.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| E cosigner'ını F cüzdanına taşır | cosignerOf(E)=F, accountsOf(F) içerir 6 | cosigner=F, accountsOf(F)=[7,6] | GEÇTİ | [setcosigner-E](https://explorer.testnet.chain.robinhood.com/tx/0x083823b6d297ab0d7445c808751a482fff3c78a933493383650cfb3e2ff1ff8f) |
| E'nin eski cüzdanı E imzalı op'u gönderir | NotCosigner | NotCosigner | GEÇTİ | eth_call |
| Eski cüzdan: zincirde gönderildi | status=reverted | status=reverted | GEÇTİ | [9-old-wallet-onchain](https://explorer.testnet.chain.robinhood.com/tx/0xcb69429b67810aeeabb472dd79239e2cda4ba0b4e765887ada15513dd6b7c694) |
| F cüzdanı + E anahtarı E hesabı için op (token #1 listelenir) | başarılı | listing #9 valid=true | GEÇTİ | [list-E-via-F](https://explorer.testnet.chain.robinhood.com/tx/0x1c5c1579a1ca8a8d9e5d3cb596e89a5222c37099654b031aebc91ceb91abb4b5) |

İşlemler:

- execute SetCosigner `setcosigner-E` — başarılı — gas 379320 — [0x083823b6d297ab0d7445c808751a482fff3c78a933493383650cfb3e2ff1ff8f](https://explorer.testnet.chain.robinhood.com/tx/0x083823b6d297ab0d7445c808751a482fff3c78a933493383650cfb3e2ff1ff8f)
- execute (revert) `9-old-wallet-onchain` — revert (beklenen) — gas 125040 — [0xcb69429b67810aeeabb472dd79239e2cda4ba0b4e765887ada15513dd6b7c694](https://explorer.testnet.chain.robinhood.com/tx/0xcb69429b67810aeeabb472dd79239e2cda4ba0b4e765887ada15513dd6b7c694)
- execute List (F cüzdanından) `list-E-via-F` — başarılı — gas 470208 — [0x1c5c1579a1ca8a8d9e5d3cb596e89a5222c37099654b031aebc91ceb91abb4b5](https://explorer.testnet.chain.robinhood.com/tx/0x1c5c1579a1ca8a8d9e5d3cb596e89a5222c37099654b031aebc91ceb91abb4b5)

## 10. Kurtarma (recovery) — GEÇTİ

F kurtarma anahtarıyla recovery başlatır, ana anahtarla iptal eder; zamanlayıcı ve iptal durumları kontrol edilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| F kurtarma anahtarıyla recovery başlatır (deployer gönderir) | readyAt = blok zamanı + 259200s, newMain=0x8fe664fcb153971396fc061b4093a768 | readyAt=1796833130 (blok 1796573930, fark 259200s), newMain=0x8fe664fcb153971396fc061b4093a768 | GEÇTİ | [startrecovery-F-1](https://explorer.testnet.chain.robinhood.com/tx/0x84890722a1e92be934b4d60126d7d22ce6a154bf133ebffc861b5941bf42de21) |
| Kullanılmış recovery imzasının tekrarı | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| Gecikme dolmadan finalizeRecovery | RecoveryNotReady | RecoveryNotReady | GEÇTİ | eth_call |
| F ana anahtarı recovery'yi iptal eder | readyAt=0, newCosigner=0x0 | readyAt=0, newCosigner=0x0000000000000000000000000000000000000000 | GEÇTİ | [cancelrecovery-F-1](https://explorer.testnet.chain.robinhood.com/tx/0x7752c90257b6fc5f2e75d5e2c5b7ebbc24ac557a7292f834ad7f01855dc98ac3) |
| Bekleyen recovery yokken finalizeRecovery | NoRecovery | NoRecovery | GEÇTİ | eth_call |
| İptal edilen recovery'nin yeni anahtarıyla tekrar başlatma (yeni recovery leaf) | KeyAlreadyUsed | KeyAlreadyUsed | GEÇTİ | eth_call |
| İkinci recovery: gecikme dolmadan finalizeRecovery | RecoveryNotReady | RecoveryNotReady | GEÇTİ | eth_call |
| İkinci recovery: zamanlayıcı | readyAt = 1796573936 + 259200 | readyAt=1796833136, finalize -> RecoveryNotReady | GEÇTİ | [startrecovery-F-2](https://explorer.testnet.chain.robinhood.com/tx/0xb6086d294eba02e327c9cfc0095cdf2a28377298f42b7d480a75d99202d4262e) |
| Son durum: bekleyen recovery yok, hesap değişmedi | readyAt=0, cosigner=F, epoch=0, recoveryNextLeaf=3 | readyAt=0, cosigner=F, epoch=0, recoveryNextLeaf=3 | GEÇTİ | [cancelrecovery-F-2](https://explorer.testnet.chain.robinhood.com/tx/0x5b7a6eb7d27c87eca0115914030730c7503e1c1158df26052cf046b7d181b3d9) |

İşlemler:

- startRecovery `startrecovery-F-1` — başarılı — gas 715038 — [0x84890722a1e92be934b4d60126d7d22ce6a154bf133ebffc861b5941bf42de21](https://explorer.testnet.chain.robinhood.com/tx/0x84890722a1e92be934b4d60126d7d22ce6a154bf133ebffc861b5941bf42de21)
- execute CancelRecovery `cancelrecovery-F-1` — başarılı — gas 325351 — [0x7752c90257b6fc5f2e75d5e2c5b7ebbc24ac557a7292f834ad7f01855dc98ac3](https://explorer.testnet.chain.robinhood.com/tx/0x7752c90257b6fc5f2e75d5e2c5b7ebbc24ac557a7292f834ad7f01855dc98ac3)
- startRecovery `startrecovery-F-2` — başarılı — gas 723492 — [0xb6086d294eba02e327c9cfc0095cdf2a28377298f42b7d480a75d99202d4262e](https://explorer.testnet.chain.robinhood.com/tx/0xb6086d294eba02e327c9cfc0095cdf2a28377298f42b7d480a75d99202d4262e)
- execute CancelRecovery `cancelrecovery-F-2` — başarılı — gas 329524 — [0x5b7a6eb7d27c87eca0115914030730c7503e1c1158df26052cf046b7d181b3d9](https://explorer.testnet.chain.robinhood.com/tx/0x5b7a6eb7d27c87eca0115914030730c7503e1c1158df26052cf046b7d181b3d9)

## 11. Hazine — GEÇTİ

Hazine (hesap 1) ana LMS anahtarı + deployer cosigner ile gelirin bir kısmını deployer'a çeker.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Hazine (hesap 1) 1000000000000000 wei'yi deployer'a çeker (hazine ana anahtarı + deployer cosigner) | hazine -1000000000000000, deployer +1000000000000000 - gas(3596730000000) | hazine -1000000000000000, deployer 996403270000000 | GEÇTİ | [withdraw-treasury](https://explorer.testnet.chain.robinhood.com/tx/0x8ab42660f062b29435e8da9074ba36bcb92259ec61391c229f1bc5646d08460e) |
| Hazine imzasını başka cüzdan gönderir | NotCosigner | NotCosigner | GEÇTİ | eth_call |

İşlemler:

- execute WithdrawEth (hazine) `withdraw-treasury` — başarılı — gas 359673 — [0x8ab42660f062b29435e8da9074ba36bcb92259ec61391c229f1bc5646d08460e](https://explorer.testnet.chain.robinhood.com/tx/0x8ab42660f062b29435e8da9074ba36bcb92259ec61391c229f1bc5646d08460e)

## 12. Leaf muhasebesi — GEÇTİ

Her hesap için nextLeaf'in başarılı her imzalı op'ta tam bir kez ilerlediği kontrol edilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A (hesap 2) leaf sayımı | nextLeaf=10 (1 + 9 başarılı op), recoveryNextLeaf=1 | nextLeaf=10, recoveryNextLeaf=1, epoch=0 | GEÇTİ | eth_call |
| B (hesap 3) leaf sayımı | nextLeaf=2 (1 + 1 başarılı op), recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=0 | GEÇTİ | eth_call |
| C (hesap 4) leaf sayımı | nextLeaf=2 (1 + 1 başarılı op), recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=0 | GEÇTİ | eth_call |
| D (hesap 5) leaf sayımı (rotasyon öncesi 2 op, epoch 0 nextLeaf 3; rotasyon nextLeaf'i 1'e sıfırlar) | nextLeaf=2 (1 + 1 başarılı op), recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=1 | GEÇTİ | eth_call |
| E (hesap 6) leaf sayımı | nextLeaf=4 (1 + 3 başarılı op), recoveryNextLeaf=1 | nextLeaf=4, recoveryNextLeaf=1, epoch=0 | GEÇTİ | eth_call |
| F (hesap 7) leaf sayımı | nextLeaf=3 (1 + 2 başarılı op), recoveryNextLeaf=3 | nextLeaf=3, recoveryNextLeaf=3, epoch=0 | GEÇTİ | eth_call |
| Hazine (hesap 1) leaf sayımı | nextLeaf=2 (1 + 1 başarılı op), recoveryNextLeaf=0 | nextLeaf=2, recoveryNextLeaf=0, epoch=0 | GEÇTİ | eth_call |

## 13. v2 değişikliği: anahtar/cosigner değişimi açık listing'leri öldürür — GEÇTİ

Listeleme sonrası RotateKey: eski listing geçersiz olmalı, satın alma ListingInactive ile reddedilmeli, aynı token yeni anahtarla tekrar listelenebilmeli. Listeleme sonrası SetCosigner: listing geçersiz olmalı.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| D token #7'yi listeler (#6), sonra RotateKey | isListingValid=false, listingGen 0 -> 1 | isListingValid=false, listingGen 0 -> 1 | GEÇTİ | [list-D-prerotate](https://explorer.testnet.chain.robinhood.com/tx/0x37332f5209b2888b20f55356d2614d155d42bd28442df03e5e3218cb9600ecdc)<br>[rotate-D](https://explorer.testnet.chain.robinhood.com/tx/0x6c37fac34564614afb70a6474727d13fae24aa058e1af9b91c68eb78124cbdfc) |
| E rotasyon öncesi listing'i (#6) satın almaya çalışır | ListingInactive | ListingInactive | GEÇTİ | eth_call |
| Ölü listing'i satın alma zincirde gönderildi | status=reverted, ETH iade | status=reverted | GEÇTİ | [13-rotate-buy-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x4abe1e9cc95c21cf61637a7543a7aaf3c2ce03fb4d6b8d68631a68fc1354eb48) |
| Rotasyondan sonra aynı token (#7) yeni anahtarla tekrar listelenir | yeni listing geçerli, eski geçersiz | yeni #7 valid=true, eski #6 valid=false | GEÇTİ | [list-D-newkey](https://explorer.testnet.chain.robinhood.com/tx/0xf3807a73d8b8141fb35f3054c2c3b7f2bd65dcfce8e98ec2b423ac3849fa2d1c) |
| E token #1'i listeler (#8), sonra SetCosigner | önce geçerli, sonra isListingValid=false, listingGen 0 -> 1 | önce true, sonra false, listingGen 0 -> 1 | GEÇTİ | [list-E-precosigner](https://explorer.testnet.chain.robinhood.com/tx/0x0194444f6507094bdd410f669d8082b044efec23e2b92e2c3588277d000f6cb3)<br>[setcosigner-E](https://explorer.testnet.chain.robinhood.com/tx/0x083823b6d297ab0d7445c808751a482fff3c78a933493383650cfb3e2ff1ff8f) |
| C, cosigner değişiminden önceki listing'i (#8) satın almaya çalışır | ListingInactive | ListingInactive | GEÇTİ | eth_call |

İşlemler:

- execute List `list-D-prerotate` — başarılı — gas 482625 — [0x37332f5209b2888b20f55356d2614d155d42bd28442df03e5e3218cb9600ecdc](https://explorer.testnet.chain.robinhood.com/tx/0x37332f5209b2888b20f55356d2614d155d42bd28442df03e5e3218cb9600ecdc)
- buy (revert) `13-rotate-buy-onchain` — revert (beklenen) — gas 33592 — [0x4abe1e9cc95c21cf61637a7543a7aaf3c2ce03fb4d6b8d68631a68fc1354eb48](https://explorer.testnet.chain.robinhood.com/tx/0x4abe1e9cc95c21cf61637a7543a7aaf3c2ce03fb4d6b8d68631a68fc1354eb48)
- execute List `list-E-precosigner` — başarılı — gas 469962 — [0x0194444f6507094bdd410f669d8082b044efec23e2b92e2c3588277d000f6cb3](https://explorer.testnet.chain.robinhood.com/tx/0x0194444f6507094bdd410f669d8082b044efec23e2b92e2c3588277d000f6cb3)

## Muhasebe değişmezi — GEÇTİ

Her ana adımdan sonra: hesap bakiyeleri toplamı == totalBalances == vault'un ETH bakiyesi.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Toplam bakiye tutarlılığı (mint) | sum(balance) == totalBalances == vault ETH | sum=12600000000000000 total=12600000000000000 held=12600000000000000 | GEÇTİ | eth_call |
| Toplam bakiye tutarlılığı (buy) | sum(balance) == totalBalances == vault ETH | sum=13600000000000000 total=13600000000000000 held=13600000000000000 | GEÇTİ | eth_call |
| Toplam bakiye tutarlılığı (withdraw) | sum(balance) == totalBalances == vault ETH | sum=13130000000000000 total=13130000000000000 held=13130000000000000 | GEÇTİ | eth_call |
| Toplam bakiye tutarlılığı (treasury) | sum(balance) == totalBalances == vault ETH | sum=12130000000000000 total=12130000000000000 held=12130000000000000 | GEÇTİ | eth_call |

## Temizlik — —

Test cüzdanlarındaki artan ETH deployer'a geri gönderildi.

İşlemler:

- eth transfer `sweep-A-1796573959885` — başarılı — gas 21000 — [0x2de23688176abfd6c27043a0bc4ba17e3c31b4e9414e372b513831945eb308ac](https://explorer.testnet.chain.robinhood.com/tx/0x2de23688176abfd6c27043a0bc4ba17e3c31b4e9414e372b513831945eb308ac)
- eth transfer `sweep-B-1796573961900` — başarılı — gas 21000 — [0x326c4ff215501797c1fc8e68f1829f535ebfcf3857c694c8d1884b62d7919718](https://explorer.testnet.chain.robinhood.com/tx/0x326c4ff215501797c1fc8e68f1829f535ebfcf3857c694c8d1884b62d7919718)
- eth transfer `sweep-C-1796573963847` — başarılı — gas 21000 — [0xf61fcc14e50d8074d584e48a4c2f1ab8a14be6df3024575f4c14e0abeed56d2d](https://explorer.testnet.chain.robinhood.com/tx/0xf61fcc14e50d8074d584e48a4c2f1ab8a14be6df3024575f4c14e0abeed56d2d)
- eth transfer `sweep-D-1796573965748` — başarılı — gas 21000 — [0xc951e0f31409bd87ed55eb1af015703c6cdd16a905520baa54020b995e0b6b3d](https://explorer.testnet.chain.robinhood.com/tx/0xc951e0f31409bd87ed55eb1af015703c6cdd16a905520baa54020b995e0b6b3d)
- eth transfer `sweep-E-1796573967724` — başarılı — gas 21000 — [0x41dc2d985cd55e656d52650fa6a0f67212fae4bc8dd5331e1da1643b319020d2](https://explorer.testnet.chain.robinhood.com/tx/0x41dc2d985cd55e656d52650fa6a0f67212fae4bc8dd5331e1da1643b319020d2)
- eth transfer `sweep-F-1796573969144` — başarılı — gas 21000 — [0xf9a1cceae748133f3877d8ed7aecdc48c0cb0239904e85ee47a96268593957b0](https://explorer.testnet.chain.robinhood.com/tx/0xf9a1cceae748133f3877d8ed7aecdc48c0cb0239904e85ee47a96268593957b0)

## Gas ve maliyet

Gas fiyatı testte sabit 0.01 gwei idi. Arbitrum Nitro makbuzlarındaki `gasUsedForL1` alanı tüm işlemlerde 0 geldi (bu testnet L1 veri ücreti yansıtmıyor); bu yüzden L1 ücreti 0 olarak raporlanmıştır. Mainnet'te calldata'sı büyük olan işlemler (LMS imzası 2508 bayt, hesap açma ~5 KB) için L1 bileşeni baskın olacaktır.

| İşlem tipi | Adet | Gas (min–maks) | Ortalama gas | gasUsedForL1 | Ortalama ücret (ETH) |
|---|---|---|---|---|---|
| ERC721 approve | 1 | 48752–48752 | 48752 | 0 | 0.00000048752 |
| buy (revert) | 3 | 29177–47084 | 36617 | 0 | 0.000000366176666666 |
| buy | 1 | 182869–182869 | 182869 | 0 | 0.00000182869 |
| depositNFT | 1 | 149177–149177 | 149177 | 0 | 0.00000149177 |
| eth transfer | 14 | 21000–21000 | 21000 | 0 | 0.00000021 |
| execute (revert) | 3 | 125040–125130 | 125100 | 0 | 0.000001251 |
| execute Cancel | 2 | 344705–344727 | 344716 | 0 | 0.00000344716 |
| execute CancelRecovery | 2 | 325351–329524 | 327437 | 0 | 0.000003274375 |
| execute List (F cüzdanından) | 1 | 470208–470208 | 470208 | 0 | 0.00000470208 |
| execute List | 8 | 457667–503910 | 482655 | 0 | 0.0000048265575 |
| execute RotateKey | 1 | 688973–688973 | 688973 | 0 | 0.00000688973 |
| execute SetCosigner | 1 | 379320–379320 | 379320 | 0 | 0.0000037932 |
| execute TransferNft | 2 | 423289–431361 | 427325 | 0 | 0.00000427325 |
| execute UnvaultNft | 1 | 425206–425206 | 425206 | 0 | 0.00000425206 |
| execute WithdrawEth (hazine) | 1 | 359673–359673 | 359673 | 0 | 0.00000359673 |
| execute WithdrawEth | 1 | 351289–351289 | 351289 | 0 | 0.00000351289 |
| mint (revert) | 1 | 28430–28430 | 28430 | 0 | 0.0000002843 |
| mint x1 | 1 | 255164–255164 | 255164 | 0 | 0.00000255164 |
| mint x2 | 1 | 393458–393458 | 393458 | 0 | 0.00000393458 |
| mint x3 | 2 | 531753–600153 | 565953 | 0 | 0.00000565953 |
| openAccount (revert) | 1 | 620645–620645 | 620645 | 0 | 0.00000620645 |
| openAccount | 6 | 814196–856082 | 830932 | 0 | 0.00000830932 |
| recordMint (revert) | 1 | 32440–32440 | 32440 | 0 | 0.0000003244 |
| setCreatorAllowed (revert) | 1 | 24183–24183 | 24183 | 0 | 0.00000024183 |
| startRecovery | 2 | 715038–723492 | 719265 | 0 | 0.00000719265 |

Testteki tüm işlemlerin toplam gas ücreti: 0.00018805171 ETH (59 işlem).
