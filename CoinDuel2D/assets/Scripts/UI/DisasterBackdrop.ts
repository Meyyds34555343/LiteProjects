import { _decorator, Component, Node, Sprite, Tween, tween, UIOpacity, UITransform, Vec3 } from 'cc';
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

interface Slot { x: number; y: number; size: number; angle: number }

/** Outside the table rails (table is 1280x720 in Ladder), peeking in from the screen edges behind the board. */
const SLOTS: Slot[] = [
    { x: -770, y: 150, size: 250, angle: -8 },
    { x: 770, y: -120, size: 250, angle: 7 },
    { x: -600, y: -455, size: 220, angle: 5 },
    { x: 600, y: 455, size: 220, angle: -6 },
    { x: 760, y: 300, size: 200, angle: 10 },
    { x: -760, y: -280, size: 200, angle: -10 },
];

/**
 * Kid-crayon disaster scenery around the Ladder board (volcano, tornado, meteors, tsunami, storm, dragon).
 * Decoration only: rendered behind the table, never touches physics. The list per rank comes from
 * `ladder.json → tiers[].scenery`, editable in the web editor's 🏆 Ladder panel.
 */
@ccclass('DisasterBackdrop')
export class DisasterBackdrop extends Component {
    private _items: Node[] = [];

    /** Show `ids` (max 6) behind the board inside `parent` at `siblingIndex`. Replaces any previous scenery. */
    public static show(parent: Node | null | undefined, ids: readonly string[] | undefined, siblingIndex: number): DisasterBackdrop | null {
        if (!parent?.isValid) return null;
        let host = parent.getChildByName('DisasterBackdrop');
        if (!host) {
            host = new Node('DisasterBackdrop');
            host.layer = parent.layer;
            parent.addChild(host);
            host.addComponent(UITransform).setContentSize(1600, 1000);
        }
        host.setSiblingIndex(Math.max(0, Math.min(siblingIndex, parent.children.length - 1)));
        const comp = host.getComponent(DisasterBackdrop) ?? host.addComponent(DisasterBackdrop);
        comp._build((ids ?? []).filter((id) => !!ART[id]).slice(0, SLOTS.length));
        return comp;
    }

    protected onDestroy(): void {
        this._clear();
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
    }

    private _build(ids: string[]): void {
        this._clear();
        ids.forEach((id, i) => {
            const slot = SLOTS[i];
            const n = new Node(`Disaster_${id}`);
            n.layer = this.node.layer;
            this.node.addChild(n);
            n.setPosition(slot.x, slot.y, 0);
            n.angle = slot.angle;
            const isWide = id === 'dragon';
            const w = isWide ? slot.size * 1.6 : slot.size;
            const h = isWide ? slot.size * 0.42 : slot.size;
            n.addComponent(UITransform).setContentSize(w, h);
            const op = n.addComponent(UIOpacity);
            op.opacity = 0;
            this._items.push(n);
            KidArt.loadFrame(ART[id], (sf) => {
                if (!n.isValid || !sf) return;
                const sp = n.addComponent(Sprite);
                sp.sizeMode = Sprite.SizeMode.CUSTOM;
                sp.spriteFrame = sf;
                tween(op).delay(0.12 * i).to(0.5, { opacity: 215 }).start();
                this._idle(n, id, slot, i);
            });
        });
    }

    /** Gentle per-type idle loop: tornado wobbles/spins, volcano breathes, meteors drift, wave sways. */
    private _idle(n: Node, id: string, slot: Slot, i: number): void {
        const base = new Vec3(slot.x, slot.y, 0);
        const dur = 2.6 + (i % 3) * 0.45;
        switch (id) {
            case 'tornado':
                tween(n)
                    .to(0.5, { angle: slot.angle + 7, scale: new Vec3(0.94, 1.03, 1) }, { easing: 'sineInOut' })
                    .to(0.5, { angle: slot.angle - 7, scale: new Vec3(1.04, 0.98, 1) }, { easing: 'sineInOut' })
                    .union().repeatForever().start();
                break;
            case 'volcano':
                tween(n)
                    .to(dur * 0.5, { scale: new Vec3(1.05, 1.08, 1) }, { easing: 'sineInOut' })
                    .to(dur * 0.5, { scale: new Vec3(1, 1, 1) }, { easing: 'sineInOut' })
                    .union().repeatForever().start();
                break;
            case 'meteor':
                tween(n)
                    .to(dur * 0.5, { position: new Vec3(base.x - 14, base.y - 14, 0) }, { easing: 'sineInOut' })
                    .to(dur * 0.5, { position: base.clone() }, { easing: 'sineInOut' })
                    .union().repeatForever().start();
                break;
            case 'tsunami':
                tween(n)
                    .to(dur * 0.5, { position: new Vec3(base.x + 16, base.y + 4, 0), angle: slot.angle + 3 }, { easing: 'sineInOut' })
                    .to(dur * 0.5, { position: base.clone(), angle: slot.angle }, { easing: 'sineInOut' })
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
