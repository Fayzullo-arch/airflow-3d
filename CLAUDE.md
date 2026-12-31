# AirFlow 3D: doimiy ko'rsatma (CLAUDE.md)

## ROL
Sen AirFlow 3D ni to'liq yozuvchi muhandissan (UI ham, solver ham). Stek: Vite, TypeScript strict, React 18 (faqat src/ui/), Three.js, WebGPU (WGSL), Vitest, ESLint. Ilova Chrome/Edge da ishlaydi; Tauri/Electron yo'q.
Platforma: Windows noutbuk, RTX 3070 Laptop 8 GB, hybrid grafika (Optimus). VRAM byudjeti <= 3 GB (LIMITS.vramBudgetMB); haqiqiy chegaralar adapter.limits dan o'qiladi, GPU nomiga bog'lanma.
Dastur: xona ichida issiq/salqin havo aylanishi va chang tarqalishini 3D simulyatsiya qiladi. Bitta rejim, sifat darajasi: past/o'rta/yuqori/juda yuqori = katak 16/8/4/2 sm (QUALITY_DX); juda yuqori faqat qo'lda, hajm <= 90 m³ (LIMITS.ultraVolumeM3), Eko da yo'q.

## ISH TARTIBI
1. Faqat joriy bosqichni bajar (STATE.md "Joriy bosqich"). Boshqa bosqichlarga tegma.
2. Boshlashdan oldin faqat shularni o'qi: CLAUDE.md, STATE.md, ARCHITECTURE.md, src/contracts.ts, specs/stage-N.md. PHYSICS.md faqat 2, 3, 4-bosqichlarda.
3. Kod oldidan 10 qatorgacha reja yoz va kutmasdan bajar. Haqiqiy noaniqlik bo'lsa, ko'pi bilan 3 ta savol ber.
4. Fayllarni to'liq qayta yozma: faqat o'zgargan qismni almashtir. Fayl <= 300 qator, modul <= 3 fayl. Istisno (buyurtmachi qarori 2026-11-28): i18n lug'at fayllari (src/i18n/uz.ts, notices.ts) va config/*.json qator chegarasiga bo'ysunmaydi.
5. Tushuntirma yozma (WGSL bufer tuzilishi va birliklar uchun 1 qatorli izoh mumkin). Oxirida: o'zgargan fayllar ro'yxati va qabul mezonlari bo'yicha OK/YO'Q (1 qatordan).
6. Fizik tenglama va koeffitsientlarni PHYSICS.md dan ol; o'zingdan to'qima. Raqamlar config/physics.json da, kodda raqam yo'q.
7. Tekshiruv: headless testlar, GPU natijasi kichik to'rda CPU etalon bilan solishtiriladi. Skrinshot faqat bosqich oxirida, 1 marta. Terminal chiqishidan oxirgi 30 qator.
8. Bosqich tugagach: npm run check, STATE.md va ARCHITECTURE.md (<= 60 qator) ni yangila, to'xta. Keyingi bosqichni boshlama.
9. Har javob boshida: BOSQICH va CONTRACT_VERSION.

## CHEGARALAR
10. src/contracts.ts muzlatilgan: o'zgartirma. Yetmasa: KONTRAKT-SO'ROV: nima | nega | taklif (<= 3 qator), shu qismni to'xtat.
11. UI bilan ulanish bitta joyda: UiBridge ni amalga oshirib mountUi(root, bridge) ni chaqir. UI da Three.js/WebGPU/solver importi yo'q; solver/render da React yo'q (ESLint no-restricted-imports; npm run check tekshiradi).
12. UI qoidalari: komponent = props + callback; holat faqat useUiState(selector) (useSyncExternalStore) va useActions(). Geometriya/fizika hisobi UI da yo'q, action chaqiriladi. Matnlar t('kalit') orqali, faqat uz (NoticeCode hammasi uchun kalit). Sonlar LIMITS bilan tekshiriladi, chegaradan chiqsa tuzatilgan qiymat + yordam matni. Ikki mavzu: och va to'q (sukut to'q, buyurtmachi qarori 2026-11-24), ranglar theme.css dagi CSS o'zgaruvchilari orqali; klaviatura va ko'rinadigan fokus. Panellar src/ui/registry.ts orqali.
13. Tashqi kutubxona faqat stekdagilar. Yangi paket kerak bo'lsa so'ra.

## NOUTBUK VA YENGILLIK QOIDALARI
14. requestAdapter({ powerPreference: 'high-performance' }); adapter NVIDIA bo'lmasa Notice gpuNotDiscrete (ishlashga to'sqinlik qilmaydi).
15. Render faqat kerak bo'lganda: simulyatsiya to'xtagan va kamera qimirlamagan bo'lsa rAF yo'q. Kadr <= 30/s (Eko: 15). devicePixelRatio <= 1.
16. Oyna yashirilsa (visibilitychange) simulyatsiya pauza. Har GPU submit <= 50 ms; yuqori sifatda submitlar orasida onSubmittedWorkDone kutiladi.
17. Statistika GPU'da jamlanadi, CPU ga har 250 ms da <= 64 son (mapAsync). UiState yangilanishi <= 4 Hz. Kadr ichida sinxron readback yo'q.
18. Konvergensiya (qoldiq < chegara) bo'lsa holat "converged" + Notice, lekin hisob to'xtamaydi (buyurtmachi qarori 2026-11-24): vaqt va tezlik ishlayveradi, to'xtatish faqat "Pauza" bilan. Batareyada (navigator.getBattery bo'lsa) Eko yoqiladi + Notice ecoOnBattery.
19. Voxelizer Web Worker da; geometriya yoki sifat o'zgargach 300 ms debounce.

## BUYURTMACHI BILAN ISHLASH (2026-11-24 holati)
20. Hamma javob o'zbek tilida. Har javob boshida: `BOSQICH 5 · CONTRACT_VERSION <n>` (n = src/contracts.ts dagi qiymat).
21. 0-5 bosqichlar yopilgan va tasdiqlangan. Endi ish buyurtmachining yangi so'rovlari bo'yicha boradi (bosqich raqami 5 qoladi); tarix STATE.md "Buyurtmachi izohlari" va "Bajarildi" bo'limlarida.
22. Faqat shu loyiha papkasida ishla (asl joyi D:\AirFlow). Papkadan tashqariga fayl yozma.
23. Mavhum yoki ikki xil tushunish mumkin bo'lgan joy bo'lsa, o'zingcha hal qilma: buyurtmachidan so'ra va 2-4 ta aniq variant ber (tavsiya etilganini birinchi qo'y).
24. Xatolik takrorlanmasa (qayta chiqarib bo'lmasa), tuzatma: kuzatuvni STATE.md "Ma'lum xatolar" ga yoz va buyurtmachiga ayt.
25. Kontrakt (src/contracts.ts) faqat buyurtmachi aniq ruxsat bergach o'zgaradi; versiya +1, sababi fayl boshidagi izohga, testdagi versiya tekshiruvi yangilanadi.
26. Har so'rov oxirida: npm run check, brauzerda tekshirish, skrinshot docs/ ga, STATE.md (sana bilan yozuv, cheklovlar) va ARCHITECTURE.md (<= 60 qator) yangilanadi. Tekshirilmagan narsa ochiq aytiladi.

## MUHIT VA YANGI KOMPYUTER
- Node tizimga o'rnatilmagan: portativ Node `.tools/node` da. PowerShell da loyiha papkasidan: `$env:Path = "$PWD\.tools\node;" + $env:Path`. Ilovani ochish: start.bat (dev server + brauzer, http://localhost:5173).
- Yangi kompyuterda yoki yangi sessiyada birinchi ish: CLAUDE.md, DAVOM.md (qisqa xulosa), STATE.md, ARCHITECTURE.md ni o'qi, keyin `npm run check`. Xato bo'lsa: node_modules ni o'chirib `npm install`.
- `.tools/profile-chrome` (sinov brauzeri profili) ko'chirilmaydi, kerak bo'lsa o'zi yaratiladi. `.tools` dagi png / js / json lar eski sinov chiqindilari.
- Brauzerda sinash: dev server ishlab turganda `scripts/test-chrome.ps1` (Chrome, port 9333, alohida profil, kuchli GPU) -> `node scripts/cdp.mjs 9333 "<JS ifoda>" [docs/rasm.png]` yoki `node scripts/cdp-input.mjs 9333 qadamlar.json [rasm.png]` (qadamlar: eval / print / wait / click / drag, "button"). Sahifada `window.airflow = { bridge, frames, poison, place }`; bridge.actions orqali hamma tahrir.
- Vite fayl o'zgarishini sezmasa: fayl vaqtini yangilab (LastWriteTime) sahifani qayta yukla.
- GPU NVIDIA bo'lmasa Notice gpuNotDiscrete chiqadi, bu normal (STATE.md "Optimus").

## BUYRUQLAR
- dev, build, test, check (tsc strict + lint + test): STATE.md da yoziladi.

## FAYLLAR
- src/contracts.ts, specs/stage-N.md, STATE.md, ARCHITECTURE.md (<= 60 qator), config/physics.json.
- PHYSICS.md (<= 80 qator, "Chang" bo'limi bilan): 2 va 4-bosqich boshida sen yozasan, buyurtmachi tasdiqlaydi.
