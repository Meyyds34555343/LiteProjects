import { Color, Component, Graphics, Node, Rect, Size, Sprite, SpriteFrame, UITransform, Vec3, _decorator } from 'cc';
import { KidArt } from './KidArt';

const { ccclass } = _decorator;

/** Crisp anime flipbook frame step (~10 FPS for speed lines). */
const FRAME_DT = 0.1;

interface SheetSpec {
    path: string;
    cols: number;
    rows: number;
}

const SHEET_PARALLEL: SheetSpec = { path: 'textures/vfx/speed_parallel_5x2', cols: 5, rows: 2 };

@ccclass('DustLaunchBurstRunner')
class DustLaunchBurstRunner extends Component {
    private _gfx: Graphics | null = null;
    private _elapsed = 0;
    private _dur = 0.26;
    private _onDone: ((node: Node) => void) | null = null;

    public init(gfx: Graphics, dur = 0.26, onDone?: (node: Node) => void): void {
        this._gfx = gfx;
        this._elapsed = 0;
        this._dur = dur;
        this._onDone = onDone ?? null;
        this._render(0);
    }

    private _render(t01: number): void {
        const g = this._gfx;
        if (!g?.isValid) return;
        g.clear();
        const ease = 1 - Math.pow(1 - t01, 2.4);
        const fade = Math.max(0, 1 - t01);
        const ringR = 24 + ease * 58;

        // Expanding circular shockwave ring (zero square clipping)
        g.strokeColor = new Color(255, 245, 210, Math.round(fade * 210));
        g.lineWidth = Math.max(1, 3.6 * fade);
        g.circle(0, 0, ringR);
        g.stroke();

        // 12 tapered radial starburst rays inside a pure circular envelope
        const rayCount = 12;
        const innerR = 20 + ease * 26;
        const outerBase = 36 + ease * 46;
        g.fillColor = new Color(255, 232, 130, Math.round(fade * 200));
        for (let i = 0; i < rayCount; i++) {
            const ang = (i / rayCount) * Math.PI * 2;
            const lenMul = (i % 2 === 0) ? 1.0 : 0.72;
            const outerR = innerR + (outerBase - innerR) * lenMul;
            const halfW = 0.065 * fade;
            g.moveTo(Math.cos(ang - halfW) * innerR, Math.sin(ang - halfW) * innerR);
            g.lineTo(Math.cos(ang) * outerR, Math.sin(ang) * outerR);
            g.lineTo(Math.cos(ang + halfW) * innerR, Math.sin(ang + halfW) * innerR);
            g.close();
            g.fill();
        }
    }

    update(dt: number): void {
        this._elapsed += dt;
        const t01 = Math.min(1, this._elapsed / this._dur);
        if (t01 >= 1) {
            this._gfx?.clear();
            if (this._onDone) this._onDone(this.node);
            else this.node.destroy();
            return;
        }
        this._render(t01);
    }
}

/**
 * Renders circular, unclipped drag/launch speed VFX + flying parallel speed lines:
 * - Dragging: procedural circular concentric ripples (plus tapered golden starburst rays at high charge)
 *   so there is never a hard square sprite-sheet cell edge around the coin.
 * - Launch release: crisp procedural circular radial burst.
 * - While coins are flying: `speed_parallel_5x2` oriented along velocity behind the coin.
 */
export class DustVfxPlayer {
    private static readonly _slicedCache = new Map<string, SpriteFrame[]>();
    /** Pre-allocated reusable pool of burst VFX nodes (zero GC churn on rapid shots). */
    private static readonly _burstPool: Node[] = [];

    private static _loadSliced(spec: SheetSpec, cb: (frames: SpriteFrame[]) => void): void {
        const cached = DustVfxPlayer._slicedCache.get(spec.path);
        if (cached) {
            cb(cached);
            return;
        }
        KidArt.loadFrame(spec.path, (base) => {
            if (!base || !base.texture) {
                cb([]);
                return;
            }
            const existing = DustVfxPlayer._slicedCache.get(spec.path);
            if (existing) {
                cb(existing);
                return;
            }
            const tex = base.texture;
            const tw = tex.width || base.rect.width || 1280;
            const th = tex.height || base.rect.height || 512;
            const cw = Math.floor(tw / spec.cols);
            const ch = Math.floor(th / spec.rows);
            const frames: SpriteFrame[] = [];
            for (let r = 0; r < spec.rows; r++) {
                for (let c = 0; c < spec.cols; c++) {
                    const sf = new SpriteFrame();
                    sf.texture = tex;
                    sf.rect = new Rect(c * cw, r * ch, cw, ch);
                    sf.originalSize = new Size(cw, ch);
                    frames.push(sf);
                }
            }
            DustVfxPlayer._slicedCache.set(spec.path, frames);
            cb(frames);
        });
    }

    /** Preload the flying speed-line sprite sheet so the first launch has zero delay. */
    public static preload(): void {
        DustVfxPlayer._loadSliced(SHEET_PARALLEL, () => {});
    }

    /** Kept as no-op (user requested VFX only on drag and while coins are flying). */
    public static spawnHitBurst(_parent: Node | null, _pos: Vec3 | { x: number; y: number }, _scale = 1): void {
        /* intentionally disabled: VFX plays only while dragging and flying */
    }

    /** Spawn a crisp circular radial starburst when a coin is released (no square tile clipping). */
    public static spawnLaunchBlast(
        parent: Node | null,
        pos: Vec3 | { x: number; y: number },
        velX: number,
        velY: number,
        scale = 1,
    ): void {
        if (!parent?.isValid) return;
        const x = pos.x;
        const y = pos.y;
        const angleDeg = Math.atan2(velY, velX) * (180 / Math.PI);
        let node: Node | null = null;
        while (DustVfxPlayer._burstPool.length > 0) {
            const cand = DustVfxPlayer._burstPool.pop()!;
            if (cand?.isValid) { node = cand; break; }
        }
        if (!node) {
            node = new Node('SpeedLaunchBurst');
            node.addComponent(UITransform).setContentSize(180, 180);
            node.addComponent(Graphics);
            node.addComponent(DustLaunchBurstRunner);
        }
        node.layer = parent.layer;
        if (node.parent !== parent) parent.addChild(node);
        node.active = true;
        node.setPosition(x, y, 0);
        node.angle = angleDeg;
        node.setScale(scale, scale, 1);

        const gfx = node.getComponent(Graphics)!;
        const runner = node.getComponent(DustLaunchBurstRunner)!;
        runner.init(gfx, 0.26, (doneNode) => {
            if (!doneNode?.isValid) return;
            doneNode.active = false;
            doneNode.removeFromParent();
            if (DustVfxPlayer._burstPool.length < 10) DustVfxPlayer._burstPool.push(doneNode);
            else doneNode.destroy();
        });
    }

    /**
     * Smooth circular concentric ripples (and tapered golden starburst rays at high charge)
     * around a charging coin while dragging. Drawn procedurally so there is never a hard square box edge.
     */
    public static updateDragSwirl(coin: Node, active: boolean, power01: number, dt: number): void {
        if (!coin?.isValid) return;
        let n = coin.getChildByName('DragDustVfx');
        if (!active) {
            if (n?.isValid) {
                n.getComponent(Graphics)?.clear();
                n.active = false;
            }
            return;
        }
        if (!n) {
            n = new Node('DragDustVfx');
            n.layer = coin.layer;
            coin.addChild(n);
            n.setSiblingIndex(0);
            n.addComponent(UITransform).setContentSize(200, 200);
            n.addComponent(Graphics);
        } else {
            const staleSprite = n.getComponent(Sprite);
            if (staleSprite) staleSprite.destroy();
        }
        n.active = true;
        n.setScale(1, 1, 1);
        const g = n.getComponent(Graphics) ?? n.addComponent(Graphics);
        const ut = coin.getComponent(UITransform);
        const r = Math.max(18, ut ? Math.min(ut.width, ut.height) / 2 : 32);

        const state = n as unknown as { __dustT?: number };
        state.__dustT = (state.__dustT ?? 0) + Math.min(dt, 0.05);
        const t = state.__dustT;
        const p = Math.max(0, Math.min(1, power01));
        const highCharge = p >= 0.65;

        g.clear();

        // 1. Staggered circular concentric ripple rings (smoothly fade in and out, 100% round)
        const ringCount = 3;
        const speed = highCharge ? 2.3 : 1.65;
        for (let i = 0; i < ringCount; i++) {
            const phase = (t * speed + i / ringCount) % 1;
            const ringR = r * (1.06 + phase * (0.62 + p * 0.42));
            const alpha = Math.round(Math.sin(phase * Math.PI) * (highCharge ? 155 : 120));
            if (alpha <= 2) continue;
            g.strokeColor = highCharge
                ? new Color(255, 224, 96, alpha)
                : new Color(210, 238, 255, alpha);
            g.lineWidth = (1 - phase) * 2.4 + 0.8;
            g.circle(0, 0, ringR);
            g.stroke();
        }

        // 2. At high charge, add tapered golden starburst rays inside a clean circular envelope
        if (highCharge) {
            const chargeK = Math.min(1, (p - 0.65) / 0.35);
            const rayCount = 14;
            const rot = t * 1.35;
            for (let i = 0; i < rayCount; i++) {
                const ang = rot + (i / rayCount) * Math.PI * 2;
                const pulse = 0.5 + 0.5 * Math.sin(t * 8.5 + i * 2.1);
                const innerR = r * 1.12;
                const outerR = r * (1.42 + chargeK * 0.34 + pulse * 0.22);
                const halfW = 0.048 + pulse * 0.022;
                const alpha = Math.round((65 + pulse * 90) * (0.55 + 0.45 * chargeK));
                g.fillColor = new Color(255, 228, 108, alpha);
                g.moveTo(Math.cos(ang - halfW) * innerR, Math.sin(ang - halfW) * innerR);
                g.lineTo(Math.cos(ang) * outerR, Math.sin(ang) * outerR);
                g.lineTo(Math.cos(ang + halfW) * innerR, Math.sin(ang + halfW) * innerR);
                g.close();
                g.fill();
            }
        }
    }

    /** Looping Parallel H speed lines streaming behind fast-moving coins while flying. */
    public static updateMoveTrail(coin: Node, vx: number, vy: number, active: boolean, dt: number): void {
        if (!coin?.isValid) return;
        let n = coin.getChildByName('MoveDustVfx');
        const speed = Math.hypot(vx, vy);
        if (!active || speed < 110) {
            if (n?.isValid) n.active = false;
            return;
        }
        const frames = DustVfxPlayer._slicedCache.get(SHEET_PARALLEL.path);
        if (!frames || frames.length === 0) {
            DustVfxPlayer._loadSliced(SHEET_PARALLEL, () => {});
            return;
        }
        if (!n) {
            n = new Node('MoveDustVfx');
            n.layer = coin.layer;
            coin.addChild(n);
            n.setSiblingIndex(0);
            n.addComponent(UITransform).setContentSize(156, 86);
            const sp = n.getComponent(Sprite) ?? n.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            sp.type = Sprite.Type.SIMPLE;
        }
        n.active = true;
        const ux = vx / speed;
        const uy = vy / speed;
        // Compensate for the coin's spinning node.angle so the flying speed lines always trail opposite world velocity!
        const rad = (-coin.angle * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const lx = -ux * cos - -uy * sin;
        const ly = -ux * sin + -uy * cos;
        n.setPosition(lx * 48, ly * 48, 0);
        n.angle = Math.atan2(uy, ux) * (180 / Math.PI) - coin.angle;
        const state = n as unknown as { __dustT?: number };
        state.__dustT = (state.__dustT ?? 0) + dt;
        const frameIdx = Math.floor(state.__dustT / FRAME_DT) % frames.length;
        const sp = n.getComponent(Sprite);
        if (sp) {
            sp.spriteFrame = frames[frameIdx];
            sp.color = new Color(255, 250, 230, Math.min(245, Math.round(130 + (speed / 600) * 115)));
        }
        const k = Math.min(1, (speed - 110) / 520);
        const s = 0.78 + k * 0.52;
        n.setScale(s, s, 1);
    }
}
