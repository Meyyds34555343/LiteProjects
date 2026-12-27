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

    /** Expand the tier's scenery list into a full catastrophic kid-sketchbook panorama on the 1280×720 paper. */
    private _expandPlacements(ids: string[]): Placement[] {
        const set = new Set(ids);
        const epic = ids.length >= 4; // Diamond / high catastrophe gets twin dragons & triple volcanoes
        const mid = ids.length >= 2;
        const out: Placement[] = [];

        if (set.has('volcano')) {
            // Giant primary erupting volcano on bottom-left horizon + twin volcano on bottom-right
            out.push({ id: 'volcano', x: -460, y: -182, w: 295, h: 295, angle: 3, opacity: 175 });
            if (mid) {
                out.push({ id: 'volcano', x: 465, y: -188, w: 265, h: 265, angle: -4, flipX: true, opacity: 170 });
            }
            if (epic) {
                // Distant third volcano erupting on the upper-left mountain ridge
                out.push({ id: 'volcano', x: -255, y: 175, w: 205, h: 205, angle: 5, opacity: 150 });
            }
        }

        if (set.has('dragon')) {
            // Swooping fire-breathing crayon dragons across the upper sky
            out.push({ id: 'dragon', x: -355, y: 248, w: 420, h: 116, angle: -10, opacity: 180 });
            if (mid) {
                out.push({ id: 'dragon', x: 355, y: 242, w: 395, h: 110, angle: 10, flipX: true, opacity: 175 });
            }
        }

        if (set.has('meteor')) {
            out.push({ id: 'meteor', x: 115, y: 215, w: 235, h: 235, angle: -6, opacity: 168 });
            if (epic) {
                out.push({ id: 'meteor', x: -95, y: 232, w: 175, h: 175, angle: -12, opacity: 152 });
            }
        }

        if (set.has('tornado')) {
            out.push({ id: 'tornado', x: 505, y: 42, w: 245, h: 280, angle: 6, opacity: 168 });
        }

        if (set.has('tsunami')) {
            out.push({ id: 'tsunami', x: -492, y: 38, w: 270, h: 230, angle: -4, opacity: 165 });
        }

        if (set.has('storm')) {
            out.push({ id: 'storm', x: -10, y: 268, w: 175, h: 175, angle: -3, opacity: 160 });
            if (epic) {
                out.push({ id: 'storm', x: 240, y: -225, w: 150, h: 150, angle: 4, opacity: 140 });
            }
        }

        return out;
    }

    /** Crayon sky fire, bubbling lava border, scorched cracks & ember sparks drawn directly on the paper. */
    private _drawCatastropheWash(ids: string[]): void {
        const wash = new Node('CatastropheCrayonWash');
        wash.layer = this.node.layer;
        this.node.addChild(wash);
        wash.addComponent(UITransform).setContentSize(1280, 720);
        const g = wash.addComponent(Graphics);
        this._washNode = wash;

        const level = Math.min(1, ids.length / 5);
        const hasFire = ids.includes('volcano') || ids.includes('dragon') || ids.includes('meteor');

        // 1. Warm apocalyptic crayon paper tint around top & bottom margins
        if (hasFire) {
            g.fillColor = new Color(255, 128, 48, Math.round(22 + 28 * level));
            g.rect(-628, 180, 1256, 168);
            g.fill();
            g.fillColor = new Color(235, 74, 32, Math.round(20 + 26 * level));
            g.rect(-628, -348, 1256, 125);
            g.fill();
        } else {
            g.fillColor = new Color(96, 118, 152, Math.round(22 + 20 * level));
            g.rect(-628, 190, 1256, 158);
            g.fill();
        }

        // 2. Kid-crayon zigzag fire/sky strokes along the top horizon & bubbling lava river along the bottom
        if (hasFire) {
            g.strokeColor = new Color(232, 82, 34, Math.round(85 + 65 * level));
            g.lineWidth = 5;
            for (let row = 0; row < 3; row++) {
                const baseY = 292 + row * 18;
                g.moveTo(-615, baseY);
                for (let x = -585; x <= 615; x += 34) {
                    const jag = ((x * 17 + row * 31) % 19) - 9;
                    g.lineTo(x, baseY + jag);
                }
                g.stroke();
            }

            // Bubbling crayon lava waves along bottom margin
            g.strokeColor = new Color(242, 98, 28, Math.round(95 + 70 * level));
            g.lineWidth = 6;
            g.moveTo(-615, -326);
            for (let x = -590; x <= 615; x += 28) {
                const wave = Math.sin(x * 0.045) * 11;
                g.lineTo(x, -326 + wave);
            }
            g.stroke();

            g.strokeColor = new Color(255, 186, 42, Math.round(90 + 60 * level));
            g.lineWidth = 4;
            g.moveTo(-615, -338);
            for (let x = -590; x <= 615; x += 26) {
                const wave = Math.cos(x * 0.05) * 8;
                g.lineTo(x, -338 + wave);
            }
            g.stroke();
        }

        // 3. Hand-drawn crayon ground cracks & flying glowing embers across the page
        if (ids.length >= 3) {
            g.strokeColor = new Color(150, 56, 28, Math.round(70 + 45 * level));
            g.lineWidth = 2.8;
            const cracks: Array<[number, number][]> = [
                [[-360, -260], [-332, -215], [-344, -182], [-312, -148]],
                [[350, -255], [322, -210], [338, -176], [304, -142]],
                [[-210, 260], [-188, 218], [-202, 190]],
                [[230, 255], [206, 216], [220, 184]],
            ];
            for (const pts of cracks) {
                g.moveTo(pts[0][0], pts[0][1]);
                for (let k = 1; k < pts.length; k++) g.lineTo(pts[k][0], pts[k][1]);
                g.stroke();
            }

            // Crayon ember dots & flame flecks
            const emberCount = 18 + ids.length * 4;
            for (let e = 0; e < emberCount; e++) {
                const ex = ((e * 173) % 1140) - 570;
                const ey = ((e * 97) % 600) - 300;
                g.fillColor = e % 2 === 0
                    ? new Color(245, 92, 34, 130)
                    : new Color(255, 186, 44, 135);
                g.circle(ex, ey, 3 + (e % 3) * 1.5);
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
