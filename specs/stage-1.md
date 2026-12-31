# Bosqich 1: Muharrir (xona, ochilishlar, ob'ektlar, voxelizer)

Faqat shu bosqich. Fizika hali yo'q. 0-bosqich natijasi (STATE.md) ustiga quriladi.

## Xona
- GEO-1: maydon 1-50 m2, balandlik 2-4 m, aniqlik 0,01 m (LIMITS). Chegaradan chiqqan o'zgarish rad etiladi + Notice areaTooSmall/areaTooLarge.
- GEO-2: shakl faqat shablon (RoomShape): rect (w, d), L (w, d, cutW, cutD), T (w, d, barD, stemW), octagon (w, d, cut). Burchaklarni dvigatel quradi: sof funksiya shapeToPoints. Devor < 0,5 m yoki noto'g'ri parametr: rad + wallTooShort/shapeInvalid.
- Shakl turi almashtirilsa (setShapeKind) w, d saqlanadi, qolgan parametrlar sukut; sig'magan ochilishlar o'chiriladi (openingsRemoved), bu bitta Undo qadami.
- GEO-5: devor materiali va qalinligi (faqat saqlanadi; koeffitsientlar 3-bosqichda).
- GEO-6: o'zgarish darhol 3D da. GEO-8: kamera orbit (aylantirish, yaqinlashtirish, siljitish), tepadan, yondan.

## Ochilishlar
- Deraza va eshik: qo'shish, devor tanlash, devor bo'ylab surish (sichqoncha 0,05 m snap yoki raqam), o'lcham, sill, openPercent, glazing (deraza). Devordan chiqmaydi, bir-birini kesmaydi (openingNoRoom/openingOverlap).
- Xona o'lchami o'zgarganda ochilish sig'masa, o'zgarish rad etiladi (openingNoRoom). Ochiq holat 3D da ko'rinadi.

## Isitgich va ob'ektlar
- Isitgich: radiator, floor (issiq pol), electric. Qo'shish, o'chirish, surish, rotY 0/90/180/270, o'lcham, powerW, on, thermostatC. Radiator eng yaqin devorga yopishadi.
- Ob'ektlar: carpet (poldagi yuza, to'siq emas), curtain (faqat deraza oldiga, attachTo; yo'q bo'lsa curtainNeedsWindow), wardrobe, sofa, table, bed, box (qattiq to'siq), purifier (flowM3h).
- To'qnashuv: AABB (burilish 90 ga karrali). Ob'ektlar bir-birini va devorni kesmasin: rad (oldingi joy) + collision. Gilam, parda va issiq pol to'qnashuvda hisobga olinmaydi.
- Katalog: src/catalog/catalog.json (CatalogItem), 8-10 element: radiator (2-3 o'lcham), issiq pol, elektr isitgich, shkaf, divan, stol, karavot, havo tozalagich. Yangi tur = yangi JSON yozuvi.

## Loyiha
- .airflow (JSON, version: 2), saqlash/ochish: File System Access API, zaxira: yuklab olish / input[type=file]. Migratsiya yo'q.
- Avtosaqlash: o'zgarish bo'lsa har 30 s localStorage ga; ochilganda avtomatik tiklanadi + Notice autosaveRestored.
- Undo/Redo >= 50 qadam (Project JSON nusxasi); sichqoncha surish bitta qadam. Faqat yaroqli holat yoziladi.
- newProject(kind): tanlangan shakl bilan sukut xona.

## Voxelizer
- Sof funksiya (Project, dx) -> { types: Uint8Array, aux: Uint16Array, meta }, Web Worker da, natija transferable. dx = QUALITY_DX[quality].
- Faqat ichki hajm; devor hajm emas, chegara yuzasi. Turlar: FLUID, SOLID, HEATER, WALL, GLASS, PORT, PURIFIER. aux: devor/ochilish/ob'ekt indeksi + yuza bayroqlari (gilam, issiq pol). Parda alohida katak emas: PORT ga bog'langan koeffitsient (3-bosqich).
- 3D da voxel ko'rinishi faqat past va o'rta sifatda: SOLID/HEATER/PORT qobig'i (instanced).

## UI
AppShell (yuqori menyu, chap/o'ng panel, bo'sh #viewport), Toolbar (Undo, Redo, Saqlash, Ochish, Yangi, ko'rinishlar), NumberField (min/max/step, tuzatish + yordam matni), HelpTip (ⓘ), Toast (Notice), RoomInspector (shakl turi va parametrlari, balandlik, maydon ko'rsatkichi, material, qalinlik), OpeningInspector, HeaterInspector, ObjectInspector (parda uchun deraza tanlovi), CatalogPanel (ro'yxat, SVG belgi).

## Qabul mezonlari
- [ ] Yangi foydalanuvchi 5 daqiqada L-shaklli xona yasab, deraza, eshik, radiator va divan qo'shadi
- [ ] 4 ta shakl ishlaydi; 1 m2 dan kichik yoki 50 m2 dan katta xona rad etiladi, xabar chiqadi
- [ ] Xona kichraytirilganda ochilishlar devordan chiqmaydi
- [ ] To'qnashuv rad etiladi; parda faqat deraza oldiga
- [ ] Saqlash, yopish, ochish: loyiha aynan tiklanadi; avtosaqlash ishlaydi; Undo/Redo 50 qadam
- [ ] Headless test: shapeToPoints (4 shakl, maydon), ochilish tekshiruvi, AABB to'qnashuv, undo/redo, voxelizer katak turlari soni kutilganga teng va katak byudjeti oshmaydi
- [ ] O'rta sifatda voxelizatsiya UI ni qotirmaydi; tinch holatda GPU/CPU yuklamasi ~0
