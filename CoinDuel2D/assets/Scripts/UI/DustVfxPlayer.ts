import { Color, Component, Node, Rect, Size, Sprite, SpriteFrame, UITransform, Vec3, _decorator } from 'cc';
import { KidArt } from './KidArt';

const { ccclass } = _decorator;

/** Crisp anime flipbook frame step (~10 FPS for speed lines). */
const FRAME_DT = 0.1;

interface SheetSpec {
    path: string;
    cols: number;
    rows: number;
}

const SHEET_CONCENTRIC: SheetSpec = { path: 'textures/vfx/speed_concentric_5x2', cols: 5, rows: 2 };
const SHEET_PARALLEL: SheetSpec = { path: 'textures/vfx/speed_parallel_5x2', cols: 5, rows: 2 };
const SHEET_RADIAL: SheetSpec = { path: 'textures/vfx/speed_radial_5x2', cols: 5, rows: 2 };

@ccclass('DustOneShotRunner')
class DustOneShotRunner extends Component {
    private _frames: SpriteFrame[] = [];
    private _sprite: Sprite | null = null;
    private _elapsed = 0;
    private _idx = 0;
    private _stepDt = FRAME_DT;
    private _onDone: ((node: Node) => void) | null = null;

    public init(frames: SpriteFrame[], sprite: Sprite, stepDt = FRAME_DT, onDone?: (node: Node) => void): void {
        this._frames = frames;
        this._sprite = sprite;
        this._elapsed = 0;
        this._idx = 0;
        this._stepDt = stepDt;
        this._onDone = onDone ?? null;
        if (frames.length > 0) sprite.spriteFrame = frames[0];
    }

    update(dt: number): void {
        if (!this._sprite || this._frames.length === 0) {
            if (this._onDone) this._onDone(this.node);
            else this.node.destroy();
            return;
        }
        this._elapsed += dt;
        const nextIdx = Math.floor(this._elapsed / this._stepDt);
        if (nextIdx >= this._frames.length) {
            if (this._onDone) this._onDone(this.node);
            else this.node.destroy();
            return;
        }
        if (nextIdx !== this._idx) {
            this._idx = nextIdx;
            this._sprite.spriteFrame = this._frames[this._idx];
        }
    }
}

/**
 * Plays the user's Speed Lines VFX pack (packed 5x2 sheets):
 * - Dragging: `speed_concentric_5x2` (switches to `speed_radial_5x2` at high charge).
 * - Launch release: quick `speed_radial_5x2` burst.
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

    /** Preload all 3 Speed Lines sprite sheets so the first drag/launch has zero delay. */
    public static preload(): void {
        DustVfxPlayer._loadSliced(SHEET_CONCENTRIC, () => {});
        DustVfxPlayer._loadSliced(SHEET_PARALLEL, () => {});
        DustVfxPlayer._loadSliced(SHEET_RADIAL, () => {});
    }

    /** Kept as no-op (user requested VFX only on drag and while coins are flying). */
    public static spawnHitBurst(_parent: Node | null, _pos: Vec3 | { x: number; y: number }, _scale = 1): void {
        /* intentionally disabled: VFX plays only while dragging and flying */
    }

    /** Spawn a crisp radial speed-line burst when a coin is released. */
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
        DustVfxPlayer._loadSliced(SHEET_RADIAL, (frames) => {
            if (!parent.isValid || frames.length < 5) return;
            let node: Node | null = null;
            while (DustVfxPlayer._burstPool.length > 0) {
                const cand = DustVfxPlayer._burstPool.pop()!;
                if (cand?.isValid) { node = cand; break; }
            }
            if (!node) {
                node = new Node('SpeedLaunchBurst');
                node.addComponent(UITransform).setContentSize(148, 148);
                const spNew = node.addComponent(Sprite);
                spNew.sizeMode = Sprite.SizeMode.CUSTOM;
                spNew.type = Sprite.Type.SIMPLE;
                node.addComponent(DustOneShotRunner);
            }
            node.layer = parent.layer;
            if (node.parent !== parent) parent.addChild(node);
            node.active = true;
            node.setPosition(x, y, 0);
            node.angle = angleDeg;
            node.setScale(scale, scale, 1);

            const sp = node.getComponent(Sprite)!;
            sp.color = new Color(255, 245, 210, 235);
            const runner = node.getComponent(DustOneShotRunner)!;
            runner.init(frames.slice(0, 5), sp, 0.065, (doneNode) => {
                if (!doneNode?.isValid) return;
                doneNode.active = false;
                doneNode.removeFromParent();
                if (DustVfxPlayer._burstPool.length < 10) DustVfxPlayer._burstPool.push(doneNode);
                else doneNode.destroy();
            });
        });
    }

    /** Looping Concentric (or Radial at high charge) speed lines around a charging coin while dragging. */
    public static updateDragSwirl(coin: Node, active: boolean, power01: number, dt: number): void {
        if (!coin?.isValid) return;
        let n = coin.getChildByName('DragDustVfx');
        if (!active) {
            if (n?.isValid) n.active = false;
            return;
        }
        const spec = power01 >= 0.65 ? SHEET_RADIAL : SHEET_CONCENTRIC;
        const frames = DustVfxPlayer._slicedCache.get(spec.path);
        if (!frames || frames.length === 0) {
            DustVfxPlayer._loadSliced(spec, () => {});
            return;
        }
        if (!n) {
            n = new Node('DragDustVfx');
            n.layer = coin.layer;
            coin.addChild(n);
            n.setSiblingIndex(0);
            n.addComponent(UITransform).setContentSize(136, 136);
            const sp = n.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            sp.type = Sprite.Type.SIMPLE;
        }
        n.active = true;
        const state = n as unknown as { __dustT?: number };
        state.__dustT = (state.__dustT ?? 0) + dt;
        const frameIdx = Math.floor(state.__dustT / FRAME_DT) % frames.length;
        const sp = n.getComponent(Sprite);
        if (sp) {
            sp.spriteFrame = frames[frameIdx];
            sp.color = power01 >= 0.65
                ? new Color(255, 224, 96, 235)
                : new Color(220, 240, 255, 210);
        }
        const s = 0.85 + power01 * 0.45;
        n.setScale(s, s, 1);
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
