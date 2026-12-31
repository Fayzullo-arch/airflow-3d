# Bosqich 2: Oqim va issiqlik yadrosi

Faqat shu bosqich. Chang yo'q. Xona fizikasi (devor, deraza, radiator) 3-bosqichda.

## 0-qadam: PHYSICS.md (<= 80 qator)
Kod oldidan yoz va to'xta (buyurtmachi tasdiqlaydi):
- LBM D3Q19, Smagorinsky LES, Boussinesq kuchi.
- Harorat: chekli-ayirma advektsiya-diffuziya, ikki f32 bufer (sxema: upwind yoki TVD, bittasini tanla).
- Birliklar: lattice <-> SI (dx = QUALITY_DX, dt, nu, alpha, Pr) uch sifat uchun.
- Chegaralar: bounce-back; PORT ochiq = bosim, yopiq = devor; devor yuzasida issiqlik oqimi (statsionar U).
- Bufer tuzilishi va VRAM hisobi (uch sifat). Barqarorlik: tau >= 0,51, |u_lat| <= 0,1.
- Etalon qiymatlar manbasi bilan. Oxirida "Chang" bo'limi uchun joy (4-bosqich, <= 20 qator).

## Vazifalar
- LBM D3Q19 (A-B bufer, SoA, f32), voxel chegaralari, LES. Harorat maydoni + Boussinesq.
- NaN himoyasi: aniqlansa pauza + Notice nanDetected; "Qayta boshlash" bilan davom (oxirgi holat saqlanmaydi).
- Boshqaruv: run/pause/reset; tezlik 1x/10x/max (max = GPU bera olgani); realtimeFactor SimStats da.
- Konvergensiya: qoldiq < chegara bo'lsa converged va to'xtash.
- Geometriya yoki sifat o'zgarsa qayta boshlanadi; faqat parametr o'zgarsa maydon saqlanadi (warm start).
- Statistika GPU'da jamlanadi: min/o'rtacha/max T (CLAUDE.md 17).
- Test: ?selftest=1 JSON natija.

## Etalonlar
- GPU va CPU etalon (16^3) farqi.
- Lid-driven cavity (Re va manba PHYSICS.md da).
- Qizdirilgan/sovitilgan devorli kub (DHC), faqat Ra = 1e5, Pr = 0,71; 3D Nusselt manbasi PHYSICS.md da.

## UI
SimControls (ishga tushirish, pauza, qayta boshlash, tezlik 1x/10x/max, realtimeFactor, sifat past/o'rta/yuqori, Eko), StatusBar (holat, qadam, katak, VRAM, notice).

## Qabul mezonlari
- [ ] GPU/CPU farqi PHYSICS.md dagi chegaradan kichik; lid-driven cavity xatosi <= belgilangan
- [ ] DHC Ra = 1e5 Nusselt xatosi <= 10 %
- [ ] NaN himoyasi ishlaydi
- [ ] O'rta sifat >= 200 qadam/s va >= 30 kadr/s; yuqori sifat VRAM <= 3 GB
- [ ] Pauzada va yashirin oynada GPU yuklamasi ~0; yuqori sifatda Windows UI qotmaydi
