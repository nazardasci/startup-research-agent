# supabase

Veritabanı şeması, RLS kuralları ve fonksiyonlar `migrations/` altında (sırayla uygulanır).
Tablolar, `claim_next_job()` ve migration geçmişi notu için: [`docs/database.md`](../docs/database.md).

- `config.toml`: Supabase CLI ayarları (`supabase init` oluşturdu). Yerel Docker veritabanı kullanmıyoruz.
- `apply_all.sql`: SQL Editor için 4 migration'ın birleşimi. Yerelde üretilir, git'e eklenmez.
