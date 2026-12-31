# AirFlow 3D

Xona ichida issiq va salqin havo qanday aylanishini, chang qanday tarqalishini va havo qayerda dimlashini 3D da ko'rsatadigan dastur. Brauzerda ishlaydi, hamma hisob videokartada (WebGPU) bajariladi.

**Saytda ochish: https://fayzullo-arch.github.io/airflow-3d/**

![Zal: tayyor shablon xona](docs/shablon-zal.png)

## Nimalar qila oladi

- **Xona:** shakli, o'lchami, devor, pol va shift materiali, deraza va eshik, qo'shni xona va zina.
- **Tayyor xonalar:** zal, spalniy va oshxona, mebeli bilan.
- **Jihozlar:** radiator, konditsioner, havo tozalagich, ventilyatsiya, plita, mebel.
- **Harorat:** issiq va sovuq havo tumani, kesim, oqim strelkalari va zarrachalar.
- **Komfort:** skvoznyak, bosh va to'piq harorati farqi, sovuq pol.
- **Zararli havo:** odam nafasidan CO₂, kislorod, dim havo; eng xavfli 10 % zona 3D da ko'rinadi.
- **Chang:** PM2.5 tarqalishi va mebelga cho'kishi.
- **Tashqi muhit:** 4 fasl, quyosh, shamol, soya beradigan daraxt.
- **Prognoz:** 1 soniyada 1 soat, 1 kun yoki 1 hafta.

| Issiq, sovuq, komfort va dim havo zonalari | Odamlar atrofidagi zararli havo |
|---|---|
| ![Tumanlar](docs/tumanlar.png) | ![Zararli havo](docs/opka-10.png) |

| Tayyor xonalar oynasi | Yozda daraxt soyasi |
|---|---|
| ![Shablonlar](docs/shablon-oyna.png) | ![Daraxt](docs/daraxt-yoz.png) |

## Nima kerak

- Kompyuterda yangi Chrome yoki Edge (WebGPU bilan). Telefon uchun moslanmagan.
- Alohida videokarta tavsiya etiladi (dastur RTX 3070 Laptop da sinalgan). Noutbukda: Windows Sozlamalar → Tizim → Displey → Grafika → Chrome yoki Edge → "Yuqori unumdorlik".
- Sekin ishlasa, yuqoridagi "Sifat" ni "past" qiling.

Loyiha brauzerning o'zida saqlanadi, hech qayerga yuborilmaydi. Videokarta yuklamasi (%) faqat dastur kompyuterda ishga tushirilganda ko'rinadi, saytda ko'rinmaydi.

## Kompyuterda ishga tushirish

[Node.js](https://nodejs.org) 22 yoki yangisi kerak.

```
npm install
npm run dev
```

Keyin http://localhost:5173 ochiladi. Windows da `npm install` dan keyin `start.bat` ni ikki marta bosish ham yetadi.

| Buyruq | Vazifasi |
|---|---|
| `npm run dev` | dasturni ishga tushirish |
| `npm run check` | tiplar, ESLint va testlar |
| `npm run build` | tayyor sayt (`dist` papkasi) |

## Hisobning aniqligi

Havo oqimi panjarali Boltzmann usulida (LBM, D3Q19) hisoblanadi. Tenglama va koeffitsientlar [PHYSICS.md](PHYSICS.md) da. Hisob adabiyotdagi etalon masalalar bilan tekshirilgan, lekin haqiqiy xonadagi o'lchov bilan solishtirilmagan. Natija taxminiy: uni ventilyatsiya loyihasi, tibbiy xulosa yoki gaz xavfsizligi uchun asos qilib olmang.

## Tuzilishi

- [ARCHITECTURE.md](ARCHITECTURE.md): kod qayerda joylashgan
- [STATE.md](STATE.md): bajarilgan ishlar, cheklovlar, ma'lum xatolar
- [PHYSICS.md](PHYSICS.md): fizika
- [CLAUDE.md](CLAUDE.md), [DAVOM.md](DAVOM.md), [specs/](specs): ishlab chiqish tartibi

Stek: TypeScript, React (faqat interfeys), Three.js, WebGPU / WGSL, Vite, Vitest. Tekstura, osmon va daraxt modellari [Poly Haven](https://polyhaven.com) dan (CC0).
