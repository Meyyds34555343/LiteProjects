import {
    BlockInputEvents,
    Button,
    Color,
    Component,
    Graphics,
    Label,
    Node,
    UITransform,
    _decorator,
    view,
} from 'cc';
import { CampaignProgress } from '../Campaign/CampaignProgress';
import { LADDER_UNLOCK_STAGE } from '../Campaign/CampaignConfig';
import { Haptics } from './Haptics';
import { ScMobileTheme } from './ScMobileTheme';
import { BankingShellUI } from './BankingShellUI';
import { SpringMotion } from './SpringMotion';

const { ccclass } = _decorator;

export interface ScLevelsShellCallbacks {
    onBackHome: () => void;
    onOpenGuide: () => void;
    onSelectStage: (index: number) => void;
    onReplayStage: (stageId: number, index: number) => void;
    isLadderUnlocked: () => boolean;
    onGoLadder: () => void;
}

const C_NAVY_DEEP = ScMobileTheme.NAVY_DEEP;
const C_NAVY_CARD = ScMobileTheme.NAVY_CARD;
const C_BLUE = ScMobileTheme.BLUE;
const C_EMERALD = ScMobileTheme.EMERALD;
const C_BG_LIGHT = ScMobileTheme.BG_LIGHT;
const C_WHITE = ScMobileTheme.WHITE;
const C_MUTED = ScMobileTheme.MUTED;
const C_BORDER = ScMobileTheme.BORDER;
const C_GOLD = ScMobileTheme.GOLD;

/**
 * Full-screen SC Mobile portrait Level Select UI attached at runtime onto LevelsScene:
 * - Deep navy Scenario header with ← Back, "Level Mode", ? Guide, and ★ X/36 Milestone bar
 * - 4-column white stage cards with emerald top accent, ✓ badge, 3 stars, and blue ▶ replay button
 * - Current active stage highlighted in deep SC navy with glowing gold border
 * - 5-tab SC Mobile bottom navigation bar (Home · Vault · Play · Codex · Ladder)
 */
@ccclass('ScLevelsShellUI')
export class ScLevelsShellUI extends Component {
    private _root: Node | null = null;
    private _callbacks: ScLevelsShellCallbacks | null = null;
    private _stageCount = 12;
    private _toastText = '';

    public init(hostCanvas: Node, callbacks: ScLevelsShellCallbacks): void {
        this._callbacks = callbacks;
        let root = hostCanvas.getChildByName('ScLevelsShellRoot');
        if (!root) {
            root = new Node('ScLevelsShellRoot');
            root.layer = hostCanvas.layer;
            hostCanvas.addChild(root);
            root.addComponent(UITransform);
            root.addComponent(BlockInputEvents);
        }
        this._root = root;
        view.on('canvas-resize', this._onResize, this);
        this._rebuild();
    }

    public setStageCount(count: number): void {
        this._stageCount = Math.max(1, count);
        this._rebuild();
    }

    public refresh(): void {
        this._rebuild();
    }

    protected onDestroy(): void {
        view.off('canvas-resize', this._onResize, this);
    }

    private _onResize = (): void => {
        if (this.node?.isValid && this._root?.isValid) this._rebuild();
    };

    private _showToast(msg: string): void {
        if (!this._root?.isValid) return;
        const vis = view.getVisibleSize();
        const W = Math.max(360, Math.round(vis.width));
        const H = Math.max(600, Math.round(vis.height));
        const tw = Math.min(W - 36, 400);
        SpringMotion.showPooledToast(this._root, msg, 0, -H / 2 + 104, tw, 1.9);
    }

    private _rebuild(): void {
        const root = this._root;
        if (!root?.isValid) return;
        root.removeAllChildren();

        const vis = view.getVisibleSize();
        const W = Math.max(360, Math.round(vis.width));
        const H = Math.max(600, Math.round(vis.height));
        root.getComponent(UITransform)!.setContentSize(W, H);
        root.setPosition(0, 0, 0);

        // Light banking background
        const bg = this._makeNode(root, 'Bg', W, H, 0, 0);
        const bgG = bg.addComponent(Graphics);
        bgG.fillColor = C_BG_LIGHT;
        bgG.rect(-W / 2, -H / 2, W, H);
        bgG.fill();

        const contentW = Math.min(W - 28, 660);

        // 1. SC Mobile Deep Navy Header (using Scenario sc_header_bg.png)
        const hdrH = Math.min(228, Math.round(H * 0.21));
        const hdr = this._makeNode(root, 'Header', W, hdrH, 0, H / 2 - hdrH / 2);
        const hg = hdr.addComponent(Graphics);
        hg.fillColor = C_NAVY_DEEP;
        hg.rect(-W / 2, -hdrH / 2, W, hdrH);
        hg.fill();
        ScMobileTheme.attachBgSprite(hdr, ScMobileTheme.HEADER_BG, W, hdrH);

        const topRowY = hdrH / 2 - 44;
        // Back button (←)
        this._makeIconBtn(hdr, '←', 50, 50, -contentW / 2 + 28, topRowY, () => {
            this._callbacks?.onBackHome();
        });
        // Title
        const titleNode = this._makeNode(hdr, 'Title', contentW - 140, 42, 0, topRowY);
        this._addLabel(titleNode, 'Level Mode', 30, C_WHITE, true, contentW - 140, 40);
        // Guide button (?)
        this._makeIconBtn(hdr, '?', 50, 50, contentW / 2 - 28, topRowY, () => {
            this._callbacks?.onOpenGuide();
        });

        // Star Milestone Pill Bar inside header
        const stars = CampaignProgress.getTotalStars(12);
        const maxStars = 36;
        const milestones = [
            { need: 6, reward: '6★: Silver Coin Rim' },
            { need: 12, reward: '12★: Boost 1/2 Charged!' },
            { need: 24, reward: '24★: Master Chain Aura' },
            { need: 36, reward: '36★: 3-Star Legend Crown!' },
        ];
        const next = milestones.find((m) => stars < m.need) ?? null;

        const msW = contentW;
        const msH = 74;
        const msBox = this._makeNode(hdr, 'MilestoneBox', msW, msH, 0, -hdrH / 2 + 56);
        this._drawRoundBox(msBox, msW, msH, 18, new Color(4, 15, 56, 200), new Color(4, 115, 234, 185), 1.6);

        const msLeft = this._makeNode(msBox, 'MsLeft', msW * 0.44, 24, -msW * 0.25, 14);
        this._addLabel(msLeft, `★ ${stars} / ${maxStars} Stars`, 16, C_GOLD, true, msW * 0.44, 24, Label.HorizontalAlign.LEFT);

        const msRight = this._makeNode(msBox, 'MsRight', msW * 0.54, 24, msW * 0.21, 14);
        this._addLabel(
            msRight,
            next ? `Next ${next.reward}` : '👑 ALL 3-STAR PERKS!',
            14,
            new Color(150, 255, 128, 255),
            true,
            msW * 0.54,
            24,
            Label.HorizontalAlign.RIGHT,
        );

        // Progress bar track + emerald/gold fill
        const trackW = msW - 36;
        const trackH = 11;
        const track = this._makeNode(msBox, 'MsTrack', trackW, trackH, 0, -14);
        const tg = track.addComponent(Graphics);
        tg.fillColor = new Color(255, 255, 255, 42);
        tg.roundRect(-trackW / 2, -trackH / 2, trackW, trackH, trackH / 2);
        tg.fill();
        const frac = Math.min(1, stars / maxStars);
        if (frac > 0) {
            const fw = Math.max(trackH, Math.round(trackW * frac));
            tg.fillColor = frac >= 0.85 ? C_GOLD : C_EMERALD;
            tg.roundRect(-trackW / 2, -trackH / 2, fw, trackH, trackH / 2);
            tg.fill();
        }

        // 2. 4-Column Stage Grid
        const navH = 74;
        const gridTop = H / 2 - hdrH - 18;
        const gridBot = -H / 2 + navH + 16;
        const availH = Math.max(240, gridTop - gridBot);

        const total = this._stageCount;
        const cols = 4;
        const rows = Math.max(1, Math.ceil(total / cols));
        const gapX = 14;
        const gapY = 14;
        const cellW = Math.floor((contentW - gapX * (cols - 1)) / cols);
        const cellH = Math.min(150, Math.max(106, Math.floor((availH - gapY * (rows - 1)) / rows)));
        const usedH = rows * cellH + (rows - 1) * gapY;
        const startY = gridTop - (availH - usedH) / 2 - cellH / 2;

        // Find highest unlocked unpassed stage to highlight in deep SC navy + gold border
        let activeCurrentStage = -1;
        for (let i = 0; i < total; i++) {
            const sid = i + 1;
            if (CampaignProgress.getStars(sid) === 0 && CampaignProgress.isUnlocked(sid)) {
                activeCurrentStage = sid;
                break;
            }
        }

        for (let i = 0; i < total; i++) {
            const stageId = i + 1;
            const stStars = CampaignProgress.getStars(stageId);
            const passed = stStars > 0;
            const unlocked = CampaignProgress.isUnlocked(stageId);
            const isCurrent = stageId === activeCurrentStage;

            const c = i % cols;
            const r = Math.floor(i / cols);
            const cx = -contentW / 2 + cellW / 2 + c * (cellW + gapX);
            const cy = startY - r * (cellH + gapY);

            const card = this._makeNode(root, `StageCard_${stageId}`, cellW, cellH, cx, cy);
            if (isCurrent) {
                this._drawRoundBox(card, cellW, cellH, 18, C_NAVY_DEEP, C_GOLD, 2.6);
            } else if (passed) {
                this._drawRoundBox(card, cellW, cellH, 18, C_WHITE, C_BORDER, 1.5, C_EMERALD);
            } else if (unlocked) {
                this._drawRoundBox(card, cellW, cellH, 18, C_WHITE, C_BLUE, 1.8, C_BLUE);
            } else {
                this._drawRoundBox(card, cellW, cellH, 18, new Color(228, 234, 244, 255), C_BORDER, 1.4);
            }

            // Verified emerald checkmark badge top-right for passed stages
            if (passed) {
                const chk = this._makeNode(card, 'Chk', 24, 24, cellW / 2 - 18, cellH / 2 - 20);
                this._drawRoundBox(chk, 24, 24, 12, new Color(230, 249, 224, 255));
                this._addLabel(chk, '✓', 14, new Color(22, 156, 0, 255), true, 22, 22);
            }

            // Stage number
            const numNode = this._makeNode(card, 'Num', cellW - 12, 42, 0, 12);
            this._addLabel(
                numNode,
                unlocked ? String(stageId) : `🔒 ${stageId}`,
                unlocked ? 30 : 22,
                isCurrent ? C_GOLD : unlocked ? C_NAVY_DEEP : C_MUTED,
                true,
                cellW - 12,
                40,
            );

            // 3-star rating row
            const starStr = unlocked
                ? `${stStars >= 1 ? '★' : '☆'} ${stStars >= 2 ? '★' : '☆'} ${stStars >= 3 ? '★' : '☆'}`
                : '☆ ☆ ☆';
            const starNode = this._makeNode(card, 'Stars', cellW - 12, 24, 0, -24);
            this._addLabel(
                starNode,
                starStr,
                16,
                passed ? C_GOLD : isCurrent ? new Color(180, 198, 236, 200) : new Color(180, 190, 210, 255),
                true,
                cellW - 12,
                22,
            );

            // Tap card to play stage (instant 1-frame tap confirmation via critically damped spring!)
            const btn = card.addComponent(Button);
            btn.transition = Button.Transition.NONE;
            SpringMotion.attachTapFeedback(card);
            const idx = i;
            card.on(Button.EventType.CLICK, () => {
                if (!unlocked) {
                    this._showToast(`Clear Stage ${stageId - 1} to unlock Stage ${stageId}!`);
                    return;
                }
                this._callbacks?.onSelectStage(idx);
            });

            // Blue circular ▶ replay-example button on bottom-right of cleared stages
            if (passed) {
                const rep = this._makeNode(card, 'ReplayBtn', 34, 34, cellW / 2 - 14, -cellH / 2 + 14);
                rep.addComponent(BlockInputEvents);
                this._drawRoundBox(rep, 34, 34, 17, C_BLUE, C_WHITE, 2.2);
                this._addLabel(rep, '▶', 13, C_WHITE, true, 28, 28, Label.HorizontalAlign.CENTER, 1);
                const repBtn = rep.addComponent(Button);
                repBtn.transition = Button.Transition.NONE;
                SpringMotion.attachTapFeedback(rep);
                rep.on(Button.EventType.CLICK, () => {
                    this._callbacks?.onReplayStage(stageId, idx);
                });
            }
        }

        // 3. SC Mobile 5-Tab Bottom Navigation Bar (Play active in blue)
        this._buildBottomNav(root, W, H);

        if (this._toastText) {
            const tw = Math.min(contentW, 400);
            const toast = this._makeNode(root, 'Toast', tw, 42, 0, -H / 2 + 104);
            this._drawRoundBox(toast, tw, 42, 21, C_NAVY_DEEP, C_EMERALD, 1.8);
            this._addLabel(toast, this._toastText, 15, C_WHITE, true, tw - 20, 34);
        }
    }

    private _buildBottomNav(root: Node, W: number, H: number): void {
        const navH = 72;
        const nav = this._makeNode(root, 'BottomNav', W, navH, 0, -H / 2 + navH / 2);
        const g = nav.addComponent(Graphics);
        g.fillColor = C_WHITE;
        g.rect(-W / 2, -navH / 2, W, navH);
        g.fill();
        g.strokeColor = C_BORDER;
        g.lineWidth = 1.5;
        g.moveTo(-W / 2, navH / 2);
        g.lineTo(W / 2, navH / 2);
        g.stroke();

        const barW = Math.min(W - 12, 620);
        const tabW = Math.floor(barW / 5);
        const tabs: { id: string; label: string; active?: boolean; onTap: () => void }[] = [
            {
                id: 'home',
                label: 'Home',
                onTap: () => {
                    BankingShellUI.pendingInitialTab = 'home';
                    this._callbacks?.onBackHome();
                },
            },
            {
                id: 'vault',
                label: 'Vault',
                onTap: () => {
                    BankingShellUI.pendingInitialTab = 'vault';
                    this._callbacks?.onBackHome();
                },
            },
            { id: 'play', label: 'Play', active: true, onTap: () => {} },
            {
                id: 'codex',
                label: 'Codex',
                onTap: () => {
                    BankingShellUI.pendingInitialTab = 'codex';
                    this._callbacks?.onBackHome();
                },
            },
            {
                id: 'ladder',
                label: 'Ladder',
                onTap: () => {
                    if (this._callbacks?.isLadderUnlocked()) {
                        this._callbacks.onGoLadder();
                    } else {
                        this._showToast(`Clear Stage ${LADDER_UNLOCK_STAGE} to unlock Ladder Mode!`);
                    }
                },
            },
        ];

        tabs.forEach((t, i) => {
            const x = -barW / 2 + tabW * (i + 0.5);
            const tab = this._makeNode(nav, `Tab_${t.id}`, tabW - 4, 56, x, 0);
            if (t.active) {
                const tg = tab.addComponent(Graphics);
                tg.fillColor = C_BLUE;
                tg.roundRect(-tabW * 0.34, -28, tabW * 0.68, 4, 2);
                tg.fill();
            }
            this._addLabel(tab, t.label, 15, t.active ? C_BLUE : C_MUTED, true, tabW - 8, 36);
            const btn = tab.addComponent(Button);
            btn.transition = Button.Transition.NONE;
            SpringMotion.attachTapFeedback(tab);
            tab.on(Button.EventType.CLICK, () => {
                t.onTap();
            });
        });
    }

    private _makeIconBtn(parent: Node, glyph: string, w: number, h: number, x: number, y: number, onClick: () => void): Node {
        const n = this._makeNode(parent, `Icon_${glyph}`, w, h, x, y);
        this._drawRoundBox(n, w, h, 14, new Color(255, 255, 255, 28), new Color(255, 255, 255, 85), 1.5);
        this._addLabel(n, glyph, 24, C_WHITE, true, w - 6, h - 6);
        const btn = n.addComponent(Button);
        btn.transition = Button.Transition.NONE;
        SpringMotion.attachTapFeedback(n);
        n.on(Button.EventType.CLICK, () => {
            onClick();
        });
        return n;
    }

    private _makeNode(parent: Node, name: string, w: number, h: number, x: number, y: number): Node {
        const n = new Node(name);
        n.layer = parent.layer;
        parent.addChild(n);
        n.setPosition(x, y, 0);
        n.addComponent(UITransform).setContentSize(w, h);
        return n;
    }

    private _drawRoundBox(node: Node, w: number, h: number, r: number, fill: Color, stroke?: Color, lineWidth = 1.5, accentTop?: Color): void {
        const g = node.getComponent(Graphics) ?? node.addComponent(Graphics);
        ScMobileTheme.drawCard(g, w, h, r, fill, stroke, lineWidth, accentTop);
    }

    private _addLabel(
        parent: Node,
        text: string,
        fontSize: number,
        color: Color,
        bold: boolean,
        w: number,
        h: number,
        hAlign: number = Label.HorizontalAlign.CENTER,
        offsetX = 0,
    ): Label {
        const ln = new Node('Lbl');
        ln.layer = parent.layer;
        parent.addChild(ln);
        ln.setPosition(offsetX, 0, 0);
        ln.addComponent(UITransform).setContentSize(w, h);
        const lbl = ln.addComponent(Label);
        lbl.useSystemFont = true;
        lbl.fontFamily = 'Segoe UI, -apple-system, Roboto, sans-serif';
        lbl.string = text;
        lbl.fontSize = fontSize;
        lbl.lineHeight = Math.round(fontSize * 1.24);
        lbl.isBold = bold;
        lbl.color = color;
        lbl.overflow = Label.Overflow.SHRINK;
        lbl.horizontalAlign = hAlign;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
        return lbl;
    }
}
