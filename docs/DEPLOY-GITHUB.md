# Deploy automatik melalui GitHub

Setiap kali kod dalam `gas/` ditolak ke cawangan `main`, GitHub Actions akan:

1. `clasp push`: kod dihantar ke Apps Script (BenihData.gs dikekalkan dari Apps Script)
2. `clasp deploy --deploymentId AKfycbzCuair…`: deployment live dikemas kini dan URL kekal sama

Frontend (`index.html`) pula diterbitkan oleh GitHub Pages seperti biasa.
Jana `index.html` dahulu dengan `node tools/bina-web.js` sebelum commit.

## Setup sekali sahaja: secret CLASPRC_JSON

1. Di PC, buka fail `C:\Users\User\.clasprc.json` dengan Notepad dan salin semua kandungannya.
   ```powershell
   notepad $env:USERPROFILE\.clasprc.json
   ```
2. Buka https://github.com/mrsmsas/ejawatankuasa/settings/secrets/actions
3. Klik **New repository secret**
   - Name: `CLASPRC_JSON`
   - Secret: tampal kandungan tadi
4. Klik **Add secret**.

> Jangan tampal kandungan fail itu di tempat lain (chat, commit, emel). Ia memberi akses ke Apps Script akaun Google anda.
> Jika log masuk clasp di PC dibuat semula atau akses dibatalkan, ulang langkah 1–4.

## Uji

Tab **Actions** → **Deploy Apps Script** → **Run workflow**.
Hijau = berjaya, dan versi baharu kelihatan dalam `clasp list-deployments`.

## Bekerja dari luar (claude.ai)

Minta Claude ubah kod dalam repo `mrsmsas/ejawatankuasa`, jana `index.html` dan push ke `main`.
Deploy berjalan sendiri. PC tidak perlu hidup.
