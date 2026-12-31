# v2 dan v3 ga o'zgarishlar (soddalashtirish, noutbuk)

## Arxitektura
- Tauri yo'q: Chrome/Edge da web-ilova; fayl: File System Access API, avtosaqlash localStorage.
- Bitta model hamma kodni yozadi: sonnet/ papkasi, MANIFEST.md, UI-SO'ROV protokoli olib tashlandi; UI talablari specs ga ko'chdi.
- Bosqichlar: 0 skelet+sinov, 1 muharrir (geometriya+ob'ektlar+voxelizer), 2 oqim+issiqlik, 3 xona fizikasi, 4 chang, 5 vizualizatsiya. PHYSICS-DUST.md -> PHYSICS.md "Chang" bo'limi.
- Bitta rejim, sifat: past/o'rta/yuqori = dx 16/8/4 sm (<= ~50 ming / ~400 ming / ~3,2 mln katak). 8 mln, bufer bo'lish, Tezkor->Aniq interpolyatsiya yo'q.
- Harorat: chekli-ayirma (qaror qilindi). Etalon DHC faqat Ra = 1e5.

## Kontrakt (CONTRACT_VERSION 2)
- Xona: ixtiyoriy ko'pburchak o'rniga shablon RoomShape: rect, L, T, octagon. setCorner/setCornerAngle/addCorner/removeCorner -> setShape/setShapeKind.
- Olib tashlandi: ceiling, vent, leakage, leadsTo, adjacentTempC, dailySwingC, startHour, windDirDeg, humidityPct, Heater.air va 'ac', powerPct, surface/pile/density, shelf, snapshots/compare, scenario, 'auto' sifat, first-person ko'rinish, PDF/video eksport, streamlines/dustSurface qatlamlari, hotspots, dustEvent.
- Qo'shildi: QUALITY_DX, infiltrationAch, indoorSource (bitta ichki chang manbai), slice/setSlice, probeAt, SimSpeed (1x/10x/max), realtimeFactor, walls, Notice: shapeInvalid, openingsRemoved, gpuNotDiscrete, ecoOnBattery.

## Fizika soddalashtirildi
- Devor: statsionar U-qiymat (1D nostatsionar o'tkazuvchanlik yo'q). Parda: deraza qarshilik koeffitsienti (g'ovak katak yo'q).
- Shamol faqat infiltratsiyani oshiradi. device.lost dan tiklash va 60 s checkpoint yo'q (faqat xabar).
- Chang: 2 sinf, qayta ko'tarilish va sirt xaritasi yo'q, bitta ichki manba.

## Vizualizatsiya va UX
- Faqat kesim tekisliklari + strelkalar; raymarch, streamline, video, VTI, PDF, PMV yo'q. Eksport CSV, PNG.
- Faqat uz va SI; tutorial, Oddiy/Mutaxassis rejim, qorong'i mavzu, rangli ko'rlik palitrasi yo'q. Katalog 8-10 element.

## Noutbuk (RTX 3070 Laptop 8 GB)
- high-performance adapter + iGPU ogohlantirishi (Optimus). VRAM byudjeti <= 3 GB.
- DPR <= 1, kadr <= 30/s (Eko 15), submit <= 50 ms, batareyada Eko avtomatik.

# v1 dan v2 ga o'zgarishlar

## GPU: RTX 3060 -> RTX 3070 8 GB
- CLAUDE.md, stage-3, stage-5 dagi GPU nomi almashtirildi. Chegaralar adapter.limits dan o'qiladi, nomga bog'liq emas.
- 3070 xotira o'tkazish tezligi yuqori (448 GB/s; LBM shunga bog'liq), lekin VRAM yana 8 GB: byudjet <= 6 GB qoldi (Aniq sukut 4 GB).

## Xatolar tuzatildi
- >= 5 qadam/s -> >= 200 qadam/s (stage-3, 4-bo'lim mantig'i).
- Katak soni: Tezkor <= 250 ming (dx 5-10 sm avtomatik), Aniq <= 8 mln (dx >= 2,5 sm).
- contracts.ts: LIMITS yo'q edi; Notice/xabar kanali yo'q edi; qiya shift uchun maydon yo'q edi; ac yo'nalishi, sutkalik tsikl, shamol yo'nalishi, offset ma'nosi, parda-deraza bog'lanishi, katalog turi, purifier, burchak (gradus) action'i, holat/xato maydonlari qo'shildi.
- UI ulanishi: UiBridge + mountUi (bitta nuqta). MANIFEST.md orqali Fable UI kodini o'qimaydi.
- Frontend skeleti kim yozadi aniq emas edi -> U0 (Sonnet). Tauri/WebGPU sinovi -> Bosqich 0 (Fable).
- Katalog JSON egasi aniq emas edi -> Sonnet (U2), Fable faqat o'qiydi.
- Voxel turlari WALL, GLASS, PORT, AC_OUT, PURIFIER qo'shildi; devor hajm emas, chegara yuzasi.
- PHYSICS.md 120 qatorga chang sig'maydi -> PHYSICS-DUST.md alohida; o'qish ro'yxatiga contracts.ts va ARCHITECTURE.md qo'shildi.
- Qiya shift v1 dan olib tashlandi (kontraktda bir balandlik).
- Bosqich 3 -> 3A/3B/3C.

## Yengillik (kompyuterga og'irlik qilmaslik)
- On-demand render, DPR <= 1.5, oyna yopilsa pauza, konvergensiyada avto-to'xtash.
- Submit <= 100 ms (Windows TDR), Aniq rejimda UI ga vaqt qoldirish; Eko rejim.
- GPU'da statistika jamlash, CPU ga 250 ms da <= 64 son; UiState <= 4 Hz.
- Voxelizer Worker'da, Aniq to'r faqat "Boshlash" da; voxel ko'rinishi faqat qobiq.
- Holat saqlash faqat makro maydonlar (f16, <= 200 MB), populyatsiyalar emas.
- Chang qadami har k-qadamda (sukut 2); "Oldin/keyin" ikki jonli simulyatsiya emas, snapshot.
- Aniq rejim Tezkor yechimdan boshlanishi mumkin; sifat darajalari va avto-moslash.
- React: selektorli obuna, grafiklar <= 600 nuqta.

## Qaror kerak (sizniki)
- jsPDF ni 5-bosqichda ruxsat berish (boshqa kutubxona yo'q).
- Etalon 3D DHC Nusselt qiymatlari manbasi: PHYSICS.md da tasdiqlang.
