import { _decorator, Button, Color, Component, EventHandler, Label, Node, Sprite, SpriteFrame, Tween, UIOpacity, UITransform, Vec3, director, resources, tween } from 'cc';
import { Leaderboard } from './Leaderboard';
import { I18n } from './I18n';
import { SoundManager } from './SoundManager';
import { UIWin } from './UI/UIWin';
import { UIFail } from './UI/UIFail';
import { UIRank } from './UI/UIRank';
import { UIConfirm } from './UI/UIConfirm';
import { UITips } from './UI/UITips';
import { MemeRewardPopup } from './UI/MemeRewardPopup';
import { TargetIndicator } from './Effects/TargetIndicator';
import { Haptics } from './UI/Haptics';
import { HudSafeArea } from './UI/HudSafeArea';
import { Graphics, Widget } from 'cc';
import { ScMobileTheme } from './UI/ScMobileTheme';
import { SpringMotion, SpringMotionDriver } from './UI/SpringMotion';
import { UITweens } from './UI/UITweens';
const { ccclass, property } = _decorator;

@ccclass('UIManager')
export class UIManager extends Component {
    @property(Label)
    public labelScore:Label = null;
    @property(Label)
    public labelLevel:Label = null;
    @property(Label)
    public labelCoinsLeft: Label = null;
    @property(Node)
    public clickNode:Node = null;
    @property(Button)
    public buttonBack:Button = null;
    @property(Button)
    public buttonMusicSwith:Button = null;
    @property(UIWin)
    public uiWin:UIWin = null;
    @property(UIFail)
    public uiFail:UIFail = null;
    @property(UIRank)
    public uiRank:UIRank = null;

    @property(Node)
    public uiLevelPanel:Node = null;
    @property(Node)
    public uiScorePanel:Node = null;

    @property(UIConfirm)
    public uiConfirm:UIConfirm = null;

    @property(TargetIndicator)
    public targetIndicator:TargetIndicator = null;

    public onBack:()=>void;
    private _shownScore = 0;
    private _shownLevel = 1;
    private _shownCoinsLeft = 0;
    private _shownMult = 1;
    private _isLadderMode = false;
    private _topHeader: Node | null = null;
    private _hdrLevelLbl: Label | null = null;
    private _hdrScoreLbl: Label | null = null;
    private _hdrLeftLbl: Label | null = null;

    public get topHeaderNode(): Node | null {
        return this._topHeader;
    }

    public setLadderMode(isLadder: boolean): void {
        this._isLadderMode = isLadder;
        if (this._topHeader?.isValid) {
            this._topHeader.active = !isLadder;
        }
    }

    /** 音乐开关图标（Resources 下的 SpriteFrame 子资源路径） */
    private static readonly MUSIC_ON_ICON = 'textures/btn_music_on/spriteFrame';
    private static readonly MUSIC_OFF_ICON = 'textures/btn_music_off/spriteFrame';
    private _musicOn: boolean = true;

    protected onLoad(): void {
        if (this.uiLevelPanel?.isValid) this.uiLevelPanel.active = false;
        if (this.uiScorePanel?.isValid) this.uiScorePanel.active = false;
        if (this.labelCoinsLeft?.node?.isValid) this.labelCoinsLeft.node.active = false;
        this._buildUnifiedTopHeader();
    }

    start() {
        if (this.buttonBack) {
            this.buttonBack.node.on(Button.EventType.CLICK, () => {
                if (this.onBack)this.onBack();
            }, this);
        }
        // 兼容场景中尚未绑定 buttonMusicSwith 属性：按节点名自动查找
        if (!this.buttonMusicSwith) {
            const musicNode = this.node.getChildByName('BtnMusicSwitch') ?? this.node.getChildByName('BtnMusicSwith');
            if (musicNode) this.buttonMusicSwith = musicNode.getComponent(Button);
        }
        if (this.buttonMusicSwith){
            // 与 SoundManager 的持久开关保持同步（跨场景不丢失状态）
            this._musicOn = SoundManager.instance?.musicEnabled ?? true;
            this._updateMusicIcon();
            this.buttonMusicSwith.node.on(Button.EventType.CLICK, this._onMusicClick, this);
            this._setupVibrationButton();
        }
        // Landscape Right Side Panel: vertical stack of utility buttons (Quit, Audio, Haptics; ? sits below at top=216)
        const inset = HudSafeArea.insets();
        this._styleCompactIconBtn(this.buttonBack?.node, '←', ScMobileTheme.RED, 16 + inset.right, 72 + inset.top);
        this._styleCompactIconBtn(this.buttonMusicSwith?.node, this._musicOn ? '♪' : '✕', ScMobileTheme.BLUE, 16 + inset.right, 120 + inset.top);
        // Hide legacy blue top-left boxes (关卡 / 得分 / 余) and replace with a single centered slim translucent header
        if (this.uiLevelPanel?.isValid) this.uiLevelPanel.active = false;
        if (this.uiScorePanel?.isValid) this.uiScorePanel.active = false;
        if (this.labelCoinsLeft?.node?.isValid) this.labelCoinsLeft.node.active = false;
        this._buildUnifiedTopHeader();
        this._buildComboBadge();
    }

    /** Single centered slim dark translucent header (Lv.N · 得分 X · 余 N) matching Ladder's slim bar. */
    private _buildUnifiedTopHeader(): void {
        if (this._topHeader?.isValid) return;
        const host = this.node;
        const inset = HudSafeArea.insets();
        const hdr = new Node('LevelTopHeader');
        hdr.layer = host.layer;
        host.addChild(hdr);
        const hostW = host.getComponent(UITransform)?.width || host.parent?.getComponent(UITransform)?.width || 720;
        const maxSafeW = Math.max(210, Math.min(296, Math.round(hostW - (inset.left + inset.right + 280))));
        const w = maxSafeW;
        const h = 42;
        hdr.addComponent(UITransform).setContentSize(w, h);
        const wgt = hdr.addComponent(Widget);
        wgt.isAlignTop = true;
        wgt.isAbsoluteTop = true;
        wgt.top = 14 + inset.top;
        wgt.isAlignHorizontalCenter = true;
        wgt.horizontalCenter = 0;
        wgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        wgt.updateAlignment();

        const g = hdr.addComponent(Graphics);
        g.fillColor = new Color(15, 15, 18, 217);
        g.roundRect(-w / 2, -h / 2, w, h, 21);
        g.fill();
        g.strokeColor = new Color(255, 255, 255, 26);
        g.lineWidth = 1.0;
        g.roundRect(-w / 2, -h / 2, w, h, 21);
        g.stroke();

        const makeLbl = (x: number, lw: number, size: number, color: Color, align: number): Label => {
            const n = new Node('Lbl');
            n.layer = hdr.layer;
            hdr.addChild(n);
            n.setPosition(x, 0, 0);
            n.addComponent(UITransform).setContentSize(lw, h - 6);
            const lbl = n.addComponent(Label);
            lbl.useSystemFont = true;
            lbl.fontFamily = 'Menlo, Consolas, monospace';
            lbl.isBold = true;
            lbl.fontSize = size;
            lbl.lineHeight = size + 4;
            lbl.horizontalAlign = align;
            lbl.verticalAlign = Label.VerticalAlign.CENTER;
            lbl.overflow = Label.Overflow.SHRINK;
            lbl.color = color;
            return lbl;
        };

        const sideW = Math.max(54, Math.round(w * 0.24));
        const midW = Math.max(96, w - sideW * 2 - 16);
        const sideX = Math.round(w * 0.5 - sideW * 0.5 - 12);
        this._hdrLevelLbl = makeLbl(-sideX, sideW, 13, new Color(196, 210, 232, 225), Label.HorizontalAlign.LEFT);
        this._hdrScoreLbl = makeLbl(0, midW, 16, new Color(246, 250, 255, 248), Label.HorizontalAlign.CENTER);
        this._hdrLeftLbl = makeLbl(sideX, sideW, 13, new Color(196, 210, 232, 225), Label.HorizontalAlign.RIGHT);

        this._topHeader = hdr;
        hdr.active = !this._isLadderMode;
        this._refreshHeaderLabels();
    }

    private _refreshHeaderLabels(): void {
        if (this._hdrLevelLbl?.isValid) {
            this._hdrLevelLbl.string = `Lv.${this._shownLevel}`;
        }
        if (this._hdrScoreLbl?.isValid) {
            const scoreWord = I18n.t('game_score');
            const cleanWord = !scoreWord || scoreWord === 'game_score' ? 'Score' : scoreWord;
            const rate = Number.isInteger(this._shownMult) ? String(this._shownMult) : this._shownMult.toFixed(1);
            const val = Number.isInteger(this._shownScore) ? String(this._shownScore) : this._shownScore.toFixed(1);
            this._hdrScoreLbl.string = this._shownMult > 1 ? `${cleanWord} ${val} ×${rate}` : `${cleanWord} ${val}`;
            this._hdrScoreLbl.color = this._shownMult > 1 ? ScMobileTheme.GOLD : new Color(246, 250, 255, 248);
        }
        if (this._hdrLeftLbl?.isValid) {
            const txt = I18n.t('game_coins_left', { count: this._shownCoinsLeft });
            this._hdrLeftLbl.string = !txt || txt === 'game_coins_left' ? `Left ${this._shownCoinsLeft}` : txt;
            const lastTwo = this._shownCoinsLeft > 0 && this._shownCoinsLeft <= 2;
            this._hdrLeftLbl.color = lastTwo ? ScMobileTheme.GOLD : new Color(196, 210, 232, 225);
        }
        if (this._comboBadge?.isValid && this._comboLbl?.isValid) {
            const active = this._shownMult > 1;
            this._comboBadge.active = active;
            if (active) {
                const rate = Number.isInteger(this._shownMult) ? String(this._shownMult) : this._shownMult.toFixed(1);
                this._comboLbl.string = `×${rate}\nCHAIN`;
            }
        }
    }

    private _comboBadge: Node | null = null;
    private _comboLbl: Label | null = null;
    private _chainBanner: Node | null = null;
    private _chainBannerLbl: Label | null = null;

    /** Flash a sleek dark-obsidian & gold HUD sign whenever a Chain Reaction triggers. */
    public showChainReactionSign(count: number): void {
        if (count < 2 || !this.node?.isValid) return;
        if (!this._chainBanner?.isValid) {
            const inset = HudSafeArea.insets();
            const banner = new Node('ChainReactionSign');
            banner.layer = this.node.layer;
            this.node.addChild(banner);
            const w = 236;
            const h = 36;
            banner.addComponent(UITransform).setContentSize(w, h);
            const wgt = banner.addComponent(Widget);
            wgt.isAlignTop = true;
            wgt.isAbsoluteTop = true;
            wgt.top = 62 + inset.top;
            wgt.isAlignHorizontalCenter = true;
            wgt.horizontalCenter = 0;
            wgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
            wgt.updateAlignment();

            const g = banner.addComponent(Graphics);
            g.fillColor = new Color(15, 15, 18, 235);
            g.roundRect(-w / 2, -h / 2, w, h, 18);
            g.fill();
            g.strokeColor = new Color(230, 168, 23, 240);
            g.lineWidth = 1.6;
            g.roundRect(-w / 2, -h / 2, w, h, 18);
            g.stroke();

            const ln = new Node('Lbl');
            ln.layer = banner.layer;
            banner.addChild(ln);
            ln.addComponent(UITransform).setContentSize(w - 16, h - 4);
            const lbl = ln.addComponent(Label);
            lbl.useSystemFont = true;
            lbl.fontFamily = 'Menlo, Consolas, monospace';
            lbl.isBold = true;
            lbl.fontSize = 14;
            lbl.lineHeight = 18;
            lbl.color = new Color(255, 214, 72, 255);
            lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
            lbl.verticalAlign = Label.VerticalAlign.CENTER;
            banner.addComponent(UIOpacity).opacity = 0;
            this._chainBanner = banner;
            this._chainBannerLbl = lbl;
        }
        const b = this._chainBanner;
        const lbl = this._chainBannerLbl;
        if (!b?.isValid || !lbl?.isValid) return;
        lbl.string = count >= 4 ? `⚡ MEGA CHAIN ×${count}!` : `⚡ CHAIN REACTION ×${count}!`;
        b.active = true;
        const op = b.getComponent(UIOpacity) ?? b.addComponent(UIOpacity);
        Tween.stopAllByTarget(b);
        Tween.stopAllByTarget(op);
        op.opacity = 255;
        b.setScale(0.84, 0.84, 1);
        tween(b)
            .to(0.18, { scale: new Vec3(1.06, 1.06, 1) }, { easing: 'backOut' })
            .to(0.12, { scale: new Vec3(1, 1, 1) })
            .start();
        tween(op)
            .delay(1.15)
            .to(0.32, { opacity: 0 })
            .call(() => { if (b.isValid) b.active = false; })
            .start();

        // Also pulse the right-side combo badge
        if (this._comboBadge?.isValid && this._comboLbl?.isValid) {
            this._comboBadge.active = true;
            this._comboLbl.string = `×${count}\nCHAIN`;
            UITweens.punch(this._comboBadge, 1.18, 0.18);
        }
    }

    /** Right-side live combo / chain multiplier readout (gold accent, tabular mono digits, hidden at x1). */
    private _buildComboBadge(): void {
        if (this._comboBadge?.isValid) return;
        const inset = HudSafeArea.insets();
        const badge = new Node('RightComboBadge');
        badge.layer = this.node.layer;
        this.node.addChild(badge);
        const w = 68;
        const h = 44;
        badge.addComponent(UITransform).setContentSize(w, h);
        const wgt = badge.addComponent(Widget);
        wgt.isAlignTop = true;
        wgt.isAbsoluteTop = true;
        wgt.top = 268 + inset.top;
        wgt.isAlignRight = true;
        wgt.isAbsoluteRight = true;
        wgt.right = 14 + inset.right;
        wgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        wgt.updateAlignment();

        const g = badge.addComponent(Graphics);
        g.fillColor = new Color(15, 15, 18, 217);
        g.roundRect(-w / 2, -h / 2, w, h, 12);
        g.fill();
        g.strokeColor = new Color(230, 168, 23, 185);
        g.lineWidth = 1.2;
        g.roundRect(-w / 2, -h / 2, w, h, 12);
        g.stroke();

        const ln = new Node('Lbl');
        ln.layer = badge.layer;
        badge.addChild(ln);
        ln.addComponent(UITransform).setContentSize(w - 6, h - 4);
        const lbl = ln.addComponent(Label);
        lbl.useSystemFont = true;
        lbl.fontFamily = 'Menlo, Consolas, monospace';
        lbl.isBold = true;
        lbl.fontSize = 13;
        lbl.lineHeight = 16;
        lbl.color = new Color(230, 168, 23, 255);
        lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
        lbl.string = '×2\nCHAIN';

        badge.active = false;
        this._comboBadge = badge;
        this._comboLbl = lbl;
    }

    /** Keep Level / Score / Left pills cleanly separated in 720px portrait width. */
    private _positionPortraitTopPill(
        node: Node | null | undefined,
        w: number,
        h: number,
        top: number,
        left: number,
        align: 'left' | 'center',
    ): void {
        if (!node?.isValid) return;
        const ut = node.getComponent(UITransform);
        if (ut) ut.setContentSize(w, h);
        const wgt = node.getComponent(Widget) ?? node.addComponent(Widget);
        wgt.isAlignTop = true;
        wgt.isAbsoluteTop = true;
        wgt.top = top;
        if (align === 'left') {
            wgt.isAlignLeft = true;
            wgt.isAbsoluteLeft = true;
            wgt.left = left;
            wgt.isAlignRight = false;
            wgt.isAlignHorizontalCenter = false;
        } else {
            wgt.isAlignHorizontalCenter = true;
            wgt.horizontalCenter = 0;
            wgt.isAlignLeft = false;
            wgt.isAlignRight = false;
        }
        wgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        wgt.updateAlignment();
    }

    /** Subtle 38x38 dark obsidian circular utility icon in the landscape right side panel. */
    private _styleCompactIconBtn(node: Node | null | undefined, glyph: string, _border: Color, rightOffset: number, topOffset?: number): void {
        if (!node?.isValid) return;
        node.angle = 0;
        node.setScale(1, 1, 1);
        const ut = node.getComponent(UITransform);
        if (ut) ut.setContentSize(38, 38);
        const sp = node.getComponent(Sprite);
        if (sp) sp.enabled = false;
        const wgt = node.getComponent(Widget) ?? node.addComponent(Widget);
        wgt.isAlignTop = true;
        wgt.isAbsoluteTop = true;
        wgt.top = topOffset ?? (16 + HudSafeArea.insets().top);
        wgt.isAlignRight = true;
        wgt.isAbsoluteRight = true;
        wgt.right = rightOffset;
        wgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        wgt.updateAlignment();

        const g = node.getComponent(Graphics) ?? node.addComponent(Graphics);
        g.clear();
        g.fillColor = new Color(15, 15, 18, 217);
        g.circle(0, 0, 19);
        g.fill();
        g.strokeColor = new Color(255, 255, 255, 26);
        g.lineWidth = 1.0;
        g.circle(0, 0, 19);
        g.stroke();

        let ico = node.getChildByName('ScIconGlyph');
        if (!ico) {
            ico = new Node('ScIconGlyph');
            ico.layer = node.layer;
            node.addChild(ico);
            ico.addComponent(UITransform).setContentSize(36, 36);
        }
        ico.setSiblingIndex(node.children.length - 1);
        const lbl = ico.getComponent(Label) ?? ico.addComponent(Label);
        lbl.useSystemFont = true;
        lbl.fontFamily = 'Segoe UI, -apple-system, Roboto, sans-serif';
        lbl.isBold = true;
        lbl.fontSize = 19;
        lbl.lineHeight = 22;
        lbl.color = new Color(235, 242, 252, 200);
        lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
        lbl.string = glyph;
    }

    private _vibeNode: Node | null = null;
    private _vibeLabel: Label | null = null;

    public get vibeNode(): Node | null {
        return this._vibeNode;
    }

    /**
     * Vibration on/off, drawn next to the music button (same size, no new art needed).
     * Google Play quality guidance: any haptic feedback should be user-disableable.
     */
    private _setupVibrationButton(): void {
        const music = this.buttonMusicSwith?.node;
        const parent = music?.parent;
        const mt = music?.getComponent(UITransform);
        if (!music || !parent || !mt || this._vibeNode) return;
        const w = 38;
        const h = 38;

        const node = new Node('BtnVibration');
        node.layer = music.layer;
        parent.addChild(node);
        node.setSiblingIndex(music.getSiblingIndex());
        node.addComponent(UITransform).setContentSize(w, h);

        const inset = HudSafeArea.insets();
        const vw = node.addComponent(Widget);
        vw.isAlignRight = true;
        vw.isAbsoluteRight = true;
        vw.right = 16 + inset.right;
        vw.isAlignTop = true;
        vw.isAbsoluteTop = true;
        vw.top = 168 + inset.top;
        vw.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        vw.updateAlignment();

        node.angle = 0;
        const g = node.addComponent(Graphics);
        g.fillColor = new Color(15, 15, 18, 217);
        g.circle(0, 0, w / 2);
        g.fill();
        g.strokeColor = new Color(255, 255, 255, 26);
        g.lineWidth = 1.0;
        g.circle(0, 0, w / 2);
        g.stroke();

        const ln = new Node('Icon');
        ln.layer = node.layer;
        node.addChild(ln);
        ln.addComponent(UITransform).setContentSize(w, h);
        const lbl = ln.addComponent(Label);
        lbl.useSystemFont = true;
        lbl.fontSize = Math.round(h * 0.46);
        lbl.lineHeight = Math.round(h * 0.6);
        lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
        lbl.overflow = Label.Overflow.SHRINK;
        this._vibeLabel = lbl;

        const btn = node.addComponent(Button);
        btn.transition = Button.Transition.SCALE;
        btn.zoomScale = 0.9;
        node.on(Button.EventType.CLICK, () => {
            Haptics.enabled = !Haptics.enabled;
            if (Haptics.enabled) Haptics.combo(2);
            this._refreshVibrationButton();
        }, this);
        this._vibeNode = node;
        this._refreshVibrationButton();
    }

    private _refreshVibrationButton(): void {
        if (!this._vibeLabel || !this._vibeNode) return;
        const on = Haptics.enabled;
        this._vibeLabel.string = on ? '📳' : '📴';
        const op = this._vibeNode.getComponent(UIOpacity) ?? this._vibeNode.addComponent(UIOpacity);
        op.opacity = on ? 255 : 150;
    }

    onDestroy(): void {
        this.buttonMusicSwith?.node?.off(Button.EventType.CLICK, this._onMusicClick, this);
    }

    /** The vibration toggle follows the music button (result panels hide music; vibe must not float over them). */
    protected update(): void {
        const music = this.buttonMusicSwith?.node;
        if (this._vibeNode?.isValid && music && this._vibeNode.active !== music.active) {
            this._vibeNode.active = music.active;
        }
    }

    /** 点击音乐按钮：开/关 BGM 并切换图标 */
    private _onMusicClick(): void {
        const sm = SoundManager.instance;
        if (!sm) return;
        this._musicOn = sm.toggleMusic();
        this._updateMusicIcon();
    }

    /** 根据当前开关状态刷新按钮图片 */
    private _updateMusicIcon(): void {
        if (!this.buttonMusicSwith) return;
        const glyph = this.buttonMusicSwith.node.getChildByName('ScIconGlyph')?.getComponent(Label);
        if (glyph) {
            glyph.string = this._musicOn ? '♪' : '✕';
            glyph.color = this._musicOn ? ScMobileTheme.WHITE : ScMobileTheme.MUTED;
            return;
        }

        const buttonNode = this.buttonMusicSwith.node;
        const overlaySprite = buttonNode.getChildByName('SketchIconOverlay')?.getComponent(Sprite) ?? null;
        const sprite = overlaySprite ?? buttonNode.getComponent(Sprite) ?? buttonNode.getComponentInChildren(Sprite);
        if (!sprite) {
            console.warn('[UIManager] BtnMusicSwith 上找不到 Sprite 组件');
            return;
        }

        const path = this._musicOn
            ? UIManager.MUSIC_ON_ICON
            : UIManager.MUSIC_OFF_ICON;
        resources.load(path, SpriteFrame, (err: any, frame: SpriteFrame) => {
            if (err || !frame) {
                console.warn(`[UIManager] 加载音乐按钮图标失败: ${path}`, err);
                return;
            }
            if (sprite.isValid) sprite.spriteFrame = frame;
        });
    }

    private _scoreTicker: SpringMotionDriver | null = null;

    public setScore(score: number, multiplier: number = 1): void {
        if (!this._topHeader?.isValid) this._buildUnifiedTopHeader();
        const gain = score - this._shownScore;
        this._shownScore = score;
        this._shownMult = multiplier;
        const rate = Number.isInteger(multiplier) ? String(multiplier) : multiplier.toFixed(1);
        const targetLbl = this._hdrScoreLbl?.isValid ? this._hdrScoreLbl : this.labelScore;
        if (!targetLbl) return;
        const baseColor = multiplier > 1 ? ScMobileTheme.GOLD : new Color(246, 250, 255, 248);
        const scoreWord = I18n.t('game_score');
        const prefix = (this._hdrScoreLbl?.isValid)
            ? `${scoreWord && scoreWord !== 'game_score' ? scoreWord : '得分'} `
            : '';
        const fmt = (v: number) => {
            const shown = Number.isInteger(score) ? String(Math.round(v)) : v.toFixed(1);
            return multiplier > 1 ? `${prefix}${shown} ×${rate}` : `${prefix}${shown}`;
        };
        if (!this._scoreTicker?.isValid || this._scoreTicker.node !== targetLbl.node) {
            this._scoreTicker = SpringMotion.bindTicker(targetLbl.node, targetLbl, score, fmt, baseColor);
        } else {
            this._scoreTicker.bindTicker(targetLbl, this._shownScore - gain, fmt, baseColor);
            this._scoreTicker.rollTickerTo(score, 0.2);
        }
        if (gain > 0) this._popScore(gain);
    }

    public setLevel(level:number){
        this._shownLevel = level;
        if (this.labelLevel) this.labelLevel.string = level.toString();
        this._refreshHeaderLabels();
    }

    public setCoinsLeft(count: number): void {
        this._shownCoinsLeft = count;
        const label = this.labelCoinsLeft;
        if (label) {
            label.string = I18n.t('game_coins_left', { count });
            const lastTwo = count > 0 && count <= 2;
            label.color = lastTwo ? ScMobileTheme.GOLD : ScMobileTheme.WHITE;
            label.fontSize = lastTwo ? 24 : 21;
        }
        this._refreshHeaderLabels();
    }

    /** Close win / fail / rank / confirm so only one overlay can be visible. */
    public closeAllOverlays(): void {
        MemeRewardPopup.instance?.hideImmediately();
        this.uiWin?.close();
        this.uiFail?.close();
        this.uiRank?.close();
        this.uiConfirm?.close();
    }

    /** In-round HUD (unified slim header / utility icons). Hides end-game overlays. */
    public showPlayingHUD(): void {
        this.closeAllOverlays();
        if (this.uiLevelPanel) this.uiLevelPanel.active = false;
        if (this.uiScorePanel) this.uiScorePanel.active = false;
        if (this.labelCoinsLeft?.node) this.labelCoinsLeft.node.active = false;
        if (this._topHeader?.isValid) this._topHeader.active = !this._isLadderMode;
        if (this.buttonBack?.node) this.buttonBack.node.active = true;
        if (this.buttonMusicSwith?.node) this.buttonMusicSwith.node.active = true;
    }

    /** Hide in-round HUD before showing win or fail (never leave both overlays up). */
    public prepareEndGameOverlay(kind: 'win' | 'fail'): void {
        if (this._topHeader?.isValid) this._topHeader.active = false;
        if (this.uiLevelPanel) this.uiLevelPanel.active = false;
        if (this.uiScorePanel) this.uiScorePanel.active = false;
        if (this.buttonBack?.node) this.buttonBack.node.active = false;
        if (this.buttonMusicSwith?.node) this.buttonMusicSwith.node.active = false;
        if (this._vibeNode?.isValid) this._vibeNode.active = false;
        // The coins-left counter and the tutorial hand/arrows used to stay on top of
        // the result panel (stale "Left: N", a hand pointing at a finished board).
        if (this.labelCoinsLeft?.node) this.labelCoinsLeft.node.active = false;
        this.hideBoardHints();
        if (kind === 'win') {
            this.uiFail?.close();
            this.uiRank?.close();
        } else {
            this.uiWin?.close();
        }
    }

    /** Hide the tutorial / idle hand and the target arrows (they live on this canvas). */
    public hideBoardHints(): void {
        if (this.clickNode?.isValid) {
            Tween.stopAllByTarget(this.clickNode);
            this.clickNode.active = false;
        }
        this.targetIndicator?.close();
    }

    /** 加分時分數彈一下，並浮出這次拿到的點數。 */
    private _popScore(gain: number): void {
        const scoreNode = this._hdrScoreLbl?.isValid ? this._hdrScoreLbl.node : this.labelScore?.node;
        if (!scoreNode) return;
        Tween.stopAllByTarget(scoreNode);
        scoreNode.setScale(1.22, 1.22, 1);
        tween(scoreNode).to(0.16, { scale: new Vec3(1, 1, 1) }).start();

        const host = scoreNode.parent;
        if (!host) return;
        const floater = new Node('ScoreGain');
        floater.layer = host.layer;
        host.addChild(floater);
        floater.setPosition(scoreNode.position.x + 36, scoreNode.position.y, 0);
        const ui = floater.addComponent(UITransform);
        ui.setContentSize(90, 32);
        const label = floater.addComponent(Label);
        label.string = Number.isInteger(gain) ? `+${gain}` : `+${gain.toFixed(1)}`;
        label.fontSize = 22;
        label.lineHeight = 24;
        label.useSystemFont = true;
        label.fontFamily = 'Arial';
        label.color = gain > 1 ? new Color(255, 214, 90, 255) : new Color(255, 255, 255, 255);
        label.enableOutline = true;
        label.outlineColor = new Color(0, 0, 0, 200);
        label.outlineWidth = 2;
        const opacity = floater.addComponent(UIOpacity);
        const rise = new Vec3(floater.position.x, floater.position.y + 26, 0);
        tween(floater).to(0.42, { position: rise }).start();
        tween(opacity)
            .delay(0.12)
            .to(0.3, { opacity: 0 })
            .call(() => { if (floater.isValid) floater.destroy(); })
            .start();
    }

}
