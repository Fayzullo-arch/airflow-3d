# Bosqich 5: Vizualizatsiya va hisobot

Faqat shu bosqich.

## Talablar
- VIS-1: harorat: rang shkalasi, kesim tekisligi (X, Y yoki Z o'qi, joyi surgich bilan). Hajmli raymarch yo'q.
- VIS-2: tezlik: vektor strelkalar kesim tekisligida (instanced, <= 2000). Streamline yo'q.
- VIS-3: chang: PM2.5 kesim tekisligida (rang shkalasi).
- VIS-5: zond: bosilgan nuqtada 1 qiymat o'qiladi (mapAsync): T, |u|, PM2.5.
- VIS-6: vaqt grafigi (harorat, PM2.5), halqa bufer <= 600 nuqta.
- VIS-8: shkala chegarasi (avto yoki qo'lda); skrinshot PNG.
- Hisobot: CSV (vaqt qatori + yakuniy statistika: T, ACH, PM2.5, cho'kish). Matnda "dastlabki baholash, rasmiy loyiha o'rnini bosmaydi".
- Sifat render uchun ham: render masshtabi 0,5 / 0,75 / 1, strelkalar 500 / 1000 / 2000. Eko: kadr <= 15/s, simulyatsiya yuklamasi ~50 %.
- Rang shkalalari bitta joyda (src/render/colormaps.ts).

## UI
LayerPanel (harorat, tezlik, chang; kesim o'qi va joyi), ColorLegend, ProbeTooltip, TimeSeriesChart (SVG, 2 seriya), eksport tugmalari (CSV, PNG), asosiy maydonlarga HelpTip matnlari.

## Qabul mezonlari
- [ ] O'rta sifatda ikki qatlam bilan >= 30 kadr/s (RTX 3070 Laptop, zaryadlovchi ulangan)
- [ ] Yuqori sifat VRAM <= 3 GB
- [ ] Oddiy foydalanuvchi ko'rsatmasiz xona yasab simulyatsiyani ishga tushiradi
- [ ] CSV va PNG to'g'ri chiqadi
- [ ] Eko rejimda GPU yuklamasi sezilarli kamayadi
