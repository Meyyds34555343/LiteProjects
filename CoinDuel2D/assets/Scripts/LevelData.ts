import type { CoinSkinConfig, TableConfig } from './Meme/MemeSchema';

/** 关卡配置数据接口（对应 LevelEditor 导出的 JSON 格式） */
export interface LevelCoinData {
    type: 'coin';
    /** 硬币类型（对应 memes.json 中 coins 的 key） */
    class: number;
    x: number;
    y: number;
    /** 是否可作為出手幣；缺省 true */
    canshot?: boolean;
    /** 行為 id 列表，例如 FreezeBehavior */
    behaviors?: string[];
    /** 遠端 Meme id，由 AssetSyncManager 套五態貼圖 */
    memeId?: string;
    /** 熱換皮：preset / URL / Base64 */
    skin?: CoinSkinConfig;
    skinKey?: string;
    radius?: number;
}

export interface LevelBlockData {
    type: 'block';
    x: number;
    y: number;
    shape: string;
    radius: number;
    /** 移动路径（可选），每帧沿路径循环移动 */
    path?: { x: number; y: number }[];
}

export interface LevelMudData {
    type: 'mud';
    x: number;
    y: number;
    shape: string;
    radius: number;
    friction: number;
}

export interface LevelBombData {
    type: 'bomb';
    /** 硬币外观类型（对应 memes.json 中 coins 的 key） */
    class: number;
    x: number;
    y: number;
    radius: number;
}

/** 关卡条目：通过 type 字段区分硬币/障碍物/陷阱/炸弹硬币/木箱/火药桶/水晶/锯轮 */
export type LevelItemData =
    | LevelCoinData
    | LevelBlockData
    | LevelMudData
    | LevelBombData
    | LevelDecoyData
    | LevelSlideData
    | LevelCrateData
    | LevelEmberBarrelData
    | LevelCrystalData
    | LevelSawData;

/** 2-hit destructible wooden crate (cracks on hit 1, shatters on hit 2 or 1 hit from DOGE BULLION). */
export interface LevelCrateData {
    type: 'crate';
    x: number;
    y: number;
    radius?: number;
}

/** 1-hit explosive ember barrel (1.5-cell shockwave blasts coins, chains damage, ignites fire trail). */
export interface LevelEmberBarrelData {
    type: 'ember_barrel';
    x: number;
    y: number;
    radius?: number;
}

/** 1-hit fragile crystal (shatters cleanly with 0.95 velocity retention and extends CHAIN combo window). */
export interface LevelCrystalData {
    type: 'crystal';
    x: number;
    y: number;
    radius?: number;
}

/** Spinning saw / spike bumper (deflects coins at boosted speed with metallic sparks). */
export interface LevelSawData {
    type: 'saw';
    x: number;
    y: number;
    radius?: number;
}

/**
 * Directional slide tile: moving coins whose centre is inside get a steady,
 * deterministic push along `angle` (degrees, 0 = right, 90 = up).
 */
export interface LevelSlideData {
    type: 'slide';
    x: number;
    y: number;
    width?: number;
    height?: number;
    angle?: number;
    /** Push strength (default 28). */
    accel?: number;
}

/** Fake coin: a hard shot passes through it (no hit); a gentle one hits it normally. */
export interface LevelDecoyData {
    type: 'decoy';
    x: number;
    y: number;
    radius?: number;
}

export interface LevelData {
    id: number;
    width: number;
    height: number;
    wall: { thickness: number };
    /** 桌面／圍牆熱換皮 */
    table?: TableConfig;
    /** 是否启用弹跳变色推币障碍（默认关闭，仅特定趣味关卡开启） */
    dvd?: boolean;
    /** Level Mode shot budget: max clean shots to clear the board (omit / 0 = unlimited). */
    shots?: number;
    /** 所有条目（硬币/障碍物/陷阱），按 type 字段区分 */
    coins: LevelItemData[];
}

export enum LevelState {
    Locked = 1,
    Unlocked = 2,
    Passed = 3,
}
