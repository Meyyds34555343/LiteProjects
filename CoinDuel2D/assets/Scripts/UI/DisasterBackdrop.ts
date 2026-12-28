import { _decorator, Color, Component, Node, Rect, Size, Sprite, SpriteFrame, Tween, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { KidArt } from './KidArt';

const { ccclass } = _decorator;

/** Scenery ids an editor can list per Ladder rank (purely decorative / interactive VFX, no physics change). */
export const DISASTER_SCENERY_IDS = ['volcano', 'tornado', 'meteor', 'tsunami', 'storm', 'dragon'] as const;

const ART: Record<string, string> = {
    volcano: 'textures/vfx/volcano_bg',
    tornado: 'textures/kid/kid_disaster_tornado',
    meteor: 'textures/kid/kid_disaster_meteor',
    tsunami: 'textures/kid/kid_disaster_tsunami',
    storm: KidArt.THUNDER,
    dragon: KidArt.FIRE,
};

const VOLCANO_BG_PATH = 'textures/vfx/volcano_bg';
const VOLCANO_VFX_SHEET = { path: 'textures/vfx/dust_hit_3x3', cols: 3, rows: 3 };
const VFX_FRAME_DT = 0.1; // 10 FPS authentic flipbook feel

interface Placement {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    angle: number;
    flipX?: boolean;
    opacity?: number;
}

interface ActiveSpriteVfx {
    node: Node;
    sprite: Sprite;
    followCoin: Node | null;
    elapsed: number;
    idx: number;
}

/**
 * Interactive Disaster Backdrop for Ladder Mode:
 *  - Uses the user's exact volcano background image (`textures/vfx/volcano_bg`) directly on the tabletop.
 *  - Whenever any coin sits on or flies above either volcano crater/plume, plays the user's
 *    uploaded VFX sprite sheet (`textures/vfx/dust_hit_3x3`, 3x3 @ 10 FPS) right over the coin!
 *  - Purely visual/interactive VFX — never alters coin physics or rules.
 */
@ccclass('DisasterBackdrop')
export class DisasterBackdrop extends Component {
    private static _vfxFramesCache: SpriteFrame[] | null = null;
    private static _vfxLoading = false;

    private _items: Node[] = [];
    private _bgSpriteNode: Node | null = null;
    private _vfxLayerNode: Node | null = null;
    private _activeVfx: ActiveSpriteVfx[] = [];
    private _coinCooldown = new Map<Node, number>();

    private _hasVolcano = false;
    private _tableW = 720;
    private _tableH = 1040;

    /** Show `ids` on the board inside `parent`. Replaces any previous scenery. */
    public static show(parent: Node | null | undefined, ids: readonly string[] | undefined, _siblingIndex = 0): DisasterBackdrop | null {
        if (!parent?.isValid) return null;
        const clean = (ids ?? []).filter((id) => !!ART[id]);
        if (!clean.length) {
            DisasterBackdrop.clear(parent);
            return null;
        }
        const coinGroup = parent.getChildByName('CoinGroup');
        const paper = parent.getChildByName('TableGreen');
        const worldLayer = coinGroup?.layer ?? paper?.layer ?? 1;

        let host = parent.getChildByName('DisasterBackdrop');
        if (!host) {
            host = new Node('DisasterBackdrop');
            host.layer = worldLayer;
            parent.addChild(host);
            host.addComponent(UITransform).setContentSize(720, 1040);
        } else {
            host.layer = worldLayer;
        }
        const comp = host.getComponent(DisasterBackdrop) ?? host.addComponent(DisasterBackdrop);
        comp._syncTableMetrics();
        comp._syncOrder();
        comp._build(clean);
        return comp;
    }

    /** Remove disaster drawings and interactive fire VFX overlay. */
    public static clear(parent: Node | null | undefined): void {
        if (!parent?.isValid) return;
        const vfxOverlay = parent.getChildByName('VolcanoCoinVfxLayer');
        if (vfxOverlay?.isValid) vfxOverlay.destroy();
        const host = parent.getChildByName('DisasterBackdrop');
        if (!host?.isValid) return;
        host.getComponent(DisasterBackdrop)?._clear();
        host.destroy();
    }

    protected update(dt: number): void {
        const safeDt = Math.min(dt, 0.05);
        this._syncOrder();
        if (!this._hasVolcano) return;
        this._updateCoinVolcanoVfx(safeDt);
    }

    protected onDestroy(): void {
        this._clear();
    }

    private _syncTableMetrics(): void {
        const parent = this.node.parent;
        const paper = parent?.getChildByName('TableGreen');
        const ut = paper?.getComponent(UITransform);
        if (ut && ut.width > 100 && ut.height > 100) {
            this._tableW = ut.width;
            this._tableH = ut.height;
        } else {
            this._tableW = 720;
            this._tableH = 1040;
        }
        this.node.getComponent(UITransform)?.setContentSize(this._tableW, this._tableH);
        if (this._bgSpriteNode?.isValid) {
            this._bgSpriteNode.getComponent(UITransform)?.setContentSize(this._tableW, this._tableH);
        }
    }

    /** Keep DisasterBackdrop right above TableGreen, and VolcanoCoinVfxLayer right above CoinGroup. */
    private _syncOrder(): void {
        const parent = this.node.parent;
        if (!parent?.isValid) return;
        const paper = parent.getChildByName('TableGreen');
        if (paper?.isValid) {
            const desired = paper.getSiblingIndex() + 1;
            if (this.node.getSiblingIndex() !== desired) {
                this.node.setSiblingIndex(Math.min(desired, parent.children.length - 1));
            }
        } else {
            const coins = parent.getChildByName('CoinGroup');
            if (coins?.isValid && this.node.getSiblingIndex() > coins.getSiblingIndex()) {
                this.node.setSiblingIndex(Math.max(0, coins.getSiblingIndex()));
            }
        }

        if (this._vfxLayerNode?.isValid) {
            const coins = parent.getChildByName('CoinGroup');
            if (coins?.isValid) {
                const desiredVfxIdx = Math.min(parent.children.length - 1, coins.getSiblingIndex() + 1);
                if (this._vfxLayerNode.getSiblingIndex() !== desiredVfxIdx) {
                    this._vfxLayerNode.setSiblingIndex(desiredVfxIdx);
                }
            }
        }
    }

    private _clear(): void {
        for (const n of this._items) {
            if (!n.isValid) continue;
            Tween.stopAllByTarget(n);
            const op = n.getComponent(UIOpacity);
            if (op) Tween.stopAllByTarget(op);
            n.destroy();
        }
        this._items.length = 0;

        if (this._bgSpriteNode?.isValid) this._bgSpriteNode.destroy();
        this._bgSpriteNode = null;

        for (const v of this._activeVfx) {
            if (v.node?.isValid) v.node.destroy();
        }
        this._activeVfx.length = 0;

        if (this._vfxLayerNode?.isValid) this._vfxLayerNode.destroy();
        this._vfxLayerNode = null;

        this._coinCooldown.clear();
        this._hasVolcano = false;
    }

    private _expandPlacements(ids: string[]): Placement[] {
        const set = new Set(ids);
        const out: Placement[] = [];
        const hw = this._tableW * 0.5;
        const hh = this._tableH * 0.5;

        if (set.has('dragon')) {
            out.push({ id: 'dragon', x: -hw * 0.38, y: hh * 0.66, w: 260, h: 82, angle: -8, opacity: 145 });
        }
        if (set.has('meteor')) {
            out.push({ id: 'meteor', x: hw * 0.48, y: hh * 0.58, w: 155, h: 155, angle: -6, opacity: 138 });
        }
        if (set.has('tornado')) {
            out.push({ id: 'tornado', x: hw * 0.62, y: -hh * 0.08, w: 165, h: 195, angle: 5, opacity: 138 });
        }
        if (set.has('tsunami')) {
            out.push({ id: 'tsunami', x: -hw * 0.58, y: hh * 0.12, w: 180, h: 150, angle: -4, opacity: 135 });
        }
        if (set.has('storm')) {
            out.push({ id: 'storm', x: hw * 0.55, y: hh * 0.68, w: 140, h: 140, angle: -3, opacity: 135 });
        }
        return out;
    }

    private _build(ids: string[]): void {
        this._clear();
        this._hasVolcano = ids.includes('volcano');

        if (this._hasVolcano) {
            this._setupExactVolcanoBackground();
            DisasterBackdrop._preloadVfxSheet();
        }

        const placements = this._expandPlacements(ids);
        placements.forEach((p, i) => {
            const n = new Node(`Disaster_${p.id}_${i}`);
            n.layer = this.node.layer;
            this.node.addChild(n);
            n.setPosition(p.x, p.y, 0);
            n.angle = p.angle;
            const sx = p.flipX ? -1 : 1;
            n.setScale(sx, 1, 1);
            n.addComponent(UITransform).setContentSize(p.w, p.h);
            const op = n.addComponent(UIOpacity);
            op.opacity = 0;
            this._items.push(n);
            const targetOpacity = p.opacity ?? 150;
            KidArt.loadFrame(ART[p.id], (sf) => {
                if (!n.isValid || !sf) return;
                const sp = n.addComponent(Sprite);
                sp.sizeMode = Sprite.SizeMode.CUSTOM;
                sp.spriteFrame = sf;
                op.opacity = targetOpacity;
                this._idle(n, p, i);
            });
        });
    }

    /** Load and display the user's exact volcano background image filling the tabletop. */
    private _setupExactVolcanoBackground(): void {
        const parent = this.node.parent;
        const worldLayer = parent?.getChildByName('CoinGroup')?.layer ?? parent?.getChildByName('TableGreen')?.layer ?? this.node.layer ?? 1;
        this.node.layer = worldLayer;

        const bg = new Node('ExactVolcanoBg');
        bg.layer = worldLayer;
        this.node.addChild(bg);
        bg.setPosition(0, 0, 0);
        bg.addComponent(UITransform).setContentSize(this._tableW, this._tableH);
        const sp = bg.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        this._bgSpriteNode = bg;

        KidArt.loadFrame(VOLCANO_BG_PATH, (sf) => {
            if (!bg.isValid || !sp.isValid || !sf) return;
            sp.spriteFrame = sf;
        });

        if (parent?.isValid) {
            let vfxLayer = parent.getChildByName('VolcanoCoinVfxLayer');
            if (!vfxLayer) {
                vfxLayer = new Node('VolcanoCoinVfxLayer');
                vfxLayer.layer = worldLayer;
                parent.addChild(vfxLayer);
                vfxLayer.addComponent(UITransform).setContentSize(this._tableW, this._tableH);
            } else {
                vfxLayer.layer = worldLayer;
            }
            this._vfxLayerNode = vfxLayer;
            this._syncOrder();
        }
    }

    /** Slice and cache the user's uploaded 3x3 VFX sprite sheet once. */
    private static _preloadVfxSheet(): void {
        if (DisasterBackdrop._vfxFramesCache || DisasterBackdrop._vfxLoading) return;
        DisasterBackdrop._vfxLoading = true;
        KidArt.loadFrame(VOLCANO_VFX_SHEET.path, (base) => {
            DisasterBackdrop._vfxLoading = false;
            if (!base || !base.texture) return;
            const tex = base.texture;
            const tw = tex.width || base.rect.width || 1024;
            const th = tex.height || base.rect.height || 1024;
            const cw = Math.floor(tw / VOLCANO_VFX_SHEET.cols);
            const ch = Math.floor(th / VOLCANO_VFX_SHEET.rows);
            const frames: SpriteFrame[] = [];
            for (let r = 0; r < VOLCANO_VFX_SHEET.rows; r++) {
                for (let c = 0; c < VOLCANO_VFX_SHEET.cols; c++) {
                    const sf = new SpriteFrame();
                    sf.texture = tex;
                    sf.rect = new Rect(c * cw, r * ch, cw, ch);
                    sf.originalSize = new Size(cw, ch);
                    frames.push(sf);
                }
            }
            DisasterBackdrop._vfxFramesCache = frames;
        });
    }

    /** Check if a table-local point `(x, y)` is on or above either volcano in `volcano_bg.png`. */
    private _isOverVolcano(x: number, y: number): boolean {
        // In volcano_bg.png (720x1040):
        // Left erupting volcano centered at x ≈ -29% of tableW (-209px), crater y ≈ -10% (-100px)
        // Right volcano centered at x ≈ +31% of tableW (+223px), crater y ≈ -10% (-100px)
        const leftX = -this._tableW * 0.29;
        const rightX = this._tableW * 0.31;
        const halfZoneX = this._tableW * 0.16; // ~115px around each volcano crater/plume
        const minY = -this._tableH * 0.22;     // volcano base horizon
        const maxY = this._tableH * 0.16;      // above the flame plume

        if (y < minY || y > maxY) return false;
        return Math.abs(x - leftX) <= halfZoneX || Math.abs(x - rightX) <= halfZoneX;
    }

    /** Spawn & step the user's 3x3 sprite-sheet VFX over any coin positioned on/above a volcano. */
    private _updateCoinVolcanoVfx(dt: number): void {
        const frames = DisasterBackdrop._vfxFramesCache;
        const vfxLayer = this._vfxLayerNode;

        // 1. Step active sprite VFX instances (follow their coin while playing at 10 FPS)
        for (let i = this._activeVfx.length - 1; i >= 0; i--) {
            const v = this._activeVfx[i];
            if (!v.node.isValid || !v.sprite.isValid || !frames || frames.length === 0) {
                if (v.node?.isValid) v.node.destroy();
                this._activeVfx.splice(i, 1);
                continue;
            }
            if (v.followCoin?.isValid && v.followCoin.active) {
                v.node.setPosition(v.followCoin.position.x, v.followCoin.position.y + 10, 0);
            }
            v.elapsed += dt;
            const nextIdx = Math.floor(v.elapsed / VFX_FRAME_DT);
            if (nextIdx >= frames.length) {
                v.node.destroy();
                this._activeVfx.splice(i, 1);
                continue;
            }
            if (nextIdx !== v.idx) {
                v.idx = nextIdx;
                v.sprite.spriteFrame = frames[nextIdx];
            }
        }

        if (!frames || frames.length === 0 || !vfxLayer?.isValid) return;

        // 2. Tick per-coin spawn cooldowns and trigger VFX on coins over either volcano
        const parent = this.node.parent;
        const coinGroup = parent?.getChildByName('CoinGroup');
        if (!coinGroup?.isValid) return;

        const seen = new Set<Node>();
        for (const child of coinGroup.children) {
            if (!child?.isValid || !child.active) continue;
            // Skip non-coin overlay nodes (coins have a UITransform size around 50-100px, not 720x1040)
            const ut = child.getComponent(UITransform);
            if (!ut || ut.width > 180) continue;
            seen.add(child);

            let cd = (this._coinCooldown.get(child) ?? 0) - dt;
            if (cd < 0) cd = 0;

            if (this._isOverVolcano(child.position.x, child.position.y) && cd <= 0 && this._activeVfx.length < 12) {
                this._spawnCoinSpriteVfx(child, frames, vfxLayer);
                cd = 0.55; // smooth rhythmic bursts while coin stays over volcano
            }
            this._coinCooldown.set(child, cd);
        }

        for (const k of Array.from(this._coinCooldown.keys())) {
            if (!seen.has(k) || !k.isValid) this._coinCooldown.delete(k);
        }
    }

    private _spawnCoinSpriteVfx(coin: Node, frames: SpriteFrame[], vfxLayer: Node): void {
        const node = new Node('VolcanoCoinVfx');
        node.layer = vfxLayer.layer;
        vfxLayer.addChild(node);
        node.setPosition(coin.position.x, coin.position.y + 10, 0);
        // Randomize rotation & horizontal flip so repeated bursts never look identical
        node.angle = Math.random() * 360;
        node.setScale(Math.random() < 0.5 ? -1 : 1, 1, 1);

        const ut = node.addComponent(UITransform);
        ut.setContentSize(148, 148);
        const sp = node.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.color = new Color(255, 185, 95, 245); // warm fiery tint on the user's burst sheet
        sp.spriteFrame = frames[0];

        this._activeVfx.push({
            node,
            sprite: sp,
            followCoin: coin,
            elapsed: 0,
            idx: 0,
        });
    }

    /** Gentle per-type idle loop for non-volcano crayon scenery. */
    private _idle(n: Node, p: Placement, i: number): void {
        const base = new Vec3(p.x, p.y, 0);
        const sx = p.flipX ? -1 : 1;
        const dur = 2.2 + (i % 3) * 0.4;
        switch (p.id) {
            case 'tornado':
                tween(n)
                    .to(0.55, { angle: p.angle + 6, scale: new Vec3(0.95 * sx, 1.04, 1) }, { easing: 'sineInOut' })
                    .to(0.55, { angle: p.angle - 6, scale: new Vec3(1.04 * sx, 0.97, 1) }, { easing: 'sineInOut' })
                    .union().repeatForever().start();
                break;
            case 'dragon':
                tween(n)
                    .to(dur * 0.5, { position: new Vec3(base.x + 12 * sx, base.y - 8, 0), angle: p.angle - 3 * sx }, { easing: 'sineInOut' })
                    .to(dur * 0.5, { position: base.clone(), angle: p.angle }, { easing: 'sineInOut' })
                    .union().repeatForever().start();
                break;
            case 'meteor':
                tween(n)
                    .to(dur * 0.5, { position: new Vec3(base.x - 16, base.y - 16, 0) }, { easing: 'sineInOut' })
                    .to(dur * 0.5, { position: base.clone() }, { easing: 'sineInOut' })
                    .union().repeatForever().start();
                break;
            case 'tsunami':
                tween(n)
                    .to(dur * 0.5, { position: new Vec3(base.x + 18, base.y + 5, 0), angle: p.angle + 3 }, { easing: 'sineInOut' })
                    .to(dur * 0.5, { position: base.clone(), angle: p.angle }, { easing: 'sineInOut' })
                    .union().repeatForever().start();
                break;
            default:
                tween(n)
                    .to(dur * 0.5, { position: new Vec3(base.x, base.y + 10, 0) }, { easing: 'sineInOut' })
                    .to(dur * 0.5, { position: base.clone() }, { easing: 'sineInOut' })
                    .union().repeatForever().start();
        }
    }
}
