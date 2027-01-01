import type { NoticeCode } from '../contracts';

export type NoticeKeys = { [K in NoticeCode as `notice.${K}`]: string };

export const notices: NoticeKeys = {
  'notice.areaTooSmall': 'Xona maydoni juda kichik: kamida {min} m².',
  'notice.areaTooLarge': 'Xona maydoni juda katta: ko‘pi bilan {max} m².',
  'notice.shapeInvalid': 'Xona shakli noto‘g‘ri, o‘lchamlar tuzatildi.',
  'notice.wallTooShort': 'Devor juda qisqa: kamida {min} m.',
  'notice.openingNoRoom': 'Bu devorda ochilish uchun joy yetarli emas.',
  'notice.openingOverlap': 'Ochilishlar ustma-ust tushmoqda.',
  'notice.openingsRemoved': 'Shakl o‘zgargani uchun {count} ta ochilish olib tashlandi.',
  'notice.collision': 'Ob’ekt boshqa ob’ekt yoki devor bilan kesishmoqda.',
  'notice.curtainNeedsWindow': 'Parda uchun avval deraza qo‘shing.',
  'notice.loadFailed': 'Loyihani ochib bo‘lmadi.',
  'notice.saveOk': 'Loyiha saqlandi.',
  'notice.autosaveRestored': 'Avtomatik saqlangan loyiha tiklandi.',
  'notice.bigDeltaT': 'Harorat farqi juda katta, natija aniqligi pasayishi mumkin.',
  'notice.nanDetected': 'Hisobda xatolik (NaN) aniqlandi, simulyatsiya to‘xtatildi.',
  'notice.simRestored': 'Hisobda xatolik (NaN) bo‘ldi: oxirgi toza holatga ({seconds} s oldingi) qaytildi, hisob davom etmoqda.',
  'notice.deviceLost': 'Grafik qurilma bilan aloqa uzildi: videokarta drayveri xato berib qayta tiklandi (Windows TDR). Loyiha saqlandi. {next}',
  'notice.vramLimit': 'Video xotira yetarli emas, sifat darajasini pasaytiring.',
  'notice.notConverged': 'Hisob hali barqarorlashmadi.',
  'notice.webgpuMissing': 'Brauzer grafik qurilmani (WebGPU) bermadi. Oldin «aloqa uzildi» chiqqan bo‘lsa, drayver hali tiklanmoqda: biroz kutib sahifani yangilang yoki Chrome ni to‘liq yopib qayta oching. Aks holda Chrome yoki Edge ning yangi versiyasi kerak. Telefonda: Android 12 va yangi Chrome yoki iPhone da iOS 26 va undan yangisi.',
  'notice.gpuNotDiscrete': 'Diskret videokarta tanlanmadi ({vendor}). Hisob sekin ishlashi mumkin. Windows: Sozlamalar > Tizim > Displey > Grafika > {exe} > Yuqori unumdorlik, so‘ng brauzerni to‘liq yopib qayta oching (Edge uchun start-edge.bat).',
  'notice.ecoOnBattery': 'Qurilma batareyadan ishlayapti: Eko rejimi yoqildi.',
  'notice.kitchenNoRoom': 'Kuhnya bu devorga sig‘madi: kamida 1,2 m bo‘sh joy kerak (eshik, past deraza va boshqa mebeldan holi). Bloklarni toraytiring yoki boshqa devorni tanlang.',
  'notice.annexNoRoom': 'Bu devorga qo‘shni xona qo‘shib bo‘lmaydi: xona o‘zining ustiga tushadi yoki eshikka joy yo‘q. Boshqa devorni tanlang.',
  'notice.stairNoRoom': 'Zinaga joy yetmadi: devor yoki burchak yonini mebeldan bo‘shating yoki zinaning boshqa turini tanlang.',
  'notice.pickWall': '3D oynada devorning kerakli joyini bosing. Bekor qilish: «Yopish» yoki Esc.',
  'notice.ultraTooBig': 'Juda yuqori sifat (2 sm) faqat {max} m³ gacha xonada ishlaydi; bu xona {volume} m³. Yuqori sifat (4 sm) tanlandi.',
  'notice.ultraEco': 'Juda yuqori sifat (2 sm) Eko rejimida ishlamaydi. Yuqori sifat (4 sm) tanlandi; Eko ni o‘chirib qayta tanlang.',
  'notice.converged': 'Hisob barqarorlashdi: maydon endi deyarli o‘zgarmaydi. Hisob va vaqt davom etmoqda (tezlik tugmalari ishlaydi); to‘xtatish uchun «Pauza»ni bosing.',
};
