# PRD: FigSlice (Working Name) — Code-Mode Native Figma Free Plan 1:1 Slicing OSS

**Status:** Draft Ready for Agent Execution
**License:** MIT
**Target Stack:** TypeScript, Node.js 22+ / Bun, pnpm Monorepo, Playwright, Figma Plugin API
**Language:** Technical Specification (English/Indonesian developer-ready)

## 1. Executive Summary & Product Vision

**FigSlice** (working name) adalah *standalone all-in-one open-source tool* yang menyelesaikan masalah utama AI frontend slicing: **hasil kode yang tidak pernah cocok 1:1 (99%+) dengan desain Figma**, khusus untuk pengguna **Figma Free Plan** (tanpa Dev Mode seat dan tanpa terbentur batas 6 panggilan REST API/MCP per bulan).

Berbeda dari server MCP konvensional yang membombardir *context window* LLM dengan puluhan hingga ratusan definisi tool dan JSON Figma mentah, FigSlice dirancang **Code-Mode Native** mengikuti pola [Cloudflare Code Mode](https://blog.cloudflare.com/code-mode-mcp/) dan [Anthropic Code Execution with MCP](https://www.anthropic.com/research/code-execution-with-mcp). Seluruh pekerjaan berat—pemangkasan JSON Figma, ekspor aset lokal, render Playwright, perhitungan SSIM/pixelmatch/ΔE2000, dan ekstraksi `getComputedStyle()`—dieksekusi secara deterministik di runtime lokal. Agen AI hanya berinteraksi lewat **Typed TypeScript SDK** atau **CLI minimalis** dan menerima laporan *compact diff* yang langsung dapat di-patch secara bedah.

## 2. Problem Statement

1. **Open-Loop AI Slicing Selalu Meleset:** Memberikan screenshot PNG dan daftar design token ke agen AI menghasilkan kode satu arah tanpa verifikasi render aktual. Riset [Figma2Code (arXiv:2604.13648)](https://arxiv.org/html/2604.13648v1) membuktikan input *image-only* hanya meraih Visual Embedding Similarity (VES) **0,565**, sementara penggabungan metadata terstruktur + loop kritik-perbaikan melonjak ke **0,799**.
2. **Loop Screenshot Biasa Berosilasi:** Membandingkan screenshot mentah berulang-ulang tanpa diff DOM terstruktur sering merusak elemen lain. Paper [LiveWorkspace (arXiv:2611.12112)](https://arxiv.org/html/2611.12112v1) membuktikan perbandingan *Shared Visual State* (target vs. DOM/computed style nyata) menaikkan *Edit Success* dari **41,0% menjadi 93,0%** dan *Global Preservation* menjadi **99,2%**.
3. **Tembok Figma Free Plan:** Akun Figma Free/Starter dibatasi hanya **6 panggilan REST API/MCP per bulan** ([alucardeht/figma-mcp](https://github.com/alucardeht/figma-mcp); [r/ClaudeCode](https://www.reddit.com/r/ClaudeCode/comments/1s30dy7/ai_agents_can_finally_write_to_figma_what_you/)). Tool visual diff yang ada seperti [imugi](https://github.com/M00N7682/imugi) dan [uiMatch](https://github.com/kosaki08/uimatch) masih mengandalkan `FIGMA_TOKEN` REST API untuk spec diff otomatis.
4. **Raw MCP Context Bloat:** Mengekspos 100+ tool MCP (seperti 147 tool pada [Figwright](https://github.com/awdr74100/figwright)) menghabiskan context window sebelum slicing dimulai dan kurang portabel lintas *agent harness* (Antigravity CLI, OpenCode, Pi, Oh My Pi, Claude Code, Codex).

## 3. Target Users & Harness Compatibility

- **Primary Persona:** UI/UX & Frontend Engineers yang mendesain di **Figma Desktop (Free Plan)** dan melakukan slicing kode menggunakan AI coding agents berbasis terminal/IDE.
- **Supported AI Harnesses (First-Class):** Antigravity CLI, OpenCode, Pi, Oh My Pi, Claude Code, OpenAI Codex, Cursor, Windsurf, dan agen apa pun yang mendukung shell execution + `AGENTS.md` / `SKILL.md`.
- **Target Frontend Stacks:** React, Next.js, Vue, Svelte, HTML/CSS dengan Tailwind CSS, CSS Variables, atau CSS Modules.

## 4. Non-Goals (Explicit Out of Scope for v1)

- **Authoring via Code-Mode, Not 147 MCP Tools:** Kapabilitas tulis Figwright menjadi in-scope lewat dua jalur. Jalur inti memakai `applyEdit` bertipe di `@figslice/sdk` untuk node CRUD. Jalur parity penuh memakai lapisan kompatibilitas native (`figwrightCall`, `figwrightTools`, CLI `figslice figwright tools|call`, dan `run_script`) dengan sidecar `figwright-mcp` sebagai fallback opsional, sehingga katalog 147 tool tetap tidak masuk konteks. Permukaan MCP tetap 2 tool (`inspect_sdk`, `run_script`).
- **Bukan Clone Mentah Figwright:** Kita tidak menyalin katalog 147 tool atau memaksa agen memilih di antara ratusan skema. Fokus tetap loop extract, build, verify yang deterministik.
- **Bukan Cloud SaaS / Remote Relay:** 100% lokal (`127.0.0.1`). Tidak ada server cloud, tidak ada telemetri desain, tidak memerlukan Figma PAT/REST API key.
- **Bukan Raw Multi-Tool MCP Server:** Jika disediakan MCP wrapper opsional untuk klien tanpa shell, maksimal hanya **2 tool** bergaya Code Mode (`inspect_api` / `run_script`).
- **Bukan Pengganti CI Visual Regression Penuh (Percy/Chromatic):** Fokus utama adalah *first-build 1:1 slicing fidelity* di mesin lokal developer, meski CLI tetap mendukung exit code untuk CI.

## 5. Core User Journeys

### Journey 1: Zero-Friction 1x Setup (< 3 Menit)
1. Developer menjalankan `npx figslice init` (menginstal Chromium Playwright bila belum ada, membuat `figslice.config.json`, mengekstrak folder plugin Figma ke `~/.figslice/plugin/`, dan menyalin `SKILL.md` / snippet `AGENTS.md`).
2. Di Figma Desktop (Free Plan): `Plugins → Development → Import plugin from manifest…` lalu pilih `~/.figslice/plugin/manifest.json`.
3. Developer membuka plugin FigSlice di file desain; status langsung berubah menjadi `Connected (localhost:3891)`.

### Journey 2: Closed-Loop 1:1 Slicing (Extract → Build → Verify)
1. Developer memilih 1 frame/komponen di Figma Desktop dan memberi perintah ke AI agent: *"Slice seleksi Figma saat ini ke `src/components/PricingCard.tsx` sampai match 1:1."*
2. **Pre-Flight (Opsional):** Agen menjalankan `figslice preflight` untuk mendeteksi frame non-Auto-Layout dan menawarkannya untuk dirapikan di kanvas Figma.
3. **Extract:** Agen menjalankan `figslice extract --out .figslice/current` (atau memanggil SDK `extractSelection()`). Tool secara deterministik menghasilkan `spec.json` (pruned), `ref.png`, dan aset lokal di `.figslice/current/assets/` (SVG + PNG/WebP ter-deduplikasi).
4. **Build:** Agen membaca `spec.json` (bukan mengukur PNG), memetakan nilai ke token CSS/Tailwind repo, dan menulis komponen dengan *mandatory local asset binding*.
5. **Verify & Surgical Patch (Loop ≤ 3×):** Agen menjalankan `figslice verify --url http://localhost:3000/preview --selector "[data-testid='pricing-card']" --spec .figslice/current`.
6. FigSlice merender di Playwright pada viewport persis ukuran frame Figma, menunggu font selesai dimuat, menghitung **SSIM + pixelmatch + ΔE2000**, mengekstrak `getComputedStyle()`, dan mengembalikan **compact JSON report** + red heatmap + side-by-side crop pairs hanya untuk elemen yang gagal (`DRIFT`, `HARDCODED`, `MISSING`).
7. Agen melakukan patch CSS bedah berdasarkan selisih numerik (`design: 24px -> rendered: 16px`), lalu memanggil `verify` ulang hingga skor mencapai ambang lulus (default **DFS ≥ 96/100** dan **0 high-severity computed-style drift**) atau berhenti jujur di iterasi ke-3.

## 6. Success Metrics & Acceptance KPIs

| Metric | Target v1.0 | Measurement Method |
|---|---|---|
| **Figma Plan Cost & API Quota** | `$0` / `0` REST API calls | Berjalan penuh pada akun Figma Free tanpa `FIGMA_TOKEN`. |
| **Agent Context Overhead** | `< 2,000` tokens per verify cycle | Total ukuran `SKILL.md` + compact `verify-report.json` (tanpa raw JSON Figma). |
| **Design Fidelity Score (DFS)** | `≥ 96 / 100` pada komponen statis | Gabungan SSIM, pixelmatch, ΔE2000, dan computed-style parity. |
| **Computed-Style Drift (High)** | `0` selisih pada font-size, weight, color, padding, gap, radius | Diverifikasi oleh `getComputedStyle()` matcher. |
| **Convergence Speed** | `≤ 3` iterasi perbaikan per komponen | Sesuai batas saturasi vision-agent self-correction ([figma-design-skills](https://github.com/jeltehomminga/figma-design-skills)). |
| **Verify Latency** | `< 5 detik` per putaran lokal | Headless Chromium warm-context capture + diff di mesin lokal. |

## 7. Phased Roadmap

- **Phase 1 (MVP — End-to-End Local Loop):** `packages/plugin` (read-only + `getCSSAsync()` + asset/PNG export), `packages/bridge` (loopback WebSocket), `packages/pruner` (pruned `spec.json`), `packages/verify` (Playwright + pixelmatch + SSIM + `getComputedStyle()` diff), `packages/cli` (`init`, `extract`, `verify`), dan `skills/figslice/SKILL.md`.
- **Phase 2 (Precision & Code Mode SDK):** Typed TypeScript SDK (`packages/sdk`), ΔE2000 perceptual color diff, Design Fidelity Score (0–100), token resolver (`PASS | DRIFT | HARDCODED | VARIANT | MISSING`), side-by-side cropped diff regions, dan multi-breakpoint spec table.
- **Phase 3 (Bidirectional Pre-Flight & Polish):** Auto-Layout Pre-Flight fixer di plugin, optional 2-tool Code-Mode MCP wrapper untuk klien tanpa shell, dan benchmark suite otomatis (golden fixtures).
