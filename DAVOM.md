# DAVOM: yangi sessiya uchun qisqa xulosa (2026-12-31)

Avval o'qiladi: CLAUDE.md (qoidalar), shu fayl, STATE.md (sanali tarix, cheklovlar, "Ma'lum xatolar"), ARCHITECTURE.md (kod xaritasi), src/contracts.ts.

## 1. Holat
- AirFlow 3D: xonada issiq / sovuq havo va chang tarqalishining 3D simulyatsiyasi (Chrome / Edge, WebGPU). Papka: D:\AirFlow.
- Stek: Vite, TS strict, React 18 (faqat src/ui), Three.js r0.180 WebGPU / TSL, WGSL LBM D3Q19, Vitest, ESLint.
- 0-5 bosqichlar yopilgan, ish buyurtmachi so'rovlari bo'yicha. CONTRACT_VERSION = 29. `npm run check`: 205 test, hammasi o'tadi.
- GitHub (2027-01-01): ochiq ombor https://github.com/Fayzullo-arch/airflow-3d, sayt https://fayzullo-arch.github.io/airflow-3d/ (main ga push bo'lsa o'zi yig'iladi). Push faqat buyurtmachi aytganda. docs/ dagi yangi rasm yuklanishi uchun .gitignore ga `!docs/nom.png` qo'shiladi.

## 2. Qoidalar (qisqa)
- Javob o'zbekcha, boshida `BOSQICH 5 · CONTRACT_VERSION 29`. Mavhum joyda 2-4 variant (tavsiya birinchi).
- Kontrakt va PHYSICS.md (<= 80 qator) faqat buyurtmachi ruxsati bilan. Kontraktda versiya +1, izoh, tests/ceiling.test.ts.
- Kod: patch qil; fayl <= 300 qator (i18n va config/*.json ozod); modul <= 3 fayl; izohsiz; raqamlar config da; UI faqat UiBridge orqali, matn t() orqali.
- Har so'rov oxirida: `npm run check`, brauzerda sinash, docs/ ga skrinshot, STATE.md yozuvi, ARCHITECTURE.md (<= 60, hozir 60: yangi qator uchun joy ochish kerak); PHYSICS.md 78 qator, DAVOM.md. Tekshirilmagani ochiq aytiladi.
- Xato qayta chiqmasa tuzatilmaydi: STATE "Ma'lum xatolar" ga yoziladi.

## 3. Ishga tushirish va sinash
- PowerShell: `$env:Path = "D:\AirFlow\.tools\node;" + $env:Path`. Ilova: start.bat yoki `npm run dev` (localhost:5173).
- Sinov brauzeri: `scripts\test-chrome.ps1` (port 9333). Buyurtmachi ham shu oynani ishlatadi va yopib qo'yadi: kerak bo'lsa qayta ochiladi, ehtiyot bo'lib ishlatiladi.
- `node scripts\cdp.mjs 9333 "<JS>" [rasm.png]`, `node scripts\cdp-input.mjs 9333 qadamlar.json`. Oyna yashirin bo'lsa avval `Page.bringToFront` qilinadi.
- Sahifada `window.airflow = { bridge, frames, poison, place, sim }`: `bridge.actions.*`, `frames()`, `sim().probe(cell)`.
- GPU = CPU tekshiruvi: `?selftest=verify,dust` -> `window.selftest`.

## 4. Nimalar bor (asosiylari)
- Xona: shakllar, shift turlari, devor / pol materiallari, ochilishlar, PBR interyer, to'q / och tema, ko'rinish kubigi.
- Mebel qismlarga bo'lingan (stol tagi, divan, karavot), tor tirqish nazorati. Parda: yarim shaffof oq tyul.
- Qurilmalar (kontrakt v12): havo tozalagich, noutbuk (stol ustiga), PC, konditsioner (devorga, sovutish + termostat). Hammasi solver/fans/fans.ts (PHYSICS.md [T]) orqali havoni so'rib chiqaradi. Modellar render/devices/devices.ts da.
- Isitish (2026-12-06): issiq pol (ilon izi model, "Butun xonaga yoyish"), moyli radiator (kind electric), plintusli isitish (kind radiator + catalogId baseboard, butun perimetr, jami quvvat, o'zi qayta quriladi). Modellar render/devices/heaters.ts.
- Harorat tumani (v13): izosirt rejimida "Issiq tuman" / "Sovuq tuman" tugmalari (display.isoHot / isoCold), chegaralar avtomatik persentil, 10 % to'q + 10 % och.
- Parda (2026-12-06): poldan shiftgacha, mato kabi chang yig'adi (drape yuzasi, port ushlashi acc.x ga), xaritada parda tekisligida.
- Vaqt surgichi (v14): 1 sek = 1 sek (haqiqiy, 1x) / soat (hisob 10x) / kun / hafta (hisob maks); prognozda soat clockS masshtabda yuradi. Holat qatori, grafik va cho'kkan chang shu soatda; 1x / 10x / maks tugmalari va "Miqdor" ro'yxati olib tashlangan.
- Tozalash (v15): "Cho'kkan chang" ostida ptichka + oraliq (1 / 2 / 4 hafta); robot changyutgich (render/devices/robot.ts) polni ilon izi tozalaydi, divan / karavot / stol usti darhol; faqat sirt changi, havoga ta'sir yo'q.
- Devor changi (2026-12-07): tik sirt va shiftga cho'kish yonidagi havo tezligiga mutanosib (physics.json dust.wall) + termoforez (sovuq sirt tortadi, isitgich itaradi; dust.thermo) + elektrostatika (mato va gilam 5 kV/m; dust.electro); dsurf 12 f32; "Chang qoplami" da devor faqat o'rtachadan 1,5 baravar ko'p joyda chiziladi.
- Yordam belgisi (HelpTip): oynacha body ga portal, ekranga sig'diriladi; yangi maydon qo'shilsa .toolsaudit.js bilan tekshirish mumkin (hamma belgini bosib, sig'ishini o'lchaydi).
- Chang rejimi (2026-12-07): "Chang PM2.5" yoqilsa cho'kkan chang qoplami va xavfli zonalar o'zi yoqiladi, "Harorat" yoqilsa o'chadi (store.setLayer).
- Ventilyatsiya (v16-v17): katalogda "Ventilyatsiya teshigi" (shift / devor, quvur balandligi), eshikda "tag tirqishi" + kirgan havo manbai; sarf tabiiy tortishdan hisoblanadi (solver/fans/vent.ts: harorat farqi, quvur, tirqish, ochiq deraza) va hisob davomida yangilanadi; voxel CELL.VENT / GAP.
- Tashqi muhit (v18): Xususiyatlardagi panel (bo'sh joy yoki pastki tutqich): quyosh va kun vaqti (qo'lda), harorat, shamol, chang. Quyosh src/solar/sun.ts (o'rni, derazadan nur va issiqlik), osmon / kun-tun / nur dog'i render/sky/sky.ts; shamol bosimi va teskari tortish solver/fans/vent.ts.
- Yelvizak (2026-12-07): ochiq deraza portiga shamol bosimi, tezlik ~1,5 m/s bilan cheklangan (physics.json room.vent.portCapMs). Umumiy tezlashtirish buyurtmachi ko'rsatmasi bilan qilinmadi: 16 bitli sonlar va chang qadami bo'yicha o'lchovlar STATE.md da (2026-12-07), kodda yo'q.
- Shamol kompasi (2026-12-19, 3D parrak o'rniga): render/camera/compass.ts, ko'rinish kubigi tagida (editor.json compass); 3D ob-havo render/sky/weather.ts
- Eshik / deraza o'lchamlari (2026-12-14): render/dims/dims.ts — tanlanganda eni, bo'yi (derazada poldan balandlik), surilgach qochgan tomondagi burchakgacha masofa; yorliqni bosib joyida o'zgartiriladi.
- Deraza tabaqalari (2026-12-14): har 0,90 m enga bitta tabaqa (editor.json render.sashMaxM), navbatma-navbat ochiladi (1-, 3-...); havo faqat ochiladigan tabaqalardan (geometry/openings.ts sashesOf / openAt / openWidth).
- Edge (2026-12-18): msedge.exe Windows grafikada Yuqori unumdorlik (NVIDIA); start-edge.bat ilovani Edge da ochadi; sinov brauzeri scripts/test-edge.ps1 (port 9334). Tezlik Chrome bilan teng.
- Tez boshlash (2026-12-18): prognoz rejimida (kun / hafta; soat + yuqori sifat) hisob avval past sifatda barqarorlashadi, keyin tanlangan sifatga o'tadi (app/autoQuality.ts createWarmStart, editor.json warmStart). O'rta sifatda ~3 baravar tez barqaror natija.
- 16 bitli saqlash (2026-12-18): taqsimot funksiyalari f16 da (physics.json run.halfFloat; ?f16=0 o'chiradi): +3...5 % tezlik, -34 % VRAM, etalonlar o'tadi. GPU bosqichlarini birlashtirish sinab ko'rildi va sekinlashtirgani uchun bekor qilindi (STATE).
- Juda yuqori sifat 2 sm (v19, 2026-12-18): faqat qo'lda, hajm <= 90 m3, Eko siz; avval 16 sm -> 4 sm da barqarorlashadi, so'ng 2 sm (real vaqtdan ~0,15x). To'rlar orasida ko'chirish GPU da (carryWgsl / carryGpu; CPU carryState etalon, ?selftest=carry).
- Xona paneli va tirqishlar (v24, 2026-12-27): xona bosilsa pastda RoomDock (birga belgilash, ochish / yopish, qalinlik jonli rasmni sudrab o'zgaradi (ui/cuts); deraza qalinlashgan sari germetik, 76 mm dan to'liq (editor.windowSteps), hamma isitgich / konditsioner harorati va yoqish (ui/room/Climate, v25 updateHeaters)); ko'rinmaydigan tomondagi ochilishlar shtrix chiziqda. Deraza choki va devor yoriqlari src/leaks -> solver/fans/vent.ts tarmog'i; ventilyatsiya teshigi va o'chiq vozduhavod cherdakka tortadi. Infiltratsiya soni olib tashlangan.
- Qo'shish paneli (2026-12-27): 10 mavzu + qidiruv (src/catalog/search.ts: kirill, boshqa nomlar, harf xatosi); yangi element qo'shilsa editor.catalog.topics va uz.ts find.* ga ham yoziladi (tests/catalog.test.ts tekshiradi).
- Havo va issiqlik fizikasi (2026-12-28, 2-variant): puflash hajmiy manba (solver/fans), to'qnashuv ko'p tezlikli, tau0 >= 0,501, devor / pol / mebel issiqlik saqlaydi va nur almashadi (solver/walls, physics.json walls), isitgich nur ulushi; xona sekin isiydi va soviydi. GPU etalonlarini faqat ketma-ket yurgizing (birga yurganda drayver qayta tiklandi). 3-variant (yirik chang kalibri, qayta ko'tarilish, shamol chegarasi) qilinmagan.
- Zararli havo va odamlar (v26, 2026-12-28): Qo'shish > Odamlar (tik turgan, o'tirgan, uxlayotgan; divan / karavotga o'zi joylashadi; tanlanganda yonida 3 ta holat tugmasi; surilsa yoki holati o'zgarsa hisob to'xtamaydi, 2026-12-31: carry/fill.ts; mebel va isitgich surilsa hisob noldan, buyurtmachi tanlovi); CO2, kislorod, havo yoshi, chang bo'yicha och binafsha (dim) / to'q binafsha (zararli) tuman, faqat eng yomon 10 % havo (2026-12-31, qizil ishlatilmaydi), va har odam tepasida belgi; `window.airflow.air()` GPU = CPU tekshiruvi (pauzada). Three.js: umumiy materialli spritelarda rasm o'chirilmaydi va center ishlatilmaydi (render/people/badge.ts).
- Daraxt va tashqi ko'rinish (v27, 2026-12-28): Qo'shish > Hovli > Daraxt (bitta, uydan tashqarida, 3D da sudraladi). Soyasi derazadan kirgan quyoshni, devor qizishini va toj ostidagi ochiq derazadan kirgan havoni o'zgartiradi (src/tree, PHYSICS 10-bo'lim, physics.json tree). Tashqi devorlar endi daraxtsiz ham quyoshda qiziydi. 4 fasl HDRI, PBR teksturalar, bloom, lens flare, hajmiy nur, pol aksi (render/outdoor, render/post; editor.json outdoor, look.effects); Eko va past sifatda o'chiq. Rasm fayllari public/assets (35 MB, Poly Haven CC0), qayta tayyorlash scripts/assets-*.py.
- GPU xotirasi (2026-12-28): three.js da keep() materialli yoki soyada chizilgan ob'ektlar o'zi bo'shamaydi; sahna daraxti faqat render/shell/dispose.ts createBin orqali o'chiriladi. Tekshirish: buyumni 60-180 marta surib, stats.gpu.usedMB o'smasligi (vramMB kichik buferlarning 64 KB tekislanishini ko'rsatmaydi).
- Qo'shni xona va zina (v28, 2026-12-31): pastki xona paneli > Qo'shni xona > Yonda / Tepada / Pastda (bitta yon + bitta qavat; Qo'shish panelida ham bor). Devor, o'lcham, isitgich bizniki bilan bir xil, mebel qo'yilmaydi. Hisobi 2 qatlamli balans (src/zones), eshik va zina tuynugidan o'tgan havo 3D hisobdan. Zina 3 turi, sichqoncha bilan suriladi, o'chirilsa qavat ham ketadi. Aniqligini sinash: tests/annex, tests/house.
- Shablon xonalar (v29, 2026-12-31): "Yangi loyiha" > Zal / Spalniy / Oshxona / Bo'sh xona (config/templates.json, src/templates/build.ts, rasmlar public/assets/templates: ko'rinish o'zgarsa qayta olinadi). Yangi mebel: stul, kreslo, ovqat va jurnal stoli, komod, xona guli (render/decor).
- Qatlamlar: harorat / chang kesimi yoki izosirt, strelkalar, zarrachalar. Zarrachalarning 25 % i qurilma chiqishidan tug'iladi, yaqinda kichrayadi.
- Cho'kkan chang: xarita yoki qoplama, muddat tanlovi, qizil xavfli zonalar (ptichka bilan).
- Avto sifat (v11): kamera yaqinlashsa sifat oshadi, holat yangi to'rga ko'chiriladi (carryState).
- Chap menyuda 👁️ Ko'rinish / ➕ Qo'shish yorliqlari.

## 5. Ochiq masalalar va xavflar
- NVIDIA TDR / NaN: uzoq yuklamada apparat / drayver xatosi (nvlddmkm 13, 4101). NaN avto tiklanadi, deviceLost da xabar, GPU olish qayta urinadi (STATE "Ma'lum xatolar").
- 3D oyna bo'sh / qotgan bo'lsa: WebGPU xatolari console.error ga tushmaydi — `node .toolsshot.mjs 9333 "1" rasm.jpg 5000` brauzer jurnalini chiqaradi (2026-12-06: izosirt buferi xatosi shunday topildi). Bo'sh kanvas = har kadrda xato: 2026-12-30 da sabab o'chirilgan sprite rasmi edi (dispose.ts _init himoyasi). Qatlamlarni sinaganda yoqish TARTIBINI ham almashtir (chang oldin, odam keyin).
- Isitgich himoyasi (2026-12-06): yonidagi havo 90 C dan oshsa quvvat kamayadi, 110 C da nol (physics.json room.heaterLimit); 3D izohda sariq ogohlantirish (2026-12-31 dan faqat old, yon, tepa yuzlardan >= 5 % issiqlik ushlansa: heaterLimit.warnShare, sim.held()). Qisilgan isitgich deyarli isitmaydi (model cheklovi).
- Chegaraga yetgan fayllar: solver/sim/controller.ts 299, project/edits.ts 298, render/view.ts 299, app/fields.ts 300. Ularga yangi narsa qo'shishdan oldin kodni ajratish kerak.
- Tekshirilmagan: Edge, och tema, yuqori sifatda yangi qurilmalar; yangi isitgichlar past / yuqori sifatda va L / T xonada.
- Plintus issiqligi ustidagi devor bo'ylab 0,6 m gacha yoyilgan (room.ts strip yuzalari, PHYSICS [3-B]): lokal maks 85 -> 64 C; yana kamaytirish kerak bo'lsa physics.json room.baseboardPlumeM.
- Ataylab qilinmagan: kino rang tonlash, shift loft bezaklari, alohida build, GPU uzilganda avto qayta yuklash (buyurtmachi: "xabar yetarli").

## 6. Yangi sessiyaga birinchi xabar (nusxa oling)
> D:\AirFlow loyihasini davom ettiramiz. Avval DAVOM.md, CLAUDE.md, STATE.md, ARCHITECTURE.md ni o'qi va `npm run check` ni ishga tushir. Faqat shu papkada ishla, javoblar o'zbekcha, mavhum joyda variant ber. Keyin mening yangi so'rovimni kut.
