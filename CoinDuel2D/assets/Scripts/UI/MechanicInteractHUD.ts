import {
    _decorator, Color, Component, Graphics, Label, Node, UIOpacity, UITransform, Widget,
} from 'cc';
import { ScMobileTheme } from './ScMobileTheme';
import { HudSafeArea } from './HudSafeArea';
import { Haptics } from './Haptics';
import { UITweens } from './UITweens';
import { LevelPovCamera, LevelPovMode } from './LevelPovCamera';
import { MemeChainLink } from '../Meme/MemeChainLink';
import { CampaignProgress } from '../Campaign/CampaignProgress';
import { CoinController } from '../CoinController';

const { ccclass } = _decorator;

/**
 * Phone-friendly, sketchbook-styled Roblox TDS-inspired tactical HUD for Level Mode:
 *  - Bottom-right **`BOOST +35%`** active ability button (1 charge/stage: expands your next
 *    Chain Strike search shape by +35% for huge cluster clears!).
 *  - Bottom-right **`CAM`** smooth POV toggle (`DYN` / `FOCUS` / `TOP`).
 *  - Compact TDS-style **Mechanic Inspector Card** (bottom-center/left) that pops up when
 *    tapping or hovering a special obstacle or meme coin to show its exact trait & clear shape.
 *
 * Uses the exact same `SketchDraw` crayon/paper visual language as the rest of the game.
 */
@ccclass('MechanicInteractHUD')
export class MechanicInteractHUD extends Component {
    private static _instance: MechanicInteractHUD | null = null;

    private _camBtn: Node | null = null;
    private _camLbl: Label | null = null;
    private _scanBtn: Node | null = null;
    private _scanLbl: Label | null = null;
    private _scannerOn = false;
    private _ctrlBtn: Node | null = null;
    private _ctrlLbl: Label | null = null;
    private _boostBtn: Node | null = null;
    private _boostLbl: Label | null = null;
    private _boostMeter = 0;
    private readonly _boostNeed = 2;
    private _boostActive = false;

    private _inspectCard: Node | null = null;
    private _shotsPill: Node | null = null;
    private _shotsLbl: Label | null = null;
    private _shotsUsed = 0;
    private _shotsBudget = 0;
    private _inspectTitle: Label | null = null;
    private _inspectDesc: Label | null = null;
    private _inspectHideTimer = 0;

    public static get instance(): MechanicInteractHUD | null {
        return MechanicInteractHUD._instance?.isValid ? MechanicInteractHUD._instance : null;
    }

    /** True when the Hitbox Scanner toggle is ON (or automatically when CAM: ZOOM is active in Level Mode). */
    public static get scannerEnabled(): boolean {
        const inst = MechanicInteractHUD.instance;
        if (!inst?.node?.activeInHierarchy) return false;
        return !!inst._scannerOn || (!inst._ladderMode && LevelPovCamera.instance?.mode === 'focus');
    }

    private _ladderMode = false;
    private _scanWidget: Widget | null = null;

    private static _ensure(uiCanvas: Node | null | undefined): MechanicInteractHUD | null {
        if (!uiCanvas?.isValid) return null;
        let host = uiCanvas.getChildByName('MechanicInteractHost');
        if (!host) {
            host = new Node('MechanicInteractHost');
            host.layer = uiCanvas.layer;
            uiCanvas.addChild(host);
            host.addComponent(UITransform).setContentSize(1280, 720);
            const w = host.addComponent(Widget);
            w.isAlignTop = w.isAlignBottom = w.isAlignLeft = w.isAlignRight = true;
            w.top = w.bottom = w.left = w.right = 0;
            w.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
            w.updateAlignment();
        }
        host.active = true;
        return host.getComponent(MechanicInteractHUD) ?? host.addComponent(MechanicInteractHUD);
    }

    /** Ensure attached to UICanvas and reset per-stage Boost charge. */
    public static showForStage(uiCanvas: Node | null | undefined): MechanicInteractHUD | null {
        const comp = MechanicInteractHUD._ensure(uiCanvas);
        if (!comp) return null;
        comp._setLadderMode(false);
        comp.resetForStage();
        return comp;
    }

    /** Ladder Mode: only the Hitbox Scanner toggle (no CAM / BOOST / shot budget). */
    public static showForLadder(uiCanvas: Node | null | undefined): MechanicInteractHUD | null {
        const comp = MechanicInteractHUD._ensure(uiCanvas);
        if (!comp) return null;
        comp._setLadderMode(true);
        comp.hideInspector();
        comp._refreshButtons();
        return comp;
    }

    private _setLadderMode(on: boolean): void {
        this._ladderMode = on;
        if (this._camBtn?.isValid) this._camBtn.active = !on;
        if (this._boostBtn?.isValid) this._boostBtn.active = !on;
        if (on) {
            this._boostActive = false;
            MemeChainLink.instance?.setBoostMultiplier(1.0);
            this.setShotBudget(0, 0);
        }
        if (this._scanWidget?.isValid) {
            const inset = HudSafeArea.insets();
            // Ladder: SCAN takes CAM's bottom-right slot; Level Mode: sits cleanly above CAM.
            this._scanWidget.bottom = (on ? 26 : 26 + 36 + 8) + inset.bottom;
            this._scanWidget.updateAlignment();
        }
    }

    public static hide(): void {
        const inst = MechanicInteractHUD._instance;
        if (inst?.isValid) inst.node.active = false;
    }

    /** Level Mode shot budget pill (`SHOTS used/budget`); hidden when budget is 0 (unlimited). */
    public setShotBudget(used: number, budget: number): void {
        this._shotsUsed = Math.max(0, used);
        this._shotsBudget = Math.max(0, budget);
        this._refreshShots();
    }

    /** Draw a unified sleek dark translucent pill (consistent across SHOTS, BOOST, CAM, SCAN, PULL). */
    private _drawDarkPill(
        g: Graphics | null | undefined,
        w: number,
        h: number,
        fill: Color,
        border: Color,
        lineWidth = 1.0,
    ): void {
        if (!g?.isValid) return;
        const r = Math.round(h / 2);
        g.clear();
        g.fillColor = fill;
        g.roundRect(-w / 2, -h / 2, w, h, r);
        g.fill();
        g.strokeColor = border;
        g.lineWidth = lineWidth;
        g.roundRect(-w / 2, -h / 2, w, h, r);
        g.stroke();
    }

    private _refreshShots(): void {
        if (!this._shotsPill?.isValid || !this._shotsLbl?.isValid) return;
        const show = this._shotsBudget > 0;
        this._shotsPill.active = show;
        if (!show) return;
        const left = Math.max(0, this._shotsBudget - this._shotsUsed);
        this._shotsLbl.string = `SHOTS ${left}/${this._shotsBudget}`;
        const low = left <= 1;
        this._drawDarkPill(
            this._shotsPill.getComponent(Graphics),
            102,
            32,
            low ? new Color(110, 26, 30, 210) : new Color(14, 18, 28, 192),
            low ? new Color(245, 112, 108, 190) : new Color(255, 255, 255, 42),
            1.1,
        );
        this._shotsLbl.color = low ? new Color(255, 214, 210, 248) : new Color(224, 234, 248, 232);
        if (this._shotsUsed > 0) UITweens.punch(this._shotsPill, 1.08, 0.12);
    }

    /** Return buttons so global tap-to-rewind never triggers when tapping CAM, SCAN or BOOST. */
    public get hudButtons(): Node[] {
        const out: Node[] = [];
        if (this._camBtn?.isValid) out.push(this._camBtn);
        if (this._scanBtn?.isValid) out.push(this._scanBtn);
        if (this._ctrlBtn?.isValid) out.push(this._ctrlBtn);
        if (this._boostBtn?.isValid) out.push(this._boostBtn);
        if (this._shotsPill?.isValid) out.push(this._shotsPill);
        return out;
    }

    public resetForStage(): void {
        // 12-Star Milestone Perk: start every stage with Boost 1/2 pre-charged!
        this._boostMeter = CampaignProgress.getTotalStars(12) >= 12 ? 1 : 0;
        this._boostActive = false;
        MemeChainLink.instance?.setBoostMultiplier(1.0);
        this._refreshButtons();
        this.hideInspector();
    }

    /** Earn Boost charge through gameplay (clean 1-coin hit = +1, Chain Strike = +2). */
    public addBoostCharge(amount = 1): void {
        if (!this.node?.activeInHierarchy || this._boostActive) return;
        const wasReady = this._boostMeter >= this._boostNeed;
        this._boostMeter = Math.min(this._boostNeed, this._boostMeter + Math.max(0, amount));
        this._refreshButtons();
        if (!wasReady && this._boostMeter >= this._boostNeed && this._boostBtn?.isValid) {
            UITweens.punch(this._boostBtn, 1.16, 0.16);
            UITweens.sfx('clink', 1.35);
            this.showInspector(
                'BOOST +35% READY!',
                'Earned! Tap BOOST +35% to widen your next Chain Strike.',
                2.2,
            );
        }
    }

    /** Called when a shot launches so an active 1-shot Boost consumes cleanly after the shot settles. */
    public onShotSettled(): void {
        if (this._boostActive) {
            this._boostActive = false;
            MemeChainLink.instance?.setBoostMultiplier(1.0);
            this._refreshButtons();
        }
    }

    /** Show a crisp sketchbook TDS-style inspector card for any tapped coin or obstacle mechanic. */
    public showInspector(title: string, desc: string, duration = 2.8): void {
        if (!this._inspectCard?.isValid) this._buildInspector();
        if (!this._inspectCard?.isValid) return;
        if (this._inspectTitle) this._inspectTitle.string = title;
        if (this._inspectDesc) this._inspectDesc.string = desc;
        this._inspectCard.active = true;
        this._inspectHideTimer = duration;
        UITweens.punch(this._inspectCard, 1.05, 0.12);
    }

    public hideInspector(): void {
        if (this._inspectCard?.isValid) this._inspectCard.active = false;
        this._inspectHideTimer = 0;
    }

    protected onLoad(): void {
        MechanicInteractHUD._instance = this;
        this._buildButtons();
        this._buildInspector();
        this._refreshButtons();
    }

    protected onDestroy(): void {
        if (MechanicInteractHUD._instance === this) MechanicInteractHUD._instance = null;
    }

    protected update(dt: number): void {
        if (this._inspectHideTimer > 0) {
            this._inspectHideTimer -= Math.min(dt, 0.1);
            if (this._inspectHideTimer <= 0) this.hideInspector();
        }
    }

    private _buildButtons(): void {
        const inset = HudSafeArea.insets();
        const safeBottom = 26 + inset.bottom;
        const safeRight = 16 + inset.right;
        const safeLeft = 16 + inset.left;

        // 1. Bottom-right CAM POV toggle (sleek dark translucent pill, safe from bottom edge)
        const cam = new Node('BtnLevelPov');
        cam.layer = this.node.layer;
        this.node.addChild(cam);
        const cw = 88;
        const ch = 36;
        cam.addComponent(UITransform).setContentSize(cw, ch);
        const cwgt = cam.addComponent(Widget);
        cwgt.isAlignBottom = true;
        cwgt.isAbsoluteBottom = true;
        cwgt.bottom = safeBottom;
        cwgt.isAlignRight = true;
        cwgt.isAbsoluteRight = true;
        cwgt.right = safeRight;
        cwgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        cwgt.updateAlignment();
        cam.angle = 0;
        const cg = cam.addComponent(Graphics);
        this._drawDarkPill(cg, cw, ch, new Color(14, 18, 28, 192), new Color(255, 255, 255, 42));
        this._camLbl = this._makeLabel(cam, 0, 0, cw - 8, 12, new Color(224, 234, 248, 232));
        cam.on(Node.EventType.TOUCH_END, (e: { propagationStopped: boolean }) => {
            e.propagationStopped = true;
            Haptics.tap();
            UITweens.punch(cam, 1.1, 0.12);
            const next = LevelPovCamera.instance?.cycleMode() ?? 'dynamic';
            this._refreshButtons(next);
            this.showInspector(
                `CAMERA · ${next.toUpperCase()}`,
                next === 'dynamic'
                    ? 'Smoothly leans toward your aim & zooms into shots.'
                    : next === 'focus'
                        ? 'Closer tactical zoom + exact coin hitboxes & touch indicators!'
                        : 'Classic steady overhead tabletop view.',
                2.0,
            );
        }, this);
        this._camBtn = cam;

        // 1b. Low-contrast Hitbox Scanner text toggle (above CAM in Level Mode, bottom-right in Ladder)
        const scan = new Node('BtnHitboxScan');
        scan.layer = this.node.layer;
        this.node.addChild(scan);
        const sw = 76;
        const sh = 32;
        scan.addComponent(UITransform).setContentSize(sw, sh);
        const scwgt = scan.addComponent(Widget);
        scwgt.isAlignBottom = true;
        scwgt.isAbsoluteBottom = true;
        scwgt.bottom = safeBottom + ch + 8;
        scwgt.isAlignRight = true;
        scwgt.isAbsoluteRight = true;
        scwgt.right = safeRight;
        scwgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        scwgt.updateAlignment();
        scan.angle = 0;
        scan.addComponent(Graphics);
        this._scanWidget = scwgt;
        this._scanLbl = this._makeLabel(scan, 0, 0, sw - 6, 12, new Color(216, 226, 240, 200));
        scan.on(Node.EventType.TOUCH_END, (e: { propagationStopped: boolean }) => {
            e.propagationStopped = true;
            this._scannerOn = !this._scannerOn;
            Haptics.tap();
            UITweens.punch(scan, 1.1, 0.12);
            this._refreshButtons();
            this.showInspector(
                this._scannerOn ? 'HITBOX SCANNER · ON' : 'HITBOX SCANNER · OFF',
                this._scannerOn
                    ? 'Blueprint ruler active: exact colliders, touch dots & px clearance!'
                    : (this._ladderMode
                        ? 'Hidden. Tap SCAN anytime to inspect hitboxes and chain zones.'
                        : 'Hidden. Switch to CAM: ZOOM or tap SCAN anytime to inspect hitboxes.'),
                2.2,
            );
        }, this);
        this._scanBtn = scan;

        // 2. Bottom-right BOOST +35% active ability pill (sits cleanly left of CAM)
        const boost = new Node('BtnChainBoost');
        boost.layer = this.node.layer;
        this.node.addChild(boost);
        const bw = 102;
        const bh = 36;
        boost.addComponent(UITransform).setContentSize(bw, bh);
        const bwgt = boost.addComponent(Widget);
        bwgt.isAlignBottom = true;
        bwgt.isAbsoluteBottom = true;
        bwgt.bottom = safeBottom;
        bwgt.isAlignRight = true;
        bwgt.isAbsoluteRight = true;
        bwgt.right = safeRight + cw + 8;
        bwgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        bwgt.updateAlignment();
        boost.angle = 0;
        boost.addComponent(Graphics);
        this._boostLbl = this._makeLabel(boost, 0, 0, bw - 8, 12, new Color(224, 234, 248, 232));
        boost.on(Node.EventType.TOUCH_END, (e: { propagationStopped: boolean }) => {
            e.propagationStopped = true;
            if (this._boostActive) return;
            if (this._boostMeter < this._boostNeed) {
                Haptics.tap();
                UITweens.punch(boost, 0.94, 0.1);
                this.showInspector(
                    `BOOST LOCKED (${this._boostMeter}/${this._boostNeed})`,
                    'Land 2 clean hits (or 1 Chain Strike!) to charge BOOST +35%.',
                    2.4,
                );
                return;
            }
            this._boostMeter = 0;
            this._boostActive = true;
            MemeChainLink.instance?.setBoostMultiplier(1.35);
            Haptics.combo(2);
            UITweens.sfx('clink', 1.25);
            UITweens.punch(boost, 1.15, 0.14);
            this._refreshButtons();
            this.showInspector(
                'CHAIN BOOST ACTIVE!',
                'Search shape expanded +35% for your next Chain Strike!',
                2.4,
            );
        }, this);
        this._boostBtn = boost;

        // 3. Shot budget pill stacked cleanly above BOOST
        const shots = new Node('ShotBudgetPill');
        shots.layer = this.node.layer;
        this.node.addChild(shots);
        shots.addComponent(UITransform).setContentSize(102, 32);
        const swgt = shots.addComponent(Widget);
        swgt.isAlignBottom = true;
        swgt.isAbsoluteBottom = true;
        swgt.bottom = safeBottom + bh + 8;
        swgt.isAlignRight = true;
        swgt.isAbsoluteRight = true;
        swgt.right = safeRight + cw + 8;
        swgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        swgt.updateAlignment();
        shots.angle = 0;
        shots.addComponent(Graphics);
        this._shotsLbl = this._makeLabel(shots, 0, 0, 92, 12, new Color(224, 234, 248, 232));
        shots.on(Node.EventType.TOUCH_END, (e: { propagationStopped: boolean }) => {
            e.propagationStopped = true;
            this.showInspector(
                'SHOT BUDGET',
                'Clear the board within this many clean shots. Plan chains & banks!',
                2.4,
            );
        }, this);
        shots.active = false;
        this._shotsPill = shots;
        this._refreshShots();

        // 4. Bottom-left sleek dark translucent Control Mode toggle (PULL / PUSH)
        const ctrl = new Node('BtnControlMode');
        ctrl.layer = this.node.layer;
        this.node.addChild(ctrl);
        const mw = 78;
        const mh = 36;
        ctrl.addComponent(UITransform).setContentSize(mw, mh);
        const mwgt = ctrl.addComponent(Widget);
        mwgt.isAlignBottom = true;
        mwgt.isAbsoluteBottom = true;
        mwgt.bottom = safeBottom;
        mwgt.isAlignLeft = true;
        mwgt.isAbsoluteLeft = true;
        mwgt.left = safeLeft;
        mwgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        mwgt.updateAlignment();
        ctrl.angle = 0;
        ctrl.addComponent(Graphics);
        this._ctrlLbl = this._makeLabel(ctrl, 0, 0, mw - 6, 12, new Color(224, 234, 248, 225));
        ctrl.on(Node.EventType.TOUCH_END, (e: { propagationStopped: boolean }) => {
            e.propagationStopped = true;
            const next = CoinController.toggleControlMode();
            Haptics.tap();
            UITweens.punch(ctrl, 1.1, 0.12);
            this._refreshButtons();
            this.showInspector(
                next === 'push' ? 'PUSH MODE · SWIPE' : 'PULL MODE · SLINGSHOT',
                next === 'push'
                    ? 'Swipe toward where you want the coin to go!'
                    : 'Pull back like a slingshot to aim and launch.',
                2.2,
            );
        }, this);
        this._ctrlBtn = ctrl;
    }

    private _buildInspector(): void {
        const inset = HudSafeArea.insets();
        const card = new Node('MechanicInspectCard');
        card.layer = this.node.layer;
        this.node.addChild(card);
        const w = 276;
        const h = 58;
        card.addComponent(UITransform).setContentSize(w, h);
        const wgt = card.addComponent(Widget);
        wgt.isAlignBottom = true;
        wgt.isAbsoluteBottom = true;
        wgt.bottom = 26 + 36 + 10 + inset.bottom;
        wgt.isAlignLeft = true;
        wgt.isAbsoluteLeft = true;
        wgt.left = 16 + inset.left;
        wgt.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        wgt.updateAlignment();
        card.angle = 0;
        const g = card.addComponent(Graphics);
        g.fillColor = new Color(12, 16, 24, 212);
        g.roundRect(-w / 2, -h / 2, w, h, 14);
        g.fill();
        g.strokeColor = new Color(255, 255, 255, 42);
        g.lineWidth = 1.0;
        g.roundRect(-w / 2, -h / 2, w, h, 14);
        g.stroke();
        this._inspectTitle = this._makeLabel(card, 0, 12, w - 18, 13, new Color(110, 242, 182, 248));
        this._inspectDesc = this._makeLabel(card, 0, -10, w - 18, 11, new Color(224, 234, 248, 232));
        this._inspectDesc.enableWrapText = true;
        this._inspectDesc.overflow = Label.Overflow.SHRINK;
        card.active = false;
        this._inspectCard = card;
    }

    private _refreshButtons(forcedMode?: LevelPovMode): void {
        const mode = forcedMode ?? LevelPovCamera.instance?.mode ?? 'dynamic';
        if (this._camLbl?.isValid && this._camBtn?.isValid) {
            this._camLbl.string = mode === 'dynamic' ? 'CAM: DYN' : mode === 'focus' ? 'CAM: ZOOM' : 'CAM: TOP';
            this._drawDarkPill(
                this._camBtn.getComponent(Graphics),
                88,
                36,
                mode === 'focus' ? new Color(24, 56, 44, 196) : new Color(14, 18, 28, 192),
                mode === 'focus' ? new Color(76, 214, 146, 150) : new Color(255, 255, 255, 42),
            );
            this._camLbl.color = mode === 'focus' ? new Color(132, 242, 186, 240) : new Color(224, 234, 248, 232);
        }
        if (this._scanLbl?.isValid && this._scanBtn?.isValid) {
            const on = this._scannerOn || (!this._ladderMode && mode === 'focus');
            this._scanLbl.string = on ? 'SCAN ✓' : 'SCAN';
            this._drawDarkPill(
                this._scanBtn.getComponent(Graphics),
                76,
                32,
                on ? new Color(24, 56, 44, 196) : new Color(14, 18, 28, 168),
                on ? new Color(76, 214, 146, 150) : new Color(255, 255, 255, 36),
            );
            this._scanLbl.color = on ? new Color(132, 242, 186, 240) : new Color(210, 220, 235, 195);
        }
        if (this._boostLbl?.isValid && this._boostBtn?.isValid) {
            const ready = this._boostMeter >= this._boostNeed;
            this._boostLbl.string = this._boostActive
                ? 'BOOST ON!'
                : ready
                    ? 'BOOST +35%'
                    : `BOOST ${this._boostMeter}/${this._boostNeed}`;
            const op = this._boostBtn.getComponent(UIOpacity) ?? this._boostBtn.addComponent(UIOpacity);
            op.opacity = this._boostActive || ready ? 255 : 210;
            this._drawDarkPill(
                this._boostBtn.getComponent(Graphics),
                102,
                36,
                this._boostActive
                    ? new Color(24, 78, 56, 224)
                    : ready
                        ? new Color(22, 56, 48, 212)
                        : new Color(14, 18, 28, 192),
                this._boostActive || ready
                    ? new Color(76, 224, 156, 180)
                    : new Color(255, 255, 255, 42),
                this._boostActive || ready ? 1.3 : 1.0,
            );
            this._boostLbl.color = (this._boostActive || ready)
                ? new Color(146, 248, 196, 250)
                : new Color(216, 226, 240, 215);
        }
        if (this._ctrlLbl?.isValid && this._ctrlBtn?.isValid) {
            const isPush = CoinController.controlMode === 'push';
            this._ctrlLbl.string = isPush ? 'PUSH ↗' : 'PULL ✓';
            this._drawDarkPill(
                this._ctrlBtn.getComponent(Graphics),
                78,
                36,
                isPush ? new Color(24, 56, 44, 196) : new Color(14, 18, 28, 192),
                isPush ? new Color(76, 214, 146, 150) : new Color(255, 255, 255, 42),
            );
            this._ctrlLbl.color = isPush ? new Color(132, 242, 186, 240) : new Color(224, 234, 248, 232);
        }
    }

    private _makeLabel(parent: Node, x: number, y: number, w: number, size: number, color: Color): Label {
        const n = new Node('Lbl');
        n.layer = parent.layer;
        parent.addChild(n);
        n.setPosition(x, y, 0);
        n.addComponent(UITransform).setContentSize(w, size + 10);
        const lbl = n.addComponent(Label);
        lbl.useSystemFont = true;
        lbl.fontFamily = 'Segoe UI, -apple-system, Roboto, sans-serif';
        lbl.isBold = true;
        lbl.fontSize = size;
        lbl.lineHeight = size + 4;
        lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
        lbl.color = color;
        return lbl;
    }
}
