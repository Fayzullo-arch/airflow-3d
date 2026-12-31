# Bosqich 3: Xona fizikasi

Faqat shu bosqich. 2-bosqich yadrosi ustiga quriladi. Chang yo'q.

## Vazifalar
- Devor va oyna: statsionar U-qiymat (devor materiali, qalinlik, glazing -> config/physics.json); yuza issiqlik oqimi = U * (T_tashqi - T_yuza). Termal inersiya yo'q.
- Radiator va elektr isitgich: HEATER kataklarida hajmiy issiqlik manbai (powerW, on). Issiq pol: pol yuzasi issiqlik oqimi.
- Termostat: isitgich yonidagi harorat >= thermostatC bo'lsa o'chadi, gisterezis config da.
- Ochiq deraza/eshik (openPercent, jarayonda o'zgaradi): PORT ning ochiq qismi tashqi harorat bilan bosim chegarasi.
- Infiltratsiya: infiltrationAch * (1 + k * windSpeed), k config da; yopiq PORT lar orqali tashqi havo almashinuvi (manba/oqim sifatida).
- Parda: deraza PORT idagi qarshilik koeffitsienti (oqimni kamaytiradi); g'ovak katak yo'q.
- Katta dT (> 30 K) yoki ochiq deraza: bigDeltaT ogohlantirishi.
- SimStats: ach, min/o'rtacha/max T; issiqlik balansi testda tekshiriladi.
- Material katalogi config/physics.json da: lambda, U (buyurtmachi tekshiradi).

## UI
EnvPanel (tashqi harorat, boshlang'ich ichki harorat, shamol tezligi, infiltratsiya ACH), HeaterInspector ga termostat maydoni.

## Qabul mezonlari
- [ ] Radiator issiq havoni ko'taradi, ochiq deraza yonida sovuq havo cho'kadi (2 skrinshot)
- [ ] Energiya balansi xatosi <= 5 % (barqaror holat)
- [ ] Termostat haroratni belgilangan qiymat atrofida ushlaydi (+-1 K)
- [ ] Parda qo'shilganda ochiq derazadan oqim kamayadi
- [ ] Yuqori sifatda VRAM <= 3 GB, Windows UI qotmaydi
