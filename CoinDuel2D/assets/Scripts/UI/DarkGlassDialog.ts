import { Button, Color, Graphics, Label, Node, Sprite, UITransform, Vec3 } from 'cc';
import { FintechTheme as T } from './FintechTheme';
import { UITweens } from './UITweens';

export type GlassButtonKind = 'primary' | 'secondary';

/**
 * Dark glass / slate restyle for prefab result boards & dialogs (UIWin, UIFail, UIConfirm, UIRank).
 * Card #151A22 @ ~92%, 1px light border, 16px radius, soft shadow, flat pill buttons
 * (primary gold with dark text, secondary slate). Keeps every node, Button and callback: it only
 * hides the cartoon Sprites / crayon overlays and draws Graphics underneath. Idempotent.
 *
 * Plain helper (not a Component).
 */
export class DarkGlassDialog {
    private static _basePos = new WeakMap<Node, Vec3>();

    /**
     * Restyle a board in place.
     * @param title     optional title shown inside the card top (head ribbon sprite is hidden)
     * @param primaryRe button names matching this regex become gold primary pills
     */
    public static styleBoard(
        board: Node | null | undefined,
        opts?: { title?: string; titleColor?: Color; accent?: Color; primaryRe?: RegExp; buttonH?: number; buttonY?: number; deepLabels?: boolean },
    ): void {
        if (!board?.isValid) return;
        board.angle = 0;
        const ut = board.getComponent(UITransform);
        const w = ut?.width || 440;
        const h = ut?.height || 300;

        const sp = board.getComponent(Sprite);
        if (sp) sp.enabled = false;
        const sketch = board.getChildByName('SketchBg');
        if (sketch) sketch.active = false;

        let bg = board.getChildByName('GlassBg');
        if (!bg) {
            bg = new Node('GlassBg');
            bg.layer = board.layer;
            board.addChild(bg);
            bg.addComponent(UITransform);
        }
        bg.setSiblingIndex(0);
        bg.getComponent(UITransform)!.setContentSize(w, h);
        const g = bg.getComponent(Graphics) ?? bg.addComponent(Graphics);
        T.drawCard(g, w, h, { r: 16, fill: T.CARD_GLASS, shadow: true, accent: opts?.accent ?? null });

        const primaryRe = opts?.primaryRe ?? /next|retry|ok/i;
        const btnH = opts?.buttonH ?? 50;

        for (const child of board.children) {
            if (child === bg) continue;
            const name = child.name;
            if (/^line/i.test(name)) {
                // Prefab divider sprites -> faint hairlines.
                const ls = child.getComponent(Sprite);
                if (ls) ls.color = new Color(255, 255, 255, 26);
                continue;
            }
            if (/icon$/i.test(name)) {
                // Cartoon row icons -> quiet monochrome glyphs.
                const is = child.getComponent(Sprite);
                if (is) is.color = new Color(139, 147, 161, 230);
                continue;
            }
            if (/^head$/i.test(name)) {
                DarkGlassDialog._styleHead(child, w, h, opts?.title, opts?.titleColor ?? T.TEXT);
                continue;
            }
            if (child.getComponent(Button) || /^(btn|button)/i.test(name)) {
                const kind: GlassButtonKind = primaryRe.test(name) ? 'primary' : 'secondary';
                DarkGlassDialog.styleButton(child, kind, btnH);
                if (opts?.buttonY !== undefined) child.setPosition(child.position.x, opts.buttonY, 0);
                continue;
            }
        }
        // Prefab labels (keys, values; rank rows when deepLabels): flat sans, light, no outline.
        // Only direct children by default, so runtime payoff labels (stars, streak) keep their colours.
        const labels = opts?.deepLabels
            ? board.getComponentsInChildren(Label)
            : board.children.map((c) => c.getComponent(Label)).filter((l): l is Label => !!l);
        for (const lbl of labels) {
            if (DarkGlassDialog._insideButton(lbl.node, board)) continue;
            if (lbl.node.name === 'GlassTitle' || lbl.node.parent?.name === 'head') continue;
            if (lbl.node.name === 'PerfectBanner' || lbl.node.name === 'PityLine' || lbl.node.name === 'StreakLost') continue;
            const n = lbl.node.name;
            const isValue = /value/i.test(n);
            const isKey = /key/i.test(n);
            T.restyleLabel(lbl, isKey ? T.MUTED : T.TEXT, { mono: isValue, bold: isValue ? true : undefined });
        }
    }

    /** Flat pill button: primary gold w/ dark text, secondary slate w/ light text. */
    public static styleButton(btnNode: Node, kind: GlassButtonKind, height = 50): void {
        if (!btnNode?.isValid) return;
        btnNode.angle = 0;
        const ut = btnNode.getComponent(UITransform);
        const w = Math.max(120, Math.min((ut?.width || 160) - 12, 220));
        const h = height;
        const sp = btnNode.getComponent(Sprite);
        if (sp) sp.enabled = false;
        const sketch = btnNode.getChildByName('SketchBg');
        if (sketch) sketch.active = false;
        const icon = btnNode.getChildByName('SketchIconOverlay');
        if (icon) icon.active = false;
        let pill = btnNode.getChildByName('GlassPill');
        if (!pill) {
            pill = new Node('GlassPill');
            pill.layer = btnNode.layer;
            btnNode.addChild(pill);
            pill.addComponent(UITransform);
        }
        pill.setSiblingIndex(0);
        pill.getComponent(UITransform)!.setContentSize(w, h);
        T.paintPill(pill, w, h, kind);
        // Hit area matches the visible pill.
        ut?.setContentSize(w, h);
        const fg = T.pillText(kind);
        for (const lbl of btnNode.getComponentsInChildren(Label)) {
            T.restyleLabel(lbl, fg, { bold: true, size: 18 });
            lbl.overflow = Label.Overflow.SHRINK;
            lbl.node.getComponent(UITransform)?.setContentSize(w - 20, h - 8);
        }
        const b = btnNode.getComponent(Button);
        if (b) {
            b.transition = Button.Transition.SCALE;
            b.zoomScale = 0.94;
            b.duration = 0.06;
        }
    }

    /**
     * Show a modal board with the shared in-scene modal transition (UITweens.panelSwap:
     * 250ms crossfade + 12px slide). Remembers the prefab rest position so repeated opens never drift.
     */
    public static present(board: Node | null | undefined): void {
        if (!board?.isValid) return;
        let base = DarkGlassDialog._basePos.get(board);
        if (!base) {
            base = board.position.clone();
            DarkGlassDialog._basePos.set(board, base);
        }
        board.setPosition(base);
        board.setScale(1, 1, 1);
        UITweens.panelSwap(null, board);
    }

    private static _styleHead(head: Node, w: number, h: number, title: string | undefined, color: Color): void {
        head.angle = 0;
        const sp = head.getComponent(Sprite);
        if (sp) sp.enabled = false;
        const sketch = head.getChildByName('SketchBg');
        if (sketch) sketch.active = false;
        // Title sits inside the card top; head box shrinks so anything stacked above it hugs the card.
        head.getComponent(UITransform)?.setContentSize(w - 40, 40);
        head.setPosition(0, h / 2 - 34, 0);
        const own = head.getComponentsInChildren(Label).find((l) => l.node.name !== 'GlassTitle');
        let lbl: Label | null = own ?? null;
        if (!lbl) {
            let tn = head.getChildByName('GlassTitle');
            if (!tn) {
                tn = new Node('GlassTitle');
                tn.layer = head.layer;
                head.addChild(tn);
                tn.addComponent(UITransform);
            }
            lbl = tn.getComponent(Label) ?? tn.addComponent(Label);
        }
        lbl.node.setPosition(0, 0, 0);
        lbl.node.angle = 0;
        lbl.node.getComponent(UITransform)?.setContentSize(w - 60, 40);
        if (title !== undefined) lbl.string = title;
        T.restyleLabel(lbl, color, { bold: true, size: 26 });
        lbl.overflow = Label.Overflow.SHRINK;
        lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
    }

    private static _insideButton(n: Node, stop: Node): boolean {
        let p: Node | null = n;
        while (p && p !== stop) {
            if (p.getComponent(Button)) return true;
            p = p.parent;
        }
        return false;
    }
}
