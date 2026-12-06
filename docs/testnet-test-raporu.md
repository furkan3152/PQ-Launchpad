# Qwaddle — Robinhood Chain Testnet Uçtan Uca Test Raporu

Tarih: 2026-12-06 · Ağ: Robinhood Chain testnet (chain id 46630) · Explorer: https://explorer.testnet.chain.robinhood.com

| Sözleşme | Adres |
|---|---|
| QwaddleVault | [0xbe6cd289f96debfafa709908f20a75ca588daedf](https://explorer.testnet.chain.robinhood.com/address/0xbe6cd289f96debfafa709908f20a75ca588daedf) |
| QwaddleFactory | [0x8975e72c700a7cabf13ccdfdb46b263cf977ddb5](https://explorer.testnet.chain.robinhood.com/address/0x8975e72c700a7cabf13ccdfdb46b263cf977ddb5) |
| Qwaddle Genesis | [0x313aEB59804Fc03973be5B8E834edBFFc2122c15](https://explorer.testnet.chain.robinhood.com/address/0x313aEB59804Fc03973be5B8E834edBFFc2122c15) |

Test hesapları (her biri ayrı cüzdan ve ayrı rastgele LMS master'ları):

| Hesap | Vault hesap id | Cosigner cüzdanı |
|---|---|---|
| A | 2 | [0xB21DF2A9B2A4a65f9Ade67eF33e610Ef37a80042](https://explorer.testnet.chain.robinhood.com/address/0xB21DF2A9B2A4a65f9Ade67eF33e610Ef37a80042) |
| B | 3 | [0x67A1e1eC430ce37242d49d06E268A0a7C91A8207](https://explorer.testnet.chain.robinhood.com/address/0x67A1e1eC430ce37242d49d06E268A0a7C91A8207) |
| C | 4 | [0x6dcDaC130ce2Ba994caF91C463Ed898d28420f2F](https://explorer.testnet.chain.robinhood.com/address/0x6dcDaC130ce2Ba994caF91C463Ed898d28420f2F) |
| D | 6 | [0x500b787e86cc6412cEBECd46462920FE15A83B5d](https://explorer.testnet.chain.robinhood.com/address/0x500b787e86cc6412cEBECd46462920FE15A83B5d) |
| E | 7 | [0x1DFb00cAA84a6E199d0125039fd40e1Cd98a9C2e](https://explorer.testnet.chain.robinhood.com/address/0x1DFb00cAA84a6E199d0125039fd40e1Cd98a9C2e) |
| F | 5 | [0x793C5E90FaaBC81F8b033FE1181eaf6ecFb7DfAe](https://explorer.testnet.chain.robinhood.com/address/0x793C5E90FaaBC81F8b033FE1181eaf6ecFb7DfAe) |
| Hazine | 1 | [0xaBb5585D7cF77feE095a57F55F899c537C929385](https://explorer.testnet.chain.robinhood.com/address/0xaBb5585D7cF77feE095a57F55F899c537C929385) |

**Özet:** 97/97 kontrol geçti.

## Yöntem

- Test, `contracts/scripts/testnet-e2e.ts` betiğiyle (viem + `@qwaddle/pq-signer`) gerçek zincirde koşturuldu. Her imza gerçek bir LMS (RFC 8554, H10/W4) imzasıdır; digest'ler chain id 46630 ve canlı vault adresiyle üretildi.
- 6 test cüzdanı (A–F) ve her biri için rastgele 32 baytlık ana ve kurtarma master'ları üretildi. Anahtarlar yalnızca yerel, izinleri 600 olan bir dosyada tutuldu; repoya yazılmadı.
- Beklenen her revert önce `eth_call` (simulateContract) ile custom error adıyla doğrulandı. 9 tanesi ayrıca zincire gönderildi ve `status=reverted` olarak kaydedildi: tekrar hesap açma, 4. mint, NotCosigner, replay, yanlış ödeme, eski listing, recordMint, setCreatorAllowed ve eski cosigner.
- Leaf güvenliği: betik her (anahtar, leaf) çifti için imzalanan digest'i kaydeder. Aynı leaf'le farklı bir mesaj imzalanmaya çalışılırsa durur. Zincire hiç gitmeyecek, başarısız olması beklenen imzalar normal sıranın hiç ulaşmayacağı 900+ leaf'lerle atıldı. Bu yüzden nextLeaf sayımı temiz kaldı. (b) ve (c) saldırılarında kullanılan imza, daha sonra aynı leaf ve aynı mesajla meşru olarak gönderilen imzanın kendisidir; dolayısıyla leaf yeniden kullanımı yoktur.

## Bulgular

**Sözleşme hatası bulunmadı.** Tüm senaryolarda beklenen davranış wei düzeyinde doğrulandı. Muhasebe değişmezi (bakiyeler toplamı = totalBalances = vault ETH bakiyesi) her adımda korundu.

Kod incelemesinden çıkan, test sırasında doğrulanan veya not edilen konular:

| # | Önem | Konu | Açıklama / öneri |
|---|---|---|---|
| 1 | Düşük | Anahtar rotasyonu listing'leri öldürmüyor | `_rotate` `listingGen`'i artırmıyor; `finalizeRecovery` ise artırıyor. Ana anahtar şüphesiyle rotasyon yapan bir kullanıcının eski anahtarla açılmış listing'leri geçerli kalır. Listing açmak için cosigner da gerektiği için doğrudan bir hırsızlık yolu değildir. Yine de rotasyonda `listingGen += 1` yapılması daha tutarlı olur. Mevcut sözleşme değiştirilemez; bir sonraki sürüm için not. |
| 2 | Düşük | Hesap bakiye limiti yalnızca `depositETH`'te | `ACCOUNT_BALANCE_CAP` (5 ETH) satış, mint ve royalty kredilerine uygulanmıyor; bunlara yalnızca `GLOBAL_TVL_CAP` (100 ETH) uygulanıyor. Toplam TVL limite ulaşırsa çekim yapılana kadar tüm mint ve buy işlemleri `CapExceeded` ile durur. Bu, beta için bilinçli bir sigortadır; operasyonel olarak izlenmeli (hazine düzenli çekim yapmalı). |
| 3 | Bilgi | Cüzdan başı mint limiti `msg.sender` bazlı | Limit cüzdan başınadır, PQ hesap başına değil. Birden çok cüzdanla aşılabilir (Sybil). Bu tasarım gereğidir. |
| 4 | Bilgi | Vault'a doğrudan gönderilen NFT kurtarılamaz | `depositNFT` dışında `transferFrom` ile vault'a gönderilen bir token hiçbir hesaba atanmaz ve kurtarma fonksiyonu yoktur. Kullanıcı arayüzünde uyarı verilmeli. |
| 5 | Bilgi | Hazine leaf 0 | Hazine hesabı constructor'da PoP'suz açıldığı için nextLeaf=0'dan başlar. İlk hazine op'u leaf 0 ile yapıldı. Bu, dağıtımda leaf 0'ın hiç imzalanmadığı varsayımına dayanır (keygen betiği imza atmıyor). |
| 6 | Bilgi | Recovery yeni anahtarı kalıcı yakılır | İptal edilen bir recovery'nin yeni ana anahtarı `keyIdUsed` olarak kalır (`KeyAlreadyUsed` doğrulandı). Bu güvenli bir davranıştır; ancak istemci her recovery denemesinde yeni bir master/epoch türetmelidir. |

## Anomaliler

- Bu testnette Arbitrum makbuzlarındaki `gasUsedForL1` tüm işlemlerde 0 geldi; L1 veri ücreti yansımıyor. Mainnet maliyeti bu rapordaki rakamlardan belirgin şekilde yüksek olacaktır (her imzalı op ~2.5 KB, hesap açma ~5 KB calldata).
- Değer taşıyan `eth_call` simülasyonları, çağıran cüzdanda o değer kadar bakiye olmasını gerektiriyor (node bakiye kontrolü yapıyor). İlk koşuda B ve E cüzdanlarında bakiye yetersiz kaldığı için 3 simülasyon "insufficient funds" verdi; cüzdanlar doldurulup aynı kontroller yeniden koşturuldu ve geçti. Bu sözleşmeyle değil, test düzeneğiyle ilgili bir durumdur.
- `6-deposit-thief`: Test beklentisi ilk koşuda `ERC721IncorrectOwner` olarak yazılmıştı. OpenZeppelin ERC721 önce onayı kontrol ettiği için, onay yokken `ERC721InsufficientApproval` döndü. Her ikisi de doğru bir reddir; beklenti düzeltildi. Vault onaylıyken yapılan aynı saldırı `ERC721IncorrectOwner` ile reddedildi.
- Tx gönderiminde RPC kaynaklı bir hata veya yeniden deneme gerekmedi.

## İşlem başına gerçek maliyet (gas fiyatı 0.01 gwei, L1 ücreti 0)

| İşlem | Gas | Gas ücreti (ETH) | Kullanıcının toplam ödediği |
|---|---|---|---|
| openAccount | ~800–831k | ~0.0000083 | yalnızca gas |
| mint x1 | 255,164 | 0.00000255 | 0.0007 + gas |
| mint x2 | 393,458 | 0.00000393 | 0.0014 + gas |
| mint x3 | 531,753–600,153 | 0.0000053–0.0000060 | 0.0021 + gas |
| execute List | 461–495k | ~0.0000048 | yalnızca gas |
| buy | 182,869 | 0.00000183 | 0.001 (fiyat) + gas |
| execute TransferNft | 406–440k | ~0.0000042 | yalnızca gas |
| execute WithdrawEth | ~339–355k | ~0.0000035 | yalnızca gas |
| execute RotateKey | 662,246 | 0.0000066 | yalnızca gas |
| startRecovery | 711–740k | ~0.0000073 | yalnızca gas |

İmzalı her `execute` çağrısının yaklaşık 300k gas'ı LMS doğrulamasından gelir. Mint'te ilk token ~255k gas, her ek token ~138k gas tutar (trait seed'i ve vault kaydı dahil).

## Son durum

- Vault'ta 7 kullanıcı hesabı (1 hazine + A–F) bulunuyor. NFT'ler UI demosu için hesaplarda bırakıldı. Aktif listing'ler: #5 (A, token 3, 0.0012 ETH), #6 (D, token 7, 0.003 ETH) ve #7 (E, token 1, 0.0025 ETH).
- Launch'lar kapalı ve admin deployer olarak kaldı; ikisi de testte doğrulandı.
- Test cüzdanlarındaki ETH deployer'a geri süpürüldü; her cüzdanda ~0.00001 ETH toz bırakıldı.


## 0. Fonlama — —

Deployer'dan test cüzdanlarına ETH gönderimi.

İşlemler:

- eth transfer `fund-A` — başarılı — gas 21000 — [0xcd9d7848e63d4e237dacf6fd8c4525688532537bcdc38bb92e4d7136eae5d590](https://explorer.testnet.chain.robinhood.com/tx/0xcd9d7848e63d4e237dacf6fd8c4525688532537bcdc38bb92e4d7136eae5d590)
- eth transfer `fund-B` — başarılı — gas 21000 — [0x79037a5b8607b63a7a19ea17933806681747f00637a6825f96385c393734354b](https://explorer.testnet.chain.robinhood.com/tx/0x79037a5b8607b63a7a19ea17933806681747f00637a6825f96385c393734354b)
- eth transfer `fund-C` — başarılı — gas 21000 — [0x828cd8b8d6e3962968bb3451f890516246f1218031542cfe41671bbe66293197](https://explorer.testnet.chain.robinhood.com/tx/0x828cd8b8d6e3962968bb3451f890516246f1218031542cfe41671bbe66293197)
- eth transfer `fund-F` — başarılı — gas 21000 — [0x5b0c06c369985499883def33f73ece52845970acea74193d3ccfa57d140fa0d7](https://explorer.testnet.chain.robinhood.com/tx/0x5b0c06c369985499883def33f73ece52845970acea74193d3ccfa57d140fa0d7)
- eth transfer `topup-A` — başarılı — gas 21000 — [0xdfe88b64666ddef5a670f778b11515dd009497f4bde5fd2235440d597cd7a03e](https://explorer.testnet.chain.robinhood.com/tx/0xdfe88b64666ddef5a670f778b11515dd009497f4bde5fd2235440d597cd7a03e)
- eth transfer `fund-D` — başarılı — gas 21000 — [0xa697f69c56fbc016edb3efad497d1b36f6146ad78ec080a8ab54d7904cc2c859](https://explorer.testnet.chain.robinhood.com/tx/0xa697f69c56fbc016edb3efad497d1b36f6146ad78ec080a8ab54d7904cc2c859)
- eth transfer `fund-E` — başarılı — gas 21000 — [0x30db0d8d19bf471e08fd1778c4af02f0c02f05337e796521c4c8738ff742d05b](https://explorer.testnet.chain.robinhood.com/tx/0x30db0d8d19bf471e08fd1778c4af02f0c02f05337e796521c4c8738ff742d05b)
- eth transfer `topup-B-1` — başarılı — gas 21000 — [0xa0af9c33f887205f8a82decbf72621026e86fac699953e26627fedff5cba98d1](https://explorer.testnet.chain.robinhood.com/tx/0xa0af9c33f887205f8a82decbf72621026e86fac699953e26627fedff5cba98d1)
- eth transfer `topup-E-1` — başarılı — gas 21000 — [0x4934ab8b39dd204fe67c24cbe7e2d2735ad1b9de84e95cc5458886ad4c728558](https://explorer.testnet.chain.robinhood.com/tx/0x4934ab8b39dd204fe67c24cbe7e2d2735ad1b9de84e95cc5458886ad4c728558)

## 1. Hesap açma — GEÇTİ

A–F cüzdanları rastgele 32 baytlık master'lardan türetilen LMS anahtarlarıyla, leaf 0 proof-of-possession imzalarıyla PQ hesap açar. Kayıtlı anahtarın tekrar kullanımı ve başka cosigner'a bağlı PoP reddedilmeli.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A PQ hesap açar (id 2) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-A](https://explorer.testnet.chain.robinhood.com/tx/0x26a345644b28b0c9f262b0a3d409e68851303205ba4b9ec47de31fb5019176b2) |
| B PQ hesap açar (id 3) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-B](https://explorer.testnet.chain.robinhood.com/tx/0xed255eb583ecbc19d1e95a2ab8c648a5c692fa4572cf576cfe493dcac5bfa672) |
| C PQ hesap açar (id 4) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-C](https://explorer.testnet.chain.robinhood.com/tx/0xccf197723015e80222527c3cdf6994404a23b1e7b2ff969bb6e22593fdf240c9) |
| F PQ hesap açar (id 5) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-F](https://explorer.testnet.chain.robinhood.com/tx/0x6d551bef0d93fddf2acbe89082898e582010174dd0f22246dfcef7d8c6da7f36) |
| Kayıtlı anahtarla tekrar hesap açma | KeyAlreadyUsed | KeyAlreadyUsed | GEÇTİ | eth_call |
| Başka cosigner'a bağlı PoP (B, A'nın PoP'unu kullanır) | BadSignature | BadSignature | GEÇTİ | eth_call |
| Kayıtlı anahtar: zincirde gönderilen tx | status=reverted | status=reverted | GEÇTİ | [1-reuse-key-onchain](https://explorer.testnet.chain.robinhood.com/tx/0xfcb07a7f49e158a7f965da6fdaf27da40b029ba7ee47f0c945ecc3bc862ee4f5) |
| D PQ hesap açar (id 6) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-D](https://explorer.testnet.chain.robinhood.com/tx/0x2e726170f6ca26b3843957b1840748b4341bcb788e107226bb7b82a6bd26405d) |
| E PQ hesap açar (id 7) | cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0 | cosigner=true nextLeaf=1 rec=1 epoch=0 | GEÇTİ | [open-E](https://explorer.testnet.chain.robinhood.com/tx/0x3bb54220a4fdc2bd4693489eb34fce32a9bc217f20102dcb6f8e66d454d95205) |

İşlemler:

- openAccount `open-A` — başarılı — gas 818309 — [0x26a345644b28b0c9f262b0a3d409e68851303205ba4b9ec47de31fb5019176b2](https://explorer.testnet.chain.robinhood.com/tx/0x26a345644b28b0c9f262b0a3d409e68851303205ba4b9ec47de31fb5019176b2)
- openAccount `open-B` — başarılı — gas 818357 — [0xed255eb583ecbc19d1e95a2ab8c648a5c692fa4572cf576cfe493dcac5bfa672](https://explorer.testnet.chain.robinhood.com/tx/0xed255eb583ecbc19d1e95a2ab8c648a5c692fa4572cf576cfe493dcac5bfa672)
- openAccount `open-C` — başarılı — gas 830972 — [0xccf197723015e80222527c3cdf6994404a23b1e7b2ff969bb6e22593fdf240c9](https://explorer.testnet.chain.robinhood.com/tx/0xccf197723015e80222527c3cdf6994404a23b1e7b2ff969bb6e22593fdf240c9)
- openAccount `open-F` — başarılı — gas 797468 — [0x6d551bef0d93fddf2acbe89082898e582010174dd0f22246dfcef7d8c6da7f36](https://explorer.testnet.chain.robinhood.com/tx/0x6d551bef0d93fddf2acbe89082898e582010174dd0f22246dfcef7d8c6da7f36)
- openAccount (revert) `1-reuse-key-onchain` — revert (beklenen) — gas 612287 — [0xfcb07a7f49e158a7f965da6fdaf27da40b029ba7ee47f0c945ecc3bc862ee4f5](https://explorer.testnet.chain.robinhood.com/tx/0xfcb07a7f49e158a7f965da6fdaf27da40b029ba7ee47f0c945ecc3bc862ee4f5)
- openAccount `open-D` — başarılı — gas 814160 — [0x2e726170f6ca26b3843957b1840748b4341bcb788e107226bb7b82a6bd26405d](https://explorer.testnet.chain.robinhood.com/tx/0x2e726170f6ca26b3843957b1840748b4341bcb788e107226bb7b82a6bd26405d)
- openAccount `open-E` — başarılı — gas 805874 — [0x3bb54220a4fdc2bd4693489eb34fce32a9bc217f20102dcb6f8e66d454d95205](https://explorer.testnet.chain.robinhood.com/tx/0x3bb54220a4fdc2bd4693489eb34fce32a9bc217f20102dcb6f8e66d454d95205)

## 2. Mint ve limitler — GEÇTİ

Genesis mint'i (0.0007 ETH), cüzdan başı 3 limiti, yanlış ödeme, vault holdings/ownerOf, hazine geliri ve on-chain tokenURI.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A'nın 4. mint'i | WalletLimit | WalletLimit | GEÇTİ | eth_call |
| 4. mint zincirde gönderildi | status=reverted, ETH iade | status=reverted | GEÇTİ | [2-walletlimit-onchain](https://explorer.testnet.chain.robinhood.com/tx/0xd2371bdc1e0ed48d8415dd8c964b33ae4ed439260a0c8a06561b996a508e4149) |
| Eksik ödeme (B, 1 adet, 0.0006 ETH) | WrongPayment | WrongPayment | GEÇTİ | eth_call |
| Fazla ödeme (B, 1 adet, 0.0008 ETH) | WrongPayment | WrongPayment | GEÇTİ | eth_call |
| A vault holdings + ownerOf (token 1,2,3) | holdings=[1,2,3], ownerOf=vault, ownerAccount=2 | holdings=[1,2,3], ownerOf=0xbE6Cd289f96deBFAfa709908f20A75cA588dAeDF, ownerAccount=2 | GEÇTİ | eth_call |
| B vault holdings + ownerOf (token 4,5) | holdings=[4,5], ownerOf=vault, ownerAccount=3 | holdings=[4,5], ownerOf=0xbE6Cd289f96deBFAfa709908f20A75cA588dAeDF, ownerAccount=3 | GEÇTİ | eth_call |
| C vault holdings + ownerOf (token 6) | holdings=[6], ownerOf=vault, ownerAccount=4 | holdings=[6], ownerOf=0xbE6Cd289f96deBFAfa709908f20A75cA588dAeDF, ownerAccount=4 | GEÇTİ | eth_call |
| D vault holdings + ownerOf (token 7,8,9) | holdings=[7,8,9], ownerOf=vault, ownerAccount=6 | holdings=[7,8,9], ownerOf=0xbE6Cd289f96deBFAfa709908f20A75cA588dAeDF, ownerAccount=6 | GEÇTİ | eth_call |
| totalMinted artışı | 9 | 9 | GEÇTİ | eth_call |
| Hazine bakiyesi tüm mint gelirini alır (fee %2.5 + creator payı) | +6300000000000000 wei (fee 157500000000000 + creator 6142500000000000) | +6300000000000000 wei | GEÇTİ | eth_call |
| tokenURI(1) eth_call | base64 JSON + SVG image + traits | name="Qwaddle Genesis #1", svg 22743 bayt, 10 trait: Background=Ice Cave; Body=Adelie; Belly=Heart; Feet=Snow Boots; Neck=Ice Scarf; Charm=Station Pass; Eyes=Happy; Beak=Coral; Headwear=Crystal Crest; Held Item=Fish | GEÇTİ | eth_call |

İşlemler:

- mint x3 `mint-A` — başarılı — gas 600153 — [0x9b65caacc79a072a108cd118c66494ef7de8c65248c89340f9d7cc5c0983fe5d](https://explorer.testnet.chain.robinhood.com/tx/0x9b65caacc79a072a108cd118c66494ef7de8c65248c89340f9d7cc5c0983fe5d)
- mint (revert) `2-walletlimit-onchain` — revert (beklenen) — gas 28430 — [0xd2371bdc1e0ed48d8415dd8c964b33ae4ed439260a0c8a06561b996a508e4149](https://explorer.testnet.chain.robinhood.com/tx/0xd2371bdc1e0ed48d8415dd8c964b33ae4ed439260a0c8a06561b996a508e4149)
- mint x2 `mint-B` — başarılı — gas 393458 — [0x66eb0645fb3eca623a045d5a763af0c088d87717ab132ec506a9184780ff73b5](https://explorer.testnet.chain.robinhood.com/tx/0x66eb0645fb3eca623a045d5a763af0c088d87717ab132ec506a9184780ff73b5)
- mint x1 `mint-C` — başarılı — gas 255164 — [0xe1ef3d7dd7608daa0b9c22421e74a9232b4409cd0a99bc93b2bbbd26766ef511](https://explorer.testnet.chain.robinhood.com/tx/0xe1ef3d7dd7608daa0b9c22421e74a9232b4409cd0a99bc93b2bbbd26766ef511)
- mint x3 `mint-D` — başarılı — gas 531753 — [0x087cff5d5fecaacbd5ae3374daa7420e4f0c8a20da5e13f730a5b6216b8700e1](https://explorer.testnet.chain.robinhood.com/tx/0x087cff5d5fecaacbd5ae3374daa7420e4f0c8a20da5e13f730a5b6216b8700e1)

## 3. Listeleme ve satın alma — GEÇTİ

A token X'i 0.001 ETH'ye listeler, E satın alır. Satıcı payı, hazine (pazar ücreti + royalty) ve NFT hareketi wei düzeyinde kontrol edilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A token #1'i 0.001 ETH'ye listeler (listing 1) | isListingValid=true | isListingValid=true | GEÇTİ | [list-X](https://explorer.testnet.chain.robinhood.com/tx/0x175790373235456357fe3b4ad0a6b82c989f83b8d3d7f49e7c361e14dd526810) |
| A'nın vault bakiyesi | +940000000000000 wei (fiyat - %1 - %5) | +940000000000000 wei | GEÇTİ | [buy-X](https://explorer.testnet.chain.robinhood.com/tx/0x8cf6cb59f210c75467757a209761b26422aea370505de4763c6ef74eef0715f2) |
| Hazine fee + royalty alır | +60000000000000 wei (10000000000000 + 50000000000000) | +60000000000000 wei | GEÇTİ | [buy-X](https://explorer.testnet.chain.robinhood.com/tx/0x8cf6cb59f210c75467757a209761b26422aea370505de4763c6ef74eef0715f2) |
| E'nin vault bakiyesi değişmez (cüzdandan ödedi) | +0 | +0 | GEÇTİ | eth_call |
| NFT #1 E'nin hesabına geçer | ownerAccount=7, E holdings içerir, A içermez | ownerAccount=7, E=[1], A=[3,2] | GEÇTİ | eth_call |
| Satılan listing kapanır | isListingValid=false | isListingValid=false | GEÇTİ | eth_call |

İşlemler:

- execute List `list-X` — başarılı — gas 495468 — [0x175790373235456357fe3b4ad0a6b82c989f83b8d3d7f49e7c361e14dd526810](https://explorer.testnet.chain.robinhood.com/tx/0x175790373235456357fe3b4ad0a6b82c989f83b8d3d7f49e7c361e14dd526810)
- buy `buy-X` — başarılı — gas 182869 — [0x8cf6cb59f210c75467757a209761b26422aea370505de4763c6ef74eef0715f2](https://explorer.testnet.chain.robinhood.com/tx/0x8cf6cb59f210c75467757a209761b26422aea370505de4763c6ef74eef0715f2)

## 4. Saldırılar — GEÇTİ

Her biri başarısız olmalı. Önce eth_call (simulateContract) ile custom error doğrulanır; bir kısmı zincire de gönderilip revert ettiği gösterilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| (b) A'nın imzası, opData'da fiyat değiştirilmiş (0.001 -> 0.0000001) | BadSignature | BadSignature | GEÇTİ | eth_call |
| (ek) Aynı imza başka op tipiyle (List imzası TransferNft olarak) | BadSignature | BadSignature | GEÇTİ | eth_call |
| (c) B, A'nın geçerli imzalı op'unu kendi cüzdanından gönderir | NotCosigner | NotCosigner | GEÇTİ | eth_call |
| (c) zincirde gönderildi | status=reverted | status=reverted | GEÇTİ | [4c-notcosigner-onchain](https://explorer.testnet.chain.robinhood.com/tx/0xbd6bd57c426172941d6b745dc79b5a3f5a7d61fd9242236c213e6c16be1e1831) |
| (ek) A'nın imzası B'nin hesap id'si ile (B cüzdanından) | BadSignature | BadSignature | GEÇTİ | eth_call |
| (h) Eksik msg.value ile satın alma (0.0009) | WrongPrice | WrongPrice | GEÇTİ | eth_call |
| (h) Fazla msg.value ile satın alma (0.0011) | WrongPrice | WrongPrice | GEÇTİ | eth_call |
| (h) yanlış msg.value zincirde gönderildi | status=reverted | status=reverted | GEÇTİ | [4h-wrongvalue-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x3d93055d4406dab185723912866dede2021dc9a2deab2e6d64e1acb4709eaad0) |
| (a) A'nın kullanılmış list imzasının aynen tekrarı | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| (a) tekrar zincirde gönderildi | status=reverted | status=reverted | GEÇTİ | [4a-replay-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x1d59d6e6d26e5cb3bff42647901d6166c79bfd5198b6d05916a29affd0498458) |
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
| (g) transfer sonrası durum | isListingValid=false, ownerAccount=3, tx reverted | isListingValid=false, ownerAccount=3, tx reverted | GEÇTİ | [list-Y](https://explorer.testnet.chain.robinhood.com/tx/0x0c09484d49f55e450a3953b6eac64f8e58aac52125f77ed8048e0dd5e23df7b0)<br>[transfer-Y-to-B](https://explorer.testnet.chain.robinhood.com/tx/0x5f576489330f28421891b99cafd5a023d003d6ffddcfb96f12033feae46c70b7)<br>[4g-stale-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x711bb5eb92aab5d28c65449a1fe4cf1a539e83b7f6accbc5ec35fa463a6dc62a) |
| (i) Fabrikaya ait olmayan çağıran recordMint | NotCollection | NotCollection | GEÇTİ | eth_call |
| (i) Fabrikaya ait olmayan koleksiyonla depositNFT | NotCollection | NotCollection | GEÇTİ | eth_call |
| (i) recordMint zincirde gönderildi | status=reverted | status=reverted | GEÇTİ | [4i-recordmint-onchain](https://explorer.testnet.chain.robinhood.com/tx/0xf5b5bee00362f9729fb210c41af74444cc4c7ed9d21efb2b56e97bccd07b5dff) |
| (j) Admin olmayan setCreatorAllowed | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| (j) Admin olmayan openLaunches | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| (ek) Admin olmayan transferAdmin | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| (ek) Bekleyen admin yokken acceptAdmin | NotAdmin | NotAdmin | GEÇTİ | eth_call |
| (j) Allowlist dışı cüzdan createCollection | LaunchesClosed | LaunchesClosed | GEÇTİ | eth_call |
| (j) setCreatorAllowed zincirde gönderildi; durum değişmedi | reverted, allowedCreator(A)=false, launchesOpen=false, admin=deployer | reverted, allowed=false, open=false, admin=true | GEÇTİ | [4j-allow-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x684c246d40ad1546aa233c2a746c75863d87eca94992bf40d60cbcf6ec85d97d) |

İşlemler:

- execute (revert) `4c-notcosigner-onchain` — revert (beklenen) — gas 124950 — [0xbd6bd57c426172941d6b745dc79b5a3f5a7d61fd9242236c213e6c16be1e1831](https://explorer.testnet.chain.robinhood.com/tx/0xbd6bd57c426172941d6b745dc79b5a3f5a7d61fd9242236c213e6c16be1e1831)
- buy (revert) `4h-wrongvalue-onchain` — revert (beklenen) — gas 47084 — [0x3d93055d4406dab185723912866dede2021dc9a2deab2e6d64e1acb4709eaad0](https://explorer.testnet.chain.robinhood.com/tx/0x3d93055d4406dab185723912866dede2021dc9a2deab2e6d64e1acb4709eaad0)
- execute (revert) `4a-replay-onchain` — revert (beklenen) — gas 124950 — [0x1d59d6e6d26e5cb3bff42647901d6166c79bfd5198b6d05916a29affd0498458](https://explorer.testnet.chain.robinhood.com/tx/0x1d59d6e6d26e5cb3bff42647901d6166c79bfd5198b6d05916a29affd0498458)
- execute List `list-Y` — başarılı — gas 470058 — [0x0c09484d49f55e450a3953b6eac64f8e58aac52125f77ed8048e0dd5e23df7b0](https://explorer.testnet.chain.robinhood.com/tx/0x0c09484d49f55e450a3953b6eac64f8e58aac52125f77ed8048e0dd5e23df7b0)
- execute TransferNft `transfer-Y-to-B` — başarılı — gas 406083 — [0x5f576489330f28421891b99cafd5a023d003d6ffddcfb96f12033feae46c70b7](https://explorer.testnet.chain.robinhood.com/tx/0x5f576489330f28421891b99cafd5a023d003d6ffddcfb96f12033feae46c70b7)
- buy (revert) `4g-stale-onchain` — revert (beklenen) — gas 29177 — [0x711bb5eb92aab5d28c65449a1fe4cf1a539e83b7f6accbc5ec35fa463a6dc62a](https://explorer.testnet.chain.robinhood.com/tx/0x711bb5eb92aab5d28c65449a1fe4cf1a539e83b7f6accbc5ec35fa463a6dc62a)
- recordMint (revert) `4i-recordmint-onchain` — revert (beklenen) — gas 32440 — [0xf5b5bee00362f9729fb210c41af74444cc4c7ed9d21efb2b56e97bccd07b5dff](https://explorer.testnet.chain.robinhood.com/tx/0xf5b5bee00362f9729fb210c41af74444cc4c7ed9d21efb2b56e97bccd07b5dff)
- setCreatorAllowed (revert) `4j-allow-onchain` — revert (beklenen) — gas 24183 — [0x684c246d40ad1546aa233c2a746c75863d87eca94992bf40d60cbcf6ec85d97d](https://explorer.testnet.chain.robinhood.com/tx/0x684c246d40ad1546aa233c2a746c75863d87eca94992bf40d60cbcf6ec85d97d)

## 5. İptal ve fiyat düzenleme — GEÇTİ

Listing iptali ve iptal + yeniden listeleme ile fiyat düzenleme.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Zaten listeli token'ı tekrar listeleme | AlreadyListed | AlreadyListed | GEÇTİ | eth_call |
| A listing #3'i iptal eder | active=false, isListingValid=false | active=false, isListingValid=false | GEÇTİ | [list-Z](https://explorer.testnet.chain.robinhood.com/tx/0x92b02d7d55b7f72437b30e0d4cb9a5cf59c1de9f872ca0b5d91cb876963da176)<br>[cancel-Z](https://explorer.testnet.chain.robinhood.com/tx/0x8fac597f8fec3112c18a336f421d478485ac5eb2fec212b4d05cd68f2cd4b438) |
| İptal edilmiş listing'i satın alma | ListingInactive | ListingInactive | GEÇTİ | eth_call |
| İptal edilmiş listing'i tekrar iptal (geçerli imza) | ListingInactive | ListingInactive | GEÇTİ | eth_call |
| Fiyat düzenleme: #4 (0.0015) iptal, #5 (0.0012) yeni | eski geçersiz, yeni geçerli, price=0.0012, activeListing=5 | eski valid=false, yeni valid=true, price=1200000000000000, activeListing=5 | GEÇTİ | [relist-Z](https://explorer.testnet.chain.robinhood.com/tx/0x0abf29c54078807eacd65588c84ab08a61769a6bbd1083e3004fba46bda1fcfc)<br>[edit-cancel-Z](https://explorer.testnet.chain.robinhood.com/tx/0x956abb41d52c8f723b1079c037695b9b27ec25bf9c565b4ce3827c31817f6f73)<br>[edit-relist-Z](https://explorer.testnet.chain.robinhood.com/tx/0x24715857c2238c7d12ae2b75783cb9f02ff7fc432679f50f3c929bdab46d06a0) |

İşlemler:

- execute List `list-Z` — başarılı — gas 482517 — [0x92b02d7d55b7f72437b30e0d4cb9a5cf59c1de9f872ca0b5d91cb876963da176](https://explorer.testnet.chain.robinhood.com/tx/0x92b02d7d55b7f72437b30e0d4cb9a5cf59c1de9f872ca0b5d91cb876963da176)
- execute Cancel `cancel-Z` — başarılı — gas 340508 — [0x8fac597f8fec3112c18a336f421d478485ac5eb2fec212b4d05cd68f2cd4b438](https://explorer.testnet.chain.robinhood.com/tx/0x8fac597f8fec3112c18a336f421d478485ac5eb2fec212b4d05cd68f2cd4b438)
- execute List `relist-Z` — başarılı — gas 474169 — [0x0abf29c54078807eacd65588c84ab08a61769a6bbd1083e3004fba46bda1fcfc](https://explorer.testnet.chain.robinhood.com/tx/0x0abf29c54078807eacd65588c84ab08a61769a6bbd1083e3004fba46bda1fcfc)
- execute Cancel `edit-cancel-Z` — başarılı — gas 348864 — [0x956abb41d52c8f723b1079c037695b9b27ec25bf9c565b4ce3827c31817f6f73](https://explorer.testnet.chain.robinhood.com/tx/0x956abb41d52c8f723b1079c037695b9b27ec25bf9c565b4ce3827c31817f6f73)
- execute List `edit-relist-Z` — başarılı — gas 482565 — [0x24715857c2238c7d12ae2b75783cb9f02ff7fc432679f50f3c929bdab46d06a0](https://explorer.testnet.chain.robinhood.com/tx/0x24715857c2238c7d12ae2b75783cb9f02ff7fc432679f50f3c929bdab46d06a0)

## 6. Transfer, unvault, yeniden yatırma — GEÇTİ

B → C hesap içi transfer; C token'ı cüzdanına çıkarır (everLeft), approve + depositNFT ile geri koyar.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| B token #4'yi C hesabına transfer eder | ownerAccount=4 | ownerAccount=4, C=[6,4], B=[2,5] | GEÇTİ | [transfer-B-to-C](https://explorer.testnet.chain.robinhood.com/tx/0xed1fdd49bf2040b1d3e2f36fee450d8338211ac2d9e208a36df74e33041ef071) |
| C token #6'yi cüzdanına çıkarır | ownerOf=C cüzdanı, everLeft=true, ownerAccount=0 | ownerOf=C, everLeft=true, ownerAccount=0 | GEÇTİ | [unvault-C](https://explorer.testnet.chain.robinhood.com/tx/0xc3f04f99b3fd71218018a07b421982e72da8ab94c8a78a9ef83af51b42317bd7) |
| (ek) B, C'nin cüzdanındaki token'ı depositNFT ile çekmeye çalışır (vault onaysız) | ERC721InsufficientApproval | ERC721InsufficientApproval | GEÇTİ | eth_call |
| (ek) Vault onaylıyken B, C'nin token'ını kendi hesabına depositNFT | ERC721IncorrectOwner | ERC721IncorrectOwner | GEÇTİ | eth_call |
| C token #6'yi depositNFT ile geri koyar | ownerOf=vault, ownerAccount=4, holdings=[4,6] | ownerOf=vault, ownerAccount=4, holdings=[4,6] | GEÇTİ | [approve-C](https://explorer.testnet.chain.robinhood.com/tx/0xbe5e0bc609e7338723c38d542d82c4f0c33e9daff0f3471451287a4f849a8ef3)<br>[deposit-C](https://explorer.testnet.chain.robinhood.com/tx/0xe41f18d24618851e1e38f53ba4bf569d49bf800c9b3339abd7327c48d3db135c) |

İşlemler:

- execute TransferNft `transfer-B-to-C` — başarılı — gas 440053 — [0xed1fdd49bf2040b1d3e2f36fee450d8338211ac2d9e208a36df74e33041ef071](https://explorer.testnet.chain.robinhood.com/tx/0xed1fdd49bf2040b1d3e2f36fee450d8338211ac2d9e208a36df74e33041ef071)
- execute UnvaultNft `unvault-C` — başarılı — gas 437833 — [0xc3f04f99b3fd71218018a07b421982e72da8ab94c8a78a9ef83af51b42317bd7](https://explorer.testnet.chain.robinhood.com/tx/0xc3f04f99b3fd71218018a07b421982e72da8ab94c8a78a9ef83af51b42317bd7)
- ERC721 approve `approve-C` — başarılı — gas 48752 — [0xbe5e0bc609e7338723c38d542d82c4f0c33e9daff0f3471451287a4f849a8ef3](https://explorer.testnet.chain.robinhood.com/tx/0xbe5e0bc609e7338723c38d542d82c4f0c33e9daff0f3471451287a4f849a8ef3)
- depositNFT `deposit-C` — başarılı — gas 149177 — [0xe41f18d24618851e1e38f53ba4bf569d49bf800c9b3339abd7327c48d3db135c](https://explorer.testnet.chain.robinhood.com/tx/0xe41f18d24618851e1e38f53ba4bf569d49bf800c9b3339abd7327c48d3db135c)

## 7. ETH çekme — GEÇTİ

A vault bakiyesinin yarısını cüzdanına çeker; tutarlar gas dahil birebir kontrol edilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A vault bakiyesinden 470000000000000 wei çeker | vault -470000000000000, cüzdan +470000000000000 - gas(3387580000000), totalBalances -470000000000000 | vault -470000000000000, cüzdan 466612420000000, totalBalances -470000000000000 | GEÇTİ | [withdraw-A](https://explorer.testnet.chain.robinhood.com/tx/0x8c8736d3f42479347e654a017fa29349bbccb1ff5b3d470d12de0501c715b805) |

İşlemler:

- execute WithdrawEth `withdraw-A` — başarılı — gas 338758 — [0x8c8736d3f42479347e654a017fa29349bbccb1ff5b3d470d12de0501c715b805](https://explorer.testnet.chain.robinhood.com/tx/0x8c8736d3f42479347e654a017fa29349bbccb1ff5b3d470d12de0501c715b805)

## 8. Anahtar rotasyonu — GEÇTİ

D yeni anahtara (epoch 1, PoP) geçer; eski anahtar reddedilir, yeni anahtar çalışır.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| D yeni anahtara döner (epoch 1, PoP) | keyEpoch=1, nextLeaf=1, main.I=0x4934493adfbd10abbd19950a2e6dfe87 | keyEpoch=1, nextLeaf=1, main.I=0x4934493adfbd10abbd19950a2e6dfe87 | GEÇTİ | [rotate-D](https://explorer.testnet.chain.robinhood.com/tx/0x2f49b5015243a4e90b3874924236abe915c02db3d53c4ac87abdca0637583290) |
| Eski anahtarla (yeni epoch digest'i) op | BadSignature | BadSignature | GEÇTİ | eth_call |
| Eski anahtarla (eski epoch digest'i) op | BadSignature | BadSignature | GEÇTİ | eth_call |
| Yeni anahtarla op (token #7 listelenir) | başarılı, listing geçerli | listing #6 valid=true | GEÇTİ | [list-D-newkey](https://explorer.testnet.chain.robinhood.com/tx/0x40da83166a101a30ea84a578482c39f9f26aa201354a20c4a70bb21309309f5b) |

İşlemler:

- execute RotateKey `rotate-D` — başarılı — gas 662246 — [0x2f49b5015243a4e90b3874924236abe915c02db3d53c4ac87abdca0637583290](https://explorer.testnet.chain.robinhood.com/tx/0x2f49b5015243a4e90b3874924236abe915c02db3d53c4ac87abdca0637583290)
- execute List `list-D-newkey` — başarılı — gas 478416 — [0x40da83166a101a30ea84a578482c39f9f26aa201354a20c4a70bb21309309f5b](https://explorer.testnet.chain.robinhood.com/tx/0x40da83166a101a30ea84a578482c39f9f26aa201354a20c4a70bb21309309f5b)

## 9. Cosigner değişimi — GEÇTİ

E cosigner'ını F'nin cüzdanına taşır; eski cüzdan reddedilir, F cüzdanı + E anahtarı çalışır.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| E cosigner'ını F cüzdanına taşır | cosignerOf(E)=F, accountsOf(F) içerir 7 | cosigner=F, accountsOf(F)=[5,7] | GEÇTİ | [setcosigner-E](https://explorer.testnet.chain.robinhood.com/tx/0x5ea97ac38a768cf6d180a27897d96d75d76efa4835c2aef97922672ca47bc4b9) |
| E'nin eski cüzdanı E imzalı op'u gönderir | NotCosigner | NotCosigner | GEÇTİ | eth_call |
| Eski cüzdan: zincirde gönderildi | status=reverted | status=reverted | GEÇTİ | [9-old-wallet-onchain](https://explorer.testnet.chain.robinhood.com/tx/0x928b7502274464b127977901baf931b6a8bef07f07489db7f8c6f56f443be90f) |
| F cüzdanı + E anahtarı E hesabı için op (token #1 listelenir) | başarılı | listing #7 valid=true | GEÇTİ | [list-E-via-F](https://explorer.testnet.chain.robinhood.com/tx/0x08779969eeb921f684744736daa4c784436914ebe3dc21ea9d9b90fbe578f09f) |

İşlemler:

- execute SetCosigner `setcosigner-E` — başarılı — gas 386259 — [0x5ea97ac38a768cf6d180a27897d96d75d76efa4835c2aef97922672ca47bc4b9](https://explorer.testnet.chain.robinhood.com/tx/0x5ea97ac38a768cf6d180a27897d96d75d76efa4835c2aef97922672ca47bc4b9)
- execute (revert) `9-old-wallet-onchain` — revert (beklenen) — gas 125040 — [0x928b7502274464b127977901baf931b6a8bef07f07489db7f8c6f56f443be90f](https://explorer.testnet.chain.robinhood.com/tx/0x928b7502274464b127977901baf931b6a8bef07f07489db7f8c6f56f443be90f)
- execute List (F cüzdanından) `list-E-via-F` — başarılı — gas 461664 — [0x08779969eeb921f684744736daa4c784436914ebe3dc21ea9d9b90fbe578f09f](https://explorer.testnet.chain.robinhood.com/tx/0x08779969eeb921f684744736daa4c784436914ebe3dc21ea9d9b90fbe578f09f)

## 10. Kurtarma (recovery) — GEÇTİ

F kurtarma anahtarıyla recovery başlatır, ana anahtarla iptal eder; zamanlayıcı ve iptal durumları kontrol edilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| F kurtarma anahtarıyla recovery başlatır (deployer gönderir) | readyAt = blok zamanı + 259200s, newMain=0x0afc9d4cca6bb33a7c21c3f97fe43ced | readyAt=1796832627 (blok 1796573427, fark 259200s), newMain=0x0afc9d4cca6bb33a7c21c3f97fe43ced | GEÇTİ | [startrecovery-F-1](https://explorer.testnet.chain.robinhood.com/tx/0x1da191db51e0d88b8f640b051f9cb471d052c89ebed1397f71652cb965070209) |
| Kullanılmış recovery imzasının tekrarı | BadLeaf | BadLeaf | GEÇTİ | eth_call |
| Gecikme dolmadan finalizeRecovery | RecoveryNotReady | RecoveryNotReady | GEÇTİ | eth_call |
| F ana anahtarı recovery'yi iptal eder | readyAt=0, newCosigner=0x0 | readyAt=0, newCosigner=0x0000000000000000000000000000000000000000 | GEÇTİ | [cancelrecovery-F-1](https://explorer.testnet.chain.robinhood.com/tx/0xdcf519a429b40e6f85cccd0950aa694fdfc4c89126201c4d188b34787691e50f) |
| Bekleyen recovery yokken finalizeRecovery | NoRecovery | NoRecovery | GEÇTİ | eth_call |
| İptal edilen recovery'nin yeni anahtarıyla tekrar başlatma (yeni recovery leaf) | KeyAlreadyUsed | KeyAlreadyUsed | GEÇTİ | eth_call |
| İkinci recovery: gecikme dolmadan finalizeRecovery | RecoveryNotReady | RecoveryNotReady | GEÇTİ | eth_call |
| İkinci recovery: zamanlayıcı | readyAt = 1796573434 + 259200 | readyAt=1796832634, finalize -> RecoveryNotReady | GEÇTİ | [startrecovery-F-2](https://explorer.testnet.chain.robinhood.com/tx/0x6a63aeafa6e2c83cbd13b4a6fa746d14cf369838afb543458fe4a64ad7d48205) |
| Son durum: bekleyen recovery yok, hesap değişmedi | readyAt=0, cosigner=F, epoch=0, recoveryNextLeaf=3 | readyAt=0, cosigner=F, epoch=0, recoveryNextLeaf=3 | GEÇTİ | [cancelrecovery-F-2](https://explorer.testnet.chain.robinhood.com/tx/0xd43ce1afbd7cfc9b57e4a1339df459d573064651376f71c71065d3bb991d2405) |

İşlemler:

- startRecovery `startrecovery-F-1` — başarılı — gas 710937 — [0x1da191db51e0d88b8f640b051f9cb471d052c89ebed1397f71652cb965070209](https://explorer.testnet.chain.robinhood.com/tx/0x1da191db51e0d88b8f640b051f9cb471d052c89ebed1397f71652cb965070209)
- execute CancelRecovery `cancelrecovery-F-1` — başarılı — gas 342055 — [0xdcf519a429b40e6f85cccd0950aa694fdfc4c89126201c4d188b34787691e50f](https://explorer.testnet.chain.robinhood.com/tx/0xdcf519a429b40e6f85cccd0950aa694fdfc4c89126201c4d188b34787691e50f)
- startRecovery `startrecovery-F-2` — başarılı — gas 740196 — [0x6a63aeafa6e2c83cbd13b4a6fa746d14cf369838afb543458fe4a64ad7d48205](https://explorer.testnet.chain.robinhood.com/tx/0x6a63aeafa6e2c83cbd13b4a6fa746d14cf369838afb543458fe4a64ad7d48205)
- execute CancelRecovery `cancelrecovery-F-2` — başarılı — gas 325339 — [0xd43ce1afbd7cfc9b57e4a1339df459d573064651376f71c71065d3bb991d2405](https://explorer.testnet.chain.robinhood.com/tx/0xd43ce1afbd7cfc9b57e4a1339df459d573064651376f71c71065d3bb991d2405)

## 11. Hazine — GEÇTİ

Hazine (hesap 1) ana LMS anahtarı + deployer cosigner ile gelirin bir kısmını deployer'a çeker.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Hazine (hesap 1) 1000000000000000 wei'yi deployer'a çeker (hazine ana anahtarı + deployer cosigner) | hazine -1000000000000000, deployer +1000000000000000 - gas(3554540000000) | hazine -1000000000000000, deployer 996445460000000 | GEÇTİ | [withdraw-treasury](https://explorer.testnet.chain.robinhood.com/tx/0x7ff224fab0504305399d1286b8bece259c60e61d066c4b657cb470009bb13c37) |
| Hazine imzasını başka cüzdan gönderir | NotCosigner | NotCosigner | GEÇTİ | eth_call |

İşlemler:

- execute WithdrawEth (hazine) `withdraw-treasury` — başarılı — gas 355454 — [0x7ff224fab0504305399d1286b8bece259c60e61d066c4b657cb470009bb13c37](https://explorer.testnet.chain.robinhood.com/tx/0x7ff224fab0504305399d1286b8bece259c60e61d066c4b657cb470009bb13c37)

## 12. Leaf muhasebesi — GEÇTİ

Her hesap için nextLeaf'in başarılı her imzalı op'ta tam bir kez ilerlediği kontrol edilir.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| A (hesap 2) leaf sayımı | nextLeaf=10 (1 + 9 başarılı op), recoveryNextLeaf=1 | nextLeaf=10, recoveryNextLeaf=1, epoch=0 | GEÇTİ | eth_call |
| B (hesap 3) leaf sayımı | nextLeaf=2 (1 + 1 başarılı op), recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=0 | GEÇTİ | eth_call |
| C (hesap 4) leaf sayımı | nextLeaf=2 (1 + 1 başarılı op), recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=0 | GEÇTİ | eth_call |
| D (hesap 6) leaf sayımı (rotasyon öncesi 1 op, epoch 0 nextLeaf 2; rotasyon nextLeaf'i 1'e sıfırlar) | nextLeaf=2 (1 + 1 başarılı op), recoveryNextLeaf=1 | nextLeaf=2, recoveryNextLeaf=1, epoch=1 | GEÇTİ | eth_call |
| E (hesap 7) leaf sayımı | nextLeaf=3 (1 + 2 başarılı op), recoveryNextLeaf=1 | nextLeaf=3, recoveryNextLeaf=1, epoch=0 | GEÇTİ | eth_call |
| F (hesap 5) leaf sayımı | nextLeaf=3 (1 + 2 başarılı op), recoveryNextLeaf=3 | nextLeaf=3, recoveryNextLeaf=3, epoch=0 | GEÇTİ | eth_call |
| Hazine (hesap 1) leaf sayımı | nextLeaf=1 (0 + 1 başarılı op), recoveryNextLeaf=0 | nextLeaf=1, recoveryNextLeaf=0, epoch=0 | GEÇTİ | eth_call |

## Muhasebe değişmezi — GEÇTİ

Her ana adımdan sonra: hesap bakiyeleri toplamı == totalBalances == vault'un ETH bakiyesi.

| Test | Beklenen | Gerçekleşen | Sonuç | Tx |
|---|---|---|---|---|
| Toplam bakiye tutarlılığı (mint) | sum(balance) == totalBalances == vault ETH | sum=6300000000000000 total=6300000000000000 held=6300000000000000 | GEÇTİ | eth_call |
| Toplam bakiye tutarlılığı (buy) | sum(balance) == totalBalances == vault ETH | sum=7300000000000000 total=7300000000000000 held=7300000000000000 | GEÇTİ | eth_call |
| Toplam bakiye tutarlılığı (withdraw) | sum(balance) == totalBalances == vault ETH | sum=6830000000000000 total=6830000000000000 held=6830000000000000 | GEÇTİ | eth_call |
| Toplam bakiye tutarlılığı (treasury) | sum(balance) == totalBalances == vault ETH | sum=5830000000000000 total=5830000000000000 held=5830000000000000 | GEÇTİ | eth_call |

## Temizlik — —

Test cüzdanlarındaki artan ETH deployer'a geri gönderildi.

İşlemler:

- eth transfer `sweep-A-1796573454368` — başarılı — gas 21000 — [0x76e67e1a72fe0da49746160b7c601f533897a43fee80758a6b6206628b257487](https://explorer.testnet.chain.robinhood.com/tx/0x76e67e1a72fe0da49746160b7c601f533897a43fee80758a6b6206628b257487)
- eth transfer `sweep-B-1796573456335` — başarılı — gas 21000 — [0xfb49edfe00f4c0d3380de773eab8af6be190a6576bcab5e8f0021974d324604c](https://explorer.testnet.chain.robinhood.com/tx/0xfb49edfe00f4c0d3380de773eab8af6be190a6576bcab5e8f0021974d324604c)
- eth transfer `sweep-C-1796573458197` — başarılı — gas 21000 — [0x2e6c16d2be2cab171fda1f67d38a49bfed8ecd9c301915ab3c5338c53820d1f0](https://explorer.testnet.chain.robinhood.com/tx/0x2e6c16d2be2cab171fda1f67d38a49bfed8ecd9c301915ab3c5338c53820d1f0)
- eth transfer `sweep-D-1796573459634` — başarılı — gas 21000 — [0x94c5aed275994475e1135b0047fb83107dbe600b27b5bd083422593d273f4831](https://explorer.testnet.chain.robinhood.com/tx/0x94c5aed275994475e1135b0047fb83107dbe600b27b5bd083422593d273f4831)
- eth transfer `sweep-E-1796573461053` — başarılı — gas 21000 — [0x3a3e6dd62e9a330c7097986a7840c69680ae309e534824af25fb96b4592096fc](https://explorer.testnet.chain.robinhood.com/tx/0x3a3e6dd62e9a330c7097986a7840c69680ae309e534824af25fb96b4592096fc)
- eth transfer `sweep-F-1796573462929` — başarılı — gas 21000 — [0xe5a88c2120690ebec45ea24af88039025b20db74b5bb9072509a11a1c32fee42](https://explorer.testnet.chain.robinhood.com/tx/0xe5a88c2120690ebec45ea24af88039025b20db74b5bb9072509a11a1c32fee42)

## Gas ve maliyet

Gas fiyatı testte sabit 0.01 gwei idi. Arbitrum Nitro makbuzlarındaki `gasUsedForL1` alanı tüm işlemlerde 0 geldi (bu testnet L1 veri ücreti yansıtmıyor); bu yüzden L1 ücreti 0 olarak raporlanmıştır. Mainnet'te calldata'sı büyük olan işlemler (LMS imzası 2508 bayt, hesap açma ~5 KB) için L1 bileşeni baskın olacaktır.

| İşlem tipi | Adet | Gas (min–maks) | Ortalama gas | gasUsedForL1 | Ortalama ücret (ETH) |
|---|---|---|---|---|---|
| ERC721 approve | 1 | 48752–48752 | 48752 | 0 | 0.00000048752 |
| buy (revert) | 2 | 29177–47084 | 38130 | 0 | 0.000000381305 |
| buy | 1 | 182869–182869 | 182869 | 0 | 0.00000182869 |
| depositNFT | 1 | 149177–149177 | 149177 | 0 | 0.00000149177 |
| eth transfer | 15 | 21000–21000 | 21000 | 0 | 0.00000021 |
| execute (revert) | 3 | 124950–125040 | 124980 | 0 | 0.0000012498 |
| execute Cancel | 2 | 340508–348864 | 344686 | 0 | 0.00000344686 |
| execute CancelRecovery | 2 | 325339–342055 | 333697 | 0 | 0.00000333697 |
| execute List (F cüzdanından) | 1 | 461664–461664 | 461664 | 0 | 0.00000461664 |
| execute List | 6 | 470058–495468 | 480532 | 0 | 0.000004805321666666 |
| execute RotateKey | 1 | 662246–662246 | 662246 | 0 | 0.00000662246 |
| execute SetCosigner | 1 | 386259–386259 | 386259 | 0 | 0.00000386259 |
| execute TransferNft | 2 | 406083–440053 | 423068 | 0 | 0.00000423068 |
| execute UnvaultNft | 1 | 437833–437833 | 437833 | 0 | 0.00000437833 |
| execute WithdrawEth (hazine) | 1 | 355454–355454 | 355454 | 0 | 0.00000355454 |
| execute WithdrawEth | 1 | 338758–338758 | 338758 | 0 | 0.00000338758 |
| mint (revert) | 1 | 28430–28430 | 28430 | 0 | 0.0000002843 |
| mint x1 | 1 | 255164–255164 | 255164 | 0 | 0.00000255164 |
| mint x2 | 1 | 393458–393458 | 393458 | 0 | 0.00000393458 |
| mint x3 | 2 | 531753–600153 | 565953 | 0 | 0.00000565953 |
| openAccount (revert) | 1 | 612287–612287 | 612287 | 0 | 0.00000612287 |
| openAccount | 6 | 797468–830972 | 814190 | 0 | 0.0000081419 |
| recordMint (revert) | 1 | 32440–32440 | 32440 | 0 | 0.0000003244 |
| setCreatorAllowed (revert) | 1 | 24183–24183 | 24183 | 0 | 0.00000024183 |
| startRecovery | 2 | 710937–740196 | 725566 | 0 | 0.000007255665 |

Testteki tüm işlemlerin toplam gas ücreti: 0.00017689449 ETH (57 işlem).
