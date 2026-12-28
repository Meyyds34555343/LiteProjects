import {
    BlockInputEvents,
    Button,
    Color,
    Component,
    Graphics,
    Label,
    Node,
    Sprite,
    UITransform,
    Vec3,
    _decorator,
    view,
} from 'cc';
import { CampaignProgress } from '../Campaign/CampaignProgress';
import { LADDER_UNLOCK_STAGE } from '../Campaign/CampaignConfig';
import { StarterCoinId, VAULT_COINS, VaultProgress } from '../Meta/VaultProgress';
import { CoinMedallionFrame } from './CoinMedallionFrame';
import { Haptics } from './Haptics';
import { KidArt } from './KidArt';
import { ScMobileTheme } from './ScMobileTheme';
import { SpringMotion } from './SpringMotion';
import { CoinController } from '../CoinController';
import { UITweens } from './UITweens';

const { ccclass } = _decorator;

// SC Mobile × Moonshot palette
const C_NAVY_DEEP = new Color(6, 24, 84, 255);      // #061854
const C_NAVY_CARD = new Color(11, 36, 114, 255);    // #0B2472
const C_BLUE = new Color(4, 115, 234, 255);         // #0473EA
const C_EMERALD = new Color(56, 210, 0, 255);       // #38D200
const C_BG_LIGHT = new Color(243, 246, 251, 255);   // #F3F6FB
const C_WHITE = new Color(255, 255, 255, 255);
const C_INK = new Color(15, 27, 61, 255);           // #0F1B3D
const C_MUTED = new Color(102, 116, 148, 255);      // #667494
const C_BORDER = new Color(218, 226, 240, 255);     // #DAE2F0
const C_GOLD = new Color(255, 206, 56, 255);
// Coinbase Wallet dark-mode surface palette
const C_DARK_BG = new Color(10, 12, 16, 255);       // #0A0C10
const C_DARK_CARD = new Color(24, 28, 38, 255);     // #181C26
const C_DARK_BORDER = new Color(44, 52, 68, 255);   // #2C3444
const C_DARK_INK = new Color(244, 247, 252, 255);   // #F4F7FC
const C_DARK_MUTED = new Color(148, 160, 184, 255); // #94A0B8
const UI_THEME_STORAGE_KEY = 'coinduel_ui_theme_v1';

export interface BankingShellCallbacks {
    isLadderUnlocked: () => boolean;
    onPlayLevel: () => void;
    onPlayLadder: () => void;
    onOpenCodex: () => void;
}

type ShellScreen = 'splash' | 'onboard' | 'starter' | 'home' | 'vault';

/**
 * SC Mobile × Moonshot Banking UI Shell for MainScene:
 * - First-time Welcome Splash -> 3-step Core Gameplay Intro -> Pick 1 of 3 Starter Coins
 * - Banking Home Dashboard (Vault Balance, Equipped Coin Card, Level & Ladder Mode, Recent Activity)
 * - Coin Vault (Equip & Upgrade Lv.1..5 using CDU & Shards won in Level / Ladder Mode)
 * - 5-tab bottom navigation bar: Home · Vault · Play · Codex · Ladder
 */
@ccclass('BankingShellUI')
export class BankingShellUI extends Component {
    /** Optional cross-scene target tab when returning from Level Select's bottom nav bar. */
    public static pendingInitialTab: 'home' | 'vault' | 'codex' | null = null;

    private _callbacks: BankingShellCallbacks | null = null;
    private _root: Node | null = null;
    private _screen: ShellScreen = 'home';
    private _onboardStep = 0;
    private _selectedStarter: StarterCoinId = 'pepe';
    private _lastDisplayedCdu = -1;

    private _isDarkTheme(): boolean {
        try {
            return typeof localStorage !== 'undefined' && localStorage.getItem(UI_THEME_STORAGE_KEY) === 'dark';
        } catch {
            return false;
        }
    }

    private _toggleTheme(): boolean {
        const nextDark = !this._isDarkTheme();
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(UI_THEME_STORAGE_KEY, nextDark ? 'dark' : 'light');
            }
        } catch { /* ignore */ }
        return nextDark;
    }

    private _themeColors() {
        const dark = this._isDarkTheme();
        return {
            dark,
            bg: dark ? C_DARK_BG : C_WHITE,
            card: dark ? C_DARK_CARD : C_BG_LIGHT,
            border: dark ? C_DARK_BORDER : C_BORDER,
            ink: dark ? C_DARK_INK : C_INK,
            muted: dark ? C_DARK_MUTED : C_MUTED,
            starBg: dark ? new Color(24, 42, 82, 255) : new Color(235, 243, 255, 255),
            starBorder: dark ? new Color(46, 86, 168, 255) : new Color(196, 220, 255, 255),
            starText: dark ? new Color(138, 192, 255, 255) : C_BLUE,
            emeraldText: dark ? C_EMERALD : ScMobileTheme.EMERALD_DARK,
        };
    }

    public get isVaultOpen(): boolean {
        return this._screen === 'vault';
    }

    public closeVaultToHome(): void {
        if (this._screen === 'vault') {
            this._screen = 'home';
            this._rebuild();
        }
    }

    public init(hostCanvas: Node, callbacks: BankingShellCallbacks): void {
        this._callbacks = callbacks;

        // Skip onboarding automatically if deep-linked with ?mod=, ?modUrl=, or ?ladderStreak=
        let skipIntro = false;
        try {
            const q = typeof location !== 'undefined' ? new URLSearchParams(location.search || '') : null;
            if (q && (q.get('mod') || q.get('modUrl') || q.get('ladderStreak') || q.get('skipIntro') === '1')) {
                skipIntro = true;
            }
        } catch { /* native */ }

        const pending = BankingShellUI.pendingInitialTab;
        BankingShellUI.pendingInitialTab = null;

        const save = VaultProgress.load();
        if (skipIntro && !save.starterPicked) {
            VaultProgress.pickStarter('pepe');
        }
        this._screen = VaultProgress.load().starterPicked
            ? (pending === 'vault' ? 'vault' : 'home')
            : 'splash';

        let root = hostCanvas.getChildByName('BankingShellRoot');
        if (!root) {
            root = new Node('BankingShellRoot');
            root.layer = hostCanvas.layer;
            hostCanvas.addChild(root);
            root.addComponent(UITransform);
            root.addComponent(BlockInputEvents);
        }
        this._root = root;
        view.on('canvas-resize', this._onResize, this);
        this._rebuild();
        if (pending === 'codex') {
            this.scheduleOnce(() => {
                if (this.node?.isValid) this._callbacks?.onOpenCodex();
            }, 0.05);
        }
    }

    protected onDestroy(): void {
        view.off('canvas-resize', this._onResize, this);
    }

    private _onResize = (): void => {
        if (this.node?.isValid && this._root?.isValid) {
            this._rebuild();
        }
    };

    private _showToast(msg: string): void {
        if (!this._root?.isValid) return;
        const vis = view.getVisibleSize();
        const W = Math.max(360, Math.round(vis.width));
        const H = Math.max(540, Math.round(vis.height));
        const tw = Math.min(W - 36, 380);
        // Pooled, non-blocking toast: players can immediately tap/swipe while it settles!
        SpringMotion.showPooledToast(this._root, msg, 0, -H / 2 + 104, tw, 1.9);
    }

    private _rebuild(): void {
        const root = this._root;
        if (!root?.isValid) return;
        root.removeAllChildren();

        const vis = view.getVisibleSize();
        const W = Math.max(360, Math.round(vis.width));
        const H = Math.max(540, Math.round(vis.height));
        root.getComponent(UITransform)!.setContentSize(W, H);
        root.setPosition(0, 0, 0);

        // Background canvas
        const bg = this._makeNode(root, 'Bg', W, H, 0, 0);
        const bgG = bg.addComponent(Graphics);
        const darkBg = this._screen === 'splash' || this._screen === 'onboard' || this._screen === 'starter';
        bgG.fillColor = darkBg ? C_NAVY_DEEP : C_BG_LIGHT;
        bgG.rect(-W / 2, -H / 2, W, H);
        bgG.fill();

        // Subtle SC Mobile geometric brand accents on dark screens
        if (darkBg) {
            bgG.fillColor = new Color(4, 115, 234, 48);
            bgG.roundRect(-W / 2 + 24, H / 2 - 220, 170, 170, 26);
            bgG.fill();
            bgG.fillColor = new Color(56, 210, 0, 38);
            bgG.roundRect(W / 2 - 190, H / 2 - 270, 160, 160, 26);
            bgG.fill();
        }

        const cardW = Math.min(W - 28, 520);

        if (this._screen === 'splash') {
            this._buildSplash(root, cardW, H);
        } else if (this._screen === 'onboard') {
            this._buildOnboard(root, cardW, H);
        } else if (this._screen === 'starter') {
            this._buildStarterPicker(root, cardW, H);
        } else if (this._screen === 'vault') {
            this._buildVault(root, W, H, cardW);
            this._buildBottomNav(root, W, H, 'vault');
        } else {
            this._buildHome(root, W, H, cardW);
            this._buildBottomNav(root, W, H, 'home');
        }
    }

    private _buildSplash(root: Node, cardW: number, H: number): void {
        const topY = Math.min(H * 0.24, 210);
        // SC-style ribbon badge
        const badge = this._makeNode(root, 'BrandBadge', 240, 40, 0, topY + 62);
        this._drawRoundBox(badge, 240, 40, 20, new Color(255, 255, 255, 24), C_EMERALD, 1.5);
        this._addLabel(badge, 'SC VAULT · COINDUEL', 16, C_EMERALD, true, 220, 34);

        // Hero medallion preview
        const hero = this._makeNode(root, 'HeroCoin', 140, 140, 0, topY - 40);
        this._attachMedallionSprite(hero, 'red', 136);

        const title = this._makeNode(root, 'Title', cardW, 56, 0, topY - 135);
        this._addLabel(title, 'CoinDuel Mobile', 36, C_WHITE, true, cardW, 52);

        const sub = this._makeNode(root, 'Sub', cardW - 24, 62, 0, topY - 196);
        this._addLabel(
            sub,
            "We're with you every flick of the way.\nBuild your Coin Vault, master Chain Strikes & climb Ranked Ladder.",
            17,
            new Color(196, 214, 248, 255),
            false,
            cardW - 24,
            58,
        );

        const btnStart = this._makeButton(root, 'Get Started  ›', cardW - 40, 56, 0, -H * 0.24, C_BLUE, C_WHITE, 20, () => {
            this._onboardStep = 0;
            this._screen = 'onboard';
            this._rebuild();
        });
        UITweens.punch(btnStart, 1.03, 0.14);

        this._makeButton(
            root,
            'Skip directly to Vault',
            cardW - 40,
            46,
            0,
            -H * 0.24 - 68,
            new Color(255, 255, 255, 18),
            new Color(210, 224, 250, 255),
            16,
            () => {
                VaultProgress.pickStarter('pepe');
                this._screen = 'home';
                this._rebuild();
            },
            new Color(255, 255, 255, 80),
        );
    }

    private _buildOnboard(root: Node, cardW: number, H: number): void {
        const slides = [
            {
                tag: 'STEP 1 OF 3 · CORE PHYSICS',
                title: 'Flick & Bank Cleanly',
                body: 'Drag back your active coin to aim 1-rail bank shots.\nHit 1 target coin cleanly to advance — hitting 2+ is a foul!',
                color: 'red' as const,
            },
            {
                tag: 'STEP 2 OF 3 · CHAIN STRIKE',
                title: 'Trigger Chain Strikes',
                body: 'Land near same-color or same-meme coins to clear them together with DUANG! Toggle SCAN anytime to check hitboxes.',
                color: 'blue' as const,
            },
            {
                tag: 'STEP 3 OF 3 · VAULT GROWTH',
                title: 'Win, Earn & Upgrade',
                body: 'Clear Level Mode Stages 1–6 to unlock Ranked Ladder.\nEvery victory deposits CDU & Shards to upgrade your coins.',
                color: 'green' as const,
            },
        ];
        const s = slides[this._onboardStep] ?? slides[0];

        const panelH = Math.min(H - 120, 480);
        const card = this._makeNode(root, 'OnboardCard', cardW, panelH, 0, 12);
        this._drawRoundBox(card, cardW, panelH, 24, C_WHITE, C_BORDER, 2);

        const tagNode = this._makeNode(card, 'Tag', cardW - 40, 28, 0, panelH / 2 - 38);
        this._addLabel(tagNode, s.tag, 14, C_BLUE, true, cardW - 40, 26);

        const iconNode = this._makeNode(card, 'CoinIcon', 120, 120, 0, panelH / 2 - 126);
        this._attachMedallionSprite(iconNode, s.color, 116);

        const tNode = this._makeNode(card, 'Title', cardW - 44, 42, 0, -24);
        this._addLabel(tNode, s.title, 26, C_INK, true, cardW - 44, 40);

        const bNode = this._makeNode(card, 'Body', cardW - 52, 92, 0, -96);
        this._addLabel(bNode, s.body, 16, C_MUTED, false, cardW - 52, 88);

        // Progress dots
        const dots = this._makeNode(card, 'Dots', 90, 14, 0, -panelH / 2 + 88);
        const dg = dots.addComponent(Graphics);
        for (let i = 0; i < 3; i++) {
            dg.fillColor = i === this._onboardStep ? C_BLUE : C_BORDER;
            dg.circle((i - 1) * 22, 0, i === this._onboardStep ? 6 : 4.5);
            dg.fill();
        }

        const isLast = this._onboardStep >= slides.length - 1;
        this._makeButton(
            card,
            isLast ? 'Choose Starter Coin  ›' : 'Continue  ›',
            cardW - 56,
            50,
            0,
            -panelH / 2 + 40,
            isLast ? C_EMERALD : C_BLUE,
            isLast ? C_INK : C_WHITE,
            18,
            () => {
                if (isLast) {
                    VaultProgress.completeOnboarding();
                    this._screen = 'starter';
                } else {
                    this._onboardStep++;
                }
                this._rebuild();
            },
        );
    }

    private _buildStarterPicker(root: Node, cardW: number, H: number): void {
        const hdr = this._makeNode(root, 'Hdr', cardW, 74, 0, H / 2 - 68);
        this._addLabel(hdr, 'Pick Your Starter Coin\nEquip & upgrade it with wins in Level & Ladder Mode', 22, C_WHITE, true, cardW, 70);

        const rowH = Math.min(108, Math.floor((H - 250) / 3));
        const startY = H / 2 - 165;

        VAULT_COINS.forEach((coin, i) => {
            const y = startY - i * (rowH + 12);
            const selected = this._selectedStarter === coin.id;
            const row = this._makeNode(root, `Starter_${coin.id}`, cardW, rowH, 0, y);
            this._drawRoundBox(
                row,
                cardW,
                rowH,
                18,
                selected ? C_WHITE : new Color(16, 40, 118, 255),
                selected ? C_EMERALD : new Color(255, 255, 255, 45),
                selected ? 3 : 1.5,
            );

            const ico = this._makeNode(row, 'Icon', 72, 72, -cardW / 2 + 52, 0);
            this._attachMedallionSprite(ico, coin.color, 70);

            const info = this._makeNode(row, 'Info', cardW - 124, rowH - 16, 36, 0);
            this._addLabel(
                info,
                `${coin.name}  ·  ${coin.role}\n${coin.perk}`,
                16,
                selected ? C_INK : C_WHITE,
                true,
                cardW - 130,
                rowH - 18,
                Label.HorizontalAlign.LEFT,
            );

            const btn = row.addComponent(Button);
            btn.transition = Button.Transition.SCALE;
            btn.zoomScale = 0.98;
            row.on(Button.EventType.CLICK, () => {
                Haptics.tap();
                this._selectedStarter = coin.id;
                this._rebuild();
            });
        });

        this._makeButton(
            root,
            `Claim ${VaultProgress.getCoinDef(this._selectedStarter).name}  ›`,
            cardW,
            54,
            0,
            -H / 2 + 56,
            C_EMERALD,
            C_INK,
            19,
            () => {
                Haptics.tap();
                VaultProgress.pickStarter(this._selectedStarter);
                this._screen = 'home';
                this._rebuild();
            },
        );
    }

    private _buildHome(root: Node, W: number, H: number, cardW: number): void {
        const save = VaultProgress.load();
        const equipped = VaultProgress.getEquippedDef();
        const eqLv = save.levels[equipped.id] ?? 1;
        const stars = CampaignProgress.getTotalStars();
        const ladderOpen = this._callbacks?.isLadderUnlocked() ?? false;
        const isPush = CoinController.controlMode === 'push';
        const th = this._themeColors();

        // Clean Coinbase light or Coinbase Wallet dark surface.
        const bg = this._makeNode(root, 'HomeLightSurface', W, H, 0, 0);
        const bgG = bg.addComponent(Graphics);
        bgG.fillColor = th.bg;
        bgG.rect(-W / 2, -H / 2, W, H);
        bgG.fill();

        // 1. Compact Top Utility Bar (brand left · theme pill + star reward pill + Pull/Push pill right)
        const topY = H / 2 - 54;
        const logoCoin = this._makeNode(root, 'LogoCoin', 38, 38, -cardW / 2 + 20, topY);
        this._attachMedallionSprite(logoCoin, equipped.color, 36);

        const brandTxt = this._makeNode(root, 'BrandRow', 160, 34, -cardW / 2 + 126, topY);
        this._addLabel(brandTxt, 'CoinDuel', 22, th.ink, true, 160, 32, Label.HorizontalAlign.LEFT);

        // Right-aligned control mode pill (PULL ↙ / PUSH ↗)
        const ctrlW = 100;
        const ctrlH = 34;
        const ctrlX = cardW / 2 - ctrlW / 2;
        const ctrlBtn = this._makeButton(
            root,
            isPush ? 'PUSH ↗' : 'PULL ↙',
            ctrlW,
            ctrlH,
            ctrlX,
            topY,
            isPush ? C_EMERALD : th.card,
            isPush ? C_INK : th.ink,
            13,
            () => {
                Haptics.tap();
                const next = CoinController.toggleControlMode();
                SpringMotion.showPooledToast(
                    this.node,
                    next === 'push' ? 'Push Mode: Swipe toward target' : 'Pull Mode: Slingshot drag back',
                    0,
                    H / 2 - 110,
                    Math.min(cardW, 380),
                    1.8,
                );
                this._rebuild();
            },
        );
        this._drawRoundBox(
            ctrlBtn,
            ctrlW,
            ctrlH,
            17,
            isPush ? C_EMERALD : th.card,
            isPush ? ScMobileTheme.EMERALD_DARK : th.border,
            1.4,
        );

        // Star milestone pill beside control toggle
        const starW = 94;
        const starH = 34;
        const starX = ctrlX - ctrlW / 2 - 8 - starW / 2;
        const starBtn = this._makeButton(
            root,
            `★ ${stars}/36`,
            starW,
            starH,
            starX,
            topY,
            th.starBg,
            th.starText,
            13,
            () => {
                this._callbacks?.onPlayLevel();
            },
        );
        this._drawRoundBox(starBtn, starW, starH, 17, th.starBg, th.starBorder, 1.2);

        // Light / Dark theme toggle pill (Coinbase Light vs Coinbase Wallet Dark)
        const themeW = 36;
        const themeH = 34;
        const themeX = starX - starW / 2 - 8 - themeW / 2;
        const themeBtn = this._makeButton(
            root,
            th.dark ? '☀' : '☾',
            themeW,
            themeH,
            themeX,
            topY,
            th.card,
            th.ink,
            15,
            () => {
                Haptics.tap();
                const darkNow = this._toggleTheme();
                SpringMotion.showPooledToast(
                    this.node,
                    darkNow ? 'Dark Mode (Coinbase Wallet)' : 'Light Mode (Coinbase)',
                    0,
                    H / 2 - 110,
                    Math.min(cardW, 340),
                    1.5,
                );
                this._rebuild();
            },
        );
        this._drawRoundBox(themeBtn, themeW, themeH, 17, th.card, th.border, 1.2);

        // 2. Compact Balance Block + Signature Blue Mini Sparkline (right)
        const balTopY = H / 2 - 116;
        const portLbl = this._makeNode(root, 'PortLbl', cardW - 140, 24, -70, balTopY);
        this._addLabel(portLbl, 'Your balance', 16, th.muted, false, cardW - 140, 22, Label.HorizontalAlign.LEFT);

        const balRow = this._makeNode(root, 'Balance', cardW - 140, 54, -70, balTopY - 38);
        const balLbl = this._addLabel(balRow, `${save.cdu.toLocaleString()} CDU`, 44, th.ink, true, cardW - 140, 50, Label.HorizontalAlign.LEFT);
        const startCdu = this._lastDisplayedCdu >= 0 ? this._lastDisplayedCdu : save.cdu;
        const ticker = SpringMotion.bindTicker(balRow, balLbl, startCdu, (v) => `${Math.round(v).toLocaleString()} CDU`, th.ink);
        if (ticker && startCdu !== save.cdu) ticker.rollTickerTo(save.cdu, 0.22);
        this._lastDisplayedCdu = save.cdu;

        const deltaRow = this._makeNode(root, 'DeltaRow', cardW - 140, 24, -70, balTopY - 76);
        this._addLabel(
            deltaRow,
            `◆ ${save.shards} Shards  ·  Lv.${eqLv} ${equipped.name}`,
            14,
            th.emeraldText,
            true,
            cardW - 140,
            22,
            Label.HorizontalAlign.LEFT,
        );

        // Mini portfolio sparkline on the right of balance
        this._drawSparkline(
            root,
            cardW / 2 - 64,
            balTopY - 36,
            122,
            46,
            [0.32, 0.36, 0.28, 0.45, 0.41, 0.62, 0.56, 0.78, 0.74, 0.92],
            th.dark ? new Color(82, 168, 255, 255) : C_BLUE,
            3.2,
        );

        // 3. Five Quick-Action Buttons (Circular in Light Mode; Dark Pill Buttons in Dark Mode)
        const qaY = H / 2 - 266;
        const quickActions: { label: string; icon: string; bg: Color; fg: Color; onTap: () => void }[] = [
            {
                label: 'Play',
                icon: '▶',
                bg: C_BLUE,
                fg: C_WHITE,
                onTap: () => this._callbacks?.onPlayLevel(),
            },
            {
                label: ladderOpen ? 'Ladder' : 'Locked',
                icon: ladderOpen ? '▲' : '🔒',
                bg: ladderOpen ? (th.dark ? C_DARK_CARD : ScMobileTheme.EMERALD_DARK) : th.card,
                fg: ladderOpen ? (th.dark ? C_EMERALD : C_WHITE) : th.muted,
                onTap: () => this._callbacks?.onPlayLadder(),
            },
            {
                label: 'Vault',
                icon: '◆',
                bg: th.dark ? C_DARK_CARD : C_BLUE,
                fg: C_WHITE,
                onTap: () => {
                    this._screen = 'vault';
                    this._rebuild();
                },
            },
            {
                label: 'Codex',
                icon: '≡',
                bg: th.dark ? C_DARK_CARD : C_BLUE,
                fg: C_WHITE,
                onTap: () => this._callbacks?.onOpenCodex(),
            },
            {
                label: isPush ? 'Push' : 'Pull',
                icon: isPush ? '↗' : '↙',
                bg: isPush ? C_EMERALD : (th.dark ? C_DARK_CARD : C_NAVY_CARD),
                fg: isPush ? C_INK : C_WHITE,
                onTap: () => {
                    const next = CoinController.toggleControlMode();
                    SpringMotion.showPooledToast(
                        this.node,
                        next === 'push' ? 'Push Mode: Swipe toward target' : 'Pull Mode: Slingshot drag back',
                        0,
                        H / 2 - 110,
                        Math.min(cardW, 380),
                        1.8,
                    );
                    this._rebuild();
                },
            },
        ];

        const qaStep = cardW / quickActions.length;
        quickActions.forEach((qa, idx) => {
            const x = -cardW / 2 + qaStep * (idx + 0.5);
            const item = this._makeNode(root, `QA_${qa.label}_${idx}`, 96, 92, x, qaY);

            const shapeW = th.dark ? 78 : 58;
            const shapeH = th.dark ? 48 : 58;
            const shapeR = th.dark ? 24 : 29;
            const circle = this._makeNode(item, 'Circle', shapeW, shapeH, 0, 14);
            this._drawRoundBox(
                circle,
                shapeW,
                shapeH,
                shapeR,
                qa.bg,
                qa.bg === th.card ? th.border : undefined,
                1.2,
            );
            this._addLabel(circle, qa.icon, 21, qa.fg, true, shapeW - 4, shapeH - 4);

            const lbl = this._makeNode(item, 'Lbl', 92, 22, 0, -28);
            this._addLabel(lbl, qa.label, 14, th.ink, true, 92, 20);

            const btn = item.addComponent(Button);
            btn.transition = Button.Transition.NONE;
            SpringMotion.attachTapFeedback(item);
            item.on(Button.EventType.CLICK, () => {
                Haptics.tap();
                qa.onTap();
            });
        });

        // 4. Compact Featured Spotlight Card (Equipped Coin + Instant Play & Ladder CTAs)
        const spotH = 126;
        const spotY = H / 2 - 392;
        const spot = this._makeNode(root, 'SpotlightCard', cardW, spotH, 0, spotY);
        this._drawRoundBox(spot, cardW, spotH, 20, th.card, th.border, 1.4);
        SpringMotion.springSlideIn(spot, -16, 28);

        const spotTextW = cardW - 144;
        const spotLeftX = -cardW / 2 + 20 + spotTextW / 2;
        const spotTitle = this._makeNode(spot, 'SpotTitle', spotTextW, 28, spotLeftX, 34);
        this._addLabel(spotTitle, `${equipped.name} · Lv.${eqLv}`, 19, th.ink, true, spotTextW, 26, Label.HorizontalAlign.LEFT);

        const spotSub = this._makeNode(spot, 'SpotSub', spotTextW, 24, spotLeftX, 8);
        this._addLabel(
            spotSub,
            ladderOpen
                ? 'Ready for 12 Stages & Ranked Ladder 1v1'
                : `Clear Stage ${LADDER_UNLOCK_STAGE} to unlock Ranked Ladder`,
            13,
            th.muted,
            false,
            spotTextW,
            22,
            Label.HorizontalAlign.LEFT,
        );

        // Two compact side-by-side CTAs inside the spotlight card
        const playCtaW = 166;
        const playCtaX = -cardW / 2 + 20 + playCtaW / 2;
        this._makeButton(spot, 'Play Stages →', playCtaW, 38, playCtaX, -30, C_BLUE, C_WHITE, 14, () => {
            this._callbacks?.onPlayLevel();
        });

        const ladCtaW = 128;
        const ladCtaX = playCtaX + playCtaW / 2 + 10 + ladCtaW / 2;
        this._makeButton(
            spot,
            ladderOpen ? 'Ladder 1v1 →' : 'Locked',
            ladCtaW,
            38,
            ladCtaX,
            -30,
            ladderOpen ? ScMobileTheme.EMERALD_DARK : th.border,
            ladderOpen ? C_WHITE : th.muted,
            13,
            () => {
                this._callbacks?.onPlayLadder();
            },
        );

        const spotCoin = this._makeNode(spot, 'SpotCoin', 86, 86, cardW / 2 - 62, 0);
        this._attachMedallionSprite(spotCoin, equipped.color, 84);

        // Full-width hairline divider above Watchlist
        const div1Y = spotY - spotH / 2 - 20;
        this._drawHairline(root, W, div1Y, th.border);

        // 5. Coinbase-Style "My Coins" Watchlist (all 3 CoinDuel medallions with mini sparklines & live status)
        const wlHdrY = div1Y - 30;
        const wlTitle = this._makeNode(root, 'WlTitle', cardW - 120, 30, -60, wlHdrY);
        this._addLabel(wlTitle, 'My Coins', 22, th.ink, true, cardW - 120, 28, Label.HorizontalAlign.LEFT);

        const wlLink = this._makeNode(root, 'WlVaultLink', 108, 30, cardW / 2 - 54, wlHdrY);
        this._addLabel(wlLink, 'Vault ›', 15, th.starText, true, 108, 28, Label.HorizontalAlign.RIGHT);
        const wlLinkBtn = wlLink.addComponent(Button);
        wlLinkBtn.transition = Button.Transition.NONE;
        SpringMotion.attachTapFeedback(wlLink);
        wlLink.on(Button.EventType.CLICK, () => {
            Haptics.tap();
            this._screen = 'vault';
            this._rebuild();
        });

        const coinCurves: Record<string, number[]> = {
            pepe: [0.30, 0.42, 0.38, 0.55, 0.62, 0.58, 0.78, 0.88],
            doge: [0.55, 0.48, 0.62, 0.50, 0.72, 0.68, 0.80, 0.76],
            shiba: [0.22, 0.34, 0.46, 0.40, 0.52, 0.66, 0.72, 0.85],
        };
        const coinColors: Record<string, Color> = {
            red: new Color(220, 68, 55, 255),
            blue: th.dark ? new Color(82, 168, 255, 255) : C_BLUE,
            green: th.emeraldText,
            purple: new Color(132, 82, 226, 255),
        };

        const coinRowH = 84;
        const firstCoinY = wlHdrY - 58;
        VAULT_COINS.forEach((coin, idx) => {
            const ry = firstCoinY - idx * coinRowH;
            const lv = save.levels[coin.id] ?? 1;
            const isEq = save.equippedId === coin.id;
            const cost = VaultProgress.upgradeCost(coin.id);
            const canUp = !cost.maxed && save.cdu >= cost.cdu && save.shards >= cost.shards;

            const row = this._makeNode(root, `WatchCoin_${coin.id}`, cardW, coinRowH - 6, 0, ry);

            // Medallion icon
            const ico = this._makeNode(row, 'Ico', 52, 52, -cardW / 2 + 28, 0);
            this._attachMedallionSprite(ico, coin.color, 50);

            // Name + Role subtitle
            const nameW = cardW * 0.38;
            const nameX = -cardW / 2 + 66 + nameW / 2;
            const nameNode = this._makeNode(row, 'Name', nameW, 24, nameX, 12);
            this._addLabel(nameNode, coin.name, 17, th.ink, true, nameW, 22, Label.HorizontalAlign.LEFT);

            const roleNode = this._makeNode(row, 'Role', nameW, 20, nameX, -12);
            this._addLabel(roleNode, coin.role, 13, th.muted, false, nameW, 18, Label.HorizontalAlign.LEFT);

            // Mini sparkline in center
            this._drawSparkline(
                row,
                cardW * 0.10,
                0,
                76,
                28,
                coinCurves[coin.id] ?? [0.3, 0.5, 0.45, 0.7, 0.8],
                coinColors[coin.color] ?? C_BLUE,
                2.4,
            );

            // Right-aligned Level & Status
            const rightW = 140;
            const rightX = cardW / 2 - rightW / 2;
            const lvNode = this._makeNode(row, 'Lv', rightW, 24, rightX, 12);
            this._addLabel(lvNode, `Lv.${lv}`, 17, th.ink, true, rightW, 22, Label.HorizontalAlign.RIGHT);

            const stNode = this._makeNode(row, 'Status', rightW, 20, rightX, -12);
            const statusText = isEq ? '● Equipped' : canUp ? '↑ Upgrade' : 'Tap to equip';
            const statusColor = isEq ? th.emeraldText : canUp ? th.starText : th.muted;
            this._addLabel(stNode, statusText, 13, statusColor, true, rightW, 18, Label.HorizontalAlign.RIGHT);

            if (idx < VAULT_COINS.length - 1) {
                this._drawHairline(root, cardW, ry - coinRowH / 2, th.border);
            }

            const btn = row.addComponent(Button);
            btn.transition = Button.Transition.NONE;
            SpringMotion.attachTapFeedback(row);
            row.on(Button.EventType.CLICK, () => {
                Haptics.tap();
                this._screen = 'vault';
                this._rebuild();
            });
        });

        // 6. Clean Recent Activity Footer (uses remaining space above the 5-tab bottom bar without clipping)
        const navH = 74;
        const afterCoinsY = firstCoinY - (VAULT_COINS.length - 1) * coinRowH - coinRowH / 2 - 10;
        const minBottomY = -H / 2 + navH + 14;
        const actSpace = afterCoinsY - minBottomY;

        if (actSpace >= 82 && save.ledger.length > 0) {
            this._drawHairline(root, W, afterCoinsY, th.border);
            const actHdrY = afterCoinsY - 26;
            const actHdr = this._makeNode(root, 'ActHdr', cardW, 24, 0, actHdrY);
            this._addLabel(actHdr, 'Recent Activity', 16, th.ink, true, cardW, 22, Label.HorizontalAlign.LEFT);

            const maxRows = Math.max(1, Math.min(3, Math.floor((actSpace - 44) / 36)));
            save.ledger.slice(0, maxRows).forEach((entry, idx) => {
                const ry = actHdrY - 32 - idx * 34;
                const row = this._makeNode(root, `ActRow_${idx}`, cardW, 30, 0, ry);
                this._addLabel(
                    row,
                    `${entry.title} · ${entry.sub}`,
                    14,
                    th.muted,
                    false,
                    cardW - 140,
                    24,
                    Label.HorizontalAlign.LEFT,
                    -68,
                );
                this._addLabel(
                    row,
                    entry.delta,
                    14,
                    entry.positive ? th.emeraldText : th.muted,
                    true,
                    128,
                    24,
                    Label.HorizontalAlign.RIGHT,
                    cardW / 2 - 64,
                );
            });
        }
    }

    /** Crisp 1.5px hairline divider matching Coinbase / fintech list rhythm. */
    private _drawHairline(parent: Node, width: number, y: number, color: Color = C_BORDER): void {
        const line = this._makeNode(parent, 'Hairline', width, 2, 0, y);
        const g = line.addComponent(Graphics);
        g.fillColor = color;
        g.rect(-width / 2, -0.75, width, 1.5);
        g.fill();
    }

    /** Minimalist vector sparkline chart (used beside balance & in My Coins watchlist rows). */
    private _drawSparkline(
        parent: Node,
        x: number,
        y: number,
        w: number,
        h: number,
        points: number[],
        color: Color,
        lineWidth = 2.6,
    ): void {
        if (points.length < 2) return;
        const node = this._makeNode(parent, 'Sparkline', w, h, x, y);
        const g = node.addComponent(Graphics);
        g.strokeColor = color;
        g.lineWidth = lineWidth;
        g.lineCap = Graphics.LineCap.ROUND;
        g.lineJoin = Graphics.LineJoin.ROUND;
        const stepX = w / (points.length - 1);
        points.forEach((v, i) => {
            const px = -w / 2 + i * stepX;
            const py = -h / 2 + Math.max(0.05, Math.min(0.95, v)) * h;
            if (i === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
        });
        g.stroke();
    }

    private _buildVault(root: Node, W: number, H: number, cardW: number): void {
        const save = VaultProgress.load();
        const th = this._themeColors();

        // Matching Coinbase Assets surface (Light or Dark)
        const bg = this._makeNode(root, 'VaultSurface', W, H, 0, 0);
        const bgG = bg.addComponent(Graphics);
        bgG.fillColor = th.bg;
        bgG.rect(-W / 2, -H / 2, W, H);
        bgG.fill();

        // 1. Compact Top Bar: "Coin Vault" + Home return pill
        const topY = H / 2 - 54;
        const titleNode = this._makeNode(root, 'VaultTitle', cardW - 140, 34, -70, topY);
        this._addLabel(titleNode, 'Coin Vault', 24, th.ink, true, cardW - 140, 32, Label.HorizontalAlign.LEFT);

        const backBtn = this._makeButton(root, '← Home', 96, 34, cardW / 2 - 48, topY, th.card, th.ink, 13, () => {
            Haptics.tap();
            this._screen = 'home';
            this._rebuild();
        });
        this._drawRoundBox(backBtn, 96, 34, 17, th.card, th.border, 1.2);

        // 2. Portfolio Summary Strip (Balance + Shards + Sparkline)
        const balY = H / 2 - 118;
        const subLbl = this._makeNode(root, 'VaultSub', cardW - 140, 22, -70, balY + 24);
        this._addLabel(subLbl, 'Available to upgrade', 14, th.muted, false, cardW - 140, 20, Label.HorizontalAlign.LEFT);

        const balNode = this._makeNode(root, 'VaultBal', cardW - 140, 44, -70, balY - 10);
        this._addLabel(balNode, `${save.cdu.toLocaleString()} CDU`, 36, th.ink, true, cardW - 140, 40, Label.HorizontalAlign.LEFT);

        const shardNode = this._makeNode(root, 'VaultShards', cardW - 140, 22, -70, balY - 42);
        this._addLabel(shardNode, `◆ ${save.shards} Shards  ·  Win matches to earn more`, 13, th.emeraldText, true, cardW - 140, 20, Label.HorizontalAlign.LEFT);

        this._drawSparkline(
            root,
            cardW / 2 - 62,
            balY - 6,
            116,
            40,
            [0.25, 0.35, 0.32, 0.52, 0.58, 0.72, 0.68, 0.90],
            th.emeraldText,
            3.0,
        );

        const divY = balY - 66;
        this._drawHairline(root, W, divY, th.border);

        const secY = divY - 28;
        const secLbl = this._makeNode(root, 'VaultSec', cardW, 26, 0, secY);
        this._addLabel(secLbl, 'Your Coins', 19, th.ink, true, cardW, 24, Label.HorizontalAlign.LEFT);

        // 3. Three Clean Coinbase-Style Coin Asset Cards with 5-segment Level Bar + Equip/Upgrade Pills
        const rowH = 132;
        const startY = secY - 24 - rowH / 2;

        VAULT_COINS.forEach((coin, i) => {
            const y = startY - i * (rowH + 14);
            const unlocked = !!save.unlocked[coin.id];
            const equipped = save.equippedId === coin.id;
            const lv = save.levels[coin.id] ?? 1;
            const cost = VaultProgress.upgradeCost(coin.id);
            const canUp = unlocked && !cost.maxed && save.cdu >= cost.cdu && save.shards >= cost.shards;

            const card = this._makeNode(root, `Vault_${coin.id}`, cardW, rowH, 0, y);
            this._drawRoundBox(
                card,
                cardW,
                rowH,
                20,
                th.card,
                equipped ? C_EMERALD : th.border,
                equipped ? 2.2 : 1.4,
            );
            SpringMotion.springSlideIn(card, -14 - i * 4, 28);

            const ico = this._makeNode(card, 'Icon', 66, 66, -cardW / 2 + 48, 4);
            this._attachMedallionSprite(ico, coin.color, 64);

            const infoW = cardW - 236;
            const infoX = -cardW / 2 + 94 + infoW / 2;
            const nameRow = this._makeNode(card, 'Name', infoW, 24, infoX, 34);
            this._addLabel(
                nameRow,
                `${coin.name}  ·  ${unlocked ? `Lv.${lv}` : 'Locked'}`,
                17,
                th.ink,
                true,
                infoW,
                22,
                Label.HorizontalAlign.LEFT,
            );

            const perkRow = this._makeNode(card, 'Perk', infoW, 34, infoX, 4);
            this._addLabel(
                perkRow,
                `${coin.role} · ${coin.perk}`,
                13,
                th.muted,
                false,
                infoW,
                32,
                Label.HorizontalAlign.LEFT,
            );

            // 5-segment Level Progress Bar
            const barNode = this._makeNode(card, 'LvBar', infoW, 10, infoX, -32);
            const bgBar = barNode.addComponent(Graphics);
            const segW = Math.min(34, Math.floor((infoW - 24) / 5));
            const segGap = 6;
            for (let s = 0; s < 5; s++) {
                const sx = -infoW / 2 + s * (segW + segGap);
                bgBar.fillColor = unlocked && s < lv ? (equipped ? C_EMERALD : C_BLUE) : th.border;
                bgBar.roundRect(sx, -4, segW, 8, 4);
                bgBar.fill();
            }

            const bx = cardW / 2 - 68;
            if (!unlocked) {
                this._makeButton(card, `Mint ${coin.unlockCost}`, 112, 40, bx, 0, C_BLUE, C_WHITE, 13, () => {
                    Haptics.tap();
                    if (VaultProgress.unlock(coin.id)) {
                        this._showToast(`Minted & equipped ${coin.name}!`);
                    } else {
                        this._showToast(`Need ${coin.unlockCost} CDU — win matches to earn!`);
                    }
                });
            } else {
                this._makeButton(
                    card,
                    equipped ? '● Equipped' : 'Equip',
                    112,
                    36,
                    bx,
                    22,
                    equipped ? (th.dark ? new Color(18, 66, 40, 255) : new Color(228, 250, 236, 255)) : th.bg,
                    equipped ? th.emeraldText : th.ink,
                    13,
                    () => {
                        if (!equipped) {
                            Haptics.tap();
                            VaultProgress.equip(coin.id);
                            this._showToast(`Equipped ${coin.name}!`);
                        }
                    },
                    equipped ? C_EMERALD : th.border,
                );
                this._makeButton(
                    card,
                    cost.maxed ? 'MAX LV' : `Up ${cost.cdu}/${cost.shards}◆`,
                    112,
                    36,
                    bx,
                    -22,
                    cost.maxed ? th.border : canUp ? C_BLUE : th.bg,
                    cost.maxed ? th.muted : canUp ? C_WHITE : th.muted,
                    12,
                    () => {
                        if (cost.maxed) return;
                        Haptics.tap();
                        if (VaultProgress.upgrade(coin.id)) {
                            this._showToast(`${coin.name} upgraded to Lv.${VaultProgress.load().levels[coin.id]}!`);
                        } else {
                            this._showToast(`Need ${cost.cdu} CDU & ${cost.shards}◆ Shards!`);
                        }
                    },
                    canUp ? C_BLUE : th.border,
                );
            }
        });
    }

    private _buildBottomNav(root: Node, W: number, H: number, activeTab: 'home' | 'vault'): void {
        const th = this._themeColors();
        const navH = 72;
        const nav = this._makeNode(root, 'BottomNav', W, navH, 0, -H / 2 + navH / 2);
        const g = nav.addComponent(Graphics);
        g.fillColor = th.bg;
        g.rect(-W / 2, -navH / 2, W, navH);
        g.fill();
        g.strokeColor = th.border;
        g.lineWidth = 1.5;
        g.moveTo(-W / 2, navH / 2);
        g.lineTo(W / 2, navH / 2);
        g.stroke();

        const barW = Math.min(W - 12, 540);
        const tabW = Math.floor(barW / 5);
        const tabs: { id: string; label: string; highlight?: boolean; active?: boolean; onTap: () => void }[] = [
            {
                id: 'home',
                label: 'Home',
                active: activeTab === 'home',
                onTap: () => {
                    this._screen = 'home';
                    this._rebuild();
                },
            },
            {
                id: 'vault',
                label: 'Vault',
                active: activeTab === 'vault',
                onTap: () => {
                    this._screen = 'vault';
                    this._rebuild();
                },
            },
            {
                id: 'play',
                label: 'PLAY',
                highlight: true,
                onTap: () => this._callbacks?.onPlayLevel(),
            },
            {
                id: 'codex',
                label: 'Codex',
                onTap: () => this._callbacks?.onOpenCodex(),
            },
            {
                id: 'ladder',
                label: 'Ladder',
                onTap: () => this._callbacks?.onPlayLadder(),
            },
        ];

        tabs.forEach((t, i) => {
            const x = -barW / 2 + tabW * (i + 0.5);
            if (t.highlight) {
                this._makeButton(nav, t.label, Math.min(tabW - 6, 94), 46, x, 2, C_BLUE, C_WHITE, 16, () => {
                    Haptics.tap();
                    t.onTap();
                });
            } else {
                const btnNode = this._makeNode(nav, `Tab_${t.id}`, tabW - 4, 54, x, 0);
                if (t.active) {
                    this._drawRoundBox(btnNode, tabW - 10, 44, 12, th.starBg, th.starBorder, 1.4);
                }
                this._addLabel(btnNode, t.label, 14, t.active ? th.starText : th.muted, true, tabW - 8, 36);
                const btn = btnNode.addComponent(Button);
                btn.transition = Button.Transition.SCALE;
                btn.zoomScale = 0.94;
                btnNode.on(Button.EventType.CLICK, () => {
                    Haptics.tap();
                    t.onTap();
                });
            }
        });
    }

    private _makeNode(parent: Node, name: string, w: number, h: number, x: number, y: number): Node {
        const n = new Node(name);
        n.layer = parent.layer;
        parent.addChild(n);
        n.setPosition(x, y, 0);
        n.addComponent(UITransform).setContentSize(w, h);
        return n;
    }

    private _drawRoundBox(node: Node, w: number, h: number, r: number, fill: Color, stroke?: Color, lineWidth = 1.5): void {
        const g = node.getComponent(Graphics) ?? node.addComponent(Graphics);
        g.clear();
        g.fillColor = fill;
        g.roundRect(-w / 2, -h / 2, w, h, r);
        g.fill();
        if (stroke) {
            g.strokeColor = stroke;
            g.lineWidth = lineWidth;
            g.roundRect(-w / 2, -h / 2, w, h, r);
            g.stroke();
        }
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
        lbl.string = text;
        lbl.fontSize = fontSize;
        lbl.lineHeight = Math.round(fontSize * 1.28);
        lbl.isBold = bold;
        lbl.color = color;
        lbl.overflow = Label.Overflow.SHRINK;
        lbl.horizontalAlign = hAlign;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
        return lbl;
    }

    private _makeButton(
        parent: Node,
        text: string,
        w: number,
        h: number,
        x: number,
        y: number,
        bg: Color,
        fg: Color,
        fontSize: number,
        onClick: () => void,
        stroke?: Color,
    ): Node {
        const n = this._makeNode(parent, `Btn_${text}`, w, h, x, y);
        this._drawRoundBox(n, w, h, Math.min(h / 2, 22), bg, stroke, stroke ? 1.5 : 0);
        this._addLabel(n, text, fontSize, fg, true, w - 12, h - 6);
        const btn = n.addComponent(Button);
        btn.transition = Button.Transition.NONE;
        SpringMotion.attachTapFeedback(n);
        n.on(Button.EventType.CLICK, () => {
            onClick();
        });
        return n;
    }

    private _attachMedallionSprite(host: Node, color: 'red' | 'blue' | 'green' | 'purple', size: number): void {
        const fallback = host.addComponent(Graphics);
        fallback.fillColor = C_GOLD;
        fallback.circle(0, 0, size * 0.44);
        fallback.fill();
        KidArt.loadFrame(CoinMedallionFrame.fullMedallionPath(color), (sf) => {
            if (!host.isValid || !sf) return;
            fallback.clear();
            const spNode = new Node('MedSprite');
            spNode.layer = host.layer;
            host.addChild(spNode);
            spNode.addComponent(UITransform).setContentSize(size, size);
            const sp = spNode.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            sp.type = Sprite.Type.SIMPLE;
            sp.spriteFrame = sf;
            spNode.setScale(Vec3.ONE);
        });
    }
}
