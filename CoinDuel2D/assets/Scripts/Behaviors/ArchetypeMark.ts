import { Color, Graphics, Node, UITransform } from 'cc';

export type ArchetypeKind = 'heavy' | 'pulse' | 'ricochet';

/**
 * Readable sketchbook rim markings for coin archetypes, so every role is
 * recognisable at a glance by silhouette (not only by colour):
 *  - heavy:    thick slate double rim + 4 rivets
 *  - pulse:    violet inner ring + 8 radiating ticks
 *  - ricochet: orange zig-zag rim
 */
export class ArchetypeMark {
    public static readonly NODE_NAME = 'ArchetypeMark';

    public static draw(coin: Node, kind: ArchetypeKind): void {
        if (!coin?.isValid) return;
        let mark = coin.getChildByName(ArchetypeMark.NODE_NAME);
        const ut = coin.getComponent(UITransform);
        const r = Math.max(16, ut ? Math.min(ut.width, ut.height) / 2 : 32);
        if (!mark) {
            mark = new Node(ArchetypeMark.NODE_NAME);
            mark.layer = coin.layer;
            coin.addChild(mark);
            mark.addComponent(UITransform).setContentSize(r * 2.4, r * 2.4);
        }
        const g = mark.getComponent(Graphics) ?? mark.addComponent(Graphics);
        g.clear();
        const ink = new Color(36, 30, 26, 235);

        if (kind === 'heavy') {
            g.strokeColor = ink;
            g.lineWidth = 6;
            g.circle(0, 0, r * 1.02);
            g.stroke();
            g.strokeColor = new Color(120, 128, 142, 255);
            g.lineWidth = 3.4;
            g.circle(0, 0, r * 1.02);
            g.stroke();
            g.fillColor = new Color(70, 76, 88, 255);
            for (let i = 0; i < 4; i++) {
                const a = Math.PI / 4 + (i * Math.PI) / 2;
                g.circle(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86, 3.6);
            }
            g.fill();
        } else if (kind === 'pulse') {
            const violet = new Color(150, 96, 220, 245);
            g.strokeColor = violet;
            g.lineWidth = 3;
            g.circle(0, 0, r * 1.06);
            g.stroke();
            g.lineWidth = 2.4;
            for (let i = 0; i < 8; i++) {
                const a = (i * Math.PI) / 4;
                g.moveTo(Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12);
                g.lineTo(Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3);
            }
            g.stroke();
        } else {
            const orange = new Color(240, 132, 40, 250);
            g.strokeColor = ink;
            g.lineWidth = 5;
            ArchetypeMark._zigzag(g, r * 1.04, 14, r * 0.1);
            g.stroke();
            g.strokeColor = orange;
            g.lineWidth = 2.8;
            ArchetypeMark._zigzag(g, r * 1.04, 14, r * 0.1);
            g.stroke();
        }
    }

    private static _zigzag(g: Graphics, radius: number, teeth: number, amp: number): void {
        const steps = teeth * 2;
        for (let i = 0; i <= steps; i++) {
            const a = (i / steps) * Math.PI * 2;
            const rr = radius + (i % 2 === 0 ? amp : -amp);
            const x = Math.cos(a) * rr;
            const y = Math.sin(a) * rr;
            if (i === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
        }
        g.close();
    }
}
