# DataTech kollektoru (WhatsApp + Discord)

WhatsApp söhbət qrupunu və Discord serverini **yalnız oxuyur** və hər mesajı, qoşulanı/çıxanı, qrupun siyahısını sayta (`/api/ingest`) göndərir. Heç vaxt mesaj yazmır.

## Qurulum

1. Admin panel → İcmal → Qoşulmalar → "WhatsApp" bölməsindəki mətni kopyala və bu qovluqda `.env` faylına yapışdır (açarlar artıq yazılıb).
2. Bot nömrəsini söhbət qrupuna əlavə et (və ya `.env`-də `WA_AUTO_JOIN=1`).
3. İşə sal:
   - Docker Desktop: `docker compose up -d`, loglar: `docker compose logs -f`
   - Node.js 22 (Windows): `start-windows.bat` faylına iki dəfə klik
   - Node.js 22 (digər): `npm install && npm start`
4. Ekrandakı QR-ı bot nömrəsinin telefonunda skan et: WhatsApp → Əlaqəli cihazlar → Cihaz əlavə et. Bir dəfəlikdir (`data/whatsapp-auth`).

Yoxlama: `npm run test-connection` açarların sayt tərəfindən qəbul olunduğunu göstərir.

## Qeydlər

- WhatsApp-ın qruplar üçün rəsmi API-si yoxdur, bu WhatsApp Web protokoludur (Baileys). Ayrıca nömrə tövsiyə olunur.
- İnternet kəsilsə mesajlar `data/queue-*.json`-da gözləyir və sonra göndərilir. Kompüter sönübsə, qoşulanda WhatsApp son mesajları özü çatdırır.
- Discord üçün `.env`-də `DISCORD_TOKEN` (bot tokeni, Message Content və Server Members intent açıq olmalıdır).
- `data/` və `.env` gizlidir, git-ə düşmür.
