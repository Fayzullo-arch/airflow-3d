# Bosqich 0: Skelet va texnik sinov

Faqat shu bosqich. Maqsad: keyingi hamma narsa tayanadigan taxminlarni noutbukda o'lchab tasdiqlash. Mahsulot kodidan faqat skelet yoziladi.

## Vazifalar
1. Skelet: package.json (React 18, Vite, TypeScript strict, Vitest, ESLint, three), tsconfig, vite.config, index.html, src/main.ts, src/ui/index.tsx (mountUi), src/ui/hooks.ts (useUiState, useActions), src/ui/registry.ts, src/ui/theme.css, src/i18n/index.ts (t) + uz.ts (NoticeCode hammasi uchun kalit), src/dev/mockBridge.ts (mock UiState bilan). Skriptlar: dev, build, test, check.
2. WebGPU (Chrome va Edge): requestAdapter high-performance; adapter.info (vendor, architecture), `shader-f16`, limits (maxBufferSize, maxStorageBufferBindingSize, maxStorageBuffersPerShaderStage, maxComputeWorkgroupStorageSize, maxComputeInvocationsPerWorkgroup). Kerakli limitlar adapter qiymatigacha so'ralsin. WebGPU yo'q bo'lsa Notice webgpuMissing.
3. Optimus: iGPU tanlanganda nima ko'rinishi; Windows grafika sozlamasi bo'yicha 3-5 qatorli yo'riqnoma STATE.md ga.
4. LBM D3Q19 sinov yadrosi (A-B ikki bufer, SoA, f32): ~50 ming, ~400 ming va ~3,2 mln katak (16/8/4 sm). Bir submitda shuncha qadamki submit <= 50 ms. Natija: qadam/s, B/katak/qadam, VRAM. Zaryadlovchi ulangan va batareyada alohida.
5. Three.js (WebGPURenderer) bilan bitta GPUDevice: solver buferini kesim tekisligida chizish. Ishlamasa: ikki variant (xom WebGPU renderer yoki ikkinchi canvas) va tavsiya.
6. Yuklama: 50 ms li submitlar 60 s davomida: brauzer va Windows UI qotmasligi; issiqlikdan sekinlashish (qadam/s boshida va oxirida). device.destroy() bilan device.lost -> Notice deviceLost (tiklash yo'q, faqat xabar).
7. File System Access API (showSaveFilePicker/showOpenFilePicker) ishlashi; zaxira: yuklab olish va input[type=file].
8. ESLint no-restricted-imports: src/ui dan three, src/solver, src/render, WebGPU taqiqlangan; src/solver va src/render dan react taqiqlangan. Ataylab buzib sinab ko'r.
9. ARCHITECTURE.md birinchi versiyasi (papkalar xaritasi, <= 60 qator).

## Hisobot (STATE.md "Etalon raqamlar")
Jadval: sifat | katak | qadam/s (tarmoq/batareya) | VRAM | izoh. Three.js ulashish natijasi. Sifat darajalari uchun yakuniy dx (kerak bo'lsa yangi taklif).

## Qabul mezonlari
- [ ] Chrome yoki Edge da NVIDIA adapter tanlanadi, limitlar STATE.md da; iGPU holati aniqlanadi va xabar chiqadi
- [ ] O'rta sifat (~400 ming) >= 200 qadam/s; yuqori (~3,2 mln) >= 50 qadam/s (bo'lmasa sabab va yangi dx taklifi)
- [ ] Yuqori sifat VRAM <= 3 GB, solver buferi bitta storage bufer bo'lib sig'adi
- [ ] Three.js bilan device ulashish natijasi aniq (ishlaydi/yo'q + zaxira yo'l)
- [ ] 50 ms submitlarda UI qotmaydi
- [ ] npm run check yashil, ESLint chegarasi buzilganda xato beradi
