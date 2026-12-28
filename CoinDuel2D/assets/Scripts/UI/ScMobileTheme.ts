import { Color, Graphics, Label, Node, Sprite, UITransform, Vec3 } from 'cc';
import { KidArt } from './KidArt';

/**
 * Shared SC Mobile × Moonshot visual theme + Scenario UI asset paths
 * used across Main Menu (BankingShellUI), Level Mode (UIManager / MechanicInteractHUD),
 * and Ladder Mode (LadderManager).
 */
export class ScMobileTheme {
    public static readonly HEADER_BG = 'textures/sc_ui/sc_header_bg';
    public static readonly DEBIT_CARD_BG = 'textures/sc_ui/sc_debit_card_bg';
    public static readonly HUD_BAR_BG = 'textures/sc_ui/sc_hud_bar';
    public static readonly ARENA_BG = 'textures/sc_ui/sc_arena_bg';

    public static readonly NAVY_DEEP = new Color(6, 24, 84, 255);      // #061854
    public static readonly NAVY_CARD = new Color(11, 36, 114, 255);    // #0B2472
    public static readonly NAVY_GLASS = new Color(8, 28, 92, 236);     // semi-opaque HUD navy
    public static readonly BLUE = new Color(4, 115, 234, 255);         // #0473EA
    public static readonly BLUE_GLOW = new Color(96, 178, 255, 255);
    public static readonly EMERALD = new Color(56, 210, 0, 255);       // #38D200
    public static readonly EMERALD_DARK = new Color(14, 148, 72, 255);
    public static readonly BG_LIGHT = new Color(243, 246, 251, 255);   // #F3F6FB
    public static readonly WHITE = new Color(255, 255, 255, 255);
    public static readonly INK = new Color(15, 27, 61, 255);           // #0F1B3D
    public static readonly MUTED = new Color(102, 116, 148, 255);      // #667494
    public static readonly BORDER = new Color(218, 226, 240, 255);
    public static readonly RED = new Color(235, 68, 88, 255);
    public static readonly GOLD = new Color(255, 206, 56, 255);

    /** Draw a crisp SC Mobile rounded pill/card with optional top emerald/blue accent strip. */
    public static drawCard(
        g: Graphics,
        w: number,
        h: number,
        r: number,
        fill: Color,
        stroke?: Color,
        lineWidth = 1.8,
        accentTop?: Color,
    ): void {
        g.clear();
        g.fillColor = fill;
        g.roundRect(-w / 2, -h / 2, w, h, r);
        g.fill();
        if (accentTop) {
            g.fillColor = accentTop;
            g.roundRect(-w / 2 + r * 0.6, h / 2 - 3.5, Math.max(8, w - r * 1.2), 3.5, 2);
            g.fill();
        }
        if (stroke) {
            g.strokeColor = stroke;
            g.lineWidth = lineWidth;
            g.roundRect(-w / 2, -h / 2, w, h, r);
            g.stroke();
        }
    }

    /** Attach a Scenario-generated SC Mobile UI texture as the background Sprite of `host`. */
    public static attachBgSprite(
        host: Node,
        path: string,
        w: number,
        h: number,
        onLoaded?: () => void,
        childName = 'ScArtBg',
    ): void {
        if (!host?.isValid) return;
        KidArt.loadFrame(path, (sf) => {
            if (!host.isValid || !sf) return;
            let n = host.getChildByName(childName);
            if (!n) {
                n = new Node(childName);
                n.layer = host.layer;
                host.addChild(n);
                n.setSiblingIndex(0);
                n.addComponent(UITransform);
            }
            n.getComponent(UITransform)!.setContentSize(w, h);
            n.setPosition(0, 0, 0);
            n.setScale(Vec3.ONE);
            const sp = n.getComponent(Sprite) ?? n.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            sp.type = Sprite.Type.SIMPLE;
            sp.spriteFrame = sf;
            onLoaded?.();
        });
    }

    /** Restyle any existing Cocos UI button/panel node (e.g. UIManager Back/Music/Score/Level) into SC Mobile fintech chrome. */
    public static styleHudNode(
        node: Node | null | undefined,
        fill: Color,
        stroke: Color,
        opts?: { radius?: number; accentTop?: Color; textColor?: Color; keepSprite?: boolean; useHudArt?: boolean },
    ): void {
        if (!node?.isValid) return;
        node.angle = 0; // Remove hand-drawn crayon tilt!
        const ut = node.getComponent(UITransform);
        const w = ut && ut.width > 0 ? ut.width : 90;
        const h = ut && ut.height > 0 ? ut.height : 48;
        const r = opts?.radius ?? Math.min(16, Math.round(h * 0.34));

        // Remove any legacy SketchDraw overlay child so crayon scribbles never show through.
        const oldSketch = node.getChildByName('SketchBg');
        if (oldSketch?.isValid) oldSketch.active = false;

        let bg = node.getChildByName('ScHudBg');
        if (!bg) {
            bg = new Node('ScHudBg');
            bg.layer = node.layer;
            node.addChild(bg);
            bg.setSiblingIndex(0);
            bg.addComponent(UITransform);
        }
        bg.getComponent(UITransform)!.setContentSize(w, h);
        const g = bg.getComponent(Graphics) ?? bg.addComponent(Graphics);
        ScMobileTheme.drawCard(g, w, h, r, fill, stroke, 1.8, opts?.accentTop);

        if (opts?.useHudArt) {
            ScMobileTheme.attachBgSprite(bg, ScMobileTheme.HUD_BAR_BG, w, h, () => {
                if (g.isValid) g.clear();
            });
        }

        // If the host node itself had a flat solid Sprite (not an icon we want to keep), hide it cleanly.
        const sp = node.getComponent(Sprite);
        if (sp && !opts?.keepSprite) {
            sp.enabled = false;
        }

        const tc = opts?.textColor ?? ScMobileTheme.WHITE;
        for (const lbl of node.getComponentsInChildren(Label)) {
            lbl.useSystemFont = true;
            lbl.fontFamily = 'Segoe UI, -apple-system, Roboto, sans-serif';
            lbl.color = tc;
            lbl.isBold = true;
        }
    }
}
