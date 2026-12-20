# ICT × Alchemist — AI Ultra Real-Time Chart App

Aplikasi grafik trading **real-time** berbasis **ICT × Alchemist (MSNR + Liquidity Sweep + MSS + Displacement + FVG/OB + Killzone)** yang dilengkapi **Mode Multi-Timeframe (`H1 + M15` berdampingan)**, konektor data live **Forex/Emas**, dan **AI Ultra Analyst** (Lokal + Gemini Cloud).

Dikemas dengan **Electron + GitHub Actions** sehingga bisa di-build otomatis di GitHub menjadi aplikasi desktop **Windows (`.exe`)**, **Linux (`.AppImage`)**, dan **macOS (`.dmg`)**.

---

## Fitur Utama
- **Indikator ICT × Alchemist Otomatis:** MSNR Key Levels (`Fresh ★`), FVG + 50% CE, Order Block, MSS/BOS, BSL/SSL/EQH/EQL, Liquidity Sweeps, Premium/Discount + Equilibrium + OTE, Killzones & Silver Bullet (WIB/UTC), dan Setup Box (Entry/SL/TP1/TP2).
- **Mode Multi-Timeframe (MTF):** Panel berdampingan **HTF (`D1/H4/H1`) + LTF (`M15/M5/M1`)** dengan indikator *HTF Bias Alignment*.
- **Data Live Multi-Sumber:**
  - Crypto & Gold Proxy (`BTCUSDT`, `ETHUSDT`, `PAXGUSDT`, `SOLUSDT`) live via **Binance WebSocket** tanpa API key.
  - Forex, Emas & Indeks (`XAU/USD`, `EUR/USD`, `GBP/USD`, `USD/JPY`, `NAS100`) live via **Twelve Data API Key** atau **TradingView Webhook Bridge** (`POST http://localhost:8080/webhook`).
  - Fallback **Simulated Live Market** otomatis saat offline.
- **AI Ultra Analyst:**
  - **Lokal (Gratis & Real-Time):** Grade setup (`A+ / A / B / C`), Skor Konfluensi (%), Verdict (`STRONG BUY/SELL/WAIT`), alasan, peringatan risiko, & rencana eksekusi.
  - **Gemini Cloud (Opsional):** Masukkan Gemini API key milik sendiri di ikon `⚙` untuk opini kedua mendalam dan tanya-jawab langsung di atas data chart live.

---

## Cara Build Jadi Aplikasi (`.exe` / `.dmg` / `.AppImage`) di GitHub

1. **Buat repository baru di GitHub** (misal: `ict-alchemist-ai-ultra`).
2. **Upload seluruh isi folder ini** ke repository tersebut — **pastikan folder `.github/workflows/build.yml` ikut ter-upload!**
   ```bash
   git init
   git add .
   git commit -m "Initial commit ICT x Alchemist AI Ultra"
   git branch -M main
   git remote add origin https://github.com/USERNAME/ict-alchemist-ai-ultra.git
   git push -u origin main
   ```
3. Buka tab **Actions** di repository GitHub Anda.
4. Workflow **Build Desktop App (ICT x Alchemist AI Ultra)** akan berjalan otomatis (bisa juga diklik manual via **Run workflow**).
5. Setelah selesai (tanda centang hijau), buka hasil run tersebut lalu download di bagian **Artifacts**:
   - `ICT-Alchemist-Windows` → berisi **Installer & Portable `.exe`**
   - `ICT-Alchemist-Linux` → berisi **`.AppImage`**
   - `ICT-Alchemist-macOS` → berisi **`.dmg`**

*(Tip: jika membuat tag rilis seperti `git tag v1.0.0 && git push origin v1.0.0`, file `.exe`, `.dmg`, dan `.AppImage` akan otomatis terlampir di halaman **Releases** GitHub!)*

---

## Cara Menjalankan Lokal Tanpa Build
- **Windows 1-klik:** Double-click `START-ICT-ALCHEMIST.bat` (membuka `http://localhost:8080`).
- **Node.js:** `npm start` atau `node server.js`.
- **Langsung browser:** Double-click `index.html`.
