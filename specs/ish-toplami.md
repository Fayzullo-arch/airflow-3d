# AirFlow 3D: ish to'plami (v3, soddalashtirilgan)

Tarkib:
- CLAUDE.md: doimiy ko'rsatma (loyiha ildiziga)
- STATE.md: holat fayli (model yangilaydi)
- src/contracts.ts: umumiy kontrakt (muzlatilgan, CONTRACT_VERSION=2)
- specs/stage-0..5.md: bosqich talablari (har bosqichning UI qismi ham shu yerda)
- PROMPTS.md: promptlar
- CHANGES.md: nima o'zgargan va nega

Egalik:
- Bitta model hamma kodni yozadi (UI, solver, render).
- src/contracts.ts ni faqat siz o'zgartirasiz.

Tartib:
1. Bosqich 0 dan 5 gacha, har biri yangi sessiyada (PROMPTS.md).
2. Bosqichdan keyin: npm run dev, Chrome yoki Edge da tekshirasiz; izohlar STATE.md "Buyurtmachi izohlari" ga; git tag stage-N-ok.
3. 2 va 4-bosqich boshida model PHYSICS.md ni yozib to'xtaydi: o'qib tasdiqlaysiz.
4. KONTRAKT-SO'ROV: qaror sizniki; o'zgarsa CONTRACT_VERSION oshadi.

Noutbuk uchun:
- Brauzer NVIDIA GPU da ishlashi kerak: Windows Sozlamalar -> Tizim -> Displey -> Grafika -> Chrome/Edge -> "Yuqori unumdorlik".
- Simulyatsiyani zaryadlovchi ulangan holda ishlating (batareyada Eko avtomatik yoqiladi).
