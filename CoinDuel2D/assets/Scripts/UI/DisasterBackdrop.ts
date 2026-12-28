import { _decorator, Color, Component, Graphics, Node, Sprite, Tween, tween, UIOpacity, UITransform, Vec3 } from 'cc';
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

interface ShockwaveRing {
    x: number;
    y: number;
    r0: number;
    r1: number;
    life: number;
    maxLife: number;
}

interface EmberSpark {
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    life: number;
    maxLife: number;
    gold: boolean;
}

/**
 * Interactive Disaster Backdrop for Ladder Mode (Clubhouse Games / Alto's Odyssey inspired):
 *  - Renders `volcano_bg` seamlessly blended into a matte dark-stone tabletop with soft warm
 *    atmospheric lighting radiating from the volcano (no harsh black horizontal split).
 *  - When any coin sits on or slides above either volcano, triggers a snappy 0.25s radial
 *    shockwave ring + 6-8 small glowing ember sparks above CoinGroup so coins stay 100% readable.
 *  - Purely visual/interactive VFX — never alters coin physics or rules.
 */
@ccclass('DisasterBackdrop')
export class DisasterBackdrop extends Component {
    private _items: Node[] = [];
    private _bgSpriteNode: Node | null = null;
    private _floorBlendNode: Node | null = null;
    private _vfxLayerNode: Node | null = null;
    private _vfxGfx: Graphics | null = null;

    private _rings: ShockwaveRing[] = [];
    private _sparks: EmberSpark[] = [];
    private _coinCooldown = new Map<Node, number>();
    private _time = 0;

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
        this._time += safeDt;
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
        if (this._floorBlendNode?.isValid) this._floorBlendNode.destroy();
        this._floorBlendNode = null;
        if (this._vfxLayerNode?.isValid) this._vfxLayerNode.destroy();
        this._vfxLayerNode = null;
        this._vfxGfx = null;

        this._rings.length = 0;
        this._sparks.length = 0;
        this._coinCooldown.clear();
        this._hasVolcano = false;
    }

    private _expandPlacements(ids: string[]): Placement[] {
        const set = new Set(ids);
        const out: Placement[] = [];
        const hw = this._tableW * 0.5;
        const hh = this._tableH * 0.5;

        if (set.has('dragon')) {
            out.push({ id: 'dragon', x: -hw * 0.38, y: hh * 0.66, w: 240, h: 76, angle: -8, opacity: 120 });
        }
        if (set.has('meteor')) {
            out.push({ id: 'meteor', x: hw * 0.48, y: hh * 0.58, w: 140, h: 140, angle: -6, opacity: 118 });
        }
        if (set.has('tornado')) {
            out.push({ id: 'tornado', x: hw * 0.62, y: -hh * 0.08, w: 150, h: 180, angle: 5, opacity: 118 });
        }
        if (set.has('tsunami')) {
            out.push({ id: 'tsunami', x: -hw * 0.58, y: hh * 0.12, w: 165, h: 140, angle: -4, opacity: 115 });
        }
        if (set.has('storm')) {
            out.push({ id: 'storm', x: hw * 0.55, y: hh * 0.68, w: 128, h: 128, angle: -3, opacity: 115 });
        }
        return out;
    }

    private _build(ids: string[]): void {
        this._clear();
        this._hasVolcano = ids.includes('volcano');

        if (this._hasVolcano) {
            this._setupBlendedVolcanoArena();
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
            const targetOpacity = p.opacity ?? 120;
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

    /**
     * Render `volcano_bg` softly blended into a unified matte dark-stone tabletop with warm
     * atmospheric falloff radiating from the volcano (eliminates the sharp black horizontal cutoff).
     */
    private _setupBlendedVolcanoArena(): void {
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

        // Smooth dark-stone atmospheric floor blend + warm volcano lighting falloff
        const blend = new Node('VolcanoFloorBlend');
        blend.layer = worldLayer;
        this.node.addChild(blend);
        blend.setPosition(0, 0, 0);
        blend.addComponent(UITransform).setContentSize(this._tableW, this._tableH);
        const g = blend.addComponent(Graphics);
        this._floorBlendNode = blend;

        const hw = this._tableW * 0.5;
        const hh = this._tableH * 0.5;

        // Soft layered atmospheric dusk wash that unifies the sharp horizon seam into dark matte stone
        const bands = 14;
        const seamY = -this._tableH * 0.15;
        for (let b = 0; b < bands; b++) {
            const frac = b / (bands - 1);
            const y0 = seamY + 95 - frac * (hh + seamY + 95);
            const bandH = (hh + seamY + 95) / bands + 2;
            const alpha = Math.round(14 + Math.sin(Math.min(1, frac * 1.35) * Math.PI * 0.5) * 98);
            g.fillColor = new Color(24, 28, 36, alpha);
            g.rect(-hw, y0 - bandH, this._tableW, bandH);
            g.fill();
        }

        // Subtle warm ambient lighting radiating gently from the left erupting volcano across the floor
        const vx = -this._tableW * 0.29;
        const vy = -this._tableH * 0.10;
        g.fillColor = new Color(255, 112, 46, 20);
        g.ellipse(vx, vy, 260, 210);
        g.fill();
        g.fillColor = new Color(255, 162, 68, 16);
        g.ellipse(vx, vy + 20, 145, 125);
        g.fill();

        // Crisp 0.25s shockwave + ember spark VFX layer above CoinGroup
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
            this._vfxGfx = vfxLayer.getComponent(Graphics) ?? vfxLayer.addComponent(Graphics);
            this._syncOrder();
        }
    }

    /** Check if a table-local point `(x, y)` is on or above either volcano in `volcano_bg.png`. */
    private _isOverVolcano(x: number, y: number): boolean {
        const leftX = -this._tableW * 0.29;
        const rightX = this._tableW * 0.31;
        const halfZoneX = this._tableW * 0.15;
        const minY = -this._tableH * 0.20;
        const maxY = this._tableH * 0.14;
        if (y < minY || y > maxY) return false;
        return Math.abs(x - leftX) <= halfZoneX || Math.abs(x - rightX) <= halfZoneX;
    }

    /** Spawn & render lightweight 0.25s radial shockwave rings + 6-8 glowing ember sparks. */
    private _updateCoinVolcanoVfx(dt: number): void {
        const g = this._vfxGfx;
        if (!g?.isValid) return;

        // 1. Check active coins over either volcano and spawn snappy 0.25s shockwave + sparks
        const parent = this.node.parent;
        const coinGroup = parent?.getChildByName('CoinGroup');
        if (coinGroup?.isValid) {
            const seen = new Set<Node>();
            for (const child of coinGroup.children) {
                if (!child?.isValid || !child.active) continue;
                const ut = child.getComponent(UITransform);
                if (!ut || ut.width > 180) continue;
                seen.add(child);

                let cd = (this._coinCooldown.get(child) ?? 0) - dt;
                if (cd < 0) cd = 0;

                if (this._isOverVolcano(child.position.x, child.position.y) && cd <= 0) {
                    this._spawnShockwaveAndSparks(child.position.x, child.position.y);
                    cd = 0.65;
                }
                this._coinCooldown.set(child, cd);
            }
            for (const k of Array.from(this._coinCooldown.keys())) {
                if (!seen.has(k) || !k.isValid) this._coinCooldown.delete(k);
            }
        }

        // 2. Render active shockwaves & sparks cleanly (0.25s crisp lifetime, never obscures coins!)
        g.clear();

        for (let i = this._rings.length - 1; i >= 0; i--) {
            const ring = this._rings[i];
            ring.life += dt;
            if (ring.life >= ring.maxLife) {
                this._rings.splice(i, 1);
                continue;
            }
            const t = ring.life / ring.maxLife;
            const easeOut = 1 - (1 - t) * (1 - t);
            const r = ring.r0 + (ring.r1 - ring.r0) * easeOut;
            const alpha = Math.round((1 - t) * 215);
            g.strokeColor = new Color(255, 198, 92, alpha);
            g.lineWidth = Math.max(1.0, (1 - t) * 3.0);
            g.circle(ring.x, ring.y, r);
            g.stroke();
        }

        for (let i = this._sparks.length - 1; i >= 0; i--) {
            const s = this._sparks[i];
            s.life += dt;
            if (s.life >= s.maxLife) {
                this._sparks.splice(i, 1);
                continue;
            }
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            s.vx *= 0.92;
            s.vy *= 0.92;
            const k = 1 - s.life / s.maxLife;
            g.fillColor = s.gold
                ? new Color(255, 226, 118, Math.round(235 * k))
                : new Color(255, 126, 54, Math.round(220 * k));
            g.circle(s.x, s.y, Math.max(1.2, s.r * k));
            g.fill();
        }
    }

    private _spawnShockwaveAndSparks(x: number, y: number): void {
        if (this._rings.length < 10) {
            this._rings.push({ x, y, r0: 28, r1: 68, life: 0, maxLife: 0.25 });
        }
        const count = 7;
        for (let i = 0; i < count && this._sparks.length < 48; i++) {
            const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
            const spd = 110 + Math.random() * 95;
            this._sparks.push({
                x: x + Math.cos(ang) * 22,
                y: y + Math.sin(ang) * 22,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd + 25,
                r: 2.6 + Math.random() * 2.2,
                life: 0,
                maxLife: 0.22 + Math.random() * 0.08,
                gold: i % 2 === 0,
            });
        }
    }

    /** Gentle per-type idle loop for non-volcano scenery. */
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
