// ==================== AOE1 RISE OF ROME CONSTANTS ====================
export const TILE_W = 64;
export const TILE_H = 32;
export const HALF_TW = TILE_W / 2;
export const HALF_TH = TILE_H / 2;
export const ELEV_H = 14;

export const TEAM_HEX = [
  '#2b7fff', // 0 Blue
  '#ef3b2d', // 1 Red
  '#f4d03f', // 2 Yellow
  '#9c6b3b', // 3 Brown
  '#f97316', // 4 Orange
  '#22c55e', // 5 Green
  '#d4d8e0', // 6 White/Grey
  '#14b8a6', // 7 Aqua
];

export const TEAM_NAMES = ['Xanh Dương', 'Đỏ', 'Vàng', 'Nâu', 'Cam', 'Xanh Lá', 'Trắng', 'Ngọc'];

export const AGE_NAMES = ['', 'Đời I: Đồ Đá', 'Đời II: Công Cụ', 'Đời III: Đồ Đồng', 'Đời IV: Đồ Sắt'];
export const AGE_SHORT = ['', 'Đời I', 'Đời II', 'Đời III', 'Đời IV'];

// Resource type IDs from empires.dat (0=Food, 1=Wood, 2=Stone, 3=Gold)
export const RES_ID_TO_KEY = { 0: 'food', 1: 'wood', 2: 'stone', 3: 'gold' };

// All 16 Playable AoE1 Rise of Rome Civilizations (matching empires.json IDs 1..16)
export const CIV_INFO = {
  1:  { vi: 'Ai Cập (Egyptian)',     short: 'Egyptian',   bonus: 'Đào Vàng +20%, Cung R/Ngựa Chariot +33% HP, Phù Thủy +3 tầm' },
  2:  { vi: 'Hy Lạp (Greek)',        short: 'Greek',      bonus: 'Y (Hoplite/Phalanx) chạy +30%, Thuyền chiến chạy +30%' },
  3:  { vi: 'Babylon (Babylonian)',  short: 'Babylon',    bonus: 'Đào Đá +30%, Tường & Chòi canh x2 HP, Phù Thủy hồi mana +30%' },
  4:  { vi: 'Assyria (Assyrian)',    short: 'Assyrian',   bonus: 'Nông dân chạy +30%, Cung thủ bắn nhanh +33%' },
  5:  { vi: 'Minoan (Minoan)',       short: 'Minoan',     bonus: 'Cung A +2 tầm bắn, Thuyền rẻ -30%, Ruộng +25% lương thực' },
  6:  { vi: 'Hittite (Hittite)',     short: 'Hittite',    bonus: 'Cung +1 công, Pháo x2 HP, Thuyền chiến +2/+3/+4 tầm' },
  7:  { vi: 'Phoenicia (Phoenician)',short: 'Phoenician', bonus: 'Chặt gỗ +30%, Voi rẻ -25%, Bắn đá/Thuyền nhanh' },
  8:  { vi: 'Sumeria (Sumerian)',    short: 'Sumerian',   bonus: 'Nông dân +15 HP (40 HP), Pháo bắn nhanh +30%, Ruộng x2 thực' },
  9:  { vi: 'Ba Tư (Persian)',       short: 'Persian',    bonus: 'Săn bắn +30%, Voi chạy +50%, Thuyền bắn nhanh +30%' },
  10: { vi: 'Shang (Shang)',         short: 'Shang',      bonus: 'Nông dân siêu rẻ (35 Thực!), Tường thành x2 HP' },
  11: { vi: 'Yamato (Yamato)',       short: 'Yamato',     bonus: 'Nông dân chạy +30%, Ngựa/Cung C rẻ -25%, Thuyền +30% HP' },
  12: { vi: 'Choson (Choson)',       short: 'Choson',     bonus: 'Kiếm Sĩ/Legion +80 HP, Chòi +2 tầm, Phù Thủy rẻ -30%' },
  13: { vi: 'La Mã (Roman)',         short: 'Roman',      bonus: 'Công trình rẻ -15%, Chòi rẻ -50%, Kiếm Sĩ chém nhanh +33%' },
  14: { vi: 'Carthage (Carthage)',   short: 'Carthage',   bonus: 'Voi & Y +25% HP, Lạc Đà +15% HP, Thuyền lửa +25% công' },
  15: { vi: 'Palmyra (Palmyran)',    short: 'Palmyra',    bonus: 'Dân 75 Thực nhưng làm nhanh +25% & có giáp, Lạc Đà chạy +25%' },
  16: { vi: 'Macedonia (Macedonian)',short: 'Macedon',    bonus: 'Kháng Phù Thủy x4, Y +2 giáp tên, Pháo rẻ -50%, Tầm nhìn +2' },
  17: { vi: '🇻🇳 Đại Việt (Dai Viet)', short: 'Đại Việt',   bonus: 'Ruộng -20% gỗ & +25% thực • Voi -15% giá & +10% chạy • Xạ thủ +1 tầm từ Đời III • Thuyền +15% chạy & +10% HP' },
};

// Dai Viet localized unit & building names
export const DAI_VIET_UNIT_NAMES = {
  83:  'Nông Dân Đại Việt',
  73:  'Lính Rìu Đông Sơn',
  74:  'Lính Rìu Đông Sơn',
  75:  'Cấm Quân Thiết Đột',
  76:  'Cấm Quân Thiết Đột',
  77:  'Cấm Quân Thiết Đột',
  282: 'Cấm Quân Thiết Đột (Tinh Nhuệ)',
  347: 'Lính Quẩy Đá Văn Lang',
  93:  'Lính Giáo Đại Việt (Hoplite)',
  94:  'Lính Giáo Đại Việt (Phalanx)',
  291: 'Cấm Vệ Giáo (Centurion)',
  4:   'Xạ Thủ Nỏ Liên Châu',
  5:   'Xạ Thủ Nỏ Liên Châu (Cải Tiến)',
  6:   'Xạ Thủ Nỏ Liên Châu (Tinh Nhuệ)',
  41:  'Xe Nỏ Liên Châu (Cung R)',
  299: 'Ngựa Dò Đại Việt',
  37:  'Kỵ Binh Đại Việt',
  38:  'Kỵ Binh Giáp Lân',
  40:  'Chiến Xa Đại Việt',
  339: 'Chiến Xa Lưỡi Hái',
  338: 'Kỵ Binh Tuần Tra',
  46:  'Tượng Binh Đại Việt (Đời III)',
  345: 'Tượng Binh Bọc Giáp Đồng',
  25:  'Voi Bắn Nỏ Đại Việt',
  125: 'Thiền Sư / Đạo Sĩ',
  35:  'Máy Bắn Đá Đại Việt',
  36:  'Máy Bắn Đá Cải Tiến',
  11:  'Nỏ Thần Cổ Loa',
  279: 'Nỏ Thần Cổ Loa (Lửa)',
  13:  'Thuyền Đánh Cá Đại Việt',
  14:  'Thuyền Đánh Cá Lớn',
  15:  'Thuyền Buôn Đại Việt',
  16:  'Thuyền Buôn Lớn',
  17:  'Thuyền Chở Quân Đại Việt',
  18:  'Thuyền Chở Quân Lớn',
  19:  'Chiến Thuyền Mông Đồng',
  20:  'Chiến Thuyền Mông Đồng',
  21:  'Chiến Thuyền Mông Đồng (Đầu Rồng)',
  250: 'Thuyền Pháo Đại Việt',
  277: 'Thuyền Pháo Đầu Rồng',
  360: 'Thuyền Lửa Bạch Đằng',
};

export const DAI_VIET_BUILDING_NAMES = {
  109: 'Nhà Chính / Điện Kính Thiên (BN)',
  70:  'Nhà Gỗ 3 Gian (BE)',
  68:  'Chòi Thóc / Kho Lương (BG)',
  103: 'Xưởng Đúc Đồng (BS)',
  12:  'Trại Cấm Quân (BB)',
  87:  'Trường Bắn Nỏ (BA)',
  101: 'Chuồng Tượng Binh (BL)',
  84:  'Chợ Quê Cổ (BM)',
  50:  'Ruộng Lúa Nước (BF)',
  45:  'Bến Thuyền Mông Đồng (BD)',
  104: 'Chùa Một Cột (BP)',
  82:  'Văn Miếu Khuê Văn Các (BC)',
  0:   'Học Viện Quân Sự (BY)',
  49:  'Xưởng Pháo & Nỏ Thần (BK)',
  79:  'Chòi / Vọng Lâu (BT)',
  72:  'Lũy Tre / Thành Cổ Loa (BW)',
  276: 'Đoan Môn Thăng Long (Kỳ Quan)',
};

/** Resolve custom Dai Viet sprite key for ANY building across Ages I-IV & Tiers (all 28 building sprites!) */
export function getDaiVietBuildingSprite(bType, age = 1, towerTier = 1, wallTier = 1) {
  if (bType === 109) return age <= 1 ? 'dv_tc_1' : age === 2 ? 'dv_tc_2' : age === 3 ? 'dv_tc_3' : 'dv_tc_4';
  if (bType === 70)  return age <= 1 ? 'dv_tc_1' : age <= 3 ? 'dv_house_3' : 'dv_house_4';
  if (bType === 68)  return age <= 2 ? 'dv_granary_1' : 'dv_granary_3';
  if (bType === 103) return 'dv_storage';
  if (bType === 12)  return 'dv_barracks';
  if (bType === 87)  return 'dv_archery';
  if (bType === 101) return age <= 3 ? 'dv_stable_3' : 'dv_stable_4';
  if (bType === 49)  return 'dv_siege';
  if (bType === 0)   return 'dv_academy';
  if (bType === 84)  return 'dv_market';
  if (bType === 50)  return 'dv_farm';
  if (bType === 45)  return age <= 2 ? 'dv_dock_1' : 'dv_dock_3';
  if (bType === 104) return 'dv_temple';
  if (bType === 82)  return 'dv_gov';
  if (bType === 276) return 'dv_wonder';
  if (bType === 79)  return towerTier <= 1 ? 'dv_tower_1' : towerTier === 2 ? 'dv_tower_2' : 'dv_tower_3';
  if (bType === 72)  return wallTier <= 1 ? 'dv_wall_1' : wallTier === 2 ? 'dv_wall_2' : 'dv_wall_3';
  return null;
}

/** Resolve custom Dai Viet sprite key for ANY unit (all 19 unit & naval sprites!) */
export function getDaiVietUnitSprite(unitId, entityId = 0) {
  if (unitId === 83) return (entityId % 2 === 0) ? 'dv_vill_m' : 'dv_vill_f';
  if (unitId === 73 || unitId === 74) return 'dv_axeman';
  if (unitId === 347) return 'dv_slinger';
  if (unitId === 75 || unitId === 76 || unitId === 77 || unitId === 282) return 'dv_swordsman';
  if (unitId === 93 || unitId === 94 || unitId === 291) return 'dv_hoplite';
  if (unitId === 4 || unitId === 5 || unitId === 6) return 'dv_crossbow';
  if (unitId === 299) return 'dv_scout';
  if (unitId === 37 || unitId === 38 || unitId === 338) return 'dv_cavalry';
  if (unitId === 46 || unitId === 25) return 'dv_ele_3';
  if (unitId === 345) return 'dv_ele_4';
  if (unitId === 125) return 'dv_priest';
  if (unitId === 35 || unitId === 36) return 'dv_catapult';
  if (unitId === 11 || unitId === 279) return 'dv_ballista';
  if (unitId === 13 || unitId === 14) return 'dv_fish_boat';
  if (unitId === 15 || unitId === 16) return 'dv_trade_boat';
  if (unitId === 17 || unitId === 18) return 'dv_transport';
  if (unitId === 360) return 'dv_fire_galley';
  if ([19, 20, 21, 250, 277].includes(unitId)) return 'dv_ship';
  return null;
}

// Canonical building footprints (in tiles), pop bonus, age requirement, hot-code, Vietnamese name
export const BUILDING_META = {
  109: { key: 'tc',       vi: 'Nhà Chính (BN)',     code: 'BN', size: 3, pop: 4, age: 1, dropoff: ['food','wood','gold','stone'], iconSlot: 33, ageUpIds: [109, 109, 71, 71] },
  70:  { key: 'house',    vi: 'Nhà Dân (BE)',       code: 'BE', size: 2, pop: 4, age: 1, dropoff: [], iconSlot: 15, ageUpIds: [70, 154, 154, 154] },
  68:  { key: 'granary',  vi: 'Nhà Kho Thực (BG)',  code: 'BG', size: 3, pop: 0, age: 1, dropoff: ['food'], iconSlot: 11 },
  103: { key: 'storage',  vi: 'Nhà Kho BS (BS)',    code: 'BS', size: 3, pop: 0, age: 1, dropoff: ['wood','gold','stone','food'], iconSlot: 28, ageUpIds: [103, 103, 105, 105] },
  12:  { key: 'barracks', vi: 'Nhà Quân BB (BB)',   code: 'BB', size: 3, pop: 0, age: 1, dropoff: [], iconSlot: 3, ageUpIds: [12, 12, 132, 132] },
  45:  { key: 'dock',     vi: 'Bến Thuyền (BD)',    code: 'BD', size: 3, pop: 0, age: 1, dropoff: ['food'], isDock: true, iconSlot: 6, ageUpIds: [45, 45, 133, 133] },
  84:  { key: 'market',   vi: 'Nhà Chợ (BM)',       code: 'BM', size: 3, pop: 0, age: 2, reqBld: 68, dropoff: [], iconSlot: 21, ageUpIds: [84, 84, 116, 116] },
  50:  { key: 'farm',     vi: 'Ruộng Lúa (BF)',     code: 'BF', size: 3, pop: 0, age: 2, reqBld: 84, isFarm: true, foodAmt: 250, dropoff: [], iconSlot: 10 },
  87:  { key: 'archery',  vi: 'Nhà Cung (BA)',      code: 'BA', size: 3, pop: 0, age: 2, reqBld: 12, dropoff: [], iconSlot: 1 },
  101: { key: 'stable',   vi: 'Nhà Ngựa (BL)',      code: 'BL', size: 3, pop: 0, age: 2, reqBld: 12, dropoff: [], iconSlot: 24, ageUpIds: [101, 101, 86, 86] },
  79:  { key: 'tower',    vi: 'Chòi Canh (BT)',     code: 'BT', size: 2, pop: 0, age: 2, isTower: true, dropoff: [], iconSlot: 26, upgrades: [79, 199, 69, 278] },
  72:  { key: 'wall',     vi: 'Tường Thành (BW)',   code: 'BW', size: 1, pop: 0, age: 1, isWall: true, dropoff: [], iconSlot: 42, upgrades: [72, 117, 155] },
  0:   { key: 'academy',  vi: 'Nhà Y (BY)',         code: 'BY', size: 3, pop: 0, age: 3, reqBld: 101, dropoff: [], iconSlot: 0 },
  82:  { key: 'gov',      vi: 'Nhà Chính Phủ (BC)', code: 'BC', size: 3, pop: 0, age: 3, reqBld: 84, dropoff: [], iconSlot: 19 },
  49:  { key: 'siege',    vi: 'Nhà Pháo (BK)',      code: 'BK', size: 3, pop: 0, age: 3, reqBld: 87, dropoff: [], iconSlot: 9 },
  104: { key: 'temple',   vi: 'Nhà Phù (BP)',       code: 'BP', size: 3, pop: 0, age: 3, reqBld: 84, dropoff: [], iconSlot: 31 },
  276: { key: 'wonder',   vi: 'Kỳ Quan (Wonder)',   code: 'WD', size: 5, pop: 0, age: 4, isWonder: true, dropoff: [], iconSlot: 27 },
};

// Map upgraded building IDs back to canonical building ID
export const BUILDING_ALIAS = {
  71: 109, 154: 70, 105: 103, 132: 12, 133: 45, 116: 84, 86: 101,
  199: 79, 69: 79, 278: 79, 117: 72, 155: 72,
};

// Vietnamese names for all AoE1 units
export const UNIT_NAMES_VI = {
  83:  'Nông Dân',
  73:  'Lính Quẩy Đá/Chùy',
  74:  'Rìu Chém (Axeman)',
  75:  'Kiếm Ngắn',
  76:  'Kiếm Rộng',
  77:  'Kiếm Dài',
  282: 'Quân Đoàn (Legion)',
  347: 'Quẩy Đá (Slinger)',
  4:   'Cung T (Bowman)',
  5:   'Cung A (Improved)',
  6:   'Cung A 2 Áo (Composite)',
  41:  'Cung R (Chariot Archer)',
  39:  'Cung C (Horse Archer)',
  281: 'Cung C Thần',
  25:  'Voi Tên (Elephant Archer)',
  299: 'Ngựa Dò (Scout)',
  40:  'Ngựa Chém R (Chariot)',
  339: 'Xe Song Mã (Scythe)',
  37:  'Ngựa Chém (Cavalry)',
  38:  'Ngựa Chém Đôi (Heavy Cav)',
  283: 'C Thần (Cataphract)',
  338: 'Lạc Đà (Camel)',
  46:  'Voi Chiến (War Elephant)',
  345: 'Voi Thần (Armored Ele)',
  93:  'Lính Y (Hoplite)',
  94:  'Y Đôi (Phalanx)',
  291: 'Y Thần (Centurion)',
  35:  'Pháo Đá (Stone Thrower)',
  36:  'Pháo To (Catapult)',
  280: 'Pháo Thần (Heavy Cat)',
  11:  'Pháo Bẹt (Ballista)',
  279: 'Pháo Bẹt Thần (Helepolis)',
  125: 'Phù Thủy (Priest)',
  13:  'Thuyền Đánh Cá',
  14:  'Thuyền Cá Lớn',
  15:  'Thuyền Buôn',
  16:  'Thuyền Buôn Lớn',
  17:  'Thuyền Chở Quân',
  18:  'Thuyền Chở Lớn',
  19:  'Thuyền Dò Biển',
  20:  'Thuyền Chiến (War Galley)',
  21:  'Thuyền Chiến Đôi (Trireme)',
  250: 'Thuyền Pháo',
  277: 'Thuyền Pháo Thần',
  360: 'Thuyền Lửa (Fire Galley)',
};

// Trainable unit lines per building (each line upgrades automatically when tech is researched!)
export const BUILDING_TRAIN_LINES = {
  109: [
    { baseId: 83, age: 1, line: [83] },
  ],
  12: [
    { baseId: 73,  age: 1, line: [73, 74, 75, 76, 77, 282], reqTechs: [null, 63, 64, 65, 66, 77] },
    { baseId: 347, age: 2, line: [347] },
  ],
  87: [
    { baseId: 4,  age: 2, line: [4, 5, 6], reqTechs: [null, 56, 57] },
    { baseId: 41, age: 3, line: [41], reqTech: 28 }, // Requires Wheel!
    { baseId: 39, age: 3, line: [39, 281], reqTechs: [null, 35] },
    { baseId: 25, age: 4, line: [25] },
  ],
  101: [
    { baseId: 299, age: 2, line: [299] },
    { baseId: 40,  age: 3, line: [40, 339], reqTech: 28, reqTechs: [null, 126] }, // Chariot requires Wheel!
    { baseId: 338, age: 3, line: [338] },
    { baseId: 37,  age: 3, line: [37, 38, 283], reqTechs: [null, 71, 78] },
    { baseId: 46,  age: 4, line: [46, 345], reqTechs: [null, 125] },
  ],
  0: [
    { baseId: 93, age: 3, line: [93, 94, 291], reqTechs: [null, 73, 79] },
  ],
  49: [
    { baseId: 35, age: 3, line: [35, 36, 280], reqTechs: [null, 36, 37] },
    { baseId: 11, age: 4, line: [11, 279], reqTechs: [null, 14] },
  ],
  104: [
    { baseId: 125, age: 3, line: [125] },
  ],
  45: [
    { baseId: 13,  age: 1, line: [13, 14], reqTechs: [null, 4] },
    { baseId: 19,  age: 2, line: [19, 20, 21], reqTechs: [null, 5, 6] },
    { baseId: 360, age: 3, line: [360] },
    { baseId: 250, age: 4, line: [250, 277], reqTechs: [null, 7] },
  ],
};

// Authentic AoE1 RoR Research Technologies (mapped to empires.json research IDs!)
export const TECH_CATALOG = [
  // Ages (TC 109)
  { id: 101, loc: 109, age: 1, vi: 'Lên Đời II (Công Cụ)',     costs: { food: 500 }, time: 30, icon: 65, isAge: 2, reqBldCount: 2 },
  { id: 102, loc: 109, age: 2, vi: 'Lên Đời III (Đồ Đồng)',    costs: { food: 800 }, time: 36, icon: 66, isAge: 3, reqBldCount: 2 },
  { id: 103, loc: 109, age: 3, vi: 'Lên Đời IV (Đồ Sắt)',      costs: { food: 1000, gold: 800 }, time: 42, icon: 67, isAge: 4, reqBldCount: 2 },

  // Market (84) Economy & Wheel
  { id: 107, loc: 84, age: 2, vi: 'Chặt Gỗ 1 (+2 gỗ, +1 tầm cung)', costs: { food: 120, wood: 75 },  time: 18, icon: 76, apply: { woodCarry: 2, archerRange: 1 } },
  { id: 32,  loc: 84, age: 3, vi: 'Chặt Gỗ 2 (+2 gỗ, +1 tầm cung)', req: 107, costs: { food: 170, wood: 150 }, time: 22, icon: 73, apply: { woodCarry: 2, archerRange: 1 } },
  { id: 110, loc: 84, age: 4, vi: 'Chặt Gỗ 3 (+2 gỗ, +1 tầm cung)', req: 32,  costs: { food: 240, wood: 200 }, time: 25, icon: 73, apply: { woodCarry: 2, archerRange: 1 } },
  { id: 108, loc: 84, age: 2, vi: 'Đào Vàng (+3 vàng/chuyến)',       costs: { food: 120, wood: 100 }, time: 18, icon: 74, apply: { goldCarry: 3, goldRate: 0.2 } },
  { id: 109, loc: 84, age: 2, vi: 'Đào Đá (+3 đá/chuyến)',           costs: { food: 100, stone: 50 }, time: 15, icon: 17, apply: { stoneCarry: 3, stoneRate: 0.2 } },
  { id: 81,  loc: 84, age: 2, vi: 'Ruộng 1 (+75 Thực/ruộng)',        costs: { food: 200, wood: 50 },  time: 16, icon: 90, apply: { farmFood: 75 } },
  { id: 31,  loc: 84, age: 3, vi: 'Ruộng 2 (+75 Thực/ruộng)',        req: 81, costs: { food: 250, wood: 75 }, time: 20, icon: 91, apply: { farmFood: 75 } },
  { id: 80,  loc: 84, age: 4, vi: 'Ruộng 3 (+125 Thực/ruộng)',       req: 31, costs: { food: 300, wood: 100 }, time: 24, icon: 91, apply: { farmFood: 125 } },
  { id: 28,  loc: 84, age: 3, vi: 'Bánh Xe (Dân +30%, mở Cung R)',   costs: { food: 175, wood: 75 },  time: 22, icon: 14, apply: { villSpeed: 0.3, unlockChariot: true } },

  // Storage Pit (103) Blacksmith Combat Upgrades
  { id: 46,  loc: 103, age: 2, vi: 'Công Cận Chiến +2 (Tool)',      costs: { food: 100 }, time: 16, icon: 36, apply: { meleeAtk: 2 } },
  { id: 51,  loc: 103, age: 3, vi: 'Công Cận Chiến +2 (Metal)',     req: 46, costs: { food: 200, gold: 120 }, time: 20, icon: 37, apply: { meleeAtk: 2 } },
  { id: 52,  loc: 103, age: 4, vi: 'Công Cận Chiến +3 (Metallurgy)',req: 51, costs: { food: 300, gold: 180 }, time: 24, icon: 38, apply: { meleeAtk: 3 } },
  { id: 40,  loc: 103, age: 2, vi: 'Giáp Bộ Binh +2',               costs: { food: 75 },  time: 15, icon: 42, apply: { infArmor: 2 } },
  { id: 43,  loc: 103, age: 3, vi: 'Giáp Bộ Binh +2 (Scale)',       req: 40, costs: { food: 100, gold: 50 },  time: 18, icon: 43, apply: { infArmor: 2 } },
  { id: 41,  loc: 103, age: 2, vi: 'Giáp Cung Thủ +2',              costs: { food: 100 }, time: 15, icon: 42, apply: { archArmor: 2 } },
  { id: 44,  loc: 103, age: 3, vi: 'Giáp Cung Thủ +2 (Scale)',      req: 41, costs: { food: 125, gold: 50 },  time: 18, icon: 43, apply: { archArmor: 2 } },
  { id: 42,  loc: 103, age: 2, vi: 'Giáp Kỵ Binh +2',               costs: { food: 125 }, time: 15, icon: 42, apply: { cavArmor: 2 } },
  { id: 45,  loc: 103, age: 3, vi: 'Giáp Kỵ Binh +2 (Scale)',       req: 42, costs: { food: 150, gold: 50 },  time: 18, icon: 43, apply: { cavArmor: 2 } },
  { id: 47,  loc: 103, age: 3, vi: 'Khiên Đồng (+1 Giáp tên)',      costs: { food: 150, gold: 180 }, time: 20, icon: 58, apply: { pierceArmor: 1 } },
  { id: 117, loc: 103, age: 4, vi: 'Khiên Sắt (+1 Giáp tên)',       req: 47, costs: { food: 200, gold: 320 }, time: 22, icon: 58, apply: { pierceArmor: 1 } },
  { id: 122, loc: 103, age: 4, vi: 'Khiên Tháp (+1 Giáp tên)',      req: 117, costs: { food: 250, gold: 400 }, time: 24, icon: 98, apply: { pierceArmor: 1 } },

  // Granary (68) Wall & Tower Upgrades
  { id: 16,  loc: 68, age: 2, vi: 'Chòi Canh (Watch Tower)',        costs: { food: 50 },  time: 12, icon: 26, apply: { towerTier: 1 } },
  { id: 12,  loc: 68, age: 3, vi: 'Chòi Đời 3 (Sentry Tower)',      req: 16, costs: { food: 120, stone: 50 }, time: 18, icon: 14, apply: { towerTier: 2 } },
  { id: 15,  loc: 68, age: 4, vi: 'Chòi Đời 4 (Guard Tower)',       req: 12, costs: { food: 300, stone: 100 }, time: 22, icon: 13, apply: { towerTier: 3 } },
  { id: 2,   loc: 68, age: 4, vi: 'Chòi Thần (Ballista Tower)',     req: 15, costs: { food: 800, stone: 400 }, time: 28, icon: 89, apply: { towerTier: 4 } },
  { id: 13,  loc: 68, age: 3, vi: 'Tường Đá Trung (Medium Wall)',   costs: { food: 180, stone: 100 }, time: 18, icon: 45, apply: { wallTier: 2 } },
  { id: 14,  loc: 68, age: 4, vi: 'Tường Đá Kiên Cố (Fortified)',   req: 13, costs: { food: 300, stone: 175 }, time: 22, icon: 48, apply: { wallTier: 3 } },

  // Barracks (12) Infantry Upgrades
  { id: 63,  loc: 12, age: 2, vi: 'Nâng Rìu (Axeman)',              costs: { food: 100 }, time: 16, icon: 45, upgradeUnit: [73, 74] },
  { id: 64,  loc: 12, age: 3, vi: 'Nâng Kiếm Ngắn (Short Sword)',   req: 63, costs: { food: 120, gold: 50 }, time: 18, icon: 46, upgradeUnit: [74, 75] },
  { id: 65,  loc: 12, age: 3, vi: 'Nâng Kiếm Rộng (Broad Sword)',   req: 64, costs: { food: 140, gold: 50 }, time: 20, icon: 47, upgradeUnit: [75, 76] },
  { id: 66,  loc: 12, age: 4, vi: 'Nâng Kiếm Dài (Long Sword)',     req: 65, costs: { food: 160, gold: 50 }, time: 22, icon: 48, upgradeUnit: [76, 77] },
  { id: 77,  loc: 12, age: 4, vi: 'Nâng Quân Đoàn (Legion)',        req: 66, costs: { food: 900, gold: 450 }, time: 30, icon: 80, upgradeUnit: [77, 282] },

  // Archery Range (87) Upgrades
  { id: 56,  loc: 87, age: 3, vi: 'Nâng Cung A (Improved Bow)',     costs: { food: 140, wood: 80 }, time: 18, icon: 51, upgradeUnit: [4, 5] },
  { id: 57,  loc: 87, age: 3, vi: 'Nâng Cung A 2 Áo (Composite)',   req: 56, costs: { food: 180, wood: 100 }, time: 22, icon: 52, upgradeUnit: [5, 6] },
  { id: 35,  loc: 87, age: 4, vi: 'Nâng Cung C Thần (Heavy HA)',    costs: { food: 600, gold: 400 }, time: 28, icon: 48, upgradeUnit: [39, 281] },

  // Stable (101) Upgrades
  { id: 71,  loc: 101, age: 4, vi: 'Nâng Ngựa Chém Đôi (Heavy Cav)', costs: { food: 350, gold: 125 }, time: 24, icon: 57, upgradeUnit: [37, 38] },
  { id: 78,  loc: 101, age: 4, vi: 'Nâng C Thần (Cataphract)',       req: 71, costs: { food: 1200, gold: 600 }, time: 30, icon: 85, upgradeUnit: [38, 283] },
  { id: 126, loc: 101, age: 4, vi: 'Nâng Song Mã (Scythe Chariot)',  req: 28, costs: { wood: 800, gold: 600 }, time: 28, icon: 100, upgradeUnit: [40, 339] },
  { id: 125, loc: 101, age: 4, vi: 'Nâng Voi Thần (Armored Ele)',    costs: { food: 800, gold: 800 }, time: 30, icon: 99, upgradeUnit: [46, 345] },

  // Academy (0) Upgrades
  { id: 73,  loc: 0, age: 4, vi: 'Nâng Y Đôi (Phalanx)',            costs: { food: 300, gold: 100 }, time: 24, icon: 61, upgradeUnit: [93, 94] },
  { id: 79,  loc: 0, age: 4, vi: 'Nâng Y Thần (Centurion)',         req: 73, costs: { food: 1200, gold: 500 }, time: 30, icon: 81, upgradeUnit: [94, 291] },

  // Siege Workshop (49) Upgrades
  { id: 36,  loc: 49, age: 4, vi: 'Nâng Pháo To (Catapult)',        costs: { food: 300, wood: 250 }, time: 24, icon: 51, upgradeUnit: [35, 36] },
  { id: 37,  loc: 49, age: 4, vi: 'Nâng Pháo Thần (Heavy Cat)',     req: 36, costs: { food: 1000, wood: 700 }, time: 30, icon: 51, upgradeUnit: [36, 280] },
  { id: 14,  loc: 49, age: 4, vi: 'Nâng Pháo Bẹt Thần (Helepolis)', costs: { food: 900, wood: 600 }, time: 28, icon: 53, upgradeUnit: [11, 279] },

  // Government Center (82) Key Military Techs
  { id: 106, loc: 82, age: 3, vi: 'Bắn Chặn (Ballistics)',          costs: { food: 200, gold: 50 },  time: 20, icon: 53, apply: { ballistics: true } },
  { id: 34,  loc: 82, age: 3, vi: 'Đầu Máu (Nobility: +15% HP Kỵ)', costs: { food: 175, gold: 120 }, time: 20, icon: 71, apply: { cavHpMult: 1.15 } },
  { id: 112, loc: 82, age: 3, vi: 'Kiến Trúc (+20% HP Nhà, Xây +33%)', costs: { food: 150, wood: 175 }, time: 18, icon: 75, apply: { bldHpMult: 1.2, buildRate: 0.33 } },
  { id: 29,  loc: 82, age: 4, vi: 'Tên Lửa (Alchemy: +1 Công Cung/Pháo)', costs: { food: 250, gold: 200 }, time: 24, icon: 60, apply: { rangedAtk: 1 } },
  { id: 113, loc: 82, age: 4, vi: 'Quý Tộc (+25% tốc chạy Y)',      costs: { food: 175, gold: 150 }, time: 20, icon: 71, apply: { phalanxSpeed: 0.25 } },

  // Temple (104) Priest Techs
  { id: 20,  loc: 104, age: 3, vi: 'Chiêm Tinh (Tầm Hú +2)',        costs: { gold: 150 }, time: 18, icon: 95, apply: { priestRange: 2 } },
  { id: 21,  loc: 104, age: 3, vi: 'Huyền Bí (Phù Thủy x2 Máu)',    costs: { gold: 120 }, time: 16, icon: 95, apply: { priestHpMult: 2.0 } },
  { id: 24,  loc: 104, age: 3, vi: 'Đa Thần (Phù Thủy chạy +40%)',  costs: { gold: 120 }, time: 16, icon: 95, apply: { priestSpeed: 0.4 } },
  { id: 119, loc: 104, age: 4, vi: 'Y Học (Hồi Máu nhanh x3)',      costs: { gold: 150 }, time: 18, icon: 97, apply: { priestHeal: 3 } },
  { id: 23,  loc: 104, age: 4, vi: 'Độc Thần (Hú cả Nhà & Phù địch)',costs: { gold: 350 }, time: 24, icon: 95, apply: { convertBuildings: true } },

  // Dock (45) Naval Upgrades
  { id: 4,   loc: 45, age: 3, vi: 'Thuyền Cá Lớn (Fishing Ship)',   costs: { food: 50, wood: 100 }, time: 16, icon: 20, upgradeUnit: [13, 14] },
  { id: 5,   loc: 45, age: 3, vi: 'Thuyền Chiến (War Galley)',      costs: { food: 150, wood: 75 }, time: 20, icon: 24, upgradeUnit: [19, 20] },
  { id: 6,   loc: 45, age: 4, vi: 'Thuyền Chiến Đôi (Trireme)',     req: 5, costs: { food: 300, wood: 150 }, time: 24, icon: 26, upgradeUnit: [20, 21] },
];

// Terrain IDs in our Isometric Map
export const TERRAIN = {
  GRASS: 0,
  WATER: 1,
  DESERT: 2,
  DEEP_WATER: 3,
  SHALLOW: 4,
};

// Map Types (Classic AoE1 Random Map + Extracted .scn Scenarios)
export const MAP_TYPES = [
  { id: 'hill_country',  name: 'Đồi Núi (Hill Country)', desc: 'Đất liền nhiều dốc & rừng — Chuẩn thi đấu VN!' },
  { id: 'inland',        name: 'Nội Địa (Inland)',       desc: 'Đất liền xen hồ nhỏ và nhiều mỏ vàng' },
  { id: 'highland',      name: 'Cao Nguyên (Highland)',  desc: 'Sông chảy giữa có cầu cạn (Shallows) giao tranh' },
  { id: 'mediterranean', name: 'Địa Trung Hải',          desc: 'Biển lớn ở giữa, đất liền bao quanh, đánh cả thủy' },
  { id: 'oasis',         name: 'Ốc Đảo (Oasis)',         desc: 'Sa mạc bao quanh rừng rậm & hồ nước trung tâm' },
  { id: 'continental',   name: 'Lục Địa (Continental)',  desc: 'Đảo lục địa lớn bao quanh bởi đại dương đầy cá' },
];

export const GAME_MODES = [
  { id: 'rm',   name: 'Random Map (Chuẩn)', desc: '200 Thực, 200 Gỗ, 0 Vàng, 150 Đá' },
  { id: 'd3kt', name: 'Đời 3 Không Thành',  desc: 'Luật VN: không xây tường/chòi, cấm đánh trước Đời III' },
  { id: 'dm',   name: 'Deathmatch (Siêu tốc)', desc: '20k Thực, 20k Gỗ, 10k Vàng, 5k Đá — Đánh lớn ngay!' },
];

export const VICTORY_MODES = [
  { id: 'conquest', name: 'Chinh Phục (Conquest)', desc: 'Tiêu diệt hết quân & công trình đối thủ' },
  { id: 'standard', name: 'Tiêu Chuẩn (Kỳ Quan + Di Tích)', desc: 'Chinh phục, giữ Kỳ Quan 200s, hoặc chiếm hết Di Tích' },
  { id: 'time',     name: 'Tính Điểm (15 phút)', desc: 'Ai cao điểm nhất sau 15 phút chiến thắng' },
];
