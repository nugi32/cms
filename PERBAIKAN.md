# Perbaikan Keamanan & Bug — hasil tindak lanjut audit

Semua temuan `audit-keamanan-cms.md` (#1–#12) sudah diperbaiki.
Type-check (`tsc --noEmit`) bersih; jumlah masalah lint **sama persis** dengan
sebelum perubahan (23 error `no-explicit-any` warisan proyek lama — tidak ada
regresi baru); 16 unit-test logika `validateAndCoerce` lulus semua.

## Ringkasan perubahan per file

### `lib/session.ts` (BARU)
- `getAdminSession()` — validasi sesi admin **plus** cek keanggotaan di
  collection `admins` pada setiap panggilan → **fix #1 (HIGH)**: admin yang
  dihapus kehilangan akses tulis seketika, walau cookie JWT-nya belum
  kedaluwarsa. Bila DB mati, gagal tertutup (akses ditolak).
- `isSameOriginRequest()` — helper anti-CSRF untuk route config → **fix #2**.

### `app/admin/actions.ts`
- `requireAdminSession()` sekarang memakai `getAdminSession()` (**#1**).
- `uploadBlobAction` divalidasi di server: tipe harus PNG/JPEG/WebP/GIF/AVIF
  (SVG ditolak — bisa berisi `<script>`), ukuran maks 5 MB, file kosong
  ditolak (**#3**).
- `addAdminAction`: validasi format email + tolak email di luar
  `ALLOWED_ADMIN_EMAILS` bila allowlist aktif (**#9**).

### `app/api/cors/route.ts` & `app/api/jwt-clients/route.ts`
- `requireAdmin(request)` = same-origin check (403) + `getAdminSession()`
  (401) untuk **semua** method GET/POST/DELETE (**#1, #2**).

### `lib/auth.ts`
- Rate-limit login kini 3 lapis dalam window 15 menit: pair IP+email (5),
  per-IP (25), per-email (15) → serangan lockout akun dari satu IP tidak
  lagi mengunci admin dari tempat lain (**#5**).
- Sweep entri kedaluwarsa agar Map tidak tumbuh tanpa batas.
- `session.maxAge` dipangkas 30 → 7 hari sebagai backstop (revocation
  utama tetap lewat cek DB per-request).

### `lib/cms-service.ts`
- `listItems` selalu dibatasi: default 200, hard cap 500, dukung
  `{ limit, skip }`; filter number non-numerik diabaikan (**#4**).
- `validateAndCoerce` ditulis ulang (**#6, #8, #12**):
  - `File` berukuran 0 dihitung KOSONG (dulu tersimpan sebagai `{}` di
    MongoDB — bug terverifikasi).
  - Field opsional yang dikirim kosong → di-`null`-kan (bisa dikosongkan
    dari form); field yang tidak dikirim sama sekali tetap tidak disentuh.
  - Guard tipe: `text/textarea/richtext` wajib string; `image` wajib URL
    `http(s)://` (menolak `javascript:` dll); `select` wajib salah satu
    `options` (enum ditegakkan); `relation` wajib ObjectId valid.
- `updateItem` mengembalikan error bila `matchedCount === 0`; `deleteItem`
  mengembalikan error bila `deletedCount === 0` — tidak lagi "sukses"
  palsu (**#7**).

### `app/api/[collection]/route.ts`
- Meneruskan `?limit=` / `?skip=` (di-clamp di `listItems`) + dokumentasi
  pagination (**#4**).

### `app/api/keepalive/route.ts` + `.env.example` + `README.md`
- Secret via `?key=` **mati secara default**; hanya `Authorization: Bearer`
  kecuali `KEEPALIVE_ALLOW_QUERY=true` (**#11**).

### `lib/api-clients.ts` + `app/admin/(dashboard)/api-clients/page.tsx`
- Token API wajib kedaluwarsa: rentang 1–365 hari, opsi "0 = never"
  dihapus untuk token baru (klien lama tanpa expiry tetap berfungsi sampai
  di-revoke) (**#10**).

### `components/admin/DynamicForm.tsx`
- Input file yang tidak diisi di-`delete` dari FormData (lapis kedua
  bersama fix #12 di server); nilai image lama berupa objek korup
  (`{}`/`[object Object]`) tidak ikut disubmit ulang.
- Render `<input type="date">` pakai konverter aman (tanggal rusak tidak
  lagi membuat halaman edit crash); preview gambar hanya untuk URL http(s).

### `app/admin/register/actions.ts`
- Validasi format email untuk pendaftaran admin pertama.

### `scripts/fix-empty-images.mjs` (BARU)
- Migrasi sekali-jalan untuk data lama: menelusuri semua collection CMS dan
  men-`null`-kan field bernilai `{}` atau `"[object Object]"` (sisa bug
  #12). Jalankan: `node scripts/fix-empty-images.mjs`. Aman diulang.

## Langkah setelah deploy
1. `npm install`
2. `node scripts/fix-empty-images.mjs` (bersihkan data korup lama, sekali saja)
3. `npm run build` → deploy.
4. Opsional: bila scheduler keep-alive Anda memakai `?key=`, pindah ke
   header `Authorization: Bearer` atau set `KEEPALIVE_ALLOW_QUERY=true`.
5. Token klien lama yang tanpa expiry: pertimbangkan revoke + terbit ulang
   (kini wajib ≤365 hari).

## Catatan perilaku (perubahan yang disengaja)
- Mengosongkan field di form edit kini **benar-benar menghapusnya** (dulu
  nilai lama bertahan).
- Membuat admin dengan email di luar `ALLOWED_ADMIN_EMAILS` kini ditolak.
- Upload gambar non-image / >5 MB kini ditolak server (pesan error muncul
  di form).
- `?limit` > 500 otomatis dipangkas ke 500.
