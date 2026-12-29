import { sys } from 'cc';
import type { MedallionColor } from '../UI/CoinMedallionFrame';

export type StarterCoinId = 'pepe' | 'doge' | 'cat';

export interface VaultCoinDef {
    id: StarterCoinId;
    name: string;
    role: string;
    perk: string;
    color: MedallionColor;
    colorIndex: number;
    unlockCost: number;
    basePayoutPct: number;
    baseChainBonusPx: number;
}

export interface VaultLedgerEntry {
    title: string;
    sub: string;
    delta: string;
    positive: boolean;
}

export interface VaultSaveData {
    onboardDone: boolean;
    starterPicked: boolean;
    cdu: number;
    shards: number;
    equippedId: StarterCoinId;
    levels: Record<StarterCoinId, number>;
    unlocked: Record<StarterCoinId, boolean>;
    ledger: VaultLedgerEntry[];
}

export const VAULT_COINS: VaultCoinDef[] = [
    {
        id: 'pepe',
        name: 'PEPE STRIKER',
        role: 'Chain Specialist',
        perk: '+18% Chain Strike radius per level',
        color: 'red',
        colorIndex: 0,
        unlockCost: 0,
        basePayoutPct: 100,
        baseChainBonusPx: 14,
    },
    {
        id: 'doge',
        name: 'DOGE BULLION',
        role: 'Heavy Impact',
        perk: '+15% Win CDU payout per level',
        color: 'blue',
        colorIndex: 1,
        unlockCost: 150,
        basePayoutPct: 115,
        baseChainBonusPx: 8,
    },
    {
        id: 'cat',
        name: 'CAT RICOCHET',
        role: 'Bank Shot Ace',
        perk: '+20% Bank & Ladder bonus per level',
        color: 'green',
        colorIndex: 2,
        unlockCost: 150,
        basePayoutPct: 110,
        baseChainBonusPx: 10,
    },
];

const STORAGE_KEY = 'coinduel_vault_v1';
const MAX_LEVEL = 5;

/**
 * Persistent Coin Vault progression for the SC Mobile × Moonshot Banking UI:
 * - First-time onboarding + pick 1 of 3 starter coins
 * - Equip & upgrade coins (Lv.1..5) using CDU + Shards earned from Level Mode & Ladder Mode wins
 * - Recent Activity statement ledger
 */
export class VaultProgress {
    private static _cache: VaultSaveData | null = null;

    private static _defaultData(): VaultSaveData {
        return {
            onboardDone: false,
            starterPicked: false,
            cdu: 250,
            shards: 2,
            equippedId: 'pepe',
            levels: { pepe: 1, doge: 1, cat: 1 },
            unlocked: { pepe: true, doge: false, cat: false },
            ledger: [
                {
                    title: 'Welcome Vault Deposit',
                    sub: 'SC CoinDuel Starter Credit',
                    delta: '+250 CDU',
                    positive: true,
                },
            ],
        };
    }

    public static load(): VaultSaveData {
        if (VaultProgress._cache) return VaultProgress._cache;
        try {
            const raw = sys.localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw) as Partial<VaultSaveData>;
                const def = VaultProgress._defaultData();
                VaultProgress._cache = {
                    onboardDone: !!parsed.onboardDone,
                    starterPicked: !!parsed.starterPicked,
                    cdu: typeof parsed.cdu === 'number' && Number.isFinite(parsed.cdu) ? Math.max(0, Math.floor(parsed.cdu)) : def.cdu,
                    shards: typeof parsed.shards === 'number' && Number.isFinite(parsed.shards) ? Math.max(0, Math.floor(parsed.shards)) : def.shards,
                    equippedId: parsed.equippedId === 'doge' || parsed.equippedId === 'cat' ? parsed.equippedId : 'pepe',
                    levels: {
                        pepe: Math.max(1, Math.min(MAX_LEVEL, parsed.levels?.pepe ?? 1)),
                        doge: Math.max(1, Math.min(MAX_LEVEL, parsed.levels?.doge ?? 1)),
                        cat: Math.max(1, Math.min(MAX_LEVEL, parsed.levels?.cat ?? 1)),
                    },
                    unlocked: {
                        pepe: parsed.unlocked?.pepe ?? true,
                        doge: parsed.unlocked?.doge ?? false,
                        cat: parsed.unlocked?.cat ?? false,
                    },
                    ledger: Array.isArray(parsed.ledger) && parsed.ledger.length > 0 ? parsed.ledger.slice(0, 12) : def.ledger,
                };
                return VaultProgress._cache;
            }
        } catch {
            // ignore corrupted storage
        }
        VaultProgress._cache = VaultProgress._defaultData();
        return VaultProgress._cache;
    }

    public static save(): void {
        const d = VaultProgress.load();
        try {
            sys.localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
        } catch {
            // ignore quota errors
        }
    }

    public static getCoinDef(id: StarterCoinId): VaultCoinDef {
        return VAULT_COINS.find((c) => c.id === id) ?? VAULT_COINS[0];
    }

    public static getEquippedDef(): VaultCoinDef {
        return VaultProgress.getCoinDef(VaultProgress.load().equippedId);
    }

    public static getEquippedLevel(): number {
        const d = VaultProgress.load();
        return d.levels[d.equippedId] ?? 1;
    }

    public static getEquippedColorIndex(): number {
        return VaultProgress.getEquippedDef().colorIndex;
    }

    /** Active perk: PEPE STRIKER (+18% Chain Strike radius per level). */
    public static getChainRadiusMultiplier(): number {
        const d = VaultProgress.load();
        if (d.equippedId !== 'pepe') return 1.0;
        const lv = d.levels.pepe ?? 1;
        return 1.0 + lv * 0.18;
    }

    /** Active perk: DOGE BULLION (Heavy Impact mass/impulse multiplier). */
    public static getHeavyImpactMultiplier(): number {
        const d = VaultProgress.load();
        if (d.equippedId !== 'doge') return 1.0;
        const lv = d.levels.doge ?? 1;
        return 1.0 + lv * 0.12;
    }

    /** Active perk: CAT RICOCHET (+20% Bank shot score bonus per level). */
    public static getBankBonusMultiplier(): number {
        const d = VaultProgress.load();
        if (d.equippedId !== 'cat') return 1.0;
        const lv = d.levels.cat ?? 1;
        return 1.0 + lv * 0.20;
    }

    public static completeOnboarding(): void {
        const d = VaultProgress.load();
        d.onboardDone = true;
        VaultProgress.save();
    }

    public static pickStarter(id: StarterCoinId): void {
        const d = VaultProgress.load();
        d.onboardDone = true;
        d.starterPicked = true;
        d.unlocked = { pepe: id === 'pepe', doge: id === 'doge', cat: id === 'cat' };
        d.equippedId = id;
        const def = VaultProgress.getCoinDef(id);
        VaultProgress._pushLedger(`Starter Coin Claimed`, `${def.name} Lv.1`, 'FREE', true);
        VaultProgress.save();
    }

    public static upgradeCost(id: StarterCoinId): { cdu: number; shards: number; maxed: boolean } {
        const lv = VaultProgress.load().levels[id] ?? 1;
        if (lv >= MAX_LEVEL) return { cdu: 0, shards: 0, maxed: true };
        return { cdu: lv * 120, shards: lv, maxed: false };
    }

    public static equip(id: StarterCoinId): boolean {
        const d = VaultProgress.load();
        if (!d.unlocked[id]) return false;
        d.equippedId = id;
        VaultProgress.save();
        return true;
    }

    public static unlock(id: StarterCoinId): boolean {
        const d = VaultProgress.load();
        if (d.unlocked[id]) return true;
        const def = VaultProgress.getCoinDef(id);
        if (d.cdu < def.unlockCost) return false;
        d.cdu -= def.unlockCost;
        d.unlocked[id] = true;
        d.equippedId = id;
        VaultProgress._pushLedger(`Unlocked ${def.name}`, 'Vault Mint', `-${def.unlockCost} CDU`, false);
        VaultProgress.save();
        return true;
    }

    public static upgrade(id: StarterCoinId): boolean {
        const d = VaultProgress.load();
        if (!d.unlocked[id]) return false;
        const cost = VaultProgress.upgradeCost(id);
        if (cost.maxed || d.cdu < cost.cdu || d.shards < cost.shards) return false;
        d.cdu -= cost.cdu;
        d.shards -= cost.shards;
        d.levels[id] = Math.min(MAX_LEVEL, (d.levels[id] ?? 1) + 1);
        const def = VaultProgress.getCoinDef(id);
        VaultProgress._pushLedger(
            `Upgraded ${def.name}`,
            `Now Lv.${d.levels[id]}`,
            `-${cost.cdu} CDU · -${cost.shards}◆`,
            false,
        );
        VaultProgress.save();
        return true;
    }

    /**
     * Deposit win rewards after clearing a Level Mode stage or winning a Ladder Mode match.
     * Payout scales cleanly with the equipped coin's level and specialty.
     */
    public static recordWin(mode: 'level' | 'ladder', detail: string): { cdu: number; shards: number } {
        const d = VaultProgress.load();
        const def = VaultProgress.getEquippedDef();
        const lv = d.levels[def.id] ?? 1;
        const baseCdu = mode === 'ladder' ? 140 : 90;
        const perLevelPct = def.id === 'doge' ? 15 : (def.id === 'cat' && mode === 'ladder') ? 20 : 10;
        const mult = (def.basePayoutPct + (lv - 1) * perLevelPct) / 100;
        const earnedCdu = Math.round(baseCdu * mult);
        const earnedShards = mode === 'ladder' ? 2 : 1;

        d.cdu += earnedCdu;
        d.shards += earnedShards;
        VaultProgress._pushLedger(
            mode === 'ladder' ? 'Ladder Victory Payout' : 'Level Clear Payout',
            `${detail} · ${def.name} Lv.${lv}`,
            `+${earnedCdu} CDU · +${earnedShards}◆`,
            true,
        );
        VaultProgress.save();
        return { cdu: earnedCdu, shards: earnedShards };
    }

    private static _pushLedger(title: string, sub: string, delta: string, positive: boolean): void {
        const d = VaultProgress.load();
        d.ledger.unshift({ title, sub, delta, positive });
        if (d.ledger.length > 10) d.ledger.length = 10;
    }
}
