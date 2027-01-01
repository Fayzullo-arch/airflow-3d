// AirFlow 3D shared contract. It changes only by the owner's decision (CONTRACT_VERSION goes up).
// CONVENTIONS:
// - SI units: m, C, W, ug/m3, degrees. Only SI is shown.
// - Y is up, the floor is y = 0. A plan point is Vec2 = [x, z]; Vec3 = [x, y, z].
// - The room shape is built from a template; the engine calculates the corners (points), the UI only gives RoomShape parameters.
// - Wall i: points[i] -> points[(i+1) % n]; points[0] = [0, 0], counterclockwise seen from above.
//     Number of walls: rect 4, L 6, T 8, octagon 8.
// - pos = center of the object's base (y = lowest point). rotY is only 0/90/180/270.
// - Opening.offset = from the wall start (points[i]) to the left edge of the opening, m. All openings lead outside.
// - Messages are given as codes; the UI gets the text with t('notice.<code>').
// v3 (2026-11-16, owner's decision): UiState.scale, settings.showVoxels, setScale, setShowVoxels. Project.version = 2 (the file format did not change).
// v4 (2026-11-17, owner's decision): UiState.display, setDisplay (isosurface and particle modes).
// v5 (2026-11-23, owner's decision): Room.ceiling (ceiling shape), NoticeCode pickWall, converged.
// v6 (2026-11-24, owner's decision): ceiling w/d (width, length), Room.ceilingColor, Room.floor.
// v7 (2026-11-24, owner's decision): FloorKind 'concrete' (polished concrete floor).
// v8 (2026-11-29, owner's decision): DisplaySpec.deposit (settled dust: map / coating), depositSpan (forecast period), probe.depositMgM2.
// v9 (2026-11-29, owner's decision): NoticeCode simRestored (automatic return to the last good state after NaN).
// v10 (2026-11-29, owner's decision): DisplaySpec.depositHot (problem dust areas: red surface, marks, note).
// v11 (2026-11-29, owner's decision): settings.autoQuality, setAutoQuality (quality follows the camera distance, the state is carried to the new grid).
// v12 (2026-11-29, owner's decision): HeaterKind 'laptop' | 'pc' | 'ac', Heater.flowM3h, LIMITS.fanM3h (devices with a fan; ac: powerW = cooling, thermostatC = cooling limit).
// v13 (2026-12-06, owner's decision): DisplaySpec.isoHot, isoCold (temperature isosurface: hot fog and cold fog buttons; automatic thresholds, isoTempC is not used).
// v14 (2026-12-06, owner's decision): TimeScale, TIME_SCALE_S, settings.timeScale, UiState.clockS, setTimeScale (time scale slider: 1 s = 1 s / hour / day / week; anything but 'sec' is a forecast; history.t and settled dust follow clockS; depositSpan is not used).
// v15 (2026-12-06, owner's decision): settings.cleaning { on, everyWeeks }, setCleaning (robot vacuum: dust settled on the floor and on sofa / bed / table tops is removed periodically by clockS; the air is not affected).
// v16 (2026-12-07, owner's decision): ObjectKind 'vent' (vent opening: flowM3h = exhaust flow), SceneObject.mount, Opening.gapCm / gapFrom (gap under the door and the source of the air coming through it), LIMITS.ventM3h, gapCm.
// v17 (2026-12-07, owner's decision): SceneObject.ductM, LIMITS.ductM (vent: natural draft, the flow is calculated from the temperature difference, duct height and the area of gaps and open windows; flowM3h and LIMITS.ventM3h are not used for vents).
// v18 (2026-12-07, owner's decision): Environment.windDirDeg, hour, month, latitudeDeg, northDeg, cloud (sun position from astronomy, time of day set by hand; wind direction for the ventilation network); Selection 'env' (outdoor panel); LIMITS.hour, month, latitudeDeg, compassDeg.
// v19 (2026-12-18, owner's decision): Quality 'ultra' (2 cm cell, only by hand, volume <= LIMITS.ultraVolumeM3 = 90 m3, not in Eco; the 3 GB VRAM limit did not change), NoticeCode ultraTooBig, ultraEco.
// v20 (2026-12-19, owner's decision): DisplaySpec.comfort (button for uncomfortable zones), SimStats.comfort (ComfortStats: draft risk ISO 7730 DR, head to ankle temperature difference, cold floor; average of the last ~30 s).
// v21 (2026-12-19, owner's decision): SimStats.gpu (CardLoad: load and used memory of the whole graphics card, from nvidia-smi; absent if not available), SimStats.vramMB = all GPU memory allocated by the app (calculation + 3D view).
// v22 (2026-12-19, owner's decision): ObjectKind 'bench', 'nightstand'; SceneObject.corner / seatM (corner sofa and bench), recessed (wardrobe inside the wall); HeaterKind 'tv', 'lamp' (chandelier), 'sconce'; Heater.tvInch, stand; CatalogItem.corner, seatM, recessed.
// v23 (2026-12-27, owner's decision): ObjectKind 'kitchen', SceneObject.kitchen (KitchenSpec: wall, row of units, turned row, hob, range hood), LIMITS.kitchenBlockM, hobW, hoodM3h, NoticeCode kitchenNoRoom. The range hood sends the air outside.
// v24 (2026-12-27, owner's decision): Opening.chambers (window profile chambers), depthM (frame / leaf thickness), LIMITS.frameDepthM; SceneObject.outlet (vent: attic or roof); Selection 'openings' (all windows / doors together), updateOpenings. Infiltration now comes from the gaps: Environment.infiltrationAch stays in the file but is not used.
// v25 (2026-12-27, owner's decision): HeaterGroup, HEATER_GROUP, updateHeaters (temperature and on/off of all heaters or all air conditioners together, one undo).
// v26 (2026-12-28, owner's decision): ObjectKind 'person', SceneObject.pose / seat (person: standing, sitting, sleeping; attachTo = id of the furniture they sit or lie on, seat = number of the place on it); DisplaySpec.air (unhealthy air zones), SimStats.air (AirStats: CO2 and oxygen from breathing, age of air, dust), LIMITS.people.
// v27 (2026-12-28, owner's decision): ObjectKind 'tree' (a tree outside, at most one: pos = foot of the trunk, size[1] = height, the crown gives shade and coolness), LIMITS.treeM, SimStats.shade (ShadeStats: temperature in the sun and in the shade, effect on the house).
// v28 (2026-12-30, owner's decision): Project.annexes (Annex: a simplified neighboring room, one beside and one above or below; same size, walls and heating as ours, calculated by balance), ObjectKind 'stair', SceneObject.stair / flip (stairs added together with the room above / below), Selection 'annex', addAnnex, updateAnnex, SimStats.annexes, LIMITS.annexWindows, NoticeCode annexNoRoom, stairNoRoom.
// v29 (2026-12-31, owner's decision): ObjectKind 'chair', 'armchair', 'dresser' (dresser with a mirror, back to the wall), 'plant' (house plant); TemplateKind, openTemplate (furnished rooms: living room, bedroom, kitchen; config/templates.json; opens in place of the current project, one undo).
// v30 (2027-01-01, owner's decision): Room.corners (radius of each wall corner), LIMITS.cornerM.
// v31 (2027-01-01, owner's decision): UiState.report, makeReport, closeReport, exportReport('summary') (conclusion: how long a person can stand, sit or lie in each place, the best and the worst places, hidden drafts); two more TemplateKind rooms with a shape that helps the air circulate.
// v32 (2027-01-02, owner's decision): RoomReport.rating (energy, fresh air and dust in %, together out of 10 points); TemplateKind 'dome' (rounded corners and a dome), 'corridor' (T-shaped corridor).
export const CONTRACT_VERSION = 32;

export const LIMITS = {
  areaM2: [1, 50], heightM: [2, 4], minWallM: 0.5, wallThicknessM: [0.1, 0.6],
  snapM: 0.05, inputStepM: 0.01, cornerM: [0, 1.5],
  frameDepthM: [0.03, 0.12], openingWidthM: [0.3, 3], openingHeightM: [0.3, 2.6], sillM: [0, 2], percent: [0, 100],
  heaterPowerW: [0, 5000], thermostatC: [10, 30], objectSizeM: [0.05, 6], purifierM3h: [0, 1000], fanM3h: [0, 1500], ventM3h: [0, 300], gapCm: [0, 5], kitchenBlockM: [0.3, 1.2], hobW: [0, 8000], hoodM3h: [0, 1000], ductM: [0.5, 30], people: 12, annexWindows: [0, 4], hour: [0, 24], month: [1, 12], latitudeDeg: [-66, 66], compassDeg: [0, 359],
  treeM: [2.5, 8], outdoorTempC: [-40, 50], indoorStartC: [5, 35], windSpeed: [0, 20], infiltrationAch: [0, 3],
  pm: [0, 1000], indoorSourceMgH: [0, 50], undoSteps: 50, vramBudgetMB: 3072, ultraVolumeM3: 90,
} as const;

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
// Cell size (m). Largest room 200 m3: low <= ~50 thousand, medium <= ~400 thousand, high <= ~3.2 million cells.
export const QUALITY_DX: Record<Quality, number> = { low: 0.16, medium: 0.08, high: 0.04, ultra: 0.02 };

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Rot = 0 | 90 | 180 | 270;

// rect: w x d. L: w x d with cutW x cutD cut from the back right corner.
// T: upper part w x barD, stem in the middle stemW wide, total depth d. octagon: w x d, 4 corners cut by cut at 45 degrees.
export type RoomShape =
  | { kind: 'rect'; w: number; d: number }
  | { kind: 'L'; w: number; d: number; cutW: number; cutD: number }
  | { kind: 'T'; w: number; d: number; barD: number; stemW: number }
  | { kind: 'octagon'; w: number; d: number; cut: number };
export type ShapeKind = RoomShape['kind'];

// Ceiling: rise = how far the highest point is above height, m (height + rise <= LIMITS.heightM[1]). tray: raised by rise m, inset m away from the walls.
// dome and cone: on the largest ellipse that fits in the middle of the room. Flat if absent.
export type CeilingShape =
  | { kind: 'flat' }
  | { kind: 'tray'; rise: number; inset: number; w?: number; d?: number }
  | { kind: 'dome'; rise: number; w?: number; d?: number }
  | { kind: 'cone'; rise: number; w?: number; d?: number };
// w, d: width (X) and length (Z) of the base of the tray / dome / cone, m, in the middle of the room; if absent, tray follows inset and dome uses the largest base.
export type FloorKind = 'plain' | 'laminate' | 'marble' | 'tile' | 'concrete';
export interface Room {
  shape: RoomShape; height: number; // the ceiling is always flat
  wallMaterial: 'brick' | 'concrete' | 'drywall' | 'wood'; wallThickness: number;
  ceiling?: CeilingShape; ceilingColor?: string; floor?: FloorKind; // ceilingColor = '#rrggbb'; floor affects only the look
  corners?: number[]; // rounding radius of corner i (points[i], the start of wall i), m; absent or 0 = sharp
}
export interface Opening {
  id: string; kind: 'window' | 'door'; wall: number; offset: number; width: number; height: number; sill: number;
  openPercent: number; // 0-100
  glazing: 'single' | 'double' | 'triple'; // window only
  chambers?: WindowChambers; // window only: number of profile chambers; the joint depends on it (5 = airtight), 3 if absent
  depthM?: number; // window: frame, door: leaf thickness, m
  gapCm?: number; gapFrom?: GapSource; // door only: gap underneath, cm (0 or absent = no gap); air coming in: from the neighboring room or outside
}
export type WindowChambers = 1 | 2 | 3 | 4 | 5;
export type GapSource = 'room' | 'outside';
export type HeaterKind = 'radiator' | 'floor' | 'electric' | 'laptop' | 'pc' | 'ac' | 'tv' | 'lamp' | 'sconce';
export type HeaterGroup = 'heating' | 'cooling';
export const HEATER_GROUP: Partial<Record<HeaterKind, HeaterGroup>> = { radiator: 'heating', floor: 'heating', electric: 'heating', ac: 'cooling' }; // the others (electronics, lights) are not heating devices
export type TvInch = 32 | 43 | 55 | 100 | 110;
export type CornerSide = 'left' | 'right';
export interface Heater {
  id: string; kind: HeaterKind; catalogId?: string;
  powerW: number; on: boolean; // real power = on ? powerW : 0
  pos: Vec3; rotY: Rot; size: Vec3; thermostatC?: number;
  flowM3h?: number; // laptop, pc, ac: fan flow
  tvInch?: TvInch; stand?: boolean; // tv: diagonal, inches (size is calculated from it); stand: there is a stand below, otherwise it hangs on the wall
}
export type ObjectKind = 'carpet' | 'curtain' | 'wardrobe' | 'sofa' | 'table' | 'bed' | 'box' | 'purifier' | 'vent' | 'bench' | 'nightstand' | 'kitchen' | 'person' | 'tree' | 'stair' | 'chair' | 'armchair' | 'dresser' | 'plant';
export type PersonPose = 'stand' | 'sit' | 'sleep';
export type StairKind = 'straight' | 'turn' | 'spiral'; // straight, with a turn (L), spiral
export type KitchenBlock = 'fridge' | 'sink' | 'hob' | 'drawers' | 'cabinet';
export type KitchenStyle = 'white' | 'wood' | 'graphite';
export interface KitchenModule { kind: KitchenBlock; w: number }
// modules: units on the main wall, left to right seen from the room (empty = fit to the wall automatically); turn: units on the side wall starting from the corner (if corner is set).
// fridge, sink and hob: at most one each; the range hood is above the hob and works only if there is a hob.
export interface KitchenSpec {
  wall: number; modules: KitchenModule[]; turn: KitchenModule[]; style: KitchenStyle;
  hob: { on: boolean; powerW: number }; hood: { on: boolean; flowM3h: number };
}
export interface SceneObject {
  id: string; kind: ObjectKind; catalogId?: string; pos: Vec3; rotY: Rot; size: Vec3;
  attachTo?: string; // curtain: Opening.id of the window; person: SceneObject.id of the furniture they sit / lie on (free if absent); stair: Annex.id
  stair?: StairKind; flip?: boolean; // stair: its kind; flip = climbs the other way. size is calculated from the kind and the ceiling height
  pose?: PersonPose; seat?: number; // person: posture and number of the place on the furniture (from 0)
  flowM3h?: number; // purifier: volume of cleaned air; vent: exhaust flow
  corner?: CornerSide; seatM?: number; // sofa, bench: corner (side part on the left / right seen from the back); size = outer w x h x d, seatM = depth of each part, m
  kitchen?: KitchenSpec; // kitchen: pos, size and rotY are calculated from the wall and the units
  recessed?: boolean; // wardrobe: in a wall niche, the front is flush with the wall, takes no space in the room
  outlet?: 'attic' | 'roof'; // vent: to an unheated attic (also if absent) or through a ductM duct to the roof
  mount?: 'wall' | 'ceiling'; ductM?: number; // vent: on the ceiling or a wall (size[0] = diameter); ductM = height of the duct above the opening, m
}
export interface Environment {
  outdoorTempC: number; indoorStartC: number;
  windSpeed: number; infiltrationAch: number; // wind increases infiltration and (v18) puts pressure on the ventilation network
  windDirDeg?: number; // where the wind blows from, compass degrees (0 = north, 90 = east)
  hour?: number; month?: number; latitudeDeg?: number; cloud?: number; // solar time 0-24, month 1-12, latitude, cloud cover 0-100 %
  northDeg?: number; // the side the back wall (z = 0) faces, compass degrees (0 = north)
  pm25: number; pm10: number;
  indoorSource: { on: boolean; mgPerH: number }; // one indoor dust source, near the floor
}
// A simplified neighboring room: same shape, walls and heating / cooling devices as ours, without furniture and people; calculated as a two-layer air balance.
// side: a mirrored copy placed at wall `wall`, doors and windows in that wall open into it; above / below: the storey above / below, connected through the stair hole.
export type AnnexPlace = 'side' | 'above' | 'below';
export interface Annex { id: string; place: AnnexPlace; wall?: number; windows: number; windowPercent: number; door?: string } // windows = number of its outer windows, windowPercent = how far they are open, %; door = id of the door added automatically together with the room
export interface Project { version: 2; room: Room; openings: Opening[]; heaters: Heater[]; objects: SceneObject[]; env: Environment; annexes?: Annex[] } // annexes: at most one side and one above or below

export type TemplateKind = 'living' | 'bedroom' | 'kitchen' | 'octagon' | 'rounded' | 'dome' | 'corridor';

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
export const TIME_SCALE_S: Record<TimeScale, number> = { sec: 1, hour: 3600, day: 86400, week: 604800 }; // clock time that passes in 1 real second, s
// Color scale: with auto = true the engine fills in min/max. Units: temperature C, velocity m/s, dust ug/m3.
export interface ScaleSpec { auto: boolean; min: number; max: number }
// Display mode: the scalar (temperature / dust) on a section or as an isosurface; the flow as arrows or particles. Isosurface threshold: C and ug/m3.
// isoPm25 < 0 = automatic threshold. deposit: dust settled on all solid surfaces; depositSpan: so far, or average rate x period.
export type DepositView = 'off' | 'map' | 'coat';
export type DepositSpan = 'now' | 'day' | 'week' | 'month';
export interface DisplaySpec { scalar: 'slice' | 'iso'; flow: 'arrows' | 'particles'; isoTempC: number; isoPm25: number; isoHot: boolean; isoCold: boolean; deposit: DepositView; depositSpan: DepositSpan; depositHot: boolean; comfort: boolean; air: boolean }

// Comfort (the 0.1-1.8 m layer where people are): draftPct = share of the volume with DR > limit, %; stratPct = share of the floor where head (1.1 m) minus ankle (0.1 m) > limit, %; floorPct = share of the floor where the air at the floor < limit, %; averagedS = simulated time averaged, s.
export interface ComfortStats { draftPct: number; draftMaxPct: number; stratPct: number; stratMaxC: number; floorPct: number; floorMinC: number; averagedS: number }
// Unhealthy air (0.1-1.8 m layer): co2Pct, stalePct, dustPct = share of the volume above the level 1 limit, badPct = level 2 by any sign, %; CO2 ppm (including outdoor air), ageMin = age of air (since it came in from outside), minutes; o2MinPct = lowest oxygen, %.
export interface PersonAir { id: string; co2Ppm: number; o2Pct: number; ageMin: number; pm25: number; level: 0 | 1 | 2 } // where they breathe; 0 good, 1 stuffy, 2 harmful
export interface AirStats {
  co2Pct: number; co2MaxPpm: number; co2MeanPpm: number; o2MinPct: number; stalePct: number; ageMaxMin: number; ageMeanMin: number;
  dustPct: number; dustMax: number; badPct: number; people: PersonAir[];
}
// Tree shade (when the sun is up): airC / shadeAirC air, groundC / shadeGroundC ground surface, feelsC / shadeFeelsC felt (operative) temperature in the open and in the shade, C; blockedPct = direct light blocked by the crown, %; windowW = solar power kept off the windows, W; wallC = how many degrees cooler the most shaded outer wall is; at = center of the shade [x, z]
export interface ShadeStats { airC: number; shadeAirC: number; groundC: number; shadeGroundC: number; feelsC: number; shadeFeelsC: number; blockedPct: number; windowW: number; wallC: number; at: Vec2 }
// Neighboring room: lowC / upC = air in its lower and upper half; inM3h = air from it to us, outM3h = from us to it; heatW = heat this air brings us (negative = takes away); outdoorM3h = air entering it from outside; heaterW = current output of its heaters (air conditioner negative)
export interface AnnexStats { id: string; tempC: number; lowC: number; upC: number; inM3h: number; outM3h: number; heatW: number; outdoorM3h: number; heaterW: number; pm25: number; co2Ppm?: number; ageMin?: number }
// Conclusion. safeH = hours until the first limit is reached if the air stays as it is now (capped at 24), cause = which limit; share = part of the limit used up (1 = reached); pmv = ISO 7730 thermal sensation.
// at = floor point (y = seat or bed height); host = furniture they sit or lie on; person = SceneObject.id of a person already in the room.
export type StayCause = 'cold' | 'heat' | 'draft' | 'co2' | 'dust';
export interface StayAfter { hours: number; cause: StayCause; share: number }
export interface StayPlace {
  pose: PersonPose; at: Vec3; rotY: Rot; host?: string; person?: string; safeH: number; cause: StayCause; after: StayAfter[];
  tempC: number; pmv: number; speed: number; draftPct: number; co2Ppm: number; pm25: number; ageMin: number;
}
// Hidden draft: DR between the strict and the usual limit, hardly felt; part = where it touches; source = where the air comes from ('glass' = cold air falling off a window, 'inner' = circulation in the room)
export type DraftSource = 'window' | 'glass' | 'door' | 'wall' | 'fan' | 'vent' | 'inner';
export interface HiddenDraft { at: Vec3; part: 'ankle' | 'waist' | 'neck'; draftPct: number; speed: number; tempC: number; areaM2: number; source: DraftSource; sourceId?: string }
export interface LeakDraft { at: Vec3; kind: 'window' | 'wall' | 'door'; flowM3h: number; tempC: number }
export type ReportView = 'best' | 'worst' | 'draft';
// Rating of the whole room, % (100 = as good as the reference room; totalPct = mean of the three, 100 % = 10 points).
// energy: lossRatio = heat loss divided by that of a well-insulated room of the same size, reachPct = part of the occupied space that gets the heat;
// air: ach = fresh air, 1/h, needAch = needed for the people in the room, movingPct = part of the occupied space where the air moves;
// dust: leavesPct = dust carried away by air or a purifier instead of settling in the room, pm25 = at breathing height, ug/m3.
export interface RoomRating {
  totalPct: number; energy: { pct: number; lossRatio: number; reachPct: number };
  air: { pct: number; ach: number; needAch: number; movingPct: number }; dust: { pct: number; leavesPct: number; pm25: number };
}
export interface RoomReport {
  simTimeS: number; best: StayPlace[]; worst: StayPlace[]; people: StayPlace[]; hidden: HiddenDraft[]; leaks: LeakDraft[];
  areaM2: Record<ReportView, number>; ach: number; co2After8h: number; airLimitH: number; rating: RoomRating; images: Record<ReportView, string>; // co2After8h: room mean with the people in it (at least one), ppm; airLimitH = hours until that mean gets stuffy; images: object URLs of the marked 3D pictures
}
export type ReportState = { state: 'running'; share: number } | { state: 'ready'; data: RoomReport } | { state: 'failed' };
export interface CardLoad { loadPct: number; usedMB: number; totalMB: number }
export interface SimStats {
  state: 'idle' | 'running' | 'paused' | 'converged' | 'error';
  quality: Quality; speed: SimSpeed; realtimeFactor: number; // realtimeFactor = simulated time / real time
  step: number; simTimeS: number; fps: number; cells: number; vramMB: number;
  meanTempC: number; minTempC: number; maxTempC: number; ach: number;
  meanPm25: number; breathZonePm25: number; settleRateMgM2h: number;
  comfort?: ComfortStats;
  air?: AirStats; // if display.air is on or there are people in the room
  gpu?: CardLoad;
  annexes?: AnnexStats[];
  shade?: ShadeStats | null; // null if there is no tree or no sun
  error?: Notice;
}
export interface UiState {
  project: Project; selection: Selection; stats: SimStats; clockS: number; // clockS: scaled clock, s (in 'sec' it runs together with simTimeS)
  layers: Record<Layer, boolean>; slice: { axis: SliceAxis; t: number }; // t = 0..1 across the room
  canUndo: boolean; canRedo: boolean; areaM2: number; walls: { lengthM: number }[];
  history: { t: number; tempC: number; pm25: number }[]; // ring buffer, <= 600 points; t = clockS
  notice: Notice | null;
  scale: Record<Layer, ScaleSpec>; display: DisplaySpec;
  settings: { quality: Quality; autoQuality: boolean; eco: boolean; showVoxels: boolean; timeScale: TimeScale; cleaning: Cleaning }; // autoQuality: quality is chosen from the camera distance
  report: ReportState | null;
  probe: { screen: Vec2; tempC: number; speed: number; pm25: number; depositMgM2?: number } | null; // depositMgM2: on the clicked surface, by depositSpan
}

export interface UiActions {
  updateRoom(p: Partial<Omit<Room, 'shape'>>): void; setShape(s: RoomShape): void; setShapeKind(k: ShapeKind): void;
  addOpening(kind: Opening['kind']): void; updateOpening(id: string, p: Partial<Opening>): void; updateOpenings(kind: Opening['kind'], p: Partial<Opening>): void;
  addHeater(kind: HeaterKind, catalogId?: string): void; updateHeater(id: string, p: Partial<Heater>): void; updateHeaters(group: HeaterGroup, p: Partial<Pick<Heater, 'on' | 'thermostatC'>>): void;
  addObject(kind: ObjectKind, catalogId?: string): void; updateObject(id: string, p: Partial<SceneObject>): void;
  addAnnex(place: AnnexPlace, wall?: number): void; updateAnnex(id: string, p: Partial<Pick<Annex, 'wall' | 'windows' | 'windowPercent'>>): void; // with side and no wall given, the wall is chosen in the 3D view
  select(s: Selection): void; remove(s: Selection): void; setEnv(p: Partial<Environment>): void; clearNotice(): void;
  undo(): void; redo(): void; save(): void; load(): void; newProject(kind?: ShapeKind): void; openTemplate(kind: TemplateKind): void;
  sim(cmd: 'run' | 'pause' | 'reset'): void; setSpeed(s: SimSpeed): void; setTimeScale(s: TimeScale): void; setCleaning(p: Partial<Cleaning>): void;
  setQuality(q: Quality): void; setAutoQuality(on: boolean): void; setEco(on: boolean): void;
  setLayer(l: Layer, on: boolean): void; setSlice(axis: SliceAxis, t: number): void;
  setScale(l: Layer, p: Partial<ScaleSpec>): void; setShowVoxels(on: boolean): void; setDisplay(p: Partial<DisplaySpec>): void;
  setView(v: 'top' | 'side' | 'orbit'): void; probeAt(screen: Vec2 | null): void;
  exportReport(fmt: 'csv' | 'png' | 'summary'): void; makeReport(): void; closeReport(): void;
}

// The only connection point: the engine implements UiBridge, the UI is attached through mountUi.
export interface UiBridge { getState(): UiState; subscribe(listener: () => void): () => void; actions: UiActions; }
export type MountUi = (root: HTMLElement, bridge: UiBridge) => { viewport: HTMLElement; unmount(): void };
