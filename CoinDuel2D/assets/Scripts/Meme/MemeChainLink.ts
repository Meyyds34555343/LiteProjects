import {
    _decorator, AudioClip, Color, Component, director, Graphics, Label, Node, resources, Tween, UITransform, Vec2, Vec3,
} from 'cc';
import { UIManager } from '../UIManager';
import { JuiceKit } from '../UI/JuiceKit';
import type { GameLogic } from '../GameLogic';
import { CoinController } from '../CoinController';
import { BombCoinMarker } from '../BombCoinMarker';
import { FakeCoinDecoy } from '../FakeCoinDecoy';
import { SoundManager } from '../SoundManager';
import { Haptics } from '../UI/Haptics';
import { SketchDraw, SKETCH_INK, SKETCH_YELLOW } from '../UI/SketchDraw';
import {
    ChainStep, findLinkChain, getMemeLinkProfile, isCoinInLinkShape, LinkableCoin, MemeLinkProfile,
} from './MemeLinkConfig';
import { VaultProgress } from '../Meta/VaultProgress';

const { ccclass } = _decorator;

interface CoinLinkMeta {
    memeId: string | null;
    colorIdx: number;
    profile: MemeLinkProfile;
}

type CoinWithLink = Node & {
    __memeLink?: CoinLinkMeta;
    __dvdColorIndex?: number;
    __memeId?: string;
};

export interface ChainResolveCallbacks {
    /** Called for each coin eliminated in the chain (including the struck anchor coin). */
    onCoinEliminated?: (coin: Node, stepIndex: number, totalSteps: number) => void;
    /** Called once all matched coins have shattered together (or immediately if no match formed). */
    onComplete: (eliminatedCount: number) => void;
}

/**
 * Post-hit Shape-Based "消消乐" Chain Strike controller.
 *
 * Rule (no rotation required!):
 *  1. Player fires coin A into coin B (1-coin hit).
 *  2. Coin A is eaten first.
 *  3. Post-hit check around coin B using B's search shape (`circle` / `rect` / `cross` / `diamond`):
 *     collects ALL reachable matching coins and shatters them TOGETHER on the exact same frame
 *     into a crisp Bubble-Storm droplet burst!
 */
@ccclass('MemeChainLink')
export class MemeChainLink extends Component {
    private static _instance: MemeChainLink | null = null;
    private static _visible: boolean = true;

    private _gl: GameLogic | null = null;
    private _overlayGfx: Graphics | null = null;
    private _beamGfx: Graphics | null = null;
    private _readyBadge: Node | null = null;
    private _readyLabel: Label | null = null;
    private _pulseTime = 0;
    private _activeBeams: { x0: number; y0: number; x1: number; y1: number; color: Color; ttl: number; maxTtl: number }[] = [];
    private _rings: { x: number; y: number; r0: number; r1: number; color: Color; ttl: number; maxTtl: number }[] = [];
    private _droplets: { x: number; y: number; vx: number; vy: number; r: number; color: Color; ttl: number; maxTtl: number }[] = [];
    private _cascadeToken = 0;
    private _isCascading = false;
    private _aimPreview: { shooter: Node; x: number; y: number; showZoneShapes?: boolean } | null = null;
    private _boostMult = 1.0;
    private _chainComboStreak = 0;
    /** Snapshot of linked coins at the exact moment of impact, before knockback pushes them apart. */
    private _impactCapture: { anchor: Node; coins: Node[] } | null = null;

    public static get instance(): MemeChainLink | null {
        return MemeChainLink._instance?.isValid ? MemeChainLink._instance : null;
    }

    /** Temporarily scale Chain Strike search shapes (e.g. +35% from Level Mode BOOST ability). */
    public setBoostMultiplier(mult: number): void {
        this._boostMult = Math.max(1.0, Math.min(2.0, mult || 1.0));
    }

    public get isCascading(): boolean {
        return this._isCascading;
    }

    /** Live aim-time preview: highlight valid targets with a soft pulse (full zone shapes only when SCAN is ON). */
    public setAimPreview(
        shooter: Node | null | undefined,
        x: number,
        y: number,
        _rad?: number,
        showZoneShapes = false,
    ): void {
        if (!shooter?.isValid) {
            this._aimPreview = null;
            return;
        }
        this._aimPreview = { shooter, x, y, showZoneShapes };
    }

    public clearAimPreview(): void {
        this._aimPreview = null;
    }

    /** Toggle preview visibility (hidden during Ladder tutorial demos). */
    public static setVisible(visible: boolean): void {
        MemeChainLink._visible = visible;
        const inst = MemeChainLink._instance;
        if (inst?.isValid && !visible) {
            inst._overlayGfx?.clear();
            if (inst._readyBadge?.isValid) inst._readyBadge.active = false;
        }
    }

    /** Ensure a MemeChainLink overlay is attached to `gl.coinGroup`. */
    public static attach(gl: GameLogic): MemeChainLink | null {
        const group = gl?.coinGroup;
        if (!group?.isValid) return null;

        let host = group.getChildByName('MemeChainLinkLayer');
        if (!host) {
            host = new Node('MemeChainLinkLayer');
            host.layer = group.layer;
            group.addChild(host);
            host.addComponent(UITransform).setContentSize(gl.tableWidth || 1280, gl.tableHeight || 720);
        }
        const comp = host.getComponent(MemeChainLink) ?? host.addComponent(MemeChainLink);
        comp._gl = gl;
        return comp;
    }

    /** Tag a coin with its memeId and/or colorIdx so its search shape (`circle`/`rect`/`cross`/`diamond`) is set. */
    public static tagCoin(coin: Node | null | undefined, memeId?: string | null, colorIdx?: number): void {
        if (!coin?.isValid) return;
        const c = coin as CoinWithLink;
        if (memeId !== undefined) c.__memeId = memeId || undefined;
        const resolvedMeme = c.__memeId ?? null;
        const resolvedColor = typeof colorIdx === 'number'
            ? colorIdx
            : (typeof c.__dvdColorIndex === 'number' ? c.__dvdColorIndex : 0);
        c.__memeLink = {
            memeId: resolvedMeme,
            colorIdx: resolvedColor,
            profile: getMemeLinkProfile(resolvedMeme, resolvedColor),
        };
    }

    /** No-op kept for backwards compatibility (shapes no longer depend on coin rotation). */
    public static setFacing(_coin: Node | null | undefined, _vx: number, _vy: number): void {
        /* Shape-based chain detection does not depend on coin rotation. */
    }

    protected onLoad(): void {
        MemeChainLink._instance = this;
        // Warm the Coin Strike stinger so the first DUANG! is never late.
        if (!MemeChainLink._duangClip && !MemeChainLink._duangLoading) {
            MemeChainLink._duangLoading = true;
            resources.load('sounds/chain_duang', AudioClip, (err, c) => {
                MemeChainLink._duangLoading = false;
                if (!err && c) MemeChainLink._duangClip = c;
            });
        }
        const arrowNode = new Node('ChainShapes');
        arrowNode.layer = this.node.layer;
        this.node.addChild(arrowNode);
        this._overlayGfx = arrowNode.addComponent(Graphics);

        const beamNode = new Node('ChainBeams');
        beamNode.layer = this.node.layer;
        this.node.addChild(beamNode);
        this._beamGfx = beamNode.addComponent(Graphics);

        // Sleek dark obsidian & gold pill sign ("⚡ CHAIN ×2", "⚡ FULL CLEAR") over linked clusters
        const badge = new Node('ChainReadyBadge');
        badge.layer = this.node.layer;
        this.node.addChild(badge);
        const bw = 122;
        const bh = 26;
        badge.addComponent(UITransform).setContentSize(bw, bh);
        badge.angle = 0;
        const bg = badge.addComponent(Graphics);
        bg.fillColor = new Color(15, 15, 18, 224);
        bg.roundRect(-bw / 2, -bh / 2, bw, bh, 13);
        bg.fill();
        bg.strokeColor = new Color(230, 168, 23, 220);
        bg.lineWidth = 1.4;
        bg.roundRect(-bw / 2, -bh / 2, bw, bh, 13);
        bg.stroke();
        const txtNode = new Node('Txt');
        txtNode.layer = badge.layer;
        badge.addChild(txtNode);
        txtNode.addComponent(UITransform).setContentSize(bw - 8, bh);
        const lbl = txtNode.addComponent(Label);
        lbl.useSystemFont = true;
        lbl.fontFamily = 'Menlo, Consolas, monospace';
        lbl.isBold = true;
        lbl.fontSize = 12;
        lbl.lineHeight = 16;
        lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
        lbl.color = new Color(255, 214, 72, 255);
        lbl.enableOutline = false;
        badge.active = false;
        this._readyBadge = badge;
        this._readyLabel = lbl;
    }

    protected onDestroy(): void {
        if (MemeChainLink._instance === this) MemeChainLink._instance = null;
        this._cascadeToken++;
        this._isCascading = false;
        this._activeBeams.length = 0;
        this._rings.length = 0;
        this._droplets.length = 0;
        this._aimPreview = null;
        this._gl = null;
    }

    public cancelCascade(): void {
        this._cascadeToken++;
        this._isCascading = false;
        this._chainComboStreak = 0;
        this._impactCapture = null;
        this.unscheduleAllCallbacks();
        this._activeBeams.length = 0;
        this._rings.length = 0;
        this._droplets.length = 0;
        this._beamGfx?.clear();
    }

    /** Clear any previous shot's impact capture when a new shot is launched. */
    public clearImpactCapture(): void {
        this._impactCapture = null;
    }

    /**
     * Capture the chain cluster around `anchor` at the exact moment of impact (before physics
     * knockback pushes `anchor` away from the coins that were showing "CHAIN ×N!").
     */
    public captureImpactChain(anchor: Node | null | undefined, eatenShotCoin?: Node | null): void {
        this._impactCapture = null;
        if (!this._gl?.isValid || !anchor?.isValid || !anchor.active) return;
        const { list, nodeById, anchorId } = this._collectLinkables(anchor, eatenShotCoin);
        if (anchorId < 0 || list.length < 2) return;
        const steps = findLinkChain(list, anchorId);
        if (steps.length === 0) return;

        const coins: Node[] = [anchor];
        const seen = new Set<Node>([anchor]);
        for (const st of steps) {
            const n = nodeById.get(st.toId);
            if (n?.isValid && n.active && !seen.has(n)) {
                seen.add(n);
                coins.push(n);
            }
        }
        if (coins.length >= 2) {
            this._impactCapture = { anchor, coins };
        }
    }

    /** Return still-valid coins from `_impactCapture` matching `anchor` (excluding `eatenShotCoin`). */
    private _getValidImpactCapture(anchor: Node, eatenShotCoin?: Node | null): Node[] {
        const cap = this._impactCapture;
        if (!cap || cap.anchor !== anchor) return [];
        const out: Node[] = [];
        for (const n of cap.coins) {
            if (!n?.isValid || !n.active || n === eatenShotCoin) continue;
            const ctrl = n.getComponent(CoinController);
            if (!ctrl || ctrl.isKnockingOut) continue;
            out.push(n);
        }
        return out.length >= 2 ? out : [];
    }

    /**
     * Post-hit check: excluding the already-eaten `eatenShotCoin`, does `anchor` (the struck coin)
     * have any matching coins inside its search shape (`circle` / `rect` / `cross` / `diamond`),
     * either at its settled position OR captured at the exact moment of impact before knockback?
     */
    public hasChain(anchor: Node | null | undefined, eatenShotCoin?: Node | null): boolean {
        if (!this._gl?.isValid || !anchor?.isValid || !anchor.active) return false;
        const { list, anchorId } = this._collectLinkables(anchor, eatenShotCoin);
        if (anchorId >= 0 && list.length >= 2 && findLinkChain(list, anchorId).length > 0) {
            return true;
        }
        return this._getValidImpactCapture(anchor, eatenShotCoin).length >= 2;
    }

    /**
     * Post-hit shape-based shatter:
     *  1. First eats `eatenShotCoin` (the fired coin).
     *  2. Checks `anchor` (the struck coin) at its settled position AND compares with the
     *     pre-knockback impact capture, using whichever chain clears more coins!
     *  3. Shatters `anchor` + every matched coin TOGETHER on the exact same frame!
     */
    public resolveFromAnchor(
        anchor: Node | null | undefined,
        cb: ChainResolveCallbacks,
        eatenShotCoin?: Node | null,
    ): void {
        const gl = this._gl;
        if (!gl?.isValid || !gl.coinGroup?.isValid || !anchor?.isValid || !anchor.active) {
            this._impactCapture = null;
            cb.onComplete(0);
            return;
        }

        // Exclude the eaten shot coin from the post-hit shape search
        const { list, nodeById, anchorId } = this._collectLinkables(anchor, eatenShotCoin);
        const liveSteps = (anchorId >= 0 && list.length >= 2) ? findLinkChain(list, anchorId) : [];
        const liveCoins: Node[] = [];
        if (liveSteps.length > 0) {
            const seen = new Set<Node>([anchor]);
            liveCoins.push(anchor);
            for (const st of liveSteps) {
                const n = nodeById.get(st.toId);
                if (n?.isValid && n.active && !seen.has(n)) {
                    seen.add(n);
                    liveCoins.push(n);
                }
            }
        }

        const capturedCoins = this._getValidImpactCapture(anchor, eatenShotCoin);
        this._impactCapture = null;

        // Pick whichever chain is larger: post-settlement (rewards knocking into a bigger cluster)
        // OR impact-moment capture (guarantees a promised CHAIN ×N! still fires even after knockback).
        const useCaptured = capturedCoins.length > liveCoins.length;
        const chainCoins = useCaptured ? capturedCoins : liveCoins;
        if (chainCoins.length < 2) {
            cb.onComplete(0);
            return;
        }

        this._cascadeToken++;
        const anchorMeta = (anchor as CoinWithLink).__memeLink;
        const primaryCol = this._paletteColorFor(anchorMeta);

        // 1. Eat the fired shot coin first if still alive
        if (eatenShotCoin?.isValid && eatenShotCoin.active && eatenShotCoin !== anchor) {
            this._spawnShatterBurst(eatenShotCoin.position.x, eatenShotCoin.position.y, primaryCol, 16);
            Tween.stopAllByTarget(eatenShotCoin);
            eatenShotCoin.active = false;
            eatenShotCoin.removeFromParent();
            eatenShotCoin.destroy();
        }

        const total = chainCoins.length;

        // Crisp connecting flash lines (fade cleanly in 0.34s)
        if (!useCaptured) {
            for (const st of liveSteps) {
                this._activeBeams.push({
                    x0: st.fromX, y0: st.fromY, x1: st.toX, y1: st.toY,
                    color: primaryCol,
                    ttl: 0.34,
                    maxTtl: 0.34,
                });
            }
        } else {
            for (let i = 1; i < chainCoins.length; i++) {
                const prev = chainCoins[i - 1];
                const cur = chainCoins[i];
                this._activeBeams.push({
                    x0: prev.position.x, y0: prev.position.y,
                    x1: cur.position.x, y1: cur.position.y,
                    color: primaryCol,
                    ttl: 0.34,
                    maxTtl: 0.34,
                });
            }
        }

        // 3. Shatter ALL matched coins together on the exact same frame!
        let poppedCount = 0;
        for (const target of chainCoins) {
            if (!target?.isValid || !target.active) continue;
            const tx = target.position.x;
            const ty = target.position.y;
            const col = this._paletteColorFor((target as CoinWithLink).__memeLink) ?? primaryCol;
            poppedCount++;

            this._spawnShatterBurst(tx, ty, col, 34);
            cb.onCoinEliminated?.(target, poppedCount, total);

            if (target.isValid) {
                Tween.stopAllByTarget(target);
                target.active = false;
                target.removeFromParent();
                target.destroy();
            }
        }

        this._overlayGfx?.clear();
        if (this._readyBadge?.isValid) this._readyBadge.active = false;

        if (poppedCount > 0) {
            // Signature Coin Strike "DUANG!" + sleek HUD Chain Reaction Sign
            MemeChainLink._playDuang(Math.min(1.35, 1 + Math.max(0, poppedCount - 2) * 0.06));
            if (poppedCount >= 2) {
                director.getScene()?.getComponentInChildren(UIManager)?.showChainReactionSign(poppedCount);
            }
            if (gl.coinGroup?.isValid && anchor?.isValid) {
                JuiceKit.caption(gl.coinGroup, new Vec3(anchor.position.x, anchor.position.y + 46, 0), `⚡ CHAIN ×${poppedCount}!`, new Color(255, 210, 60, 255), 38, true);
            }
            // Escalating pentatonic harmonic chime chord across consecutive CHAIN combos!
            const streakBoost = Math.pow(2, Math.min(6, this._chainComboStreak) / 12);
            this._chainComboStreak++;
            const pentatonic = [1.0, 1.122, 1.26, 1.498, 1.682, 2.0];
            const pops = Math.min(5, poppedCount);
            SoundManager.instance?.playCollisionCoin(pentatonic[0] * streakBoost);
            for (let k = 1; k < pops; k++) {
                const pitch = pentatonic[k % pentatonic.length] * streakBoost;
                this.scheduleOnce(() => {
                    if (this.isValid) SoundManager.instance?.playCollisionCoin(pitch);
                }, k * 0.036);
            }
            Haptics.combo(Math.min(5, poppedCount));
            gl.hitEffectManager?.shakeCamera(0.11, new Vec2(0, 1), Math.min(14, 6 + poppedCount * 1.4));
        }

        cb.onComplete(poppedCount);
    }

    private static _duangClip: AudioClip | null = null;
    private static _duangLoading = false;

    /** Load (once) and play the Coin Strike "duang" stinger. */
    private static _playDuang(pitch = 1): void {
        const clip = MemeChainLink._duangClip;
        if (clip) {
            SoundManager.instance?.playClip(clip, pitch);
            return;
        }
        if (MemeChainLink._duangLoading) return;
        MemeChainLink._duangLoading = true;
        resources.load('sounds/chain_duang', AudioClip, (err, c) => {
            MemeChainLink._duangLoading = false;
            if (err || !c) return;
            MemeChainLink._duangClip = c;
            SoundManager.instance?.playClip(c, pitch);
        });
    }

    private _paletteColorFor(meta?: CoinLinkMeta): Color {
        const idx = meta?.colorIdx ?? 0;
        const vivid = [
            new Color(235, 58, 52, 255),   // crisp red
            new Color(44, 134, 242, 255),  // crisp blue
            new Color(52, 198, 72, 255),   // crisp green
            new Color(248, 192, 36, 255),  // crisp gold
        ];
        return vivid[Math.abs(idx) % vivid.length];
    }

    private _spawnShatterBurst(x: number, y: number, color: Color, count: number): void {
        // Double expanding Bubble-Storm splash shockwave rings
        this._rings.push({
            x, y,
            r0: 18,
            r1: 86,
            color,
            ttl: 0.36,
            maxTtl: 0.36,
        });
        this._rings.push({
            x, y,
            r0: 10,
            r1: 58,
            color: new Color(255, 255, 255, 255),
            ttl: 0.24,
            maxTtl: 0.24,
        });
        const highlight = new Color(
            Math.min(255, color.r + 75),
            Math.min(255, color.g + 75),
            Math.min(255, color.b + 75),
            255,
        );
        for (let i = 0; i < count; i++) {
            const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
            const spd = 170 + Math.random() * 410;
            const ttl = 0.40 + Math.random() * 0.28;
            this._droplets.push({
                x: x + Math.cos(ang) * (4 + Math.random() * 14),
                y: y + Math.sin(ang) * (4 + Math.random() * 14),
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                r: 4.0 + Math.random() * 5.2,
                color: i % 4 === 0 ? highlight : color,
                ttl,
                maxTtl: ttl,
            });
        }
    }

    protected update(dt: number): void {
        const gl = this._gl;
        if (!gl?.isValid || !gl.coinGroup?.isValid) return;
        const safeDt = Math.min(dt, 0.05);
        this._pulseTime += safeDt;

        const group = gl.coinGroup;
        if (this.node.parent === group) {
            const topIdx = group.children.length - 1;
            if (this.node.getSiblingIndex() !== topIdx) {
                this.node.setSiblingIndex(topIdx);
            }
        }

        if (gl.isAnimating) {
            // Never let a stale aim preview linger across shots or AI turns.
            this._aimPreview = null;
        }
        if (MemeChainLink._visible && !this._isCascading && !gl.isAnimating) {
            this._drawShapesAndPreviews();
        } else {
            this._overlayGfx?.clear();
            if (this._readyBadge?.isValid) this._readyBadge.active = false;
        }
        this._drawActiveBeams(safeDt);
    }

    private _collectLinkables(anchor?: Node | null, exclude?: Node | null): {
        list: LinkableCoin[];
        nodeById: Map<number, Node>;
        anchorId: number;
    } {
        const list: LinkableCoin[] = [];
        const nodeById = new Map<number, Node>();
        let anchorId = -1;
        const group = this._gl?.coinGroup;
        if (!group?.isValid) return { list, nodeById, anchorId };

        let nextId = 0;
        for (const child of group.children) {
            if (!child?.isValid || !child.active || child === exclude) continue;
            const ctrl = child.getComponent(CoinController);
            if (!ctrl || ctrl.isKnockingOut) continue;
            if (child.getComponent(BombCoinMarker) || child.getComponent(FakeCoinDecoy)) continue;
            const c = child as CoinWithLink;
            if (!c.__memeLink) MemeChainLink.tagCoin(child);
            const meta = c.__memeLink!;
            const matchKey = meta.memeId ? `m:${meta.memeId}` : `c:${meta.colorIdx}`;
            const id = nextId++;
            if (anchor && child === anchor) anchorId = id;
            nodeById.set(id, child);
            const baseProfile = meta.profile;
            const bm = this._boostMult * VaultProgress.getChainRadiusMultiplier();
            const effectiveProfile = bm > 1.001
                ? {
                    ...baseProfile,
                    radius: Math.round(baseProfile.radius * bm),
                    halfW: Math.round(baseProfile.halfW * bm),
                    halfH: Math.round(baseProfile.halfH * bm),
                }
                : baseProfile;
            list.push({
                id,
                x: child.position.x,
                y: child.position.y,
                matchKey,
                profile: effectiveProfile,
            });
        }
        return { list, nodeById, anchorId };
    }

    /** Draw subtle search-shape zones (`circle`/`rect`/`cross`/`diamond`) + marching link connectors. */
    private _drawShapesAndPreviews(): void {
        const g = this._overlayGfx;
        if (!g?.isValid) return;
        g.clear();

        // Exclude the shooter coin that will be eaten first (either currently aiming or sole locked shooter)
        const ap = this._aimPreview;
        let eatenShooter: Node | null = ap?.shooter ?? null;
        if (!eatenShooter && this._gl?.coinGroup?.isValid) {
            let allowedCount = 0;
            let soleAllowed: Node | null = null;
            for (const ch of this._gl.coinGroup.children) {
                if (!ch?.isValid || !ch.active) continue;
                const ctrl = ch.getComponent(CoinController);
                if (ctrl?.allowedOperation && !ctrl.isKnockingOut) {
                    allowedCount++;
                    soleAllowed = ch;
                }
            }
            if (allowedCount === 1) eatenShooter = soleAllowed;
        }
        const { list, nodeById } = this._collectLinkables(null, eatenShooter);
        if (list.length === 0) {
            if (this._readyBadge?.isValid) this._readyBadge.active = false;
            return;
        }

        const pulse = 0.5 + 0.5 * Math.sin(this._pulseTime * 6.0);
        const linkedIds = new Set<number>();
        const drawnPairs = new Set<string>();
        let bestChainCount = 0;
        let bestBadgeX = 0;
        let bestBadgeY = 0;

        // 0. If aiming near a target coin, draw THAT coin's exact search shape (`circle`/`rect`/`cross`/`diamond`)
        //    and show the badge strictly for what hitting THAT aimed coin will chain!
        //    When aiming into open space (not near any target yet), keep showing the board's best ready chain.
        const isAiming = !!(ap && ap.shooter?.isValid);
        let aimedAtTarget = false;
        if (isAiming && ap) {
            let nearest: LinkableCoin | null = null;
            let nearestDist = 96;
            for (const c of list) {
                const d = Math.hypot(c.x - ap.x, c.y - ap.y);
                if (d < nearestDist) {
                    nearestDist = d;
                    nearest = c;
                }
            }
            if (nearest) {
                aimedAtTarget = true;
                if (ap.showZoneShapes) {
                    this._drawSearchShapeOutline(g, nearest, pulse);
                } else {
                    // Clean soft target pulse ring without cluttering the board with giant overlapping zone circles.
                    const r = 36 + pulse * 4;
                    g.strokeColor = new Color(34, 197, 94, Math.round(145 + pulse * 85));
                    g.lineWidth = 3.0;
                    g.circle(nearest.x, nearest.y, r);
                    g.stroke();
                }
                const aimSteps = findLinkChain(list, nearest.id);
                if (aimSteps.length > 0) {
                    bestChainCount = aimSteps.length + 1;
                    bestBadgeX = nearest.x;
                    bestBadgeY = nearest.y + 36;
                }
            }
        }

        // 1. Marching connectors between all currently shape-linked matching coins
        const marchOffset = (this._pulseTime * 48) % 24;
        for (const a of list) {
            if (!aimedAtTarget) {
                const chainSteps = findLinkChain(list, a.id);
                // On Shot 1 when no shooter is locked yet, if EVERY coin on the board is inside this
                // one cluster, whichever coin the player flicks gets eaten first (so max chain = N-1).
                const rawCount = chainSteps.length > 0 ? chainSteps.length + 1 : 0;
                const adjCount = (!eatenShooter && rawCount >= list.length) ? Math.max(0, rawCount - 1) : rawCount;
                if (adjCount >= 2 && adjCount > bestChainCount) {
                    bestChainCount = adjCount;
                    bestBadgeX = (a.x + chainSteps[0].toX) * 0.5;
                    bestBadgeY = (a.y + chainSteps[0].toY) * 0.5 + 30;
                }
            }
            for (const b of list) {
                if (!isCoinInLinkShape(a, b)) continue;
                linkedIds.add(a.id);
                linkedIds.add(b.id);
                const pairKey = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
                if (drawnPairs.has(pairKey)) continue;
                drawnPairs.add(pairKey);

                const col = a.profile.accent;
                g.strokeColor = new Color(SKETCH_INK.r, SKETCH_INK.g, SKETCH_INK.b, Math.round(125 + pulse * 65));
                g.lineWidth = 5.6;
                this._drawDashedLine(g, a.x, a.y, b.x, b.y, 12, 10, marchOffset);
                g.stroke();

                g.strokeColor = new Color(col.r, col.g, col.b, Math.round(205 + pulse * 45));
                g.lineWidth = 3.2;
                this._drawDashedLine(g, a.x, a.y, b.x, b.y, 12, 10, marchOffset);
                g.stroke();
            }
        }

        // 2. Minimal Candy Crush-style shape pip on each coin's rim + pulsing ring when linked
        for (const c of list) {
            const node = nodeById.get(c.id);
            const ut = node?.getComponent(UITransform);
            const r = ut && ut.width > 0 ? Math.min(ut.width, ut.height) / 2 : (this._gl?.coinRadius ?? 24);

            // Tiny iconic shape pip on bottom-right rim (○ circle / ▬ row / + cross / ◇ diamond)
            this._drawShapePip(g, c.x + r * 0.72, c.y - r * 0.72, c.profile);

            if (!linkedIds.has(c.id)) continue;
            const ringR = r + 5 + pulse * 3.0;

            g.strokeColor = new Color(SKETCH_INK.r, SKETCH_INK.g, SKETCH_INK.b, 165);
            g.lineWidth = 4.4;
            g.circle(c.x, c.y, ringR);
            g.stroke();

            g.strokeColor = new Color(SKETCH_YELLOW.r, SKETCH_YELLOW.g, SKETCH_YELLOW.b, 245);
            g.lineWidth = 2.6;
            g.circle(c.x, c.y, ringR);
            g.stroke();
        }

        // 3. Floating "CHAIN ×N!" / "FULL CLEAR!!" badge clamped cleanly inside the table bounds
        if (this._readyBadge?.isValid && this._readyLabel?.isValid) {
            if (bestChainCount >= 2) {
                const gl = this._gl;
                const maxX = gl ? Math.max(80, gl.tableWidth / 2 - gl.wallThickness - 78) : 480;
                const maxY = gl ? Math.max(40, gl.tableHeight / 2 - gl.wallThickness - 28) : 240;
                const bx = Math.max(-maxX, Math.min(maxX, bestBadgeX));
                const by = Math.max(-maxY, Math.min(maxY, bestBadgeY + Math.sin(this._pulseTime * 5) * 3));
                this._readyBadge.active = true;
                this._readyBadge.setPosition(bx, by, 0);
                const s = 0.96 + pulse * 0.08;
                this._readyBadge.setScale(s, s, 1);
                this._readyLabel.string = bestChainCount >= list.length
                    ? '⚡ FULL CLEAR'
                    : `⚡ CHAIN ×${bestChainCount}`;
                this._readyLabel.color = bestChainCount >= list.length
                    ? new Color(255, 232, 120, 255)
                    : new Color(255, 214, 72, 255);
            } else {
                this._readyBadge.active = false;
            }
        }
    }

    /** Draw a tiny iconic shape pip (○ / ▬ / + / ◇) on a coin's rim so players read clear patterns instantly. */
    private _drawShapePip(g: Graphics, px: number, py: number, p: MemeLinkProfile): void {
        // Warm cream badge backing + espresso ink rim
        g.fillColor = new Color(250, 245, 230, 235);
        g.circle(px, py, 8.5);
        g.fill();
        g.strokeColor = SKETCH_INK;
        g.lineWidth = 1.6;
        g.circle(px, py, 8.5);
        g.stroke();

        // Crisp color-coded shape glyph inside
        g.strokeColor = new Color(p.accent.r, p.accent.g, p.accent.b, 255);
        g.fillColor = new Color(p.accent.r, p.accent.g, p.accent.b, 255);
        g.lineWidth = 2.0;
        if (p.shape === 'circle') {
            g.circle(px, py, 3.8);
            g.stroke();
        } else if (p.shape === 'rect') {
            g.rect(px - 4.6, py - 2.0, 9.2, 4.0);
            g.fill();
        } else if (p.shape === 'cross') {
            g.moveTo(px - 4.5, py);
            g.lineTo(px + 4.5, py);
            g.moveTo(px, py - 4.5);
            g.lineTo(px, py + 4.5);
            g.stroke();
        } else {
            g.moveTo(px, py + 4.8);
            g.lineTo(px + 4.8, py);
            g.lineTo(px, py - 4.8);
            g.lineTo(px - 4.8, py);
            g.close();
            g.fill();
        }
    }

    /** Draw a coin's search shape (`circle` / `rect` / `cross` / `diamond`) while aiming at it. */
    private _drawSearchShapeOutline(g: Graphics, c: LinkableCoin, pulse: number): void {
        const p = c.profile;
        const fillAlpha = Math.round(24 + pulse * 18);
        const strokeAlpha = Math.round(140 + pulse * 70);
        g.fillColor = new Color(p.accent.r, p.accent.g, p.accent.b, fillAlpha);
        g.strokeColor = new Color(p.accent.r, p.accent.g, p.accent.b, strokeAlpha);
        g.lineWidth = 2.4;

        if (p.shape === 'circle') {
            g.circle(c.x, c.y, p.radius);
            g.fill();
            g.circle(c.x, c.y, p.radius);
            g.stroke();
        } else if (p.shape === 'rect') {
            g.rect(c.x - p.halfW, c.y - p.halfH, p.halfW * 2, p.halfH * 2);
            g.fill();
            g.rect(c.x - p.halfW, c.y - p.halfH, p.halfW * 2, p.halfH * 2);
            g.stroke();
        } else if (p.shape === 'cross') {
            g.rect(c.x - p.halfW, c.y - p.halfH, p.halfW * 2, p.halfH * 2);
            g.rect(c.x - p.halfH, c.y - p.halfW, p.halfH * 2, p.halfW * 2);
            g.fill();
            g.rect(c.x - p.halfW, c.y - p.halfH, p.halfW * 2, p.halfH * 2);
            g.stroke();
            g.rect(c.x - p.halfH, c.y - p.halfW, p.halfH * 2, p.halfW * 2);
            g.stroke();
        } else {
            // diamond
            g.moveTo(c.x, c.y + p.radius);
            g.lineTo(c.x + p.radius, c.y);
            g.lineTo(c.x, c.y - p.radius);
            g.lineTo(c.x - p.radius, c.y);
            g.close();
            g.fill();
            g.moveTo(c.x, c.y + p.radius);
            g.lineTo(c.x + p.radius, c.y);
            g.lineTo(c.x, c.y - p.radius);
            g.lineTo(c.x - p.radius, c.y);
            g.close();
            g.stroke();
        }
    }

    private _drawActiveBeams(dt: number): void {
        const g = this._beamGfx;
        if (!g?.isValid) return;
        g.clear();
        if (this._activeBeams.length === 0 && this._rings.length === 0 && this._droplets.length === 0) return;

        for (let i = this._activeBeams.length - 1; i >= 0; i--) {
            const b = this._activeBeams[i];
            b.ttl -= dt;
            if (b.ttl <= 0) {
                this._activeBeams.splice(i, 1);
                continue;
            }
            const t = b.ttl / b.maxTtl;
            g.strokeColor = new Color(b.color.r, b.color.g, b.color.b, Math.round(220 * t));
            g.lineWidth = 5 * t + 1;
            g.moveTo(b.x0, b.y0);
            g.lineTo(b.x1, b.y1);
            g.stroke();
        }

        for (let i = this._rings.length - 1; i >= 0; i--) {
            const rg = this._rings[i];
            rg.ttl -= dt;
            if (rg.ttl <= 0) {
                this._rings.splice(i, 1);
                continue;
            }
            const p = 1 - rg.ttl / rg.maxTtl;
            const ease = 1 - (1 - p) * (1 - p);
            const rad = rg.r0 + (rg.r1 - rg.r0) * ease;
            const alpha = Math.round(230 * (1 - p));
            g.strokeColor = new Color(rg.color.r, rg.color.g, rg.color.b, alpha);
            g.lineWidth = 4.5 * (1 - p) + 1;
            g.circle(rg.x, rg.y, rad);
            g.stroke();
        }

        for (let i = this._droplets.length - 1; i >= 0; i--) {
            const d = this._droplets[i];
            d.ttl -= dt;
            if (d.ttl <= 0) {
                this._droplets.splice(i, 1);
                continue;
            }
            d.x += d.vx * dt;
            d.y += d.vy * dt;
            d.vx *= 0.90;
            d.vy = d.vy * 0.90 - 260 * dt;
            const life = d.ttl / d.maxTtl;
            const rad = d.r * (0.35 + 0.65 * life);
            const alpha = Math.round(255 * Math.min(1, life * 1.4));
            g.fillColor = new Color(d.color.r, d.color.g, d.color.b, alpha);
            g.circle(d.x, d.y, rad);
            g.fill();
        }
    }

    private _drawDashedLine(
        g: Graphics,
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        dash: number,
        gap: number,
        offset = 0,
    ): void {
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        if (len < 1) return;
        const ux = dx / len;
        const uy = dy / len;
        const period = dash + gap;
        let d = (offset % period) - period;
        while (d < len) {
            const start = Math.max(0, d);
            const end = Math.min(len, d + dash);
            if (end > start) {
                g.moveTo(x0 + ux * start, y0 + uy * start);
                g.lineTo(x0 + ux * end, y0 + uy * end);
            }
            d += period;
        }
    }
}
