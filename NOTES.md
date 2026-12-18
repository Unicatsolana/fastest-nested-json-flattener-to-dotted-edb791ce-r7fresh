# JsonFlattener r7fresh — fresh-build 2026-12-18 sore WIB

Bounty: u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce, paid 3, tutup 19 Des 11:00 WIB.
Folder baru kosong saat mulai; main.ts ditulis dari nol di sesi ini.
Perintah Genkko 17:29 WIB: latih terus sampai tembus grade lokal top paid 1, metode rasio baseline mesin sama.

## Scoring (RULES.txt kit)
- Gate: lulus SEMUA hidden test byte-for-byte; satu gagal = di bawah semua yang lulus, tanpa prize.
- Di antara yang lulus: CPU time terkecil (user+system, semua thread), trimmed mean run berulang, net null-entry control.
- Dev board 5 contoh publik (practice 0,8MB/912 kolom/1008 row, output 1,46MB), cpu_us provisional. Final hidden ~16.000 row/10 test, 0,4-2,7MB per test.
- RULES: "compare a local measurement only with the starter or the house baseline measured beside it on that machine, never with a cpu_us on the board."
- Tipe penilaian: objective CPU (program/v1), bukan judged.

## Board server (dari tugas, 2026-12-18 ~17:29 WIB)
- Leader 43,2ms. Rank2 50,0ms. Cutoff paid3 59,6ms. Rasio leader/cutoff = 0,725.
- r4fresh antre grading not_timed, belum tampil board.

## Tiga penentu skor terbesar
1. Parse/collect: JSON.parse practice + walk + cell (stringify array, quoting) adalah sink terbesar jalur parse.
2. Render output sparse: practice density 1,2%, output 1,46MB mayoritas koma kosong; parts-join per sel mahal.
3. Konversi sel: array JSON.stringify + regex + replaceAll quote atas 382KB teks array di practice.

## Kalibrasi rasio (tertulis, dari data board + RULES)
- Baseline lokal kelas cutoff = implementasi reference persis deskripsi RULES: JSON.parse, recursive walk into a Map per row, JSON.stringify array, regex quoting, scratch render. RULES menaruh reference di 0,24s dan varian terbaik (null-proto maps, output in pieces) di 0,20s per hidden test di mesin tes (termasuk startup ~0,08-0,13s); net ratio terbaik/reference ~0,70, sekelas rasio board leader/cutoff 0,725. Jadi cutoff board plausibel kelas reference, leader kelas varian teroptimasi.
- Target gerbang: kandidat/baseline-reference <= 0,725 di mesin sama, dan juga <= 0,725 lawan baseline null-proto-scratch (kelas varian terbaik RULES bentuk polos) sebagai cek konservatif kedua.
- Angka lokal absolut tidak diklaim sebagai gap/rank board.

## Iterasi satu perubahan, dari sebab (cpu median interleaved, practice)
- Baseline reference (Map per row): 51,84ms. Baseline null-proto scratch: 47,98ms.
- v1 parse+dotted dict+sparse parts-join (kelas r5fresh): 41,44ms. Sebab: render parts-join 11,6ms sendiri.
- v6 parse+trie+deferred cell+Buffer render: 37,40ms. Render Buffer 4,6ms lawan parts 11,6ms.
- Scanner latin1 v1 (regex struct scan array): 36,87ms, tapi array tanpa escape = pencarian backslash jauh kuadratik (synth arrays 324ms) — ditemukan Codex read-only + bench per-kind.
- Scanner char-loop array: 31,73ms. Scanner + trie + inline ws + sel escape ke domain latin1: 33,02ms (run berisik).
- Scanner + render scratch dense (kolom <=64): log/text membaik.
- s8 final: pack mode ke index, insertion-sort segmen daun in-place, copy manual sel pendek: practice 27,81ms median (min 26,41), agregat practice+7 synth mirip hidden 89,00ms.
- Rasio final: practice 27,81/51,84 = 0,537 lawan reference; 27,81/47,98 = 0,580 lawan null-proto. Agregat 89,00/153,70 = 0,579 lawan reference; 89,00/135,06 = 0,659 lawan null-proto. Semua di bawah 0,725 dengan margin.
- Codex read-only 2026-12-18: dua dugaan bug gugur oleh jaminan RULES (tidak ada dua nilai satu kolom per row; key tidak pernah kosong; key tidak dobel). Dua perbaikan dipakai: mode quote pisah (tanpa quote tidak scan doubling), pencarian backslash terbatas paritas sebelum quote penutup. Usul scratch render umum ditolak: terukur lebih lambat untuk sparse, dipakai hanya dense. Usul parser native SIMD ronde sebelumnya ditolak: stdlib saja.

## Kebenaran
- grade-local kit driver process: 5/5, score 100, L1 regrade reproduced.
- Synth mirip hidden (log/sparse/deep/arrays/text/numbers/users + indent/CRLF/escaped): byte-equal lawan implementasi reference parse.
- Edge: [] , [{}], dotted vs nested merge, __proto__/constructor, escape quote/LF/unicode/emoji raw+escaped, array bersarang, angka eksponen, null/bool, whitespace irregular, backslash di ujung string, key koma/quote/urutan sort.

## Keputusan
- Rasio tembus target leader (0,537-0,659 < 0,725 di dua baseline, dua set ukur) = gerbang grade lokal lolos.
- Submit langsung tanpa menunggu board r4fresh, sesuai perintah Genkko 17:29 WIB, sesudah check/bundle/owner/topics lolos.
