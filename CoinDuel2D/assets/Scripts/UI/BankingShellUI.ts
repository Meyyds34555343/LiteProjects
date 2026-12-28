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
    private _toastText = '';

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
        this._toastText = msg;
        this._rebuild();
        this.unschedule(this._clearToast);
        this.scheduleOnce(this._clearToast, 2.2);
    }

    private _clearToast = (): void => {
        this._toastText = '';
        if (this.node?.isValid && this._root?.isValid) this._rebuild();
    };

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

        if (this._toastText) {
            const toast = this._makeNode(root, 'Toast', Math.min(cardW, 380), 42, 0, -H / 2 + 106);
            this._drawRoundBox(toast, Math.min(cardW, 380), 42, 21, new Color(15, 27, 61, 238), C_EMERALD, 1.8);
            this._addLabel(toast, this._toastText, 16, C_WHITE, true, Math.min(cardW, 360), 36);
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

        // 1. Top SC Mobile Navy Header using real Scenario-generated sc_header_bg.png
        const hdrH = Math.min(360, Math.round(H * 0.34));
        const hdr = this._makeNode(root, 'TopHeader', W, hdrH, 0, H / 2 - hdrH / 2);
        const hg = hdr.addComponent(Graphics);
        hg.fillColor = C_NAVY_DEEP;
        hg.rect(-W / 2, -hdrH / 2, W, hdrH);
        hg.fill();
        ScMobileTheme.attachBgSprite(hdr, ScMobileTheme.HEADER_BG, W, hdrH);

        // Top brand row: small gold medallion + "CoinDuel" / "PLAY · EARN · LEVEL UP"
        const brandY = hdrH / 2 - 44;
        const logoCoin = this._makeNode(hdr, 'LogoCoin', 52, 52, -cardW / 2 + 34, brandY);
        this._attachMedallionSprite(logoCoin, 'red', 50);

        const brandTxt = this._makeNode(hdr, 'BrandRow', cardW - 90, 48, 28, brandY);
        this._addLabel(brandTxt, 'CoinDuel\nPLAY · EARN · LEVEL UP', 20, C_WHITE, true, cardW - 90, 46, Label.HorizontalAlign.LEFT);

        const portLbl = this._makeNode(hdr, 'PortLbl', cardW, 24, 0, brandY - 58);
        this._addLabel(portLbl, 'Total Portfolio', 16, new Color(185, 208, 248, 255), false, cardW, 22, Label.HorizontalAlign.LEFT);

        const balRow = this._makeNode(hdr, 'Balance', cardW, 54, 0, brandY - 98);
        this._addLabel(balRow, `${save.cdu.toLocaleString()} CDU`, 42, C_WHITE, true, cardW, 50, Label.HorizontalAlign.LEFT);

        // Emerald growth/shard pill
        const pillW = Math.min(cardW, 330);
        const pill = this._makeNode(hdr, 'ShardPill', pillW, 34, -cardW / 2 + pillW / 2, brandY - 144);
        this._drawRoundBox(pill, pillW, 34, 17, new Color(14, 128, 82, 220), new Color(56, 210, 0, 180), 1.4);
        this._addLabel(
            pill,
            `◆ ${save.shards} Shards  ·  ★ ${stars}/36 Stars  ·  Lv.${eqLv}`,
            14,
            new Color(142, 255, 162, 255),
            true,
            pillW - 16,
            28,
        );

        // 2. Equipped Coin Virtual Debit Card using real Scenario-generated sc_debit_card_bg.png
        const eqCardH = Math.min(208, Math.round(cardW * 0.41));
        const deckY = H / 2 - hdrH - eqCardH * 0.22;
        const eqCard = this._makeNode(root, 'EquippedCard', cardW, eqCardH, 0, deckY);
        this._drawRoundBox(eqCard, cardW, eqCardH, 22, C_NAVY_CARD, C_BLUE, 2);
        ScMobileTheme.attachBgSprite(eqCard, ScMobileTheme.DEBIT_CARD_BG, cardW, eqCardH, () => {
            const g = eqCard.getComponent(Graphics);
            if (g?.isValid) g.clear();
        });

        const cardTitle = this._makeNode(eqCard, 'CardTitle', cardW * 0.52, 52, -cardW * 0.16, eqCardH / 2 - 44);
        this._addLabel(
            cardTitle,
            `CoinDuel\n${equipped.name} · LV.${eqLv}`,
            17,
            C_WHITE,
            true,
            cardW * 0.52,
            50,
            Label.HorizontalAlign.LEFT,
        );

        const cardSub = this._makeNode(eqCard, 'CardSub', cardW * 0.52, 28, -cardW * 0.16, -eqCardH / 2 + 28);
        this._addLabel(cardSub, 'EQUIPPED COIN · TAP TO UPGRADE', 12, new Color(180, 206, 248, 255), true, cardW * 0.52, 24, Label.HorizontalAlign.LEFT);

        const medSize = Math.round(eqCardH * 0.72);
        const eqIco = this._makeNode(eqCard, 'EqCoin', medSize, medSize, cardW / 2 - medSize * 0.62, -4);
        this._attachMedallionSprite(eqIco, equipped.color, medSize);

        const eqBtn = eqCard.addComponent(Button);
        eqBtn.transition = Button.Transition.SCALE;
        eqBtn.zoomScale = 0.98;
        eqCard.on(Button.EventType.CLICK, () => {
            Haptics.tap();
            this._screen = 'vault';
            this._rebuild();
        });

        // 3. Stacked SC Mobile White Mode Cards (Level Mode + Ladder Mode) matching the reference!
        const rowH = 104;
        const lvlY = deckY - eqCardH / 2 - 18 - rowH / 2;
        const ladY = lvlY - rowH - 14;

        // Level Mode Card
        const lvlCard = this._makeNode(root, 'CardLevel', cardW, rowH, 0, lvlY);
        this._drawRoundBox(lvlCard, cardW, rowH, 20, C_WHITE, C_BORDER, 1.5);
        const lvlBadge = this._makeNode(lvlCard, 'LvlBadge', 54, 54, -cardW / 2 + 44, 0);
        this._drawRoundBox(lvlBadge, 54, 54, 27, new Color(232, 242, 255, 255));
        this._addLabel(lvlBadge, '★', 26, C_BLUE, true, 48, 48);

        const lvlInfo = this._makeNode(lvlCard, 'LvlInfo', cardW - 264, 78, -28, 0);
        this._addLabel(
            lvlInfo,
            `Level Mode\n12 Stages · ★ ${stars}/36`,
            15,
            C_INK,
            true,
            cardW - 264,
            74,
            Label.HorizontalAlign.LEFT,
        );
        this._makeButton(lvlCard, 'Play Now →', 136, 44, cardW / 2 - 84, 0, C_BLUE, C_WHITE, 15, () => {
            this._callbacks?.onPlayLevel();
        });

        // Ladder Mode Card
        const ladCard = this._makeNode(root, 'CardLadder', cardW, rowH, 0, ladY);
        this._drawRoundBox(ladCard, cardW, rowH, 20, C_WHITE, ladderOpen ? C_BORDER : new Color(210, 218, 232, 255), 1.5);
        const ladBadge = this._makeNode(ladCard, 'LadBadge', 54, 54, -cardW / 2 + 44, 0);
        this._drawRoundBox(ladBadge, 54, 54, 27, ladderOpen ? new Color(230, 249, 238, 255) : C_BG_LIGHT);
        this._addLabel(ladBadge, ladderOpen ? '▲' : '🔒', 22, ladderOpen ? ScMobileTheme.EMERALD_DARK : C_MUTED, true, 48, 48);

        const ladInfo = this._makeNode(ladCard, 'LadInfo', cardW - 246, 78, -22, 0);
        this._addLabel(
            ladInfo,
            ladderOpen
                ? 'Ladder Mode\nClimb ranks, prove your skills, earn more.'
                : `Ladder Mode\nClear Stage ${LADDER_UNLOCK_STAGE} to unlock Ranked 1v1.`,
            15,
            ladderOpen ? C_INK : C_MUTED,
            true,
            cardW - 246,
            74,
            Label.HorizontalAlign.LEFT,
        );
        this._makeButton(
            ladCard,
            ladderOpen ? 'Join Now →' : 'Locked',
            136,
            44,
            cardW / 2 - 84,
            0,
            ladderOpen ? ScMobileTheme.EMERALD_DARK : C_BORDER,
            ladderOpen ? C_WHITE : C_MUTED,
            15,
            () => {
                this._callbacks?.onPlayLadder();
            },
        );

        // 4. Recent Activity Statement (fits cleanly in remaining portrait space above bottom nav)
        const navH = 74;
        const topOfAct = ladY - rowH / 2 - 14;
        const botOfAct = -H / 2 + navH + 12;
        const actH = topOfAct - botOfAct;
        const actY = (topOfAct + botOfAct) / 2;

        if (actH >= 88) {
            const actCard = this._makeNode(root, 'RecentActivity', cardW, actH, 0, actY);
            this._drawRoundBox(actCard, cardW, actH, 18, C_WHITE, C_BORDER, 1.5);

            const actHdr = this._makeNode(actCard, 'ActHdr', cardW - 28, 24, 0, actH / 2 - 20);
            this._addLabel(actHdr, 'RECENT VAULT ACTIVITY', 12, C_MUTED, true, cardW - 28, 22, Label.HorizontalAlign.LEFT);

            const maxRows = Math.max(1, Math.min(3, Math.floor((actH - 36) / 34)));
            const rows = save.ledger.slice(0, maxRows);
            rows.forEach((entry, idx) => {
                const ry = actH / 2 - 48 - idx * 32;
                const row = this._makeNode(actCard, `Row_${idx}`, cardW - 28, 28, 0, ry);
                this._addLabel(
                    row,
                    `${entry.title} · ${entry.sub}`,
                    14,
                    C_INK,
                    false,
                    cardW - 156,
                    24,
                    Label.HorizontalAlign.LEFT,
                    -60,
                );
                this._addLabel(
                    row,
                    entry.delta,
                    14,
                    entry.positive ? ScMobileTheme.EMERALD_DARK : C_MUTED,
                    true,
                    128,
                    24,
                    Label.HorizontalAlign.RIGHT,
                    (cardW - 28) / 2 - 66,
                );
            });
        }
    }

    private _buildVault(root: Node, W: number, H: number, cardW: number): void {
        const save = VaultProgress.load();

        const hdrH = 104;
        const hdr = this._makeNode(root, 'VaultHeader', W, hdrH, 0, H / 2 - hdrH / 2);
        const hg = hdr.addComponent(Graphics);
        hg.fillColor = C_NAVY_DEEP;
        hg.rect(-W / 2, -hdrH / 2, W, hdrH);
        hg.fill();

        const title = this._makeNode(hdr, 'VaultTitle', cardW, 34, 0, 14);
        this._addLabel(title, 'COIN VAULT · EQUIP & UPGRADE', 20, C_WHITE, true, cardW, 32, Label.HorizontalAlign.LEFT);

        const sub = this._makeNode(hdr, 'VaultBal', cardW, 26, 0, -20);
        this._addLabel(
            sub,
            `Balance: ${save.cdu.toLocaleString()} CDU   ·   ◆ ${save.shards} Shards`,
            15,
            C_EMERALD,
            true,
            cardW,
            24,
            Label.HorizontalAlign.LEFT,
        );

        const navH = 74;
        const availH = H - hdrH - navH - 28;
        const rowH = Math.min(124, Math.max(92, Math.floor((availH - 24) / 3)));
        const startY = H / 2 - hdrH - 16 - rowH / 2;

        VAULT_COINS.forEach((coin, i) => {
            const y = startY - i * (rowH + 12);
            const unlocked = !!save.unlocked[coin.id];
            const equipped = save.equippedId === coin.id;
            const lv = save.levels[coin.id] ?? 1;
            const cost = VaultProgress.upgradeCost(coin.id);

            const card = this._makeNode(root, `Vault_${coin.id}`, cardW, rowH, 0, y);
            this._drawRoundBox(
                card,
                cardW,
                rowH,
                18,
                C_WHITE,
                equipped ? C_EMERALD : C_BORDER,
                equipped ? 2.5 : 1.5,
            );

            const ico = this._makeNode(card, 'Icon', 70, 70, -cardW / 2 + 48, 0);
            this._attachMedallionSprite(ico, coin.color, 68);

            const info = this._makeNode(card, 'Info', cardW - 220, rowH - 14, -14, 0);
            this._addLabel(
                info,
                `${coin.name}  ${unlocked ? `Lv.${lv}` : 'LOCKED'}\n${coin.perk}`,
                14,
                C_INK,
                true,
                cardW - 220,
                rowH - 16,
                Label.HorizontalAlign.LEFT,
            );

            const bx = cardW / 2 - 66;
            if (!unlocked) {
                this._makeButton(card, `Mint ${coin.unlockCost}`, 110, 38, bx, 0, C_BLUE, C_WHITE, 13, () => {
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
                    equipped ? 'EQUIPPED' : 'Equip',
                    110,
                    32,
                    bx,
                    18,
                    equipped ? C_NAVY_DEEP : C_BG_LIGHT,
                    equipped ? C_EMERALD : C_INK,
                    13,
                    () => {
                        if (!equipped) {
                            Haptics.tap();
                            VaultProgress.equip(coin.id);
                            this._showToast(`Equipped ${coin.name}!`);
                        }
                    },
                    C_BORDER,
                );
                this._makeButton(
                    card,
                    cost.maxed ? 'MAX LV' : `Up ${cost.cdu}/${cost.shards}◆`,
                    110,
                    32,
                    bx,
                    -20,
                    cost.maxed ? C_BORDER : C_EMERALD,
                    C_INK,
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
                );
            }
        });
    }

    private _buildBottomNav(root: Node, W: number, H: number, activeTab: 'home' | 'vault'): void {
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
                    this._drawRoundBox(btnNode, tabW - 10, 44, 12, new Color(4, 115, 234, 24), C_BLUE, 1.4);
                }
                this._addLabel(btnNode, t.label, 14, t.active ? C_BLUE : C_MUTED, true, tabW - 8, 36);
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
        btn.transition = Button.Transition.SCALE;
        btn.zoomScale = 0.96;
        n.on(Button.EventType.CLICK, () => {
            Haptics.tap();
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
