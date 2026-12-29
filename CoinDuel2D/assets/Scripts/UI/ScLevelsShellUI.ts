import {
    BlockInputEvents,
    Color,
    Component,
    Graphics,
    Node,
    UITransform,
    _decorator,
    view,
} from 'cc';
import { CampaignProgress } from '../Campaign/CampaignProgress';
import { LADDER_UNLOCK_STAGE } from '../Campaign/CampaignConfig';
import { BankingShellUI } from './BankingShellUI';
import { SpringMotion } from './SpringMotion';
import { UITweens } from './UITweens';
import { FintechNavRail, FintechTheme as T, RailTab } from './FintechTheme';

const { ccclass } = _decorator;

export interface ScLevelsShellCallbacks {
    onBackHome: () => void;
    onOpenGuide: () => void;
    onSelectStage: (index: number) => void;
    onReplayStage: (stageId: number, index: number) => void;
    isLadderUnlocked: () => boolean;
    onGoLadder: () => void;
}

/** Biome tag per stage (matches the tileset arena biomes). */
export function stageBiome(stageId: number): { name: string; color: Color } {
    if (stageId <= 7) return { name: 'Stone Dungeon', color: new Color(148, 163, 184, 255) };
    if (stageId <= 14) return { name: 'Mossy Planks', color: new Color(74, 222, 128, 255) };
    return { name: 'Lava Forge', color: new Color(251, 146, 60, 255) };
}

/**
 * Landscape fintech DARK Level Mode stage map, attached at runtime onto LevelsScene:
 * - Persistent left nav rail (Play active)
 * - Header: "Level Mode", `X/Y Stars` with thin gold progress bar + next milestone, ? guide
 * - 5 columns x 4 rows stage grid (scrolls if there are more stages): number, stars, lock,
 *   biome chip (Stone Dungeon 1-7 · Mossy Planks 8-14 · Lava Forge 15-20) and the ▶ replay button
 */
@ccclass('ScLevelsShellUI')
export class ScLevelsShellUI extends Component {
    private _root: Node | null = null;
    private _callbacks: ScLevelsShellCallbacks | null = null;
    private _stageCount = 20;
    private _W = 1280;
    private _H = 720;

    public init(hostCanvas: Node, callbacks: ScLevelsShellCallbacks): void {
        this._callbacks = callbacks;
        let root = hostCanvas.getChildByName('ScLevelsShellRoot');
        if (!root) {
            root = new Node('ScLevelsShellRoot');
            root.layer = hostCanvas.layer;
            hostCanvas.addChild(root);
            root.addComponent(UITransform);
            root.addComponent(BlockInputEvents);
        }
        this._root = root;
        view.on('canvas-resize', this._onResize, this);
        this._rebuild();
    }

    public setStageCount(count: number): void {
        const next = Math.max(1, count);
        const changed = next !== this._stageCount;
        this._stageCount = next;
        if (changed) {
            // Real stage list arrived: crossfade the grid in instead of popping.
            const old = this._root?.getChildByName('StagePanel') ?? null;
            const fresh = this._buildStagePanel();
            if (old && fresh) {
                old.name = 'StagePanel_out';
                UITweens.panelSwap(old, fresh);
                this.scheduleOnce(() => { if (old.isValid) old.destroy(); }, 0.32);
                return;
            }
        }
        this._rebuild();
    }

    public refresh(): void {
        this._rebuild();
    }

    protected onDestroy(): void {
        view.off('canvas-resize', this._onResize, this);
    }

    /** Visible size can settle after the first build without a resize event: re-lay out when it drifts. */
    protected update(): void {
        if (!this._root?.isValid) return;
        const vis = view.getVisibleSize();
        const w = Math.max(1024, Math.round(vis.width));
        const h = Math.max(560, Math.round(vis.height));
        if (Math.abs(w - this._W) > 1 || Math.abs(h - this._H) > 1) this._rebuild();
    }

    private _onResize = (): void => {
        if (this.node?.isValid && this._root?.isValid) this._rebuild();
    };

    private _showToast(msg: string): void {
        if (!this._root?.isValid) return;
        SpringMotion.showPooledToast(this._root, msg, T.RAIL_W / 2, -this._H / 2 + 56, Math.min(this._W - 140, 420), 1.9);
    }

    private _rebuild(): void {
        const root = this._root;
        if (!root?.isValid) return;
        root.removeAllChildren();

        const vis = view.getVisibleSize();
        const W = (this._W = Math.max(1024, Math.round(vis.width)));
        const H = (this._H = Math.max(560, Math.round(vis.height)));
        root.getComponent(UITransform)!.setContentSize(W, H);
        root.setPosition(0, 0, 0);

        const bg = T.node(root, 'Bg', W, H, 0, 0);
        const bgG = bg.addComponent(Graphics);
        bgG.fillColor = T.BG;
        bgG.rect(-W / 2, -H / 2, W, H);
        bgG.fill();
        bgG.fillColor = new Color(230, 168, 23, 8);
        bgG.circle(W / 2 - 120, H / 2 - 60, 260);
        bgG.fill();

        this._buildStagePanel();

        FintechNavRail.build(root, W, H, 'play', (tab) => this._onRailTap(tab), {
            ladderLocked: !(this._callbacks?.isLadderUnlocked() ?? false),
        });
    }

    private _onRailTap(tab: RailTab): void {
        if (tab === 'play') return;
        if (tab === 'ladder') {
            if (this._callbacks?.isLadderUnlocked()) {
                this._callbacks.onGoLadder();
            } else {
                UITweens.sfx('thud');
                this._showToast(`Clear Stage ${LADDER_UNLOCK_STAGE} to unlock Ladder Mode!`);
            }
            return;
        }
        BankingShellUI.pendingInitialTab = tab;
        this._callbacks?.onBackHome();
    }

    /** Header + stage grid panel (right of the rail). Inserted under the rail. */
    private _buildStagePanel(): Node | null {
        const root = this._root;
        if (!root?.isValid) return null;
        const W = this._W;
        const H = this._H;
        const CW = W - T.RAIL_W;
        const panel = T.node(root, 'StagePanel', CW, H, T.RAIL_W / 2, 0);
        const rail = root.getChildByName('NavRail');
        if (rail) panel.setSiblingIndex(rail.getSiblingIndex());

        const PAD = 28;
        const innerW = CW - PAD * 2;
        const left = -innerW / 2;
        const total = this._stageCount;

        // ---- Header
        const topY = H / 2 - 44;
        T.label(panel, 'Level Mode', 26, T.TEXT, { bold: true, w: 300, h: 34, x: left + 150, y: topY + 6, align: 'left' });
        T.label(panel, `${total} stages · Stone Dungeon → Mossy Planks → Lava Forge`, 13, T.MUTED, { w: 460, h: 20, x: left + 230, y: topY - 20, align: 'left' });

        const guide = T.pill(panel, '?', 40, 40, innerW / 2 - 20, topY, 'secondary', () => this._callbacks?.onOpenGuide(), 18, 'GuideBtn');
        guide.name = 'GuideBtn';

        const stars = CampaignProgress.getTotalStars(total);
        const maxStars = total * 3;
        const milestones = [
            { need: 6, reward: 'Silver Coin Rim' },
            { need: 12, reward: 'Boost starts 1/2 charged' },
            { need: 24, reward: 'Master Chain Aura' },
            { need: 36, reward: '3-Star Legend Crown' },
            { need: maxStars, reward: 'Perfect Campaign' },
        ];
        const next = milestones.find((m) => stars < m.need) ?? null;
        const progW = Math.min(360, innerW * 0.34);
        const progX = innerW / 2 - 60 - progW / 2;
        T.label(panel, `${stars}/${maxStars} Stars`, 16, T.GOLD, { bold: true, mono: true, w: progW, h: 22, x: progX, y: topY + 8, align: 'left' });
        T.label(panel, next ? `Next: ${next.reward} at ${next.need}★` : 'All 3-star perks unlocked', 12, T.MUTED, { w: progW, h: 18, x: progX, y: topY + 8, align: 'right' });
        T.progress(panel, progX, topY - 14, progW, stars / Math.max(1, maxStars), 4);

        // ---- Grid
        const gTop = H / 2 - 86;
        const gBot = -H / 2 + PAD;
        const availH = gTop - gBot;
        const cols = 5;
        const gap = 14;
        const cellW = Math.floor((innerW - gap * (cols - 1)) / cols);
        const rowsVisible = 4;
        const cellH = Math.max(110, Math.floor((availH - gap * (rowsVisible - 1)) / rowsVisible));
        const rows = Math.ceil(total / cols);
        const usedH = rows * cellH + (rows - 1) * gap;
        const { content } = T.scrollList(panel, 'StageGrid', innerW + 8, availH, 0, gBot + availH / 2);
        T.setContentHeight(content, availH, usedH);

        let current = -1;
        for (let i = 0; i < total; i++) {
            const sid = i + 1;
            if (CampaignProgress.getStars(sid) === 0 && CampaignProgress.isUnlocked(sid)) { current = sid; break; }
        }

        for (let i = 0; i < total; i++) {
            const stageId = i + 1;
            const st = CampaignProgress.getStars(stageId);
            const passed = st > 0;
            const unlocked = CampaignProgress.isUnlocked(stageId);
            const isCurrent = stageId === current;
            const biome = stageBiome(stageId);

            const c = i % cols;
            const r = Math.floor(i / cols);
            const cx = left + cellW / 2 + c * (cellW + gap);
            const cy = -cellH / 2 - r * (cellH + gap);

            const card = T.card(content, `StageCard_${stageId}`, cellW, cellH, cx, cy, {
                r: 14,
                fill: isCurrent ? T.RAISED : unlocked ? T.CARD : new Color(17, 21, 28, 255),
                stroke: isCurrent ? T.GOLD : T.BORDER,
                lineWidth: isCurrent ? 1.5 : 1,
                accent: passed ? new Color(biome.color.r, biome.color.g, biome.color.b, 140) : null,
            });

            // Stage number (mono) + state
            const numColor = isCurrent ? T.GOLD : unlocked ? T.TEXT : T.FAINT;
            T.label(card, String(stageId).padStart(2, '0'), 30, numColor, {
                bold: true, mono: true, w: 80, h: 38, x: -cellW / 2 + 16 + 40, y: cellH / 2 - 32, align: 'left',
            });
            if (!unlocked) {
                T.label(card, '🔒', 16, T.MUTED, { w: 28, h: 24, x: cellW / 2 - 24, y: cellH / 2 - 26 });
            } else if (passed) {
                const chk = T.node(card, 'Chk', 22, 22, cellW / 2 - 22, cellH / 2 - 24);
                const cg = chk.addComponent(Graphics);
                cg.fillColor = T.SUCCESS_SOFT;
                cg.circle(0, 0, 11);
                cg.fill();
                T.label(chk, '✓', 12, T.SUCCESS, { bold: true, w: 20, h: 20 });
            } else if (isCurrent) {
                T.chip(card, 'NEXT', cellW / 2 - 32, cellH / 2 - 26, T.GOLD, T.GOLD_SOFT, 10);
            }

            // Stars
            const starNode = T.node(card, 'Stars', 90, 22, -cellW / 2 + 16 + 45, cellH / 2 - 62);
            for (let s = 0; s < 3; s++) {
                const on = unlocked && st > s;
                T.label(starNode, '★', 17, on ? T.GOLD : new Color(255, 255, 255, 34), { bold: true, w: 22, h: 22, x: -45 + 11 + s * 24 });
            }

            // Biome chip bottom-left
            const chip = T.chip(card, biome.name, 0, -cellH / 2 + 22, unlocked ? biome.color : T.FAINT, new Color(biome.color.r, biome.color.g, biome.color.b, unlocked ? 26 : 10), 10);
            const chipW = chip.getComponent(UITransform)!.width;
            chip.setPosition(-cellW / 2 + 12 + chipW / 2, -cellH / 2 + 22, 0);

            const idx = i;
            T.attachPress(card, () => {
                if (!unlocked) {
                    UITweens.shakeX(card, 6, 0.25);
                    UITweens.sfx('thud');
                    this._showToast(`Clear Stage ${stageId - 1} to unlock Stage ${stageId}!`);
                    return;
                }
                this._callbacks?.onSelectStage(idx);
            }, { scale: 0.97 });

            // ▶ replay-example button on cleared stages (GameScene.exampleStageMode via callback)
            if (passed) {
                const rep = T.node(card, 'ReplayBtn', 34, 34, cellW / 2 - 24, -cellH / 2 + 24);
                rep.addComponent(BlockInputEvents);
                const rg = rep.addComponent(Graphics);
                T.drawCard(rg, 34, 34, { r: 17, fill: T.GOLD, stroke: null });
                rg.fillColor = T.INK_ON_GOLD;
                rg.moveTo(-4, 7);
                rg.lineTo(-4, -7);
                rg.lineTo(8, 0);
                rg.close();
                rg.fill();
                T.attachPress(rep, () => this._callbacks?.onReplayStage(stageId, idx));
            }
        }
        return panel;
    }
}
