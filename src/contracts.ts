// AirFlow 3D umumiy kontrakt. O'zgartirish faqat buyurtmachi qarori bilan (CONTRACT_VERSION oshadi).
// KELISHUVLAR:
// - Birliklar SI: m, C, W, mkg/m3, gradus. Faqat SI ko'rsatiladi.
// - Y yuqoriga, pol y = 0. Plan nuqtasi Vec2 = [x, z]; Vec3 = [x, y, z].
// - Xona shakli shablondan quriladi; burchaklar (points) ni dvigatel hisoblaydi, UI faqat RoomShape parametrlarini beradi.
// - Devor i: points[i] -> points[(i+1) % n]; points[0] = [0, 0], tepadan qaraganda soat strelkasiga teskari.
//   Devorlar soni: rect 4, L 6, T 8, octagon 8.
// - pos = ob'ekt poydevorining markazi (y = pastki nuqta). rotY faqat 0/90/180/270.
// - Opening.offset = devor boshidan (points[i]) ochilishning chap chetigacha, m. Hamma ochilishlar tashqariga.
// - Xabarlar kod bilan beriladi; matn UI da t('notice.<code>') orqali.
// v3 (2026-11-16, buyurtmachi qarori): UiState.scale, settings.showVoxels, setScale, setShowVoxels. Project.version = 2 (fayl formati o'zgarmagan).
// v4 (2026-11-17, buyurtmachi qarori): UiState.display, setDisplay (izosirt va zarrachalar rejimi).
// v5 (2026-11-23, buyurtmachi qarori): Room.ceiling (shift shakli), NoticeCode pickWall, converged.
// v6 (2026-11-24, buyurtmachi qarori): shift w/d (eni, uzunligi), Room.ceilingColor, Room.floor.
// v7 (2026-11-24, buyurtmachi qarori): FloorKind 'concrete' (silliq beton pol).
// v8 (2026-11-29, buyurtmachi qarori): DisplaySpec.deposit (cho'kkan chang: xarita / qoplama), depositSpan (prognoz muddati), probe.depositMgM2.
// v9 (2026-11-29, buyurtmachi qarori): NoticeCode simRestored (NaN dan keyin oxirgi toza holatga avtomatik qaytish).
// v10 (2026-11-29, buyurtmachi qarori): DisplaySpec.depositHot (xavfli chang zonalari: qizil sirt, belgilar, izoh).
// v11 (2026-11-29, buyurtmachi qarori): settings.autoQuality, setAutoQuality (sifat kamera masofasiga qarab avtomatik, holat yangi to'rga ko'chiriladi).
// v12 (2026-11-29, buyurtmachi qarori): HeaterKind 'laptop' | 'pc' | 'ac', Heater.flowM3h, LIMITS.fanM3h (ventilyatorli qurilmalar; ac: powerW = sovutish, thermostatC = sovutish chegarasi).
// v13 (2026-12-06, buyurtmachi qarori): DisplaySpec.isoHot, isoCold (harorat izosirti: issiq tuman va sovuq tuman tugmalari; chegaralar avtomatik, isoTempC ishlatilmaydi).
// v14 (2026-12-06, buyurtmachi qarori): TimeScale, TIME_SCALE_S, settings.timeScale, UiState.clockS, setTimeScale (vaqt masshtabi surgichi: 1 s = 1 s / soat / kun / hafta; 'sec' dan boshqasi prognoz; history.t va cho'kkan chang clockS bo'yicha; depositSpan ishlatilmaydi).
// v15 (2026-12-06, buyurtmachi qarori): settings.cleaning { on, everyWeeks }, setCleaning (robot changyutgich: pol va divan / karavot / stol ustidagi cho'kkan chang clockS bo'yicha davriy tozalanadi; havoga ta'sir yo'q).
// v16 (2026-12-07, buyurtmachi qarori): ObjectKind 'vent' (ventilyatsiya teshigi: flowM3h = tortish sarfi), SceneObject.mount, Opening.gapCm / gapFrom (eshik tagi tirqishi va undan kiradigan havo manbai), LIMITS.ventM3h, gapCm.
// v17 (2026-12-07, buyurtmachi qarori): SceneObject.ductM, LIMITS.ductM (ventilyatsiya: tabiiy tortish, sarf harorat farqi, quvur balandligi, tirqish va ochiq deraza yuzasidan hisoblanadi; vent uchun flowM3h va LIMITS.ventM3h ishlatilmaydi).
// v18 (2026-12-07, buyurtmachi qarori): Environment.windDirDeg, hour, month, latitudeDeg, northDeg, cloud (quyosh o'rni astronomik hisob bilan, kun vaqti qo'lda; shamol yo'nalishi ventilyatsiya tarmog'i uchun); Selection 'env' (tashqi muhit paneli); LIMITS.hour, month, latitudeDeg, compassDeg.
// v19 (2026-12-18, buyurtmachi qarori): Quality 'ultra' (2 sm katak, faqat qo'lda, hajm <= LIMITS.ultraVolumeM3 = 90 m3, Eko da yo'q; VRAM chegarasi 3 GB o'zgarmadi), NoticeCode ultraTooBig, ultraEco.
// v20 (2026-12-19, buyurtmachi qarori): DisplaySpec.comfort (xavfli komfort zonalari tugmasi), SimStats.comfort (ComfortStats: skvoznyak xavfi ISO 7730 DR, bosh-to'piq harorat farqi, sovuq pol; oxirgi ~30 s o'rtachasi).
// v21 (2026-12-19, buyurtmachi qarori): SimStats.gpu (CardLoad: butun videokarta yuklamasi va band xotirasi, nvidia-smi dan; bo'lmasa yo'q), SimStats.vramMB = dastur ajratgan hamma GPU xotirasi (hisob + 3D oyna).
// v22 (2026-12-19, buyurtmachi qarori): ObjectKind 'bench', 'nightstand'; SceneObject.corner / seatM (burchakli divan va skameyka), recessed (devor ichidagi shkaf); HeaterKind 'tv', 'lamp' (lyustra), 'sconce' (bra); Heater.tvInch, stand; CatalogItem.corner, seatM, recessed.
// v23 (2026-12-27, buyurtmachi qarori): ObjectKind 'kitchen', SceneObject.kitchen (KitchenSpec: devor, bloklar qatori, burilgan qator, plita, vozduhavod), LIMITS.kitchenBlockM, hobW, hoodM3h, NoticeCode kitchenNoRoom. Vozduhavod havoni tashqariga chiqaradi.
// v24 (2026-12-27, buyurtmachi qarori): Opening.chambers (deraza profili kameralari), depthM (ramka / tabaqa qalinligi), LIMITS.frameDepthM; SceneObject.outlet (vent: cherdak yoki tom); Selection 'openings' (hamma deraza / eshik birga), updateOpenings. Infiltratsiya endi tirqishlardan hisoblanadi: Environment.infiltrationAch faylda qoladi, lekin ishlatilmaydi.
// v25 (2026-12-27, buyurtmachi qarori): HeaterGroup, HEATER_GROUP, updateHeaters (hamma isitgich yoki hamma konditsioner harorati va yoqilishi birga, bitta undo).
// v26 (2026-12-28, buyurtmachi qarori): ObjectKind 'person', SceneObject.pose / seat (odam: tik, o'tirgan, uxlayotgan; attachTo = o'tirgan yoki yotgan mebel id si, seat = undagi joy raqami); DisplaySpec.air (zararli havo zonalari), SimStats.air (AirStats: odamlar nafasidan CO2 va kislorod, havo yoshi, chang), LIMITS.people.
// v27 (2026-12-28, buyurtmachi qarori): ObjectKind 'tree' (tashqaridagi daraxt, bittadan ortiq emas: pos = tana tagi, size[1] = bo'yi, tojdan soya va salqin), LIMITS.treeM, SimStats.shade (ShadeStats: quyoshda va daraxt soyasida harorat, uyga ta'siri).
// v28 (2026-12-30, buyurtmachi qarori): Project.annexes (Annex: shartli qo'shni xona, bitta yonma-yon va bitta tepada yoki pastda; o'lchami, devori va isitishi bizniki bilan bir xil, balans usulida hisoblanadi), ObjectKind 'stair', SceneObject.stair / flip (tepa / past xona bilan birga qo'shiladigan zina), Selection 'annex', addAnnex, updateAnnex, SimStats.annexes, LIMITS.annexWindows, NoticeCode annexNoRoom, stairNoRoom.
// v29 (2026-12-31, buyurtmachi qarori): ObjectKind 'chair', 'armchair', 'dresser' (oynali komod, orqasi devorda), 'plant' (xona guli); TemplateKind, openTemplate (tayyor jihozlangan xonalar: zal, spalniy, oshxona; config/templates.json; hozirgi loyiha o'rniga ochiladi, bitta undo).
export const CONTRACT_VERSION = 29;

export const LIMITS = {
  areaM2: [1, 50], heightM: [2, 4], minWallM: 0.5, wallThicknessM: [0.1, 0.6],
  snapM: 0.05, inputStepM: 0.01,
  frameDepthM: [0.03, 0.12], openingWidthM: [0.3, 3], openingHeightM: [0.3, 2.6], sillM: [0, 2], percent: [0, 100],
  heaterPowerW: [0, 5000], thermostatC: [10, 30], objectSizeM: [0.05, 6], purifierM3h: [0, 1000], fanM3h: [0, 1500], ventM3h: [0, 300], gapCm: [0, 5], kitchenBlockM: [0.3, 1.2], hobW: [0, 8000], hoodM3h: [0, 1000], ductM: [0.5, 30], people: 12, annexWindows: [0, 4], hour: [0, 24], month: [1, 12], latitudeDeg: [-66, 66], compassDeg: [0, 359],
  treeM: [2.5, 8], outdoorTempC: [-40, 50], indoorStartC: [5, 35], windSpeed: [0, 20], infiltrationAch: [0, 3],
  pm: [0, 1000], indoorSourceMgH: [0, 50], undoSteps: 50, vramBudgetMB: 3072, ultraVolumeM3: 90,
} as const;

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
// Katak o'lchami (m). Maksimal xona 200 m3: low <= ~50 ming, medium <= ~400 ming, high <= ~3,2 mln katak.
export const QUALITY_DX: Record<Quality, number> = { low: 0.16, medium: 0.08, high: 0.04, ultra: 0.02 };

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Rot = 0 | 90 | 180 | 270;

// rect: w x d. L: w x d, orqa-o'ng burchagidan cutW x cutD kesilgan.
// T: yuqori qism w x barD, markazdagi oyoq stemW keng, umumiy chuqurlik d. octagon: w x d, 4 burchagi 45 gradusda cut ga kesilgan.
export type RoomShape =
  | { kind: 'rect'; w: number; d: number }
  | { kind: 'L'; w: number; d: number; cutW: number; cutD: number }
  | { kind: 'T'; w: number; d: number; barD: number; stemW: number }
  | { kind: 'octagon'; w: number; d: number; cut: number };
export type ShapeKind = RoomShape['kind'];

// Shift: rise = eng baland nuqtaning height dan ortig'i, m (height + rise <= LIMITS.heightM[1]). tray (hovuzli): devorlardan inset m ichkarida rise m ko'tarilgan.
// dome (gumbaz) va cone (konus): xona o'rtasida sig'adigan eng katta ellips asosida. Yo'q bo'lsa tekis.
export type CeilingShape =
  | { kind: 'flat' }
  | { kind: 'tray'; rise: number; inset: number; w?: number; d?: number }
  | { kind: 'dome'; rise: number; w?: number; d?: number }
  | { kind: 'cone'; rise: number; w?: number; d?: number };
// w, d: hovuz / gumbaz / konus asosining eni (X) va uzunligi (Z), m, xona o'rtasida; berilmasa tray inset bo'yicha, gumbaz eng katta asosda.
export type FloorKind = 'plain' | 'laminate' | 'marble' | 'tile' | 'concrete';
export interface Room {
  shape: RoomShape; height: number; // shift har doim tekis
  wallMaterial: 'brick' | 'concrete' | 'drywall' | 'wood'; wallThickness: number;
  ceiling?: CeilingShape; ceilingColor?: string; floor?: FloorKind; // ceilingColor = '#rrggbb'; floor faqat ko'rinish
}
export interface Opening {
  id: string; kind: 'window' | 'door'; wall: number; offset: number; width: number; height: number; sill: number;
  openPercent: number; // 0-100
  glazing: 'single' | 'double' | 'triple'; // faqat window
  chambers?: WindowChambers; // faqat window: profil kameralari soni; choki shundan (5 = germetik), yo'q bo'lsa 3
  depthM?: number; // window: ramka, door: tabaqa qalinligi, m
  gapCm?: number; gapFrom?: GapSource; // faqat door: tag tirqishi, sm (0 yoki yo'q = tirqishsiz); kiradigan havo: qo'shni xona yoki tashqari
}
export type WindowChambers = 1 | 2 | 3 | 4 | 5;
export type GapSource = 'room' | 'outside';
export type HeaterKind = 'radiator' | 'floor' | 'electric' | 'laptop' | 'pc' | 'ac' | 'tv' | 'lamp' | 'sconce';
export type HeaterGroup = 'heating' | 'cooling';
export const HEATER_GROUP: Partial<Record<HeaterKind, HeaterGroup>> = { radiator: 'heating', floor: 'heating', electric: 'heating', ac: 'cooling' }; // qolganlari (texnika, chiroq) isitish moslamasi emas
export type TvInch = 32 | 43 | 55 | 100 | 110;
export type CornerSide = 'left' | 'right';
export interface Heater {
  id: string; kind: HeaterKind; catalogId?: string;
  powerW: number; on: boolean; // haqiqiy quvvat = on ? powerW : 0
  pos: Vec3; rotY: Rot; size: Vec3; thermostatC?: number;
  flowM3h?: number; // laptop, pc, ac: ventilyator sarfi
  tvInch?: TvInch; stand?: boolean; // tv: diagonal, dyuym (size shundan hisoblanadi); stand: tagida tumba bor, yo'q bo'lsa devorga osilgan
}
export type ObjectKind = 'carpet' | 'curtain' | 'wardrobe' | 'sofa' | 'table' | 'bed' | 'box' | 'purifier' | 'vent' | 'bench' | 'nightstand' | 'kitchen' | 'person' | 'tree' | 'stair' | 'chair' | 'armchair' | 'dresser' | 'plant';
export type PersonPose = 'stand' | 'sit' | 'sleep';
export type StairKind = 'straight' | 'turn' | 'spiral'; // to'g'ri, burilishli (Г), aylanma
export type KitchenBlock = 'fridge' | 'sink' | 'hob' | 'drawers' | 'cabinet';
export type KitchenStyle = 'white' | 'wood' | 'graphite';
export interface KitchenModule { kind: KitchenBlock; w: number }
// modules: asosiy devordagi bloklar, xonadan qaraganda chapdan o'ngga (bo'sh = devorga avtomatik moslansin); turn: burchakdan boshlab yon devordagi bloklar (corner bo'lsa).
// fridge, sink, hob bittadan ortiq emas; vozduhavod plita ustida turadi va faqat plita bo'lsa ishlaydi.
export interface KitchenSpec {
  wall: number; modules: KitchenModule[]; turn: KitchenModule[]; style: KitchenStyle;
  hob: { on: boolean; powerW: number }; hood: { on: boolean; flowM3h: number };
}
export interface SceneObject {
  id: string; kind: ObjectKind; catalogId?: string; pos: Vec3; rotY: Rot; size: Vec3;
  attachTo?: string; // parda: deraza Opening.id; person: o'tirgan / yotgan mebel SceneObject.id (yo'q bo'lsa erkin); stair: Annex.id
  stair?: StairKind; flip?: boolean; // stair: turi; flip = chiqish yo'nalishi teskari. size turdan va shift balandligidan hisoblanadi
  pose?: PersonPose; seat?: number; // person: holati va mebeldagi joy raqami (0 dan)
  flowM3h?: number; // purifier: tozalangan havo hajmi; vent: tortish sarfi
  corner?: CornerSide; seatM?: number; // sofa, bench: burchakli (orqasiga qarab yon qismi chapda / o'ngda); size = tashqi w x h x d, seatM = har qism chuqurligi, m
  kitchen?: KitchenSpec; // kitchen: pos, size, rotY devor va bloklardan hisoblanadi
  recessed?: boolean; // wardrobe: devor nishasida, old yuzi devor bilan bir tekis, xonadan joy olmaydi
  outlet?: 'attic' | 'roof'; // vent: isitilmaydigan cherdakka (yo'q bo'lsa ham shu) yoki ductM quvur bilan tomga
  mount?: 'wall' | 'ceiling'; ductM?: number; // vent: shiftda yoki devorda (size[0] = diametr); ductM = teshik ustidagi quvur balandligi, m
}
export interface Environment {
  outdoorTempC: number; indoorStartC: number;
  windSpeed: number; infiltrationAch: number; // shamol infiltratsiyani oshiradi va (v18) ventilyatsiya tarmog'iga bosim beradi
  windDirDeg?: number; // shamol qayerdan esadi, kompas gradusi (0 = shimol, 90 = sharq)
  hour?: number; month?: number; latitudeDeg?: number; cloud?: number; // quyosh vaqti 0-24, oy 1-12, kenglik, bulutlilik 0-100 %
  northDeg?: number; // orqa devor (z = 0) qaragan tomon, kompas gradusi (0 = shimol)
  pm25: number; pm10: number;
  indoorSource: { on: boolean; mgPerH: number }; // bitta ichki chang manbai, pol yaqinida
}
// Shartli qo'shni xona: shakli, devori va isitish / sovutish moslamalari bizniki bilan bir xil, mebelsiz va odamsiz; ikki qatlamli havo balansi bilan hisoblanadi.
// side: wall devoridan ko'zgudek qo'yilgan nusxa, shu devordagi eshik va derazalar unga ochiladi; above / below: ustki / pastki qavat, zina tuynugi orqali ulanadi.
export type AnnexPlace = 'side' | 'above' | 'below';
export interface Annex { id: string; place: AnnexPlace; wall?: number; windows: number; windowPercent: number; door?: string } // windows = tashqi derazalari soni, windowPercent = ularning ochiqligi, %; door = xona bilan birga avtomatik qo'shilgan eshik id si
export interface Project { version: 2; room: Room; openings: Opening[]; heaters: Heater[]; objects: SceneObject[]; env: Environment; annexes?: Annex[] } // annexes: ko'pi bilan bitta side va bitta above yoki below

export type TemplateKind = 'living' | 'bedroom' | 'kitchen';

export interface CatalogItem {
  id: string; group: 'heater' | 'object'; kind: HeaterKind | ObjectKind; nameKey: string; icon: string;
  size: Vec3; powerW?: number; flowM3h?: number; corner?: CornerSide; seatM?: number; recessed?: boolean;
}

export type NoticeCode =
  | 'areaTooSmall' | 'areaTooLarge' | 'shapeInvalid' | 'wallTooShort' | 'openingNoRoom' | 'openingOverlap' | 'openingsRemoved'
  | 'collision' | 'curtainNeedsWindow' | 'loadFailed' | 'saveOk' | 'autosaveRestored'
  | 'bigDeltaT' | 'nanDetected' | 'deviceLost' | 'vramLimit' | 'notConverged' | 'webgpuMissing'
  | 'gpuNotDiscrete' | 'ecoOnBattery' | 'pickWall' | 'converged' | 'simRestored' | 'ultraTooBig' | 'ultraEco' | 'kitchenNoRoom' | 'annexNoRoom' | 'stairNoRoom';
export interface Notice { code: NoticeCode; level: 'info' | 'warn' | 'error'; params?: Record<string, number | string>; }

export type Selection = { type: 'none' } | { type: 'room' } | { type: 'env' } | { type: 'openings'; kind: OpeningGroup } | { type: 'opening' | 'heater' | 'object' | 'annex'; id: string };
export type OpeningGroup = Opening['kind'] | 'all';
export type Layer = 'temperature' | 'velocity' | 'dust';
export type SliceAxis = 'x' | 'y' | 'z';
export type SimSpeed = '1x' | '10x' | 'max';
export interface Cleaning { on: boolean; everyWeeks: 1 | 2 | 4 }
export type TimeScale = 'sec' | 'hour' | 'day' | 'week';
export const TIME_SCALE_S: Record<TimeScale, number> = { sec: 1, hour: 3600, day: 86400, week: 604800 }; // 1 haqiqiy soniyada o'tadigan soat vaqti, s
// Rang shkalasi: auto = true bo'lsa min/max ni dvigatel to'ldiradi. Birliklar: temperature C, velocity m/s, dust mkg/m3.
export interface ScaleSpec { auto: boolean; min: number; max: number }
// Ko'rsatish usuli: skalyar (harorat / chang) kesimda yoki izosirt bilan; oqim strelka yoki zarracha bilan. Izosirt chegarasi: C va mkg/m3.
// isoPm25 < 0 = avtomatik chegara. deposit: barcha qattiq sirtlarga cho'kkan chang; depositSpan: hozirgacha yoki o'rtacha tezlik x muddat.
export type DepositView = 'off' | 'map' | 'coat';
export type DepositSpan = 'now' | 'day' | 'week' | 'month';
export interface DisplaySpec { scalar: 'slice' | 'iso'; flow: 'arrows' | 'particles'; isoTempC: number; isoPm25: number; isoHot: boolean; isoCold: boolean; deposit: DepositView; depositSpan: DepositSpan; depositHot: boolean; comfort: boolean; air: boolean }

// Komfort (odam bo'ladigan 0,1-1,8 m qatlam): draftPct = DR > chegara bo'lgan hajm ulushi, %; stratPct = bosh (1,1 m) - to'piq (0,1 m) farqi > chegara bo'lgan pol ulushi, %; floorPct = pol yonidagi havo < chegara bo'lgan pol ulushi, %; averagedS = o'rtacha olingan simulyatsiya vaqti, s.
export interface ComfortStats { draftPct: number; draftMaxPct: number; stratPct: number; stratMaxC: number; floorPct: number; floorMinC: number; averagedS: number }
// Zararli havo (0,1-1,8 m qatlam): co2Pct, stalePct, dustPct = 1-daraja chegarasidan oshgan hajm ulushi, badPct = biror belgi bo'yicha 2-daraja, %; CO2 ppm (tashqi havo bilan), ageMin = havo yoshi (tashqaridan kirganidan beri), daqiqa; o2MinPct = eng kam kislorod, %.
export interface PersonAir { id: string; co2Ppm: number; o2Pct: number; ageMin: number; pm25: number; level: 0 | 1 | 2 } // nafas oladigan joyda; 0 yaxshi, 1 dim, 2 zararli
export interface AirStats {
  co2Pct: number; co2MaxPpm: number; co2MeanPpm: number; o2MinPct: number; stalePct: number; ageMaxMin: number; ageMeanMin: number;
  dustPct: number; dustMax: number; badPct: number; people: PersonAir[];
}
// Daraxt soyasi (quyosh chiqqan bo'lsa): airC / shadeAirC havo, groundC / shadeGroundC yer sirti, feelsC / shadeFeelsC his qilinadigan (operativ) harorat ochiq joyda va soyada, C; blockedPct = toj to'sgan to'g'ri nur, %; windowW = derazalarga tushmay qolgan quyosh quvvati, W; wallC = eng soyali tashqi devor yuzasi necha gradus salqin; at = soya markazi [x, z]
export interface ShadeStats { airC: number; shadeAirC: number; groundC: number; shadeGroundC: number; feelsC: number; shadeFeelsC: number; blockedPct: number; windowW: number; wallC: number; at: Vec2 }
// Qo'shni xona: lowC / upC = pastki va ustki yarmidagi havo; inM3h = undan bizga, outM3h = bizdan unga o'tayotgan havo; heatW = shu havo bizga olib kelayotgan issiqlik (manfiy = olib ketadi); outdoorM3h = unga tashqaridan kirayotgan havo; heaterW = isitgichlari hozir berayotgan quvvat (konditsioner manfiy)
export interface AnnexStats { id: string; tempC: number; lowC: number; upC: number; inM3h: number; outM3h: number; heatW: number; outdoorM3h: number; heaterW: number; pm25: number; co2Ppm?: number; ageMin?: number }
export interface CardLoad { loadPct: number; usedMB: number; totalMB: number }
export interface SimStats {
  state: 'idle' | 'running' | 'paused' | 'converged' | 'error';
  quality: Quality; speed: SimSpeed; realtimeFactor: number; // realtimeFactor = simulyatsiya vaqti / haqiqiy vaqt
  step: number; simTimeS: number; fps: number; cells: number; vramMB: number;
  meanTempC: number; minTempC: number; maxTempC: number; ach: number;
  meanPm25: number; breathZonePm25: number; settleRateMgM2h: number;
  comfort?: ComfortStats;
  air?: AirStats; // display.air yoqilgan yoki xonada odam bo'lsa
  gpu?: CardLoad;
  annexes?: AnnexStats[];
  shade?: ShadeStats | null; // daraxt bo'lmasa yoki quyosh yo'q bo'lsa null
  error?: Notice;
}
export interface UiState {
  project: Project; selection: Selection; stats: SimStats; clockS: number; // clockS: masshtabli soat, s ('sec' da simTimeS bilan birga yuradi)
  layers: Record<Layer, boolean>; slice: { axis: SliceAxis; t: number }; // t = 0..1 xona bo'ylab
  canUndo: boolean; canRedo: boolean; areaM2: number; walls: { lengthM: number }[];
  history: { t: number; tempC: number; pm25: number }[]; // halqa bufer, <= 600 nuqta; t = clockS
  notice: Notice | null;
  scale: Record<Layer, ScaleSpec>; display: DisplaySpec;
  settings: { quality: Quality; autoQuality: boolean; eco: boolean; showVoxels: boolean; timeScale: TimeScale; cleaning: Cleaning }; // autoQuality: quality kamera masofasidan tanlanadi
  probe: { screen: Vec2; tempC: number; speed: number; pm25: number; depositMgM2?: number } | null; // depositMgM2: bosilgan sirtda, depositSpan bo'yicha
}

export interface UiActions {
  updateRoom(p: Partial<Omit<Room, 'shape'>>): void; setShape(s: RoomShape): void; setShapeKind(k: ShapeKind): void;
  addOpening(kind: Opening['kind']): void; updateOpening(id: string, p: Partial<Opening>): void; updateOpenings(kind: Opening['kind'], p: Partial<Opening>): void;
  addHeater(kind: HeaterKind, catalogId?: string): void; updateHeater(id: string, p: Partial<Heater>): void; updateHeaters(group: HeaterGroup, p: Partial<Pick<Heater, 'on' | 'thermostatC'>>): void;
  addObject(kind: ObjectKind, catalogId?: string): void; updateObject(id: string, p: Partial<SceneObject>): void;
  addAnnex(place: AnnexPlace, wall?: number): void; updateAnnex(id: string, p: Partial<Pick<Annex, 'wall' | 'windows' | 'windowPercent'>>): void; // side va wall berilmasa devor 3D oynada tanlanadi
  select(s: Selection): void; remove(s: Selection): void; setEnv(p: Partial<Environment>): void; clearNotice(): void;
  undo(): void; redo(): void; save(): void; load(): void; newProject(kind?: ShapeKind): void; openTemplate(kind: TemplateKind): void;
  sim(cmd: 'run' | 'pause' | 'reset'): void; setSpeed(s: SimSpeed): void; setTimeScale(s: TimeScale): void; setCleaning(p: Partial<Cleaning>): void;
  setQuality(q: Quality): void; setAutoQuality(on: boolean): void; setEco(on: boolean): void;
  setLayer(l: Layer, on: boolean): void; setSlice(axis: SliceAxis, t: number): void;
  setScale(l: Layer, p: Partial<ScaleSpec>): void; setShowVoxels(on: boolean): void; setDisplay(p: Partial<DisplaySpec>): void;
  setView(v: 'top' | 'side' | 'orbit'): void; probeAt(screen: Vec2 | null): void;
  exportReport(fmt: 'csv' | 'png'): void;
}

// Yagona ulanish nuqtasi: dvigatel UiBridge'ni amalga oshiradi, UI mountUi orqali ulanadi.
export interface UiBridge { getState(): UiState; subscribe(listener: () => void): () => void; actions: UiActions; }
export type MountUi = (root: HTMLElement, bridge: UiBridge) => { viewport: HTMLElement; unmount(): void };
