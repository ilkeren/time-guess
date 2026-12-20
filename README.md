# ⏱️TIME GUESS

**Zaman algını test et, diğer oyuncularla yarış.**

TIME GUESS, oyuncuların zaman tahmin yeteneklerini test edebildiği, gerçek zamanlı çok oyunculu bir zaman tahmin oyunudur.

Oyunculara kısa süreliğine gösterilen hedef süreyi akılda tutmaları ve süre kaybolduktan sonra geçen zamanı tahmin etmeleri gerekir. Hedef süreye en yakın tahmini yapan oyuncu turu kazanır.

Proje; gerçek zamanlı veri senkronizasyonu, çok oyunculu oda yönetimi, sunucu taraflı oyun zamanlaması ve modern kullanıcı arayüzü üzerine geliştirilmiştir.

---

## Proje Özellikleri

- **Çok Oyunculu Sistem:** Aynı odada 2–8 oyuncuyla oynama.
- **Oda Yönetimi:** Oda oluşturma ve benzersiz oda koduyla mevcut odaya katılma.
- **Üç Turluk Maç Sistemi:** Her maç üç turdan oluşur.
- **Zaman Tahmini:** Belirlenen hedef süreyi akılda tutarak tahminde bulunma.
- **Puanlama Sistemi:** Hedef süreye en yakın tahminin puan kazanması.
- **Eşitlik Desteği:** Aynı doğrulukta tahmin yapan oyuncuların eşit puan alması.
- **Gerçek Zamanlı Senkronizasyon:** Oyuncu durumlarının ve oyun ilerleyişinin anlık güncellenmesi.
- **Hazır Sistemi:** Oyuncuların maç öncesinde hazır durumuna geçebilmesi.
- **Tekrar Oynama:** Aynı oda ve oyuncularla yeni bir maç başlatabilme.
- **Çoklu Dil Desteği:** Türkçe ve İngilizce arayüz.
- **Duyarlı Tasarım:** Masaüstü, tablet ve mobil cihazlarla uyumlu arayüz.

## Oyun Mekaniği

1. Oyuncu bir oda oluşturur veya oda koduyla mevcut bir odaya katılır.
2. En az iki oyuncu hazır olduğunda oda sahibi maçı başlatabilir.
3. Rastgele belirlenen hedef süre ekranda üç saniye boyunca gösterilir.
4. Hedef süre kaybolduktan sonra oyuncular kendi zaman tahminlerini gönderir.
5. Hedef süreye en yakın tahmini yapan oyuncu turu kazanır.
6. Üç turun sonunda toplam puanlara göre maçın kazananı belirlenir.

### Oyun Yapılandırması

| Özellik | Değer |
|---|---|
| Oyuncu Sayısı | 2–8 |
| Tur Sayısı | 3 |
| Hedef Süre Aralığı | 1–15 saniye |
| Hedef Süre Artışı | 0,5 saniye |
| Hedef Gösterim Süresi | 3 saniye |
| Puanlama | En yakın tahmin |
| Eşitlik Durumu | Eşit puan |

## Kullanılan Teknolojiler

| Teknoloji | Kullanım Alanı |
|---|---|
| React | Kullanıcı arayüzü |
| TypeScript | Tip güvenliği |
| Vite | Geliştirme ve derleme altyapısı |
| Supabase | Backend servisleri ve veritabanı |
| PostgreSQL | Veri saklama |
| Supabase Realtime | Gerçek zamanlı veri senkronizasyonu |
| CSS | Tasarım, animasyonlar ve duyarlı arayüz |

## Yapay Zekâ Destekli Geliştirme

Projenin geliştirme sürecinde yapay zekâ destekli araçlardan yararlanılmıştır.

Bu araçlar aşağıdaki süreçlerde yardımcı olarak kullanılmıştır:

- Proje fikirlerinin geliştirilmesi ve teknik planlama.
- Kod yapısının oluşturulması ve iyileştirilmesi.
- Hata ayıklama ve teknik sorunların analiz edilmesi.
- Kullanıcı arayüzü ve kullanıcı deneyimi çalışmalarının geliştirilmesi.
- Kod kalitesi ve güvenlik kontrollerinin değerlendirilmesi.
- Geliştirme süreçlerinin daha verimli yürütülmesi.

**Kullanılan araçlar:**
- Google Gemini
- Antigravity
- ChatGPT

Yapay zekâ araçları geliştirme sürecini desteklemek amacıyla kullanılmıştır. Teknik kararlar, entegrasyonlar ve test süreçleri proje geliştirme çalışmalarının bir parçası olarak yürütülmüştür.

## Tasarım Yaklaşımı

TIME GUESS, kendine özgü bir görsel kimlik oluşturmak amacıyla Cobalt Wing ve Warm Coral renkleri üzerine tasarlanmıştır.

| Renk | HEX |
|---|---|
| Cobalt Wing | `#0057FF` |
| Warm Coral | `#FF6B4A` |

Arayüz tasarımında Liquid Glass yaklaşımından esinlenen yüzeyler, hareketli arka planlar, modern tipografi ve akıcı geçiş animasyonları kullanılmaktadır.

Tasarım sürecinde masaüstü deneyimi önceliklendirilirken mobil ve tablet uyumluluğu da korunmaktadır.

## Kurulum

### Gereksinimler

- Node.js
- npm
- Supabase hesabı

### 1. Depoyu klonlama

```bash
git clone https://github.com/ilkeren/time-guess.git
cd time-guess
```

### 2. Bağımlılıkları yükleme

```bash
npm install
```

### 3. Ortam değişkenlerini yapılandırma

Proje ana dizininde `.env.local` dosyası oluşturun:

```env
VITE_SUPABASE_URL=SUPABASE_PROJE_URL
VITE_SUPABASE_PUBLISHABLE_KEY=SUPABASE_PUBLISHABLE_KEY
```

Değerleri kendi Supabase projenizin ayarlarından alın.

Güvenlik nedeniyle Supabase Service Role veya Secret Key değerlerini istemci tarafında kullanmayın.

### 4. Veritabanını yapılandırma

Supabase SQL Editor üzerinden migration dosyalarını sırasıyla uygulayın:

```text
supabase/migrations/
├── 0001_schema_and_rls.sql
├── 0002_room_rpcs.sql
├── 0003_game_rpcs.sql
└── 0004_fix_submission_deadline.sql
```

Supabase Authentication ayarlarından Anonymous Sign-Ins özelliğini etkinleştirin.

### 5. Geliştirme sunucusunu başlatma

```bash
npm run dev
```

### 6. Production derlemesi oluşturma

```bash
npm run build
```

## Güvenlik

- Sunucu tarafından doğrulanan oyun zamanlaması.
- Deadline kontrolü ve geç gönderimlerin engellenmesi.
- Supabase Row Level Security (RLS).
- Korunan veritabanı fonksiyonları.
- Ortam değişkenleri üzerinden yapılandırma.

## Dil Desteği

- Türkçe (varsayılan)
- İngilizce

## Proje Durumu

TIME GUESS, gerçek zamanlı çok oyunculu oyun deneyimi, güvenilir veri senkronizasyonu ve kullanıcı deneyimini bir araya getirmek amacıyla geliştirilmiş kişisel bir yazılım projesidir.

## Geliştirici

**ilkeren**

GitHub: [@ilkeren](https://github.com/ilkeren)

---

**TIME GUESS**