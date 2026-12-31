# Bosqich 4: Chang

Faqat shu bosqich. 3-bosqich yadrosi ustiga quriladi. Chang passiv skalyar: oqimga teskari ta'sir qilmaydi.

## 0-qadam: PHYSICS.md "Chang" bo'limi (<= 20 qator)
2 sinf (PM2.5, PM10) va vakil diametrlari, Stoks cho'kish tezligi, sirtga cho'kish (ob'ekt turi bo'yicha koeffitsient: gilam/mato yuqori, silliq past), massa balansi hisobi. Qayta ko'tarilish yo'q. Buyurtmachi tasdiqlamaguncha kodga o'tma.

## Vazifalar
- Har sinf uchun konsentratsiya maydoni (2 sinf x 2 f32 bufer): advektsiya + diffuziya + cho'kish. Chang qadami har k oqim qadamida (k config/physics.json da, sukut 2).
- Kirish: ochiq PORT va infiltratsiya orqali tashqi PM x o'tish koeffitsienti; parda koeffitsienti kirishni kamaytiradi.
- Cho'kish: yuzalarga yo'qotish; cho'kkan massa faqat umumiy son (GPU reduksiya), sirt xaritasi yo'q.
- Bitta ichki manba: env.indoorSource (on, mgPerH), pol yaqinida (0-0,5 m) tekis; PM2.5/PM10 ulushi config da.
- Havo tozalagich: PURIFIER kataklarida flowM3h bo'yicha so'rish.
- SimStats: meanPm25, breathZonePm25 (0,75-1,7 m), settleRateMgM2h. Statistika GPU'da jamlanadi.
- Chang VRAM xarajati STATE.md ga.

## UI
DustPanel (PM2.5, PM10 0-1000, AQI presetlari: yaxshi 10/20, o'rtacha 35/60, yomon 100/180, xavfli 250/400; ichki manba yoqish va kuchi), chang statistikasi kartasi (meanPm25, breathZonePm25, settleRateMgM2h).

## Qabul mezonlari
- [ ] Massa balansi xatosi <= 2 %
- [ ] Deraza 30 % ochiq va yopiq holat o'rtasida kirish farqi ko'rinadi; parda kirishni kamaytiradi
- [ ] Gilam qo'shilganda havodagi chang kamayadi
- [ ] Ichki manba yoqilganda nafas zonasidagi PM2.5 oshadi
- [ ] Havo tozalagich yoqilganda kamayish tezligi o'lchanadi
- [ ] O'rta sifat chang bilan >= 30 kadr/s; yuqori sifat VRAM <= 3 GB
