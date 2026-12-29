import {
    Button,
    Color,
    EventTouch,
    Graphics,
    Label,
    Mask,
    Node,
    ScrollView,
    Tween,
    UITransform,
    Vec3,
    tween,
} from 'cc';
import { Haptics } from './Haptics';
import { UITweens } from './UITweens';

/**
 * Landscape fintech DARK theme tokens + tiny runtime UI builders shared by every menu
 * (Home / Vault / Level Mode / Codex / Win / Fail / Quit). Dark only: there is no light
 * theme, so going from any menu into the obsidian arena never flashes bright.
 *
 * Not a Component (plain helper module), so it does not break the one-@ccclass-per-file rule.
 */
export class FintechTheme {
    // ---- surface tokens ----
    public static readonly BG = new Color(13, 16, 21, 255);          // #0D1015
    public static readonly CARD = new Color(21, 26, 34, 255);        // #151A22
    public static readonly CARD_GLASS = new Color(21, 26, 34, 235);  // #151A22 @ ~92%
    public static readonly RAISED = new Color(27, 33, 43, 255);      // #1B212B
    public static readonly BORDER = new Color(255, 255, 255, 26);    // rgba(255,255,255,0.10)
    public static readonly BORDER_STRONG = new Color(255, 255, 255, 46);
    public static readonly HAIRLINE = new Color(255, 255, 255, 18);
    // ---- text tokens ----
    public static readonly TEXT = new Color(232, 234, 237, 255);     // #E8EAED
    public static readonly MUTED = new Color(139, 147, 161, 255);    // #8B93A1
    public static readonly FAINT = new Color(92, 99, 112, 255);
    public static readonly INK_ON_GOLD = new Color(13, 16, 21, 255);
    // ---- accents ----
    public static readonly GOLD = new Color(230, 168, 23, 255);      // #E6A817
    public static readonly GOLD_SOFT = new Color(230, 168, 23, 38);
    public static readonly GOLD_LINE = new Color(230, 168, 23, 110);
    public static readonly SUCCESS = new Color(34, 197, 94, 255);    // #22C55E
    public static readonly SUCCESS_SOFT = new Color(34, 197, 94, 34);
    public static readonly DANGER = new Color(248, 113, 113, 255);   // #F87171
    public static readonly DANGER_SOFT = new Color(248, 113, 113, 34);

    // ---- type ----
    public static readonly SANS = 'Inter, "Segoe UI", -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';
    /** Fixed-width digits (tabular-nums substitute): balances & counters never jitter while rolling. */
    public static readonly MONO = 'Menlo, Consolas, "SF Mono", "Roboto Mono", "Courier New", monospace';

    // ---- layout ----
    public static readonly RAIL_W = 84;
    public static readonly RADIUS = 16;

    /** `2504` -> `2,504` (locale-independent so digits stay stable). */
    public static fmt(n: number): string {
        const v = Math.round(Number.isFinite(n) ? n : 0);
        const s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        return v < 0 ? '-' + s : s;
    }

    public static node(parent: Node, name: string, w: number, h: number, x = 0, y = 0): Node {
        const n = new Node(name);
        n.layer = parent.layer;
        parent.addChild(n);
        n.setPosition(x, y, 0);
        n.addComponent(UITransform).setContentSize(w, h);
        return n;
    }

    /** Flat rounded card: fill + 1px light border (+ optional soft multi-step shadow and top accent). */
    public static drawCard(
        g: Graphics,
        w: number,
        h: number,
        opts?: { r?: number; fill?: Color; stroke?: Color | null; lineWidth?: number; shadow?: boolean; accent?: Color | null; clear?: boolean },
    ): void {
        const r = Math.min(opts?.r ?? FintechTheme.RADIUS, w / 2, h / 2);
        if (opts?.clear !== false) g.clear();
        if (opts?.shadow) {
            // Soft feathered drop shadow (5 widening low-alpha steps, offset down).
            for (let i = 5; i >= 1; i--) {
                g.fillColor = new Color(0, 0, 0, 12 + (5 - i) * 6);
                const s = i * 3;
                g.roundRect(-w / 2 - s, -h / 2 - s - 6, w + s * 2, h + s * 2, r + s);
                g.fill();
            }
        }
        g.fillColor = opts?.fill ?? FintechTheme.CARD;
        g.roundRect(-w / 2, -h / 2, w, h, r);
        g.fill();
        if (opts?.accent) {
            g.fillColor = opts.accent;
            g.roundRect(-w / 2 + r, h / 2 - 2, Math.max(8, w - r * 2), 2, 1);
            g.fill();
        }
        const stroke = opts?.stroke === undefined ? FintechTheme.BORDER : opts.stroke;
        if (stroke) {
            g.strokeColor = stroke;
            g.lineWidth = opts?.lineWidth ?? 1;
            g.roundRect(-w / 2 + 0.5, -h / 2 + 0.5, w - 1, h - 1, r);
            g.stroke();
        }
    }

    public static card(
        parent: Node,
        name: string,
        w: number,
        h: number,
        x: number,
        y: number,
        opts?: { r?: number; fill?: Color; stroke?: Color | null; lineWidth?: number; shadow?: boolean; accent?: Color | null },
    ): Node {
        const n = FintechTheme.node(parent, name, w, h, x, y);
        FintechTheme.drawCard(n.addComponent(Graphics), w, h, opts);
        return n;
    }

    public static label(
        parent: Node,
        text: string,
        size: number,
        color: Color,
        opts?: {
            bold?: boolean; w?: number; h?: number; x?: number; y?: number;
            align?: 'left' | 'center' | 'right'; mono?: boolean; name?: string; wrap?: boolean; vTop?: boolean;
        },
    ): Label {
        const w = opts?.w ?? 200;
        const h = opts?.h ?? Math.round(size * 1.5);
        const n = FintechTheme.node(parent, opts?.name ?? 'Lbl', w, h, opts?.x ?? 0, opts?.y ?? 0);
        const lbl = n.addComponent(Label);
        lbl.useSystemFont = true;
        lbl.fontFamily = opts?.mono ? FintechTheme.MONO : FintechTheme.SANS;
        lbl.string = text;
        lbl.fontSize = size;
        lbl.lineHeight = Math.round(size * 1.25);
        lbl.isBold = opts?.bold ?? false;
        lbl.color = color;
        lbl.enableWrapText = !!opts?.wrap;
        lbl.overflow = Label.Overflow.SHRINK;
        const a = opts?.align ?? 'center';
        lbl.horizontalAlign = a === 'left' ? Label.HorizontalAlign.LEFT : a === 'right' ? Label.HorizontalAlign.RIGHT : Label.HorizontalAlign.CENTER;
        lbl.verticalAlign = opts?.vTop ? Label.VerticalAlign.TOP : Label.VerticalAlign.CENTER;
        return lbl;
    }

    /** Restyle an existing (prefab) Label into the flat dark theme: system sans, no outline/shadow. */
    public static restyleLabel(lbl: Label | null | undefined, color: Color, opts?: { mono?: boolean; bold?: boolean; size?: number }): void {
        if (!lbl?.isValid) return;
        lbl.useSystemFont = true;
        lbl.fontFamily = opts?.mono ? FintechTheme.MONO : FintechTheme.SANS;
        lbl.color = color;
        lbl.enableOutline = false;
        lbl.enableShadow = false;
        if (opts?.bold !== undefined) lbl.isBold = opts.bold;
        if (opts?.size) {
            lbl.fontSize = opts.size;
            lbl.lineHeight = Math.round(opts.size * 1.25);
        }
    }

    /**
     * Immediate press feel used by every menu control: 0.94 scale punch + UI tick + haptic on
     * TOUCH_START (not on release), spring back on release; action fires on Button CLICK so a
     * drag inside a ScrollView still cancels it.
     */
    public static attachPress(node: Node, onClick: () => void, opts?: { sound?: boolean; scale?: number }): void {
        const btn = node.getComponent(Button) ?? node.addComponent(Button);
        btn.transition = Button.Transition.NONE;
        const down = opts?.scale ?? 0.94;
        const base = node.scale.clone();
        node.on(Node.EventType.TOUCH_START, (_e: EventTouch) => {
            if (!btn.interactable) return;
            Tween.stopAllByTarget(node);
            node.setScale(base.x * down, base.y * down, base.z);
            if (opts?.sound !== false) UITweens.sfx('tick');
            Haptics.tap();
        });
        const up = () => {
            if (!node.isValid) return;
            Tween.stopAllByTarget(node);
            tween(node)
                .to(0.07, { scale: new Vec3(base.x * 1.03, base.y * 1.03, base.z) }, { easing: 'quadOut' })
                .to(0.08, { scale: base }, { easing: 'quadIn' })
                .start();
        };
        node.on(Node.EventType.TOUCH_END, up);
        node.on(Node.EventType.TOUCH_CANCEL, up);
        node.on(Button.EventType.CLICK, () => onClick());
    }

    /** Flat pill button. primary = gold w/ dark text, secondary = slate w/ light text. */
    public static pill(
        parent: Node,
        text: string,
        w: number,
        h: number,
        x: number,
        y: number,
        kind: 'primary' | 'secondary' | 'ghost' | 'success' | 'danger' | 'disabled',
        onClick: () => void,
        fontSize = 15,
        name?: string,
    ): Node {
        const n = FintechTheme.node(parent, name ?? `Pill_${text}`, w, h, x, y);
        FintechTheme.paintPill(n, w, h, kind);
        const fg = FintechTheme.pillText(kind);
        FintechTheme.label(n, text, fontSize, fg, { bold: true, w: w - 14, h: h - 4, name: 'Text' });
        FintechTheme.attachPress(n, onClick);
        return n;
    }

    public static pillText(kind: string): Color {
        if (kind === 'primary') return FintechTheme.INK_ON_GOLD;
        if (kind === 'success') return FintechTheme.SUCCESS;
        if (kind === 'danger') return FintechTheme.DANGER;
        if (kind === 'disabled') return FintechTheme.FAINT;
        return FintechTheme.TEXT;
    }

    public static paintPill(n: Node, w: number, h: number, kind: string): void {
        const g = n.getComponent(Graphics) ?? n.addComponent(Graphics);
        const r = h / 2;
        if (kind === 'primary') {
            FintechTheme.drawCard(g, w, h, { r, fill: FintechTheme.GOLD, stroke: null });
        } else if (kind === 'success') {
            FintechTheme.drawCard(g, w, h, { r, fill: FintechTheme.SUCCESS_SOFT, stroke: new Color(34, 197, 94, 90) });
        } else if (kind === 'danger') {
            FintechTheme.drawCard(g, w, h, { r, fill: FintechTheme.DANGER_SOFT, stroke: new Color(248, 113, 113, 90) });
        } else if (kind === 'ghost') {
            FintechTheme.drawCard(g, w, h, { r, fill: new Color(0, 0, 0, 0), stroke: FintechTheme.BORDER_STRONG });
        } else if (kind === 'disabled') {
            FintechTheme.drawCard(g, w, h, { r, fill: FintechTheme.CARD, stroke: FintechTheme.BORDER });
        } else {
            FintechTheme.drawCard(g, w, h, { r, fill: FintechTheme.RAISED, stroke: FintechTheme.BORDER_STRONG });
        }
    }

    /** Small status chip (biome tags, EQUIPPED, LOCKED). */
    public static chip(parent: Node, text: string, x: number, y: number, fg: Color, bg: Color, fontSize = 11, minW = 0): Node {
        const w = Math.max(minW, Math.round(text.length * fontSize * 0.62 + 18));
        const h = Math.round(fontSize * 2);
        const n = FintechTheme.node(parent, `Chip_${text}`, w, h, x, y);
        FintechTheme.drawCard(n.addComponent(Graphics), w, h, { r: h / 2, fill: bg, stroke: new Color(fg.r, fg.g, fg.b, 70) });
        FintechTheme.label(n, text, fontSize, fg, { bold: true, w: w - 8, h, name: 'Text' });
        return n;
    }

    /** 5-segment level meter (Lv.1..5). */
    public static levelSegments(parent: Node, x: number, y: number, w: number, lv: number, max = 5, on: Color = FintechTheme.GOLD): Node {
        const n = FintechTheme.node(parent, 'LvSegments', w, 8, x, y);
        const g = n.addComponent(Graphics);
        const gap = 5;
        const segW = (w - gap * (max - 1)) / max;
        for (let i = 0; i < max; i++) {
            g.fillColor = i < lv ? on : new Color(255, 255, 255, 22);
            g.roundRect(-w / 2 + i * (segW + gap), -3, segW, 6, 3);
            g.fill();
        }
        return n;
    }

    public static hairline(parent: Node, w: number, x: number, y: number): void {
        const n = FintechTheme.node(parent, 'Hairline', w, 1, x, y);
        const g = n.addComponent(Graphics);
        g.fillColor = FintechTheme.HAIRLINE;
        g.rect(-w / 2, -0.5, w, 1);
        g.fill();
    }

    /** Thin progress bar (gold fill on faint track). */
    public static progress(parent: Node, x: number, y: number, w: number, frac: number, h = 4, fill: Color = FintechTheme.GOLD): Node {
        const n = FintechTheme.node(parent, 'Progress', w, h, x, y);
        const g = n.addComponent(Graphics);
        g.fillColor = new Color(255, 255, 255, 20);
        g.roundRect(-w / 2, -h / 2, w, h, h / 2);
        g.fill();
        const f = Math.max(0, Math.min(1, frac));
        if (f > 0) {
            g.fillColor = fill;
            g.roundRect(-w / 2, -h / 2, Math.max(h, w * f), h, h / 2);
            g.fill();
        }
        return n;
    }

    /**
     * Vertical ScrollView with a rect mask. Returns the content node (anchor top-centre, y=0 at top);
     * caller adds rows at negative y and then calls `setContentHeight`.
     */
    public static scrollList(parent: Node, name: string, w: number, h: number, x: number, y: number): { scroll: ScrollView; content: Node } {
        const host = FintechTheme.node(parent, name, w, h, x, y);
        const view = FintechTheme.node(host, 'view', w, h, 0, 0);
        const mask = view.addComponent(Mask);
        mask.type = Mask.Type.GRAPHICS_RECT;
        const content = new Node('content');
        content.layer = view.layer;
        view.addChild(content);
        const ct = content.addComponent(UITransform);
        ct.setAnchorPoint(0.5, 1);
        ct.setContentSize(w, h);
        content.setPosition(0, h / 2, 0);
        const sv = host.addComponent(ScrollView);
        sv.content = content;
        sv.horizontal = false;
        sv.vertical = true;
        sv.inertia = true;
        sv.elastic = true;
        sv.brake = 0.6;
        sv.bounceDuration = 0.25;
        sv.cancelInnerEvents = true;
        return { scroll: sv, content };
    }

    public static setContentHeight(content: Node, viewH: number, used: number): void {
        const t = content.getComponent(UITransform)!;
        t.setContentSize(t.width, Math.max(viewH, used));
    }

    /** Smooth area sparkline with a glowing end dot (draw-on reveal handled by caller via scaleX if wanted). */
    public static sparkline(
        parent: Node, x: number, y: number, w: number, h: number, pts: number[], color: Color, fillArea = true,
        onLast?: (lx: number, ly: number) => void,
    ): Node {
        const n = FintechTheme.node(parent, 'Sparkline', w, h, x, y);
        if (pts.length < 2) return n;
        const g = n.addComponent(Graphics);
        const min = Math.min(...pts);
        const max = Math.max(...pts);
        const span = max - min || 1;
        const stepX = w / (pts.length - 1);
        const P = pts.map((v, i) => ({ x: -w / 2 + i * stepX, y: -h / 2 + 4 + ((v - min) / span) * (h - 10) }));
        if (fillArea) {
            // Two stacked translucent bands fake a vertical gradient under the line.
            for (const [alpha, top] of [[22, 1], [16, 0.55]] as const) {
                g.fillColor = new Color(color.r, color.g, color.b, alpha);
                g.moveTo(P[0].x, -h / 2);
                P.forEach((p) => g.lineTo(p.x, -h / 2 + (p.y + h / 2) * top));
                g.lineTo(P[P.length - 1].x, -h / 2);
                g.close();
                g.fill();
            }
        }
        g.strokeColor = color;
        g.lineWidth = 2.4;
        g.lineCap = Graphics.LineCap.ROUND;
        g.lineJoin = Graphics.LineJoin.ROUND;
        P.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
        g.stroke();
        const last = P[P.length - 1];
        onLast?.(last.x, last.y);
        g.fillColor = new Color(color.r, color.g, color.b, 60);
        g.circle(last.x, last.y, 7);
        g.fill();
        g.fillColor = color;
        g.circle(last.x, last.y, 3.5);
        g.fill();
        return n;
    }
}

export type RailTab = 'home' | 'vault' | 'play' | 'codex' | 'ladder';

/**
 * Persistent left navigation rail (~84px, full height): Home · Vault · Play · Codex · Ladder.
 * Active item gets a gold indicator bar; taps punch to 0.94 + tick immediately on press.
 */
export class FintechNavRail {
    public static build(
        parent: Node,
        W: number,
        H: number,
        active: RailTab,
        onTap: (tab: RailTab) => void,
        opts?: { ladderLocked?: boolean },
    ): Node {
        const T = FintechTheme;
        const rw = T.RAIL_W;
        const rail = T.node(parent, 'NavRail', rw, H, -W / 2 + rw / 2, 0);
        const g = rail.addComponent(Graphics);
        g.fillColor = new Color(16, 20, 26, 255);
        g.rect(-rw / 2, -H / 2, rw, H);
        g.fill();
        g.fillColor = T.BORDER;
        g.rect(rw / 2 - 1, -H / 2, 1, H);
        g.fill();

        // Brand mark
        const logo = T.node(rail, 'Brand', 44, 44, 0, H / 2 - 40);
        const lg = logo.addComponent(Graphics);
        lg.fillColor = T.GOLD;
        lg.circle(0, 0, 18);
        lg.fill();
        lg.strokeColor = new Color(13, 16, 21, 160);
        lg.lineWidth = 2;
        lg.circle(0, 0, 12);
        lg.stroke();
        T.label(logo, 'C', 15, T.INK_ON_GOLD, { bold: true, w: 30, h: 24 });

        const items: { id: RailTab; icon: string; label: string }[] = [
            { id: 'home', icon: '⌂', label: 'Home' },
            { id: 'vault', icon: '◆', label: 'Vault' },
            { id: 'play', icon: '▶', label: 'Play' },
            { id: 'codex', icon: '≡', label: 'Codex' },
            { id: 'ladder', icon: opts?.ladderLocked ? '🔒' : '▲', label: 'Ladder' },
        ];
        const itemH = Math.min(78, Math.floor((H - 120) / items.length));
        const blockH = itemH * items.length;
        const top = Math.min(H / 2 - 88, blockH / 2 + 10);
        items.forEach((it, i) => {
            const y = top - itemH * (i + 0.5);
            const on = it.id === active;
            const item = T.node(rail, `Rail_${it.id}`, rw - 12, itemH - 8, 0, y);
            const ig = item.addComponent(Graphics);
            if (on) {
                T.drawCard(ig, rw - 12, itemH - 8, { r: 12, fill: T.GOLD_SOFT, stroke: null });
            } else {
                // Transparent hit area still needs a drawn rect so the whole cell is tappable visually consistent.
                ig.fillColor = new Color(0, 0, 0, 1);
                ig.roundRect(-(rw - 12) / 2, -(itemH - 8) / 2, rw - 12, itemH - 8, 12);
                ig.fill();
            }
            const fg = on ? T.GOLD : T.MUTED;
            T.label(item, it.icon, it.icon === '🔒' ? 16 : 20, fg, { bold: true, w: rw - 16, h: 26, y: 9, name: 'Icon' });
            T.label(item, it.label, 12, on ? T.TEXT : T.MUTED, { bold: on, w: rw - 14, h: 18, y: -15, name: 'Text' });
            if (on) {
                // Gold indicator bar flush to the rail's left edge.
                const bar = T.node(rail, 'ActiveBar', 4, itemH - 22, -rw / 2 + 2, y);
                const bg = bar.addComponent(Graphics);
                bg.fillColor = T.GOLD;
                bg.roundRect(-2, -(itemH - 22) / 2, 4, itemH - 22, 2);
                bg.fill();
            }
            T.attachPress(item, () => onTap(it.id));
        });
        return rail;
    }
}
