# Satranç koçu

**chess.com ya da Lichess hesabını bağla, kendi hatalarınla antrenman yap.** Program herkese açık oyunlarını indirir, Stockfish ile hamle hamle inceler, hatalarını egzersize çevirir ve konumda neler olduğunu Türkçe anlatır. Her şey kendi bilgisayarında çalışır.

> *English: a local, Turkish-language training GUI on top of [Quentin209/chess-coach](https://github.com/Quentin209/chess-coach). The original English documentation (website, MCP server for Claude) is in [README.en.md](README.en.md).*

![Analiz sayfası](docs/img/gui-analiz.png)

## Kurulum

Tek gereken [Node.js](https://nodejs.org) (22 ya da üstü). Stockfish kurman gerekmez, içinde gelir.

```bash
git clone https://github.com/harunk0c/chess-coach.git
cd chess-coach
npm install
npm run gui
```

Git yoksa: sayfanın üstündeki **Code → Download ZIP** ile indir, klasörü aç, o klasörde terminal açıp son iki komutu çalıştır.

Tarayıcıda `http://localhost:8123` açılır. İlk açılışta:

1. **Hesabını bağla:** chess.com ve/veya Lichess kullanıcı adını yaz. Şifre istenmez.
2. **Oyunlarını incele:** tempoyu ve kaç oyunun inceleneceğini seç. 20 oyun iyi bir başlangıçtır.
3. **Antrenmana başla.**

Sonraki seferlerde klasörde `npm run gui` yazman yeterli. Kapatmak için terminalde `Ctrl+C`.

## Nasıl kullanılır

### Antrenman
Kendi oyunlarından alınmış konumlarda en iyi hamleyi bulursun. Bir oturum 10 egzersizdir.

- Yanlış hamlede çözüm verilmez; önce soru, sonra rakibin cevabı gösterilir. İpucu üç aşamalıdır.
- En az 15 saniye düşünmen için bir sayaç vardır.
- Bildiklerin 1, 3, 7 ve 21 gün sonra, yanlışların 10 dakika sonra sıranın önünde geri gelir.
- Oturum bitince **koç raporu** çıkar: yeni oyunların çekilip incelenir, oyunu döndüren hamlelerin, hangi alışkanlığın puan kaybettirdiği ve uygulaman gereken tek kural yazılır. Hatalarına göre yeni bulmacalar sıranın başına eklenir.
- **Rakibin cevabını bul** bulmacalarında hatandan sonraki konumda rakibin yerine geçer, hamleni nasıl cezalandıracağını ararsın.
- Her bulmacanın sonunda **Koçun düşüncesi** hatanın türünü, o hamleye kaç saniye verdiğini ve kendine sorman gereken soruyu söyler.
- Bitirdiğin bulmacalar saklanır: **Önceki / Sonraki** ile (ya da `Page Up` / `Page Down`) geri dönersin; yarım kalan bulmacan kaldığı yerden devam eder.
- Bulmaca bitince en iyi hamlenin, senin denediklerinin ve oyunda oynadığının varyasyonlarını yan yana gezersin. Tahtada başka bir hamle oynarsan onun varyasyonları da açılır ve kaydedilir. Tahtanın solundaki puan çubuğu çözene kadar gizlidir.

### Çalış
Tek bir konuya odaklanmak için:

- **Lichess taktikleri:** zayıf noktalarına ya da seçtiğin konuya göre yeni bulmacalar. Lichess'e yalnızca konu ve zorluk gönderilir.
- **Oyun sonu alıştırmaları:** vezirle ve kaleyle mat, pat tuzakları, piyon çıkarma.
- **Motora karşı bitir:** kazanılmış konumu Stockfish'e karşı oynarsın: temel matlar ve kendi oyunlarında öndeyken bıraktığın konumlar. Üstünlük giderse hamleni geri alıp yeniden denersin.
- **Öndeyken yapılan hatalar:** kazanırken yaptığın hatalar.
- **Açılışların:** sık geldiğin konumlarda tekrarladığın zayıf hamleler bulmacaya dönüşür.

### Gelişim
Oyun başına ağır hata, öndeyken bırakılan avantaj, hamle doğruluğu ve puanın zaman içinde; ayrıca antrenmandan önceki ve sonraki oyunlarının karşılaştırması.

### Analiz
- **Hatalarım:** hataların türlerine ayrılır (saldırıdaki taşı unutmak, rakibin alışını ya da şahını görmemek, fırsat kaçırmak, plan hatası, öndeyken yapılanlar). Bir türe tıklayıp yalnızca onları çalışabilirsin.
- **Tahta:** aklına gelen her varyasyonu dene. Her hamlenin neden iyi ya da kötü olduğu yazılır, denemelerin saklanır. Motorun en iyi 3 devamını ve "Tehdidi ne?" cevabını görebilirsin.
- **Konum açıklaması:** korumasız taşlar, çatallar, açmazlar, şah güvenliği, piyon yapısı, açık hatlar ve plan önerisi.
- **Oyunlarım:** bütün oyunların. İncelenmemiş birini açınca o an incelenir. Yeni oyunları da buradan çekersin.
- **Açılışlarım:** hangi açılıştan kaç puan aldığın ve 12. hamlede nasıl durduğun.

### Hesaplar
Sağ üstteki kullanıcı adına tıkla: kayıtlı hesapların arasında geçiş yap, **+ Hesap ekle** ile yenisini ekle ya da ✕ ile sil. Her hesabın oyunları, incelemeleri ve antrenmanı ayrı tutulur.

Kısayollar: ok tuşları hamleler arasında gezer, yukarı/aşağı varyasyon değiştirir, `F` tahtayı çevirir (antrenmanda da).

## Gizlilik

- Program yalnızca chess.com ve Lichess'e bağlanır; onlara da oyunlarını indirmek için kullanıcı adını gönderir. Başka hiçbir yere veri gitmez, takip ve hesap açma yoktur.
- Kullanıcı adların `config.json` dosyasında, oyunların ve ilerlemen `data/` klasöründe durur. İkisi de `.gitignore` içindedir. Antrenman kaydının son 14 günlük kopyası `data/backups/` içinde tutulur; dosya bozulursa kendiliğinden geri yüklenir.
- Sayfaya yalnızca kendi bilgisayarından erişilir.

Bir hesabı menüden silince bu bilgisayardaki bütün verisi de kalıcı olarak silinir. **Her şeyi sıfırlamak için:** programı kapat, `config.json` dosyasını ve `data` klasörünü sil, yeniden başlat.

## İsteğe bağlı

- **Daha hızlı inceleme:** [Stockfish](https://stockfishchess.org/download/) kurarsan program onu kullanır. Kendiliğinden bulamazsa `config.json` içine yolunu ekle: `"stockfish_path": "C:/stockfish/stockfish.exe"`.
- **Claude ile koçluk:** proje aynı zamanda bir MCP sunucusudur. Claude Code kullanıyorsan şunu çalıştır, sonra proje klasöründe Claude'u açıp "antrenman yapalım" yaz:
  ```bash
  claude mcp add chess-coach --scope user -- node /tam/yol/chess-coach/server.mjs
  ```
  Claude'a yazdıkların ve onun okuduğu oyun verileri Anthropic'e gider. Arayüz Claude olmadan da tam çalışır.

## Sorun olursa

| Belirti | Çözüm |
|---|---|
| `npm` tanınmıyor | Node.js'i kur, terminali kapatıp yeniden aç. |
| PowerShell "running scripts is disabled" diyor | Komutları `npm.cmd install` ve `npm.cmd run gui` olarak yaz ya da Komut İstemi (cmd) kullan. |
| "8123 portu dolu" | Program zaten açık olabilir, tarayıcıdan `http://localhost:8123` adresine git. |
| Oyuncu bulunamadı | Kullanıcı adını kontrol et; e-posta ya da görünen ad değil, profil adresindeki ad olmalı. |
| Başka bir sorun | `npm run doctor` neyin eksik olduğunu söyler. |

## Lisans ve teşekkür

[Quentin209/chess-coach](https://github.com/Quentin209/chess-coach) projesinin çatalıdır; [MIT](LICENSE) lisanslıdır. İçinde gelen [Stockfish.js](https://github.com/nmrugg/stockfish.js) GPL-3.0 ([metin](web/vendor/stockfish/Copying.txt)), taş görselleri Colin M.L. Burnett'e ait ve GPLv2+ ([ayrıntı](scripts/train-gui/pieces/README.md)) lisanslıdır.

chess.com, Lichess ya da Stockfish ile bağlantılı değildir.
