# Solana Maliyetleri, NEAR Likiditesi ve NEAR Geliştirici Programları

*Tarih: 6 Aralık 2026. Fiyatlar CoinGecko'dan anlık alındı: SOL $59.91, NEAR $2.93, XLM $0.1145. Tüm USD karşılıkları bu fiyatlarla hesaplandı. Birincil kaynaktan doğrulayamadığımız rakamlar **DOĞRULANMADI** olarak işaretli.*

---

## 1) Kısa cevaplar

**Solana'da maliyet artmaz mı, program deployu falan derken?**
Zincir üstündeki maliyetler artar ama küçük kalır. 200 KB'lık bir programı deploy etmek yaklaşık **$62**, 400 KB'lık bir programı deploy etmek yaklaşık **$125** tutuyor. Bu para bir ücret değil, rent depozitosu: programı kapatırsanız geri alıyorsunuz. Kullanıcı başına maliyet de düşük. NFT mint yaklaşık $0.18, PQ anahtar hesabı yaklaşık $0.37–0.65. Solana'daki asıl maliyet ve risk **güvenlik denetimi (audit)**. Solana'da yerleşik bir PQ doğrulama yok, bu yüzden PQ imza doğrulayıcıyı biz yazmak zorundayız ve o kodun denetlenmesi gerekiyor. Tahmini audit maliyeti $60–150k ve üzeri (**DOĞRULANMADI**). Bu, deploy maliyetinin yaklaşık 500 ila 1.000 katı.

**NEAR'da ne kadar para var?**
Az. DeFi TVL **$131.0M**, stablecoin miktarı **$134.6M**. Likit staking de eklenirse toplam yaklaşık **$280M** ediyor. Solana'da TVL NEAR'ın yaklaşık **31 katı**, stablecoin miktarı yaklaşık **87 katı**. NEAR'ın yüksek görünen işlem hacminin yaklaşık %95'i NEAR Intents'ten geliyor. Bu hacim zincirler arası yönlendirme, NEAR'da duran para değil.

**NEAR'da geliştirici programları var mı?**
Var, ama şu an açık bir başvuru dönemi olduğunu doğrulayamadık. En somut seçenek NEAR Protocol Rewards (ayda $10.000'a kadar). Başvuru formu yayında, ancak tarih belirtilmemiş. NEAR HACKATHON 2026 ($250K) 14 Kasım'da kapandı ve PQ kategorisi yoktu. Genel "Ecosystem Grants" sayfaları 404 hatası veriyor.

---

## 2) Solana maliyet dökümü

### 2.1 Rent formülü (canlı doğrulandı)
Solana'da her hesap için rent muafiyeti depozitosu şu formülle hesaplanıyor:
`(128 + bayt) × 5.080 lamport`
1 SOL = 10⁹ lamport. Bu formülü mainnet RPC'deki `getMinimumBalanceForRentExemption` çağrısıyla 0, 128, 1.024, 1.088, 1.952, 2.420, 7.856 ve 36 bayt için kontrol ettik.

- Rent oranı, SIMD-0437'nin ilk iki adımıyla 6.960'tan 6.333'e, ardından 5.080 lamport/bayt'a indi (3 ve 11 Eylül 2026, ikisi de aktif).
- Kalan 3., 4. ve 5. adımlar (2.575, 1.322 ve 696 lamport/bayt) Kasım 2026'da gelecekti. Henüz **aktif değiller**: RPC hâlâ 5.080 döndürüyor. 5. adım devreye girerse rent yaklaşık 7,3 kat düşer. Bu bir **tahmin (DOĞRULANMADI)**.

### 2.2 Tek seferlik maliyetler (platform öder)

| Kalem | Hesap | SOL | USD |
|---|---|---|---|
| 200 KB program | (128+45+204.800)×5.080 + (128+36)×5.080 = 1.042.095.960 lamport | 1,0421 | **$62,43** |
| 400 KB program | (128+45+409.600)×5.080 + 833.120 = 2.082.479.960 lamport | 2,0825 | **$124,76** |
| İsteğe bağlı `--max-len` 2× (400 KB) | | 4,1633 | $249,4 |
| Geçici deploy buffer'ı (400 KB) | (37+409.600+128)×5.080 | 2,0816 | deploy sonrası **iade edilir** |
| 400 KB, SIMD-0437 5. adım aktif olursa (DOĞRULANMADI) | (409.773+164)×696 = 285.316.152 lamport | 0,2853 | $17,09 |
| Güvenlik denetimi (audit) | Piyasa aralıkları: basit $7–20k, DeFi $60–130k, karmaşık $180k+ | – | **$60–150k+ (DOĞRULANMADI)** |

Notlar:
- Güncel Agave CLI, `--max-len` verilmezse programa tam boyutu kadar yer ayırıyor. Eskiden yaygın olan "2× yer ayır" alışkanlığı varsayılan değil. Upgrade sırasında daha fazla yer gerekirse CLI hesabı otomatik genişletiyor (Mayıs 2024'ten beri).
- Programın 200–500 KB olacağı varsayımı bir tahmin (**DOĞRULANMADI**).
- Deploy için ödenen para bir depozito. Programı kapatırsanız SOL geri gelir.

### 2.3 Kullanıcı başına maliyetler

| Kalem | SOL | USD | Kim öder | Geri alınır mı |
|---|---|---|---|---|
| NFT mint (Metaplex Core): 0,0015 rent + 0,0015 protokol ücreti + ~0,000005 işlem ücreti | ≈0,003 | ≈$0,18 | Kullanıcı | Rent kısmı varlık yakılırsa geri alınır, protokol ücreti geri alınmaz |
| Falcon-512 anahtar PDA'sı (1.088 B) | 0,00618 | $0,37 | Kullanıcı ya da platform sponsorluğu | Evet (hesap kapatılırsa) |
| ML-DSA-44 ham anahtar (1.312 B) | 0,00732 | $0,44 | Aynı | Evet |
| ML-DSA-65 anahtar (1.952 B + 64 B meta) | 0,01089 | $0,65 | Aynı | Evet |
| ML-DSA-44 imza buffer'ı (2.420 B) | 0,01294 | $0,78 | Kullanıcı | Evet, doğrulamadan sonra kapatılır |
| SLH-DSA-128s imza buffer'ı (7.856 B) | 0,04056 | $2,43 | Kullanıcı | Evet |
| Vault hesabı | Hesabın boyutuna bağlı, aynı formülle hesaplanır | – | Kullanıcı ya da platform | Evet |

**PQ imza doğrulamanın hesaplama maliyeti (CU) ve çoklu işlem:**
- Solana'da PQ imza doğrulaması için yerleşik bir syscall yok. Falcon syscall önerisi (SIMD PR #461) 17 Haziran 2026'da birleştirilmeden **kapatıldı**. SIMD-0714 açık, ama yalnızca "SIMD" başlığını taşıyor ve içeriği belirsiz.
- Uygulama seviyesinde Falcon-512 doğrulaması yaklaşık **175k CU** (SHAKE256) ya da **133k CU** (TurboSHAKE256) tutuyor. Kaynak blueshift-gg/solana-falcon512. Paketin README'si açıkça "This crate is not audited." diyor. README ayrıca sahte ama parse edilebilen bir açık anahtarın tespit edilemeyeceği konusunda uyarıyor. Bu yüzden kayıt sırasında bir imza challenge'ı tasarıma eklenmeli.
- Solana'da ML-DSA için yayımlanmış bir CU benchmark'ı bulamadık (**DOĞRULANMADI**).
- Falcon imzası 666 B olduğu için tek bir işleme sığabilir. ML-DSA-44 imzası (2.420 B) ve SLH-DSA imzası (7.856 B) Solana'nın işlem boyutu sınırını (genel olarak bilinen değer 1.232 bayt; bu çalışmada canlı doğrulanmadı) aşıyor. Bunları önce birkaç işlemle bir buffer hesabına yazıp sonra ayrı bir işlemle doğrulamak gerekiyor. Her ek işlem, imza başına 5.000 lamport (≈$0,0003) taban ücret ve varsa öncelik ücreti demek. Bu ücretler kuruşlar düzeyinde, ama kullanıcı deneyimine (birden fazla onay ya da bekleme) ve hata yüzeyine etkisi var.

**Örnek kullanıcı senaryosu (ML-DSA-44 ile):** anahtar 0,00732 + buffer 0,01294 + mint 0,003 = 0,02326 SOL × $59,91 ≈ **$1,39** anlık depozito. Bunun büyük kısmı geri alınabilir. Geri alınamayan kısım yaklaşık 0,0015 SOL protokol ücreti ve işlem ücretlerinden oluşuyor, yani yaklaşık **$0,10**.

### 2.4 Solana, NEAR ve Stellar karşılaştırması (USD)

| Kalem | Solana (bugün) | Solana (SIMD-0437 5. adım, DOĞRULANMADI) | NEAR | Stellar Soroban |
|---|---|---|---|---|
| 200 KB program | $62,43 | $8,55 | 2,048 NEAR ≈ $6,00 + ~0,0015 NEAR gas | DOĞRULANMADI (64 KB sınırı eski bir bilgi) |
| 400 KB program | $124,76 | $17,09 | 4,096 NEAR ≈ $12,00 + 0,0030 NEAR gas | Mevcut sınırla mümkün olup olmadığı belirsiz |
| PQ anahtar | Falcon PDA $0,37 / ML-DSA-65 $0,65 | $0,05 / $0,09 | ML-DSA-65 access key ≈0,02 NEAR ≈ $0,06 | DOĞRULANMADI |
| PQ imza buffer'ı | $0,78 (ML-DSA-44, geri alınır) | $0,11 | Gerekmez | DOĞRULANMADI |
| NFT mint | ≈$0,18 | ≈0,0017 SOL | DOĞRULANMADI | DOĞRULANMADI |
| PQ doğrulama | Kendi yazacağımız kod, 133–175k CU, denetlenmemiş | Aynı | Protokolün host fonksiyonu: 0,599 Tgas ≈ **$0,00018** | CAP-87 ile protokol seviyesinde, maliyeti DOĞRULANMADI |
| Audit kapsamı | Geniş: PQ doğrulayıcı + vault + pazar yeri | Aynı | Daha dar: doğrulama protokolde | Daha dar |

Hesaplamalar:
- NEAR deploy, 400 KB, kendi hesabına (SIR): 108,06 G×2 + 184,77 G×2 + 409.600×(6,813 M + 64,573 M) = 29,83 Tgas. 1e8 yocto/gas ile bu 0,00298 NEAR ediyor. Farklı bir hesaptan deploy edilirse 46,57 Tgas, yani 0,00466 NEAR. Canlı gas fiyatı 1e8, ama protokol config'indeki `min_gas_price` 1e9. Bu tutarsızlık hâlâ duruyor. 1e9 uygulansa bile tutar 10 kat artar ve yine önemsiz kalır.
- NEAR ML-DSA-65 doğrulama: 540 G + 11 M × (100 + 3.309 + 1.952) = 598,97 Ggas, yani 5,99e-5 NEAR × $2,93 = $0,000175.
- NEAR depolama ücreti bayt başına 1e19 yoctoNEAR (0,00001 NEAR). Kontrat boyutu sınırı 4 MiB, işlem boyutu sınırı 1,5 MiB (protokol 88, canlı config).
- Stellar mainnet protokol 30'da, taban ücret 100 stroop. CAP-87'nin (Soroban'da ML-DSA) protokol 30'a dahil olduğunu yalnızca ikincil bir kaynak söylüyor (**DOĞRULANMADI**).

### 2.5 Kim neyi öder?
- **Platform:** program deployu (geri alınabilir depozito), audit (geri dönüşü yok, en büyük kalem), RPC/altyapı ve isterse kullanıcının anahtar PDA rentine sponsorluk.
- **Kullanıcı:** mint (≈$0,18), işlem ücretleri ve imza buffer depozitosu. Buffer depozitosu doğrulamadan sonra iade edilebilir. Anahtar ve vault rentini platform sponsor etmezse kullanıcı öder.

---

## 3) NEAR'daki para

| Metrik | NEAR | Solana | Stellar | Kaynak |
|---|---|---|---|---|
| Fiyat | $2,93 | $59,89–59,91 | $0,1145 | CoinGecko (anlık) |
| Piyasa değeri | $3,85B | $35,53B | $4,07B | CoinGecko |
| DeFi TVL (DefiLlama zincir görünümü) | **$131,0M** | $4.075,3M | $193,9M | api.llama.fi/v2/chains |
| Stablecoin (USD) | **$134,6M** | $11.769M | $438,5M | stablecoins.llama.fi |
| Bunun USDC kısmı | $94,2M | $5.988M | $363,5M | stablecoins.llama.fi |
| Bunun USDT kısmı | $39,3M | $1.803M | – | stablecoins.llama.fi |
| DEX hacmi, 30 gün (tümü) | $5.360,3M | $43.353,9M | $127,2M | api.llama.fi/overview/dexs |
| DEX hacmi, 30 gün (Intents hariç) | **$282,2M** | $43.354M | $127,2M | hesaplandı |
| Protokol ücretleri, 30 gün | $10,45M (bunun %93,5'i Intents) | $239,7M | $8,22M | api.llama.fi/overview/fees |
| Günlük işlem sayısı (3. çeyrek 2026) | ≈739k | ≈152M | – | DOĞRULANMADI (ikincil kaynak) |
| NFT pazar yerleri | Paras NFT işinden çıktı, Mintbase Eylül 2026'dan beri kapalı görünüyor | Magic Eden ≈$2,2M, OpenSea ≈$0,57M, Tensor ≈$0,43M (30 gün) | Bulunamadı | DOĞRULANMADI |

**Oranlar:**
- TVL: 4.075,3 / 131,0 = **31,1×** (Solana/NEAR)
- Stablecoin: 11.769 / 134,6 = **87,4×**
- Yerel DEX hacmi (Intents hariç): 43.354 / 282,2 = **153,6×**
- Piyasa değeri: 35,53 / 3,85 = 9,2×
- Stablecoin (Stellar/NEAR): 438,5 / 134,6 = 3,3×

**Intents nüansı:** NEAR'ın 30 günlük DEX hacminin %94,7'si NEAR Intents'ten geliyor (5.078,1 / 5.360,3). Bu, başka zincirlerdeki varlıkların NEAR üzerinden yönlendirildiği swap akışı. Yani NEAR'da duran, harcanmayı bekleyen para değil. Intents'in kilitli değeri $79,4M. Intents bir dağıtım kanalı olarak işe yarayabilir: başka zincirdeki bir kullanıcı köprü ile uğraşmadan ödeme yapabilir. Ancak bunun bizim pazar yerimize nasıl entegre edileceğini ayrıca doğrulamak gerekiyor.

**TVL nüansı:** Zincir TVL'si ($131M), NEAR'ın üç büyük protokolünün toplamından ($226M: Rhea Lend $110,5M + Meta Pool $61,5M + RHEA LST $54,0M) küçük. Bu yüzden DefiLlama'nın varsayılan görünümünün likit staking'i (≈$149,9M) ve köprüleri dışarıda bıraktığını düşünüyoruz (çıkarım, **DOĞRULANMADI**). Geniş tanımla toplam yaklaşık **$280M** (131,0 + 149,9). Binance'in NEAR rezervi ($412M) borsa varlığı, DeFi değil.

**Memecoin ve launchpad karşılaştırması:** NEAR'da Meme.cooking'in TVL'si $1.378, 30 günlük hacmi $367. Solana'da PumpSwap'ın 30 günlük hacmi $5,01B, pump.fun'ın 30 günlük ücret geliri $35,8M.

---

## 4) NEAR geliştirici programları

### Açık ya da başvuru kanalı yayında olanlar (hiçbirinin açık olduğu tarihle doğrulanmadı)

| Program | Tutar | Kapsam | Durum | Kaynak |
|---|---|---|---|---|
| NEAR Protocol Rewards | Ayda $10.000'a kadar (≈3.413 NEAR). Şimdiye kadar "$200,000+" dağıtıldı, 20 aktif proje | NEAR üzerinde geliştirenler. Odak AI DeFi, ajan altyapısı ve AI/ML altyapısı. Puanlama: %60 potansiyel, %20 teknik, %20 topluluk | "Next Cohort" formu yayında, tarih ya da son başvuru günü yok. İletişim: horizon@near.foundation. Açık olup olmadığı **DOĞRULANMADI** | near.org/founder-hub, nearprotocolrewards.com |
| HZN / Horizon hızlandırıcı | Nakit tutar belirtilmemiş. ">$500,000" indirim ve kaynak (nakit değil) | Ciddi ekipler | Airtable formu yayında, 2026 dönemi bulunamadı (**DOĞRULANMADI**) | near.org/founder-hub |
| DevHub Grants (NEARN) | Belirtilmemiş | Geliştirici araçları | Sayfa çalışıyor, ama baktığımızda ilan yoktu | nearn.io/devhub |
| Potlock | Bağış ve fon turları | Kamu yararı ve etki projeleri | İncelenmedi (**DOĞRULANMADI**) | app.potlock.org |
| Meta Pool Grants | Belirtilmemiş | Meta Pool'a yönelik DeFi, eğitim ve TVL projeleri | İncelenmedi (**DOĞRULANMADI**) | docs.metapool.app |

### Kapalı, sona ermiş ya da bize uygun olmayanlar

| Program | Ayrıntı | Durum |
|---|---|---|
| NEAR Ecosystem Grants | near.org/funding'de listeleniyor ama bağlantısı yok. near.foundation/grants ve near.org/ecosystem/get-funding 404 veriyor | Açık bir tur bulunamadı |
| NEAR HACKATHON 2026 | $250K = $55K büyük ödül + 13 kategori × ($10K + $3K + $2K). "NFTs That Do Something" kategorisi vardı, PQ kategorisi yoktu | **Kapandı** (1–14 Kasım, sonuçlar 18 Kasım) |
| NEARCON 2026 Innovation Sandbox | $15K'ya kadar | **Kapandı** (Ocak 2026, yeniden kontrol edilmedi) |
| Infrastructure Committee | $4M (2024), RFP usulü | Uygulamalar için değil, 2026 RFP'si bulunamadı |
| Geliştirici gas iadesi | %30'dan %0'a indi | **Kaldırıldı** (HSP-027, 6 Temmuz 2026) |
| Sovereign fund | 30M NEAR (yayımlandığı gün ≈$53M, bugün 30M × $2,93 = $87,9M). Validatörler, MPC, güvenlik gibi kamu yararı alanları için | Yalnızca öneri, oylama yapılmadı |

**PQ açısından not:** NEAR'da ML-DSA-65 access key'leri NEAR 2.13 ile Temmuz 2026'dan beri canlı (kesin tarih olan 20 Temmuz ikincil kaynaklı, **DOĞRULANMADI**). Fireblocks 1 Ekim 2026'da ML-DSA-65 anahtar rotasyonunu mainnet'te gösterdi. İki işlemlik rotasyonun maliyeti ≈0,000093 NEAR, işlem başına ek doğrulama maliyeti 0,00001 NEAR. Bu teknik olarak güçlü bir referans, ama Fireblocks yazısında herhangi bir fon programından söz edilmiyor. Bulduğumuz hiçbir NEAR programının PQ'ya özel bir kategorisi yok.

---

## 5) Karar için ne anlama geliyor?

1. **Solana'da deploy maliyeti karar verdirecek bir kalem değil, audit öyle.** $62–125 tutarındaki geri alınabilir deploy depozitosu, $60k+ audit tahmininin %0,1–0,2'si (125 / 60.000 = %0,21). Solana'da PQ doğrulayıcıyı biz yazacağız (Falcon için denetlenmemiş bir crate var, ML-DSA için CU verisi yok). Bu yüzden audit kapsamı ve kod riski NEAR ya da Stellar'dan belirgin şekilde büyük. "Kullanıcı fonlarının güvenliği önce gelir" ilkemizle en çok çelişen nokta bu.
2. **Kullanıcı başına maliyet de engel değil.** Solana'da tek bir kullanıcı akışı ≈$1,4 depozito ve ≈$0,10 geri alınamayan maliyet tutuyor. ML-DSA/SLH-DSA'nın çoklu işlem gerektirmesi asıl olarak bir UX ve güvenlik konusu. Falcon tek işleme sığdığı için Solana'da pratik görünüyor, ama denetlenmemiş durumda.
3. **Para Solana'da.** Solana'da NEAR'ın 87 katı stablecoin ve 31 katı TVL var. Yine de Solana'da bile NFT hacmi ayda yalnızca birkaç milyon dolar. "Para var ama NFT alan yok" gözlemi verilerle uyumlu. NEAR'da NFT pazarı fiilen durmuş görünüyor.
4. **NEAR'ın teknik avantajı gerçek, likiditesi zayıf.** NEAR'da PQ doğrulaması protokolde yapılıyor ve maliyeti ≈$0,0002. Bu daha dar bir audit kapsamı ve daha "gerçek" bir PQ hikâyesi demek. Buna karşılık harcanabilir para ≈$135M stablecoin. Intents, başka zincirlerdeki kullanıcıya köprüsüz erişim sağlayabilir, ama bu entegrasyon henüz kanıtlanmadı.
5. **NEAR'daki fon programları kesin bir kaynak değil.** Protocol Rewards (ayda $10K'ya kadar) en iyi aday, ama odağı AI ve DeFi, ayrıca açık olduğu tarihle doğrulanamadı. Planı hibe varsayımına dayandırmamak daha doğru. Doğrudan horizon@near.foundation adresine yazmak bir sonraki somut adım olabilir.
6. **İzlenecek değişkenler:** SIMD-0437'nin 3–5. adımları aktif olursa Solana'nın rent dezavantajı neredeyse ortadan kalkar (400 KB deploy ≈$17). Solana'ya yerleşik bir PQ syscall'ı gelirse audit argümanı zayıflar. SIMD-0714'ün içeriği şu an belirsiz.
7. **Olası ara yol (değerlendirme önerisi):** Testnet aşamasında iki zinciri paralel prototiplemek. Solana tarafında Falcon tabanlı bir vault ve maliyet ile UX ölçümü, NEAR tarafında ML-DSA-65 access key ile vault. Audit tekliflerini her iki kapsam için ayrı ayrı almak, kararı kesin rakamlara bağlar.

---

## 6) Kaynaklar

**Canlı API'ler (6 Aralık 2026):**
- https://api.coingecko.com/api/v3/simple/price?ids=solana,near,stellar&vs_currencies=usd
- https://api.llama.fi/v2/chains
- https://stablecoins.llama.fi/stablecoinchains ; https://stablecoins.llama.fi/stablecoins
- https://api.llama.fi/overview/dexs/near ; /solana ; /stellar
- https://api.llama.fi/summary/dexs/near-intents
- https://api.llama.fi/overview/fees/{chain}
- https://api.llama.fi/protocols
- https://api.llama.fi/protocol/meme-cooking ; https://api.llama.fi/summary/dexs/pumpswap ; https://api.llama.fi/summary/fees/pump.fun
- https://api.mainnet-beta.solana.com (getMinimumBalanceForRentExemption, getVersion)
- https://rpc.mainnet.near.org (EXPERIMENTAL_protocol_config, gas_price)
- https://horizon.stellar.org/ ; https://horizon.stellar.org/fee_stats

**Solana:**
- https://docs.rs/solana-cli/4.1.0-rc.0/src/solana_cli/program.rs.html
- https://solana.com/developers/docs/programs/deploying.md
- https://www.solanacompass.com/learn/Solana-Changelog/solana-changelog-may-1-auto-extend-programs-in-the-cli-deploy-solana-programs-with-an-rpc-more
- https://docs.chainstack.com/docs/solana-rent-reduction-reclaim-excess-rent (DOĞRULANMADI)
- https://github.com/solana-foundation/solana-improvement-documents (PR #461, SIMD-0714)
- https://github.com/blueshift-gg/solana-falcon512
- https://metaplex.com/docs/core/create-asset
- https://www.zealynx.io/blogs/audit-pricing-2026 ; https://www.sherlock.xyz/post/smart-contract-audit-pricing-a-market-reference-for-2026 (DOĞRULANMADI)
- https://www.tapbit.com/fr/learn/article/solana-nfts-marketplace-competition-sea-token-20261104 (DOĞRULANMADI)
- https://cryptobriefing.com/solana-14-billion-transactions-q3-2026/ ; https://cryptobriefing.com/solana-active-addresses-13-month-high/ (DOĞRULANMADI)

**Stellar:**
- https://blockonomi.com/stellar-bell-upgrade-adds-muxed-contract-addresses-and-quantum-safe-signature-support/ (DOĞRULANMADI)
- https://docs.google.com/document/d/1RGFXy6gvzPUQwOtkcZrtvltjMBeqskwfZ__wcOCIXW8/mobilebasic (eski dönem verisi, DOĞRULANMADI)

**NEAR:**
- https://www.near.org/founder-hub ; https://www.near.org/funding
- https://www.nearprotocolrewards.com/
- https://nearn.io/devhub/ ; https://app.potlock.org/ ; https://docs.metapool.app/master/meta-pool-ecosystem/vote-governance/grants
- https://nearhackathon.com/
- https://x.com/NEARProtocol/status/2013313771255595279
- https://pages.near.org/?p=21321
- https://theblock.co/post/410528/near-protocol-sovereign-fund
- https://forklog.com/en/near-to-end-developer-gas-rebates/
- https://www.fireblocks.com/blog/post-quantum-key-rotation-ml-dsa-near
- https://www.webull.com/news/15259913496765440 (DOĞRULANMADI)
- https://www.altcoinbuzz.io/near-protocol-q3-2026-on-chain-activity-intents (DOĞRULANMADI)
- https://www.rootdata.com/projects/detail/Paras?k=MjU1Nw%3D%3D ; https://blockspot.io/nl/exchange/mintbase/ (DOĞRULANMADI)
- https://blockworks.com/newsletter/0xresearch/issue/post_b3fb600a-269d-4dfb-8e6a-f439690a21de (DOĞRULANMADI)
