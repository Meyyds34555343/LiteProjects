import {
    BlockInputEvents,
    Color,
    Component,
    Graphics,
    Label,
    Node,
    ScrollView,
    Sprite,
    Tween,
    UITransform,
    Vec3,
    _decorator,
    tween,
    view,
} from 'cc';
import { CampaignProgress } from '../Campaign/CampaignProgress';
import { LADDER_UNLOCK_STAGE } from '../Campaign/CampaignConfig';
import { StarterCoinId, VAULT_COINS, VaultCoinDef, VaultLedgerEntry, VaultProgress } from '../Meta/VaultProgress';
import { CoinMedallionFrame } from './CoinMedallionFrame';
import { KidArt } from './KidArt';
import { SpringMotion } from './SpringMotion';
import { CoinController } from '../CoinController';
import { UITweens } from './UITweens';
import { FintechNavRail, FintechTheme as T, RailTab } from './FintechTheme';

const { ccclass } = _decorator;

export interface BankingShellCallbacks {
    isLadderUnlocked: () => boolean;
    onPlayLevel: () => void;
    onPlayLadder: () => void;
    onOpenCodex: () => void;
    /** Optional: lets the rail reflect / close the Codex overlay. */
    isCodexOpen?: () => boolean;
    closeCodex?: () => void;
}

type ShellScreen = 'splash' | 'onboard' | 'starter' | 'home' | 'vault';

const PAD = 28;
const GAP = 18;

/**
 * Landscape fintech DARK shell for MainScene (1280x720 design, absorbs any extra width/height):
 * - First-time Welcome Splash -> 3-step Core Gameplay Intro -> Pick 1 of 3 Starter Coins
 * - Persistent left nav rail: Home · Vault · Play · Codex · Ladder
 * - Home dashboard (2 columns): balance + live sparkline, equipped coin showcase, Play/Ladder/Pull;
 *   scrollable My Coins (Equip / Upgrade) + Recent Activity payout ledger
 * - Coin Vault: card grid with Lv.1..5 segments, Equip / Upgrade / Mint
 * Every in-scene screen switch uses UITweens.panelSwap; scene changes go through UITweens.coinWipe (callbacks).
 */
@ccclass('BankingShellUI')
export class BankingShellUI extends Component {
    /** Optional cross-scene target tab when returning from Level Select's nav rail. */
    public static pendingInitialTab: 'home' | 'vault' | 'codex' | null = null;

    private _callbacks: BankingShellCallbacks | null = null;
    private _root: Node | null = null;
    private _panel: Node | null = null;
    private _rail: Node | null = null;
    private _screen: ShellScreen = 'home';
    private _railActive: RailTab = 'home';
    private _onboardStep = 0;
    private _selectedStarter: StarterCoinId = 'pepe';
    private _lastDisplayedCdu = -1;
    private _W = 1280;
    private _H = 720;

    public get isVaultOpen(): boolean {
        return this._screen === 'vault';
    }

    public closeVaultToHome(): void {
        if (this._screen === 'vault') this._switchTo('home');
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
        this._railActive = this._screen === 'vault' ? 'vault' : 'home';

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
        this._render();
        if (pending === 'codex' && this._isRailScreen(this._screen)) {
            this.scheduleOnce(() => {
                if (this.node?.isValid) this._openCodex();
            }, 0.05);
        }
    }

    protected onDestroy(): void {
        view.off('canvas-resize', this._onResize, this);
    }

    protected update(): void {
        // Visible size can settle after the first build without a 'canvas-resize' (preview device
        // emulation, scene loads, iframe embeds): re-lay out whenever it differs from what we built.
        if (this._root?.isValid) {
            const vis = view.getVisibleSize();
            const w = Math.max(1024, Math.round(vis.width));
            const h = Math.max(560, Math.round(vis.height));
            if (Math.abs(w - this._W) > 1 || Math.abs(h - this._H) > 1) {
                this._render();
                return;
            }
        }
        // Codex closed through its own BACK button: hand the gold indicator back to the open screen.
        if (this._railActive === 'codex' && !(this._callbacks?.isCodexOpen?.() ?? false)) {
            this._railActive = this._screen === 'vault' ? 'vault' : 'home';
            this._buildRail();
        }
    }

    private _onResize = (): void => {
        if (this.node?.isValid && this._root?.isValid) this._render();
    };

    private _isRailScreen(s: ShellScreen): boolean {
        return s === 'home' || s === 'vault';
    }

    private _showToast(msg: string): void {
        if (!this._root?.isValid) return;
        const railX = this._isRailScreen(this._screen) ? T.RAIL_W / 2 : 0;
        SpringMotion.showPooledToast(this._root, msg, railX, -this._H / 2 + 56, Math.min(this._W - 140, 420), 1.9);
    }

    // ------------------------------------------------------------------ frame

    private _measure(): void {
        const vis = view.getVisibleSize();
        this._W = Math.max(1024, Math.round(vis.width));
        this._H = Math.max(560, Math.round(vis.height));
    }

    /** Full rebuild (first build, resize). */
    private _render(): void {
        const root = this._root;
        if (!root?.isValid) return;
        root.removeAllChildren();
        this._panel = null;
        this._rail = null;
        this._measure();
        const W = this._W;
        const H = this._H;
        root.getComponent(UITransform)!.setContentSize(W, H);
        root.setPosition(0, 0, 0);

        const bg = T.node(root, 'Bg', W, H, 0, 0);
        const g = bg.addComponent(Graphics);
        g.fillColor = T.BG;
        g.rect(-W / 2, -H / 2, W, H);
        g.fill();
        // Faint gold glow top-right: depth without brightness.
        g.fillColor = new Color(230, 168, 23, 8);
        g.circle(W / 2 - 120, H / 2 - 60, 260);
        g.fill();

        this._panel = this._buildPanel(this._screen);
        if (this._isRailScreen(this._screen)) this._buildRail();
    }

    /** In-scene screen switch: 250ms crossfade + 12px slide via UITweens.panelSwap. */
    private _switchTo(next: ShellScreen): void {
        if (!this._root?.isValid) return;
        if (next === this._screen && this._panel?.isValid) {
            this._refresh();
            return;
        }
        const old = this._panel;
        // Rapid taps: drop any panel still fading out from a previous switch.
        for (const c of this._root.children.slice()) {
            if (c !== old && /_out$/.test(c.name)) c.destroy();
        }
        this._screen = next;
        if (this._isRailScreen(next)) this._railActive = next === 'vault' ? 'vault' : 'home';
        const incoming = this._buildPanel(next);
        this._panel = incoming;
        if (this._isRailScreen(next)) this._buildRail();
        else if (this._rail?.isValid) { this._rail.destroy(); this._rail = null; }
        UITweens.panelSwap(old, incoming);
        if (old?.isValid) {
            old.name = old.name + '_out';
            this.scheduleOnce(() => { if (old.isValid) old.destroy(); }, 0.32);
        }
    }

    /** Rebuild the current panel in place (data changed: equip, upgrade, toggle), keeping scroll offsets. */
    private _refresh(): void {
        const old = this._panel;
        if (!old?.isValid) { this._render(); return; }
        const offsets = old.getComponentsInChildren(ScrollView).map((s) => s.getScrollOffset().clone());
        const idx = old.getSiblingIndex();
        old.destroy();
        old.removeFromParent();
        const fresh = this._buildPanel(this._screen);
        fresh.setSiblingIndex(idx);
        this._panel = fresh;
        const svs = fresh.getComponentsInChildren(ScrollView);
        svs.forEach((s, i) => {
            const o = offsets[i];
            if (o) s.scrollToOffset(o, 0);
        });
        if (this._isRailScreen(this._screen)) this._buildRail();
    }

    private _buildRail(): void {
        const root = this._root;
        if (!root?.isValid) return;
        if (this._rail?.isValid) this._rail.destroy();
        const ladderOpen = this._callbacks?.isLadderUnlocked() ?? false;
        this._rail = FintechNavRail.build(root, this._W, this._H, this._railActive, (tab) => this._onRailTap(tab), { ladderLocked: !ladderOpen });
    }

    private _onRailTap(tab: RailTab): void {
        const codexOpen = this._callbacks?.isCodexOpen?.() ?? false;
        if (tab === 'home' || tab === 'vault') {
            if (codexOpen) this._callbacks?.closeCodex?.();
            this._railActive = tab;
            if (this._screen !== tab) this._switchTo(tab);
            else this._buildRail();
        } else if (tab === 'codex') {
            if (!codexOpen) this._openCodex();
        } else if (tab === 'play') {
            this._callbacks?.onPlayLevel();
        } else if (tab === 'ladder') {
            this._tryLadder();
        }
    }

    private _openCodex(): void {
        this._callbacks?.onOpenCodex();
        this._railActive = 'codex';
        this._buildRail();
    }

    private _tryLadder(): void {
        if (!(this._callbacks?.isLadderUnlocked() ?? false)) {
            UITweens.sfx('thud');
            this._showToast(`Clear Stage ${LADDER_UNLOCK_STAGE} in Level Mode to unlock Ranked Ladder`);
            return;
        }
        this._callbacks?.onPlayLadder();
    }

    private _toggleControl(): void {
        const next = CoinController.toggleControlMode();
        this._showToast(next === 'push' ? 'Push Mode: swipe toward the target' : 'Pull Mode: slingshot drag back');
        this._refresh();
    }

    /** Creates the panel node for a screen (inserted below the rail). */
    private _buildPanel(screen: ShellScreen): Node {
        const root = this._root!;
        const W = this._W;
        const H = this._H;
        const railed = this._isRailScreen(screen);
        const CW = railed ? W - T.RAIL_W : W;
        const panel = T.node(root, `Panel_${screen}`, CW, H, railed ? T.RAIL_W / 2 : 0, 0);
        if (this._rail?.isValid) panel.setSiblingIndex(this._rail.getSiblingIndex());
        if (screen === 'splash') this._buildSplash(panel, CW, H);
        else if (screen === 'onboard') this._buildOnboard(panel, CW, H);
        else if (screen === 'starter') this._buildStarterPicker(panel, CW, H);
        else if (screen === 'vault') this._buildVault(panel, CW, H);
        else this._buildHome(panel, CW, H);
        return panel;
    }

    // ------------------------------------------------------------- onboarding

    private _buildSplash(p: Node, W: number, H: number): void {
        const hero = T.node(p, 'HeroCoin', 180, 180, 0, H * 0.18);
        this._attachMedallionSprite(hero, 'red', 172);

        T.chip(p, 'COINDUEL · VAULT', 0, H * 0.18 - 118, T.GOLD, T.GOLD_SOFT, 12);
        T.label(p, 'CoinDuel', 46, T.TEXT, { bold: true, w: 640, h: 60, y: H * 0.18 - 170 });
        T.label(
            p,
            'Flick coins, master Chain Strikes and climb the Ranked Ladder.\nBuild your Coin Vault with every win.',
            17,
            T.MUTED,
            { w: 640, h: 56, y: H * 0.18 - 228, wrap: true },
        );

        const by = -H / 2 + 96;
        const b1 = T.pill(p, 'Get Started  ›', 260, 54, -140, by, 'primary', () => {
            this._onboardStep = 0;
            this._switchTo('onboard');
        }, 18);
        UITweens.punch(b1, 1.03, 0.14);
        T.pill(p, 'Skip to Vault', 220, 54, 130, by, 'ghost', () => {
            VaultProgress.pickStarter('pepe');
            this._switchTo('home');
        }, 16);
    }

    private _buildOnboard(p: Node, W: number, H: number): void {
        const slides = [
            {
                tag: 'STEP 1 OF 3 · CORE PHYSICS',
                title: 'Flick & Bank Cleanly',
                body: 'Drag back your active coin to aim 1-rail bank shots.\nHit 1 target coin cleanly to advance. Hitting 2+ is a foul!',
                color: 'red' as const,
            },
            {
                tag: 'STEP 2 OF 3 · CHAIN STRIKE',
                title: 'Trigger Chain Strikes',
                body: 'Land near same-color or same-meme coins to clear them together. Toggle SCAN anytime to check hitboxes.',
                color: 'blue' as const,
            },
            {
                tag: 'STEP 3 OF 3 · VAULT GROWTH',
                title: 'Win, Earn & Upgrade',
                body: `Clear Level Mode Stages 1–${LADDER_UNLOCK_STAGE} to unlock Ranked Ladder.\nEvery victory deposits CDU & Shards to upgrade your coins.`,
                color: 'green' as const,
            },
        ];
        const s = slides[this._onboardStep] ?? slides[0];
        const cw = Math.min(W - 80, 820);
        const ch = Math.min(H - 120, 400);
        const card = T.card(p, 'OnboardCard', cw, ch, 0, 10, { shadow: true });

        const icon = T.node(card, 'CoinIcon', 190, 190, -cw / 2 + 150, 10);
        this._attachMedallionSprite(icon, s.color, 180);

        const tx = -cw / 2 + 290;
        const tw = cw - 330;
        T.label(card, s.tag, 13, T.GOLD, { bold: true, w: tw, h: 22, x: tx + tw / 2, y: ch / 2 - 70, align: 'left' });
        T.label(card, s.title, 32, T.TEXT, { bold: true, w: tw, h: 44, x: tx + tw / 2, y: ch / 2 - 112, align: 'left' });
        T.label(card, s.body, 17, T.MUTED, { w: tw, h: 110, x: tx + tw / 2, y: ch / 2 - 200, align: 'left', wrap: true, vTop: true });

        const dots = T.node(card, 'Dots', 90, 14, tx + 34, -ch / 2 + 48);
        const dg = dots.addComponent(Graphics);
        for (let i = 0; i < 3; i++) {
            dg.fillColor = i === this._onboardStep ? T.GOLD : new Color(255, 255, 255, 40);
            dg.roundRect(-45 + i * 30, -3, i === this._onboardStep ? 24 : 12, 6, 3);
            dg.fill();
        }

        const isLast = this._onboardStep >= slides.length - 1;
        T.pill(card, isLast ? 'Choose Starter Coin  ›' : 'Continue  ›', 250, 50, cw / 2 - 160, -ch / 2 + 48, 'primary', () => {
            if (isLast) {
                VaultProgress.completeOnboarding();
                this._switchTo('starter');
            } else {
                this._onboardStep++;
                const old = this._panel;
                const incoming = this._buildPanel('onboard');
                this._panel = incoming;
                UITweens.panelSwap(old, incoming);
                if (old?.isValid) this.scheduleOnce(() => { if (old.isValid) old.destroy(); }, 0.32);
            }
        }, 16);
    }

    private _buildStarterPicker(p: Node, W: number, H: number): void {
        T.label(p, 'Pick your starter coin', 30, T.TEXT, { bold: true, w: 700, h: 40, y: H / 2 - 64 });
        T.label(p, 'Equip & upgrade it with wins in Level & Ladder Mode', 15, T.MUTED, { w: 700, h: 24, y: H / 2 - 98 });

        const n = VAULT_COINS.length;
        const cw = Math.min(300, Math.floor((W - 120 - (n - 1) * 20) / n));
        const ch = Math.min(360, H - 260);
        VAULT_COINS.forEach((coin, i) => {
            const x = (i - (n - 1) / 2) * (cw + 20);
            const sel = this._selectedStarter === coin.id;
            const card = T.card(p, `Starter_${coin.id}`, cw, ch, x, 10, {
                fill: sel ? T.RAISED : T.CARD,
                stroke: sel ? T.GOLD : T.BORDER,
                lineWidth: sel ? 2 : 1,
                shadow: sel,
            });
            const ico = T.node(card, 'Icon', 130, 130, 0, ch / 2 - 96);
            this._attachMedallionSprite(ico, coin.color, 124);
            T.label(card, coin.name, 20, T.TEXT, { bold: true, w: cw - 24, h: 28, y: ch / 2 - 186 });
            T.label(card, coin.role, 13, sel ? T.GOLD : T.MUTED, { bold: true, w: cw - 24, h: 20, y: ch / 2 - 212 });
            T.label(card, coin.perk, 14, T.MUTED, { w: cw - 36, h: 48, y: ch / 2 - 252, wrap: true });
            if (sel) T.chip(card, 'SELECTED', 0, -ch / 2 + 30, T.GOLD, T.GOLD_SOFT, 11);
            T.attachPress(card, () => {
                this._selectedStarter = coin.id;
                this._refresh();
            }, { scale: 0.97 });
        });

        T.pill(p, `Claim ${VaultProgress.getCoinDef(this._selectedStarter).name}  ›`, 340, 54, 0, -H / 2 + 60, 'primary', () => {
            VaultProgress.pickStarter(this._selectedStarter);
            this._switchTo('home');
        }, 18);
    }

    // ------------------------------------------------------------------ home

    private _buildHome(p: Node, CW: number, H: number): void {
        const save = VaultProgress.load();
        const equipped = VaultProgress.getEquippedDef();
        const eqLv = save.levels[equipped.id] ?? 1;
        const stageCount = 20;
        const stars = CampaignProgress.getTotalStars(stageCount);
        const ladderOpen = this._callbacks?.isLadderUnlocked() ?? false;
        const isPush = CoinController.controlMode === 'push';

        const innerW = CW - PAD * 2;
        const left = -innerW / 2;

        // Top bar
        const topY = H / 2 - 44;
        T.label(p, 'Home', 26, T.TEXT, { bold: true, w: 300, h: 34, x: left + 150, y: topY + 6, align: 'left' });
        T.label(p, 'Your CoinDuel vault at a glance', 13, T.MUTED, { w: 360, h: 20, x: left + 180, y: topY - 20, align: 'left' });

        const shardTxt = `◆ ${T.fmt(save.shards)} Shards`;
        const shardW = 150;
        const starTxt = `★ ${stars}/${stageCount * 3}`;
        const starW = 118;
        const shardPill = T.node(p, 'ShardPill', shardW, 36, innerW / 2 - shardW / 2, topY);
        T.paintPill(shardPill, shardW, 36, 'secondary');
        T.label(shardPill, shardTxt, 14, T.TEXT, { bold: true, mono: true, w: shardW - 16, h: 30 });
        const starPill = T.pill(p, starTxt, starW, 36, innerW / 2 - shardW - 10 - starW / 2, topY, 'secondary', () => this._callbacks?.onPlayLevel(), 14, 'StarPill');
        const starLbl = starPill.getChildByName('Text')?.getComponent(Label);
        if (starLbl) { starLbl.fontFamily = T.MONO; starLbl.color = T.GOLD; }

        // Grid
        const gTop = H / 2 - 86;
        const gBot = -H / 2 + PAD;
        const availH = gTop - gBot;
        const leftW = Math.round((innerW - GAP) * 0.5);
        const rightW = innerW - GAP - leftW;
        const lx = left + leftW / 2;
        const rx = innerW / 2 - rightW / 2;

        // ---- Left column
        const actionsH = 56;
        const rem = availH - actionsH - GAP * 2;
        const balH = Math.round(rem * 0.5);
        const showH = rem - balH;

        // 1. Balance card
        const balY = gTop - balH / 2;
        const bal = T.card(p, 'BalanceCard', leftW, balH, lx, balY, { shadow: true });
        const bl = -leftW / 2 + 22;
        T.label(bal, 'Total Balance', 13, T.MUTED, { bold: true, w: 200, h: 20, x: bl + 100, y: balH / 2 - 28, align: 'left' });
        const live = T.chip(bal, '● LIVE', leftW / 2 - 50, balH / 2 - 28, T.SUCCESS, T.SUCCESS_SOFT, 10);
        tween(live).repeatForever(tween().to(0.9, { scale: new Vec3(1.04, 1.04, 1) }).to(0.9, { scale: new Vec3(1, 1, 1) })).start();

        const balRow = T.node(bal, 'Balance', leftW - 44, 52, 0, balH / 2 - 70);
        const balLbl = T.label(balRow, `${T.fmt(save.cdu)} CDU`, 42, T.TEXT, { bold: true, mono: true, w: leftW - 44, h: 52, align: 'left' });
        const startCdu = this._lastDisplayedCdu >= 0 ? this._lastDisplayedCdu : save.cdu;
        const ticker = SpringMotion.bindTicker(balRow, balLbl, startCdu, (v) => `${T.fmt(v)} CDU`, T.TEXT);
        if (ticker && startCdu !== save.cdu) ticker.rollTickerTo(save.cdu, 0.35);
        this._lastDisplayedCdu = save.cdu;

        const history = this._balanceHistory(save.cdu, save.ledger);
        const recentGain = this._recentGain(save.ledger);
        T.label(
            bal,
            recentGain > 0 ? `▲ +${T.fmt(recentGain)} CDU from recent payouts` : 'Win stages & ladder matches to earn CDU',
            13,
            recentGain > 0 ? T.SUCCESS : T.MUTED,
            { bold: true, mono: recentGain > 0, w: leftW - 44, h: 20, x: 0, y: balH / 2 - 106, align: 'left' },
        );
        const spH = Math.max(40, balH - 140);
        const spW = leftW - 44;
        const spY = -balH / 2 + 16 + spH / 2;
        let dotX = 0;
        let dotY = 0;
        T.sparkline(bal, 0, spY, spW, spH, history, T.GOLD, true, (x, y) => { dotX = x; dotY = y; });
        const pulse = T.node(bal, 'LivePulse', 24, 24, dotX, spY + dotY);
        const pg = pulse.addComponent(Graphics);
        pg.strokeColor = new Color(230, 168, 23, 150);
        pg.lineWidth = 2;
        pg.circle(0, 0, 9);
        pg.stroke();
        tween(pulse).repeatForever(
            tween().set({ scale: new Vec3(0.6, 0.6, 1) }).to(1.1, { scale: new Vec3(1.6, 1.6, 1) }, { easing: 'quadOut' }),
        ).start();

        // 2. Equipped coin showcase
        const showY = balY - balH / 2 - GAP - showH / 2;
        const show = T.card(p, 'ShowcaseCard', leftW, showH, lx, showY, { accent: T.GOLD_LINE });
        const medS = Math.min(showH - 56, 170);
        const med = T.node(show, 'Medallion', medS, medS, -leftW / 2 + 24 + medS / 2, 0);
        this._attachMedallionSprite(med, equipped.color, medS);
        const sx = -leftW / 2 + 48 + medS;
        const sw = leftW / 2 - 22 - sx;
        const scx = sx + sw / 2;
        T.chip(show, 'EQUIPPED', sx + 44, showH / 2 - 34, T.GOLD, T.GOLD_SOFT, 11, 88);
        T.label(show, equipped.name, 26, T.TEXT, { bold: true, w: sw, h: 34, x: scx, y: showH / 2 - 72, align: 'left' });
        T.label(show, `${equipped.role}  ·  Lv.${eqLv}/5`, 14, T.MUTED, { bold: true, w: sw, h: 20, x: scx, y: showH / 2 - 100, align: 'left' });
        T.levelSegments(show, scx, showH / 2 - 124, sw, eqLv);
        T.label(show, equipped.perk, 13, T.MUTED, { w: sw, h: 36, x: scx, y: showH / 2 - 154, align: 'left', wrap: true });
        const payout = (equipped.basePayoutPct + (eqLv - 1) * 15) / 100;
        T.label(show, `Payout ×${payout.toFixed(2)}`, 13, T.SUCCESS, { bold: true, mono: true, w: sw, h: 20, x: scx, y: -showH / 2 + 26, align: 'left' });
        const manage = T.label(show, 'Manage ›', 13, T.GOLD, { bold: true, w: 90, h: 24, x: leftW / 2 - 60, y: -showH / 2 + 26, align: 'right' });
        T.attachPress(manage.node, () => this._switchTo('vault'));

        // 3. Quick actions: Play · Ladder · Pull/Push
        const qaY = gBot + actionsH / 2;
        const qaW = (leftW - 2 * 12) / 3;
        const qx0 = lx - leftW / 2 + qaW / 2;
        T.pill(p, '▶  Play', qaW, actionsH, qx0, qaY, 'primary', () => this._callbacks?.onPlayLevel(), 17, 'QA_Play');
        T.pill(p, ladderOpen ? '▲  Ladder' : '🔒  Ladder', qaW, actionsH, qx0 + qaW + 12, qaY, ladderOpen ? 'secondary' : 'disabled', () => this._tryLadder(), 16, 'QA_Ladder');
        T.pill(p, isPush ? '↗  PUSH' : '↙  PULL', qaW, actionsH, qx0 + (qaW + 12) * 2, qaY, isPush ? 'success' : 'secondary', () => this._toggleControl(), 16, 'QA_Control');

        // ---- Right column
        const coinsH = Math.round((availH - GAP) * 0.56);
        const actH = availH - GAP - coinsH;
        const coinsY = gTop - coinsH / 2;
        this._buildMyCoins(p, rx, coinsY, rightW, coinsH);
        this._buildActivity(p, rx, gBot + actH / 2, rightW, actH, save.ledger);
    }

    private _buildMyCoins(p: Node, x: number, y: number, w: number, h: number): void {
        const save = VaultProgress.load();
        const card = T.card(p, 'MyCoinsCard', w, h, x, y);
        const owned = VAULT_COINS.filter((c) => save.unlocked[c.id]).length;
        T.label(card, 'My Coins', 17, T.TEXT, { bold: true, w: 160, h: 24, x: -w / 2 + 20 + 80, y: h / 2 - 28, align: 'left' });
        T.label(card, `${owned} of ${VAULT_COINS.length} owned`, 12, T.MUTED, { mono: true, w: 140, h: 20, x: -w / 2 + 120 + 70, y: h / 2 - 28, align: 'left' });
        const link = T.label(card, 'Vault ›', 13, T.GOLD, { bold: true, w: 80, h: 24, x: w / 2 - 56, y: h / 2 - 28, align: 'right' });
        T.attachPress(link.node, () => this._switchTo('vault'));

        const listH = h - 56;
        const listW = w - 16;
        const { content } = T.scrollList(card, 'CoinList', listW, listH, 0, -24);
        const rowH = 74;
        VAULT_COINS.forEach((coin, i) => {
            const ry = -rowH / 2 - i * rowH;
            this._buildCoinRow(content, coin, listW, rowH, ry);
            if (i < VAULT_COINS.length - 1) T.hairline(content, listW - 24, 0, ry - rowH / 2);
        });
        T.setContentHeight(content, listH, rowH * VAULT_COINS.length);
    }

    private _buildCoinRow(parent: Node, coin: VaultCoinDef, w: number, rowH: number, y: number): void {
        const save = VaultProgress.load();
        const unlocked = !!save.unlocked[coin.id];
        const isEq = save.equippedId === coin.id;
        const lv = save.levels[coin.id] ?? 1;
        const cost = VaultProgress.upgradeCost(coin.id);
        const canUp = unlocked && !cost.maxed && save.cdu >= cost.cdu && save.shards >= cost.shards;

        const row = T.node(parent, `CoinRow_${coin.id}`, w, rowH, 0, y);
        const ico = T.node(row, 'Ico', 48, 48, -w / 2 + 38, 0);
        this._attachMedallionSprite(ico, coin.color, 46);
        if (!unlocked) {
            const veil = T.node(row, 'LockVeil', 48, 48, ico.position.x, 0);
            const vg = veil.addComponent(Graphics);
            vg.fillColor = new Color(13, 16, 21, 150);
            vg.circle(0, 0, 22);
            vg.fill();
            T.label(veil, '🔒', 14, T.TEXT, { w: 24, h: 20 });
        }

        const nx = -w / 2 + 72;
        const nameW = Math.max(120, w - 72 - 210);
        T.label(row, coin.name, 15, unlocked ? T.TEXT : T.MUTED, { bold: true, w: nameW, h: 22, x: nx + nameW / 2, y: 14, align: 'left' });
        T.label(row, unlocked ? `${coin.role} · Lv.${lv}` : `${coin.role} · Locked`, 12, T.MUTED, { w: nameW, h: 18, x: nx + nameW / 2, y: -6, align: 'left' });
        T.levelSegments(row, nx + Math.min(90, nameW) / 2, -24, Math.min(90, nameW), unlocked ? lv : 0, 5, isEq ? T.GOLD : T.SUCCESS);

        const bw = 92;
        const bh = 32;
        const bx2 = w / 2 - 16 - bw / 2;
        const bx1 = bx2 - bw - 8;
        if (!unlocked) {
            const afford = save.cdu >= coin.unlockCost;
            T.pill(row, `Mint ${T.fmt(coin.unlockCost)}`, bw * 2 + 8, bh, (bx1 + bx2) / 2, 0, afford ? 'primary' : 'disabled', () => {
                if (VaultProgress.unlock(coin.id)) {
                    this._showToast(`Minted & equipped ${coin.name}!`);
                    this._refresh();
                } else {
                    UITweens.sfx('thud');
                    this._showToast(`Need ${T.fmt(coin.unlockCost)} CDU. Win matches to earn more!`);
                }
            }, 13);
            return;
        }
        if (isEq) {
            const eq = T.node(row, 'Equipped', bw, bh, bx1, 0);
            T.paintPill(eq, bw, bh, 'success');
            T.label(eq, '● Equipped', 12, T.SUCCESS, { bold: true, w: bw - 8, h: bh - 4 });
        } else {
            T.pill(row, 'Equip', bw, bh, bx1, 0, 'secondary', () => {
                if (VaultProgress.equip(coin.id)) {
                    this._showToast(`Equipped ${coin.name}!`);
                    this._refresh();
                }
            }, 13);
        }
        T.pill(
            row,
            cost.maxed ? 'MAX' : `↑ ${cost.cdu}·${cost.shards}◆`,
            bw,
            bh,
            bx2,
            0,
            cost.maxed ? 'disabled' : canUp ? 'primary' : 'disabled',
            () => this._doUpgrade(coin),
            12,
        );
    }

    private _doUpgrade(coin: VaultCoinDef): void {
        const cost = VaultProgress.upgradeCost(coin.id);
        if (cost.maxed) return;
        if (VaultProgress.upgrade(coin.id)) {
            UITweens.sfx('clink', 1.2);
            this._showToast(`${coin.name} upgraded to Lv.${VaultProgress.load().levels[coin.id]}!`);
            this._refresh();
        } else {
            UITweens.sfx('thud');
            this._showToast(`Need ${cost.cdu} CDU & ${cost.shards}◆ Shards!`);
        }
    }

    private _buildActivity(p: Node, x: number, y: number, w: number, h: number, ledger: VaultLedgerEntry[]): void {
        const card = T.card(p, 'ActivityCard', w, h, x, y);
        T.label(card, 'Recent Activity', 17, T.TEXT, { bold: true, w: 200, h: 24, x: -w / 2 + 120, y: h / 2 - 28, align: 'left' });
        T.label(card, 'Payout ledger', 12, T.MUTED, { w: 140, h: 20, x: w / 2 - 90, y: h / 2 - 28, align: 'right' });

        const entries = this._activityEntries(ledger);
        const listH = h - 56;
        const listW = w - 16;
        const { content } = T.scrollList(card, 'ActivityList', listW, listH, 0, -24);
        const rowH = 50;
        entries.forEach((e, i) => {
            const ry = -rowH / 2 - i * rowH;
            const row = T.node(content, `Act_${i}`, listW, rowH, 0, ry);
            const dot = T.node(row, 'Dot', 30, 30, -listW / 2 + 30, 0);
            const dg = dot.addComponent(Graphics);
            dg.fillColor = e.positive ? T.SUCCESS_SOFT : new Color(255, 255, 255, 14);
            dg.circle(0, 0, 15);
            dg.fill();
            T.label(dot, e.positive ? '↓' : '↑', 14, e.positive ? T.SUCCESS : T.MUTED, { bold: true, w: 26, h: 24 });
            const tw = listW - 60 - 170;
            T.label(row, e.title, 14, T.TEXT, { bold: true, w: tw, h: 20, x: -listW / 2 + 56 + tw / 2, y: 9, align: 'left' });
            T.label(row, e.sub, 11, T.MUTED, { w: tw, h: 16, x: -listW / 2 + 56 + tw / 2, y: -10, align: 'left' });
            T.label(row, e.delta, 13, e.positive ? T.SUCCESS : T.MUTED, { bold: true, mono: true, w: 166, h: 22, x: listW / 2 - 14 - 83, y: 0, align: 'right' });
            if (i < entries.length - 1) T.hairline(content, listW - 24, 0, ry - rowH / 2);
        });
        T.setContentHeight(content, listH, rowH * entries.length);
    }

    /** Ledger first; padded with entries derived from real progress (stage clears, ladder unlock). */
    private _activityEntries(ledger: VaultLedgerEntry[]): VaultLedgerEntry[] {
        const out = ledger.slice(0, 10);
        if (out.length < 6) {
            if (this._callbacks?.isLadderUnlocked()) {
                out.push({ title: 'Ranked Ladder unlocked', sub: `Stage ${LADDER_UNLOCK_STAGE} cleared`, delta: '1v1 OPEN', positive: true });
            }
            for (let s = 20; s >= 1 && out.length < 10; s--) {
                const st = CampaignProgress.getStars(s);
                if (st <= 0) continue;
                out.push({
                    title: `Stage ${s} cleared`,
                    sub: `Best ${T.fmt(CampaignProgress.getBest(s))} pts`,
                    delta: `+${st}★`,
                    positive: true,
                });
            }
        }
        return out;
    }

    /** Parse `+90 CDU` / `-120 CDU` out of a ledger delta string. */
    private _cduDelta(e: VaultLedgerEntry): number {
        const m = /([+-])\s*([\d,]+)\s*CDU/.exec(e.delta || '');
        if (!m) return 0;
        const v = Number(m[2].replace(/,/g, ''));
        return m[1] === '-' ? -v : v;
    }

    private _recentGain(ledger: VaultLedgerEntry[]): number {
        return ledger.slice(0, 5).reduce((s, e) => s + Math.max(0, this._cduDelta(e)), 0);
    }

    /** Balance timeline oldest -> newest, reconstructed from the ledger (real data, not decoration). */
    private _balanceHistory(current: number, ledger: VaultLedgerEntry[]): number[] {
        const pts: number[] = [current];
        let bal = current;
        for (const e of ledger) {
            bal -= this._cduDelta(e);
            pts.unshift(Math.max(0, bal));
        }
        while (pts.length < 6) pts.unshift(pts[0] * 0.96);
        return pts;
    }

    // ------------------------------------------------------------------ vault

    private _buildVault(p: Node, CW: number, H: number): void {
        const save = VaultProgress.load();
        const innerW = CW - PAD * 2;
        const left = -innerW / 2;
        const topY = H / 2 - 44;
        T.label(p, 'Coin Vault', 26, T.TEXT, { bold: true, w: 300, h: 34, x: left + 150, y: topY + 6, align: 'left' });
        T.label(p, 'Equip & upgrade Lv.1–5 with CDU and Shards from wins', 13, T.MUTED, { w: 460, h: 20, x: left + 230, y: topY - 20, align: 'left' });

        const balW = 200;
        const balPill = T.node(p, 'BalPill', balW, 36, innerW / 2 - balW / 2, topY);
        T.paintPill(balPill, balW, 36, 'secondary');
        T.label(balPill, `${T.fmt(save.cdu)} CDU`, 15, T.TEXT, { bold: true, mono: true, w: balW - 16, h: 30 });
        const shW = 110;
        const shPill = T.node(p, 'ShardPill', shW, 36, innerW / 2 - balW - 10 - shW / 2, topY);
        T.paintPill(shPill, shW, 36, 'secondary');
        T.label(shPill, `◆ ${T.fmt(save.shards)}`, 15, T.GOLD, { bold: true, mono: true, w: shW - 16, h: 30 });

        const gTop = H / 2 - 86;
        const gBot = -H / 2 + PAD;
        const n = VAULT_COINS.length;
        const cw = Math.floor((innerW - GAP * (n - 1)) / n);
        const ch = Math.min(gTop - gBot, 560);
        const cy = gTop - (gTop - gBot) / 2;

        VAULT_COINS.forEach((coin, i) => {
            const x = left + cw / 2 + i * (cw + GAP);
            const unlocked = !!save.unlocked[coin.id];
            const equipped = save.equippedId === coin.id;
            const lv = save.levels[coin.id] ?? 1;
            const cost = VaultProgress.upgradeCost(coin.id);
            const canUp = unlocked && !cost.maxed && save.cdu >= cost.cdu && save.shards >= cost.shards;

            const card = T.card(p, `Vault_${coin.id}`, cw, ch, x, cy, {
                fill: equipped ? T.RAISED : T.CARD,
                stroke: equipped ? T.GOLD : T.BORDER,
                lineWidth: equipped ? 1.5 : 1,
                shadow: equipped,
            });
            const status = equipped ? 'EQUIPPED' : unlocked ? 'OWNED' : 'LOCKED';
            const sc = equipped ? T.GOLD : unlocked ? T.SUCCESS : T.MUTED;
            T.chip(card, status, -cw / 2 + 58, ch / 2 - 30, sc, new Color(sc.r, sc.g, sc.b, 30), 11, 84);
            T.label(card, `Lv.${unlocked ? lv : 0}/5`, 14, T.TEXT, { bold: true, mono: true, w: 90, h: 22, x: cw / 2 - 60, y: ch / 2 - 30, align: 'right' });

            const medS = Math.min(150, ch * 0.3);
            const med = T.node(card, 'Medallion', medS, medS, 0, ch / 2 - 60 - medS / 2);
            this._attachMedallionSprite(med, coin.color, medS);
            if (!unlocked) {
                const veil = T.node(card, 'LockVeil', medS, medS, 0, med.position.y);
                const vg = veil.addComponent(Graphics);
                vg.fillColor = new Color(13, 16, 21, 150);
                vg.circle(0, 0, medS * 0.46);
                vg.fill();
                T.label(veil, '🔒', 28, T.TEXT, { w: 40, h: 36 });
            }

            let yy = med.position.y - medS / 2 - 26;
            T.label(card, coin.name, 21, T.TEXT, { bold: true, w: cw - 32, h: 28, y: yy });
            yy -= 26;
            T.label(card, coin.role, 13, sc, { bold: true, w: cw - 32, h: 20, y: yy });
            yy -= 34;
            T.label(card, coin.perk, 13, T.MUTED, { w: cw - 40, h: 36, y: yy, wrap: true });
            yy -= 36;
            T.levelSegments(card, 0, yy, cw - 64, unlocked ? lv : 0);
            yy -= 24;
            const payout = (coin.basePayoutPct + ((unlocked ? lv : 1) - 1) * 15) / 100;
            T.label(card, `Payout ×${payout.toFixed(2)}   ·   Chain +${coin.baseChainBonusPx}px`, 12, T.MUTED, { mono: true, w: cw - 32, h: 18, y: yy });

            const by = -ch / 2 + 36;
            const bw = (cw - 40 - 10) / 2;
            if (!unlocked) {
                const afford = save.cdu >= coin.unlockCost;
                T.pill(card, `Mint · ${T.fmt(coin.unlockCost)} CDU`, cw - 40, 44, 0, by, afford ? 'primary' : 'disabled', () => {
                    if (VaultProgress.unlock(coin.id)) {
                        this._showToast(`Minted & equipped ${coin.name}!`);
                        this._refresh();
                    } else {
                        UITweens.sfx('thud');
                        this._showToast(`Need ${T.fmt(coin.unlockCost)} CDU. Win matches to earn more!`);
                    }
                }, 14);
            } else {
                if (equipped) {
                    const eq = T.node(card, 'Equipped', bw, 44, -bw / 2 - 5, by);
                    T.paintPill(eq, bw, 44, 'success');
                    T.label(eq, '● Equipped', 14, T.SUCCESS, { bold: true, w: bw - 10, h: 36 });
                } else {
                    T.pill(card, 'Equip', bw, 44, -bw / 2 - 5, by, 'secondary', () => {
                        if (VaultProgress.equip(coin.id)) {
                            this._showToast(`Equipped ${coin.name}!`);
                            this._refresh();
                        }
                    }, 14);
                }
                T.pill(
                    card,
                    cost.maxed ? 'MAX LEVEL' : `Upgrade ${cost.cdu} · ${cost.shards}◆`,
                    bw,
                    44,
                    bw / 2 + 5,
                    by,
                    cost.maxed ? 'disabled' : canUp ? 'primary' : 'disabled',
                    () => this._doUpgrade(coin),
                    13,
                );
            }
        });
    }

    // ---------------------------------------------------------------- helpers

    private _attachMedallionSprite(host: Node, color: 'red' | 'blue' | 'green' | 'purple', size: number): void {
        const fallback = host.getComponent(Graphics) ?? host.addComponent(Graphics);
        fallback.fillColor = T.RAISED;
        fallback.circle(0, 0, size * 0.44);
        fallback.fill();
        fallback.strokeColor = T.GOLD_LINE;
        fallback.lineWidth = 2;
        fallback.circle(0, 0, size * 0.44);
        fallback.stroke();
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
            Tween.stopAllByTarget(spNode);
            spNode.setScale(Vec3.ONE);
        });
    }
}
