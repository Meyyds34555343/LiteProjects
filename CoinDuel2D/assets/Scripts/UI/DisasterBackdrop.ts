import { _decorator, Color, Component, Graphics, Node, Sprite, Tween, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { KidArt } from './KidArt';

const { ccclass } = _decorator;

/** Scenery ids an editor can list per Ladder rank (purely decorative, no gameplay effect). */
export const DISASTER_SCENERY_IDS = ['volcano', 'tornado', 'meteor', 'tsunami', 'storm', 'dragon'] as const;

const ART: Record<string, string> = {
    volcano: 'textures/kid/kid_disaster_volcano',
    tornado: 'textures/kid/kid_disaster_tornado',
    meteor: 'textures/kid/kid_disaster_meteor',
    tsunami: 'textures/kid/kid_disaster_tsunami',
    storm: KidArt.THUNDER,
    dragon: KidArt.FIRE,
};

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

/**
 * Kid-crayon disaster scenery drawn directly onto the Ladder sketchbook paper
 * (volcanoes, dragons, meteors, tornadoes, tsunami waves, storm clouds + fiery crayon sky/lava scribbles).
 *
 * Decoration only: rendered ABOVE `TableGreen` (the paper sheet) and BELOW `TableDress` (grid lines),
 * obstacles, and coins — never touches physics. Controlled per rank via `ladder.json → tiers[].scenery`
 * and editable in the web editor's 🏆 Ladder Tiers panel.
 */
@ccclass('DisasterBackdrop')
export class DisasterBackdrop extends Component {
    private _items: Node[] = [];
    private _washNode: Node | null = null;

    /** Show `ids` on the sketchbook paper inside `parent`. Replaces any previous scenery. */
    public static show(parent: Node | null | undefined, ids: readonly string[] | undefined, _siblingIndex = 0): DisasterBackdrop | null {
        if (!parent?.isValid) return null;
        const clean = (ids ?? []).filter((id) => !!ART[id]);
        if (!clean.length) {
            DisasterBackdrop.clear(parent);
            return null;
        }
        let host = parent.getChildByName('DisasterBackdrop');
        if (!host) {
            host = new Node('DisasterBackdrop');
            host.layer = parent.layer;
            parent.addChild(host);
            host.addComponent(UITransform).setContentSize(1280, 720);
        }
        const comp = host.getComponent(DisasterBackdrop) ?? host.addComponent(DisasterBackdrop);
        comp._syncOrder();
        comp._build(clean);
        return comp;
    }

    /** Remove disaster drawings (e.g. when returning to calm Level Mode stages). */
    public static clear(parent: Node | null | undefined): void {
        const host = parent?.getChildByName('DisasterBackdrop');
        if (!host?.isValid) return;
        host.getComponent(DisasterBackdrop)?._clear();
        host.destroy();
    }

    protected update(): void {
        // TableController.start() creates/re-orders TableGreen on frame 1; stay locked right above TableGreen.
        this._syncOrder();
    }

    protected onDestroy(): void {
        this._clear();
    }

    /** Keep DisasterBackdrop immediately above TableGreen (the paper) and below TableDress / Walls / CoinGroup. */
    private _syncOrder(): void {
        const parent = this.node.parent;
        if (!parent?.isValid) return;
        const paper = parent.getChildByName('TableGreen');
        if (paper?.isValid) {
            const desired = paper.getSiblingIndex() + 1;
            if (this.node.getSiblingIndex() !== desired) {
                this.node.setSiblingIndex(Math.min(desired, parent.children.length - 1));
            }
            return;
        }
        const coins = parent.getChildByName('CoinGroup');
        if (coins?.isValid && this.node.getSiblingIndex() > coins.getSiblingIndex()) {
            this.node.setSiblingIndex(Math.max(0, coins.getSiblingIndex()));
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
        if (this._washNode?.isValid) {
            this._washNode.destroy();
        }
        this._washNode = null;
    }

    /** Place one clean kid-crayon drawing per scenery id around the edges of the 1280×720 paper. */
    private _expandPlacements(ids: string[]): Placement[] {
        const set = new Set(ids);
        const out: Placement[] = [];

        if (set.has('volcano')) {
            // Single erupting volcano in the bottom-left corner
            out.push({ id: 'volcano', x: -475, y: -190, w: 260, h: 260, angle: 3, opacity: 155 });
        }

        if (set.has('dragon')) {
            // Single fire-breathing dragon in the top-left sky
            out.push({ id: 'dragon', x: -365, y: 252, w: 360, h: 100, angle: -8, opacity: 155 });
        }

        if (set.has('meteor')) {
            out.push({ id: 'meteor', x: 245, y: 225, w: 205, h: 205, angle: -6, opacity: 148 });
        }

        if (set.has('tornado')) {
            out.push({ id: 'tornado', x: 515, y: -40, w: 220, h: 255, angle: 5, opacity: 148 });
        }

        if (set.has('tsunami')) {
            out.push({ id: 'tsunami', x: -505, y: 55, w: 235, h: 200, angle: -4, opacity: 145 });
        }

        if (set.has('storm')) {
            out.push({ id: 'storm', x: 500, y: 240, w: 165, h: 165, angle: -3, opacity: 142 });
        }

        return out;
    }

    /** Light crayon horizon accents along the outer margin so the center board stays clean. */
    private _drawCatastropheWash(ids: string[]): void {
        const wash = new Node('CatastropheCrayonWash');
        wash.layer = this.node.layer;
        this.node.addChild(wash);
        wash.addComponent(UITransform).setContentSize(1280, 720);
        const g = wash.addComponent(Graphics);
        this._washNode = wash;

        const level = Math.min(1, ids.length / 5);
        const hasFire = ids.includes('volcano') || ids.includes('dragon') || ids.includes('meteor');

        if (hasFire) {
            // Soft warm tint only at the very top/bottom edge
            g.fillColor = new Color(255, 138, 56, Math.round(12 + 14 * level));
            g.rect(-628, 250, 1256, 98);
            g.fill();

            // Gentle crayon ember flecks near margins
            const emberCount = 8 + ids.length * 2;
            for (let e = 0; e < emberCount; e++) {
                const ex = ((e * 197) % 1140) - 570;
                const ey = e % 2 === 0 ? 220 + ((e * 43) % 110) : -330 + ((e * 37) % 95);
                g.fillColor = e % 2 === 0
                    ? new Color(245, 98, 38, 105)
                    : new Color(255, 186, 44, 110);
                g.circle(ex, ey, 2.5 + (e % 2) * 1.2);
                g.fill();
            }
        }
    }

    private _build(ids: string[]): void {
        this._clear();
        this._drawCatastropheWash(ids);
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
            const targetOpacity = p.opacity ?? 168;
            KidArt.loadFrame(ART[p.id], (sf) => {
                if (!n.isValid || !sf) return;
                const sp = n.addComponent(Sprite);
                sp.sizeMode = Sprite.SizeMode.CUSTOM;
                sp.spriteFrame = sf;
                tween(op).delay(0.06 * i).to(0.45, { opacity: targetOpacity }).start();
                this._idle(n, p, i);
            });
        });
    }

    /** Gentle per-type idle loop: tornado wobbles, volcanoes rumble, dragons swoop, meteors streak, tsunami surges. */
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
            case 'volcano':
                tween(n)
                    .to(dur * 0.45, { scale: new Vec3(1.06 * sx, 1.09, 1) }, { easing: 'sineInOut' })
                    .to(dur * 0.55, { scale: new Vec3(1 * sx, 1, 1) }, { easing: 'sineInOut' })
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
