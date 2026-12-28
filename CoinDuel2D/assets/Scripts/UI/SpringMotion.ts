import { Color, Component, Graphics, Label, Node, UITransform, Vec3, _decorator } from 'cc';
import { Haptics } from './Haptics';
import { UITweens } from './UITweens';

const { ccclass } = _decorator;

/**
 * Analytical critically damped spring step (ζ = 1.0, zero overshoot, velocity-preserving
 * when interrupted mid-motion).
 */
export function stepCriticallyDamped(
    value: number,
    velocity: number,
    target: number,
    omega: number,
    dt: number,
): [number, number] {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    const x = value - target;
    const exp = Math.exp(-omega * safeDt);
    const nextVal = target + (x + (velocity + omega * x) * safeDt) * exp;
    const nextVel = (velocity - (velocity + omega * x) * omega * safeDt) * exp;
    if (Math.abs(nextVal - target) < 0.0005 && Math.abs(nextVel) < 0.002) {
        return [target, 0];
    }
    return [nextVal, nextVel];
}

/**
 * Single Cocos Component driving critically damped tap scale, slide-in motion,
 * and banking-app ticker number rolls (Cocos 3.8 requires at most 1 Component per .ts file).
 */
@ccclass('SpringMotionDriver')
export class SpringMotionDriver extends Component {
    // Tap scale spring
    private _tapEnabled = false;
    private _scale = 1;
    private _scaleVel = 0;
    private _scaleTarget = 1;
    private _scaleOmega = 34;

    // Y slide spring
    private _slideActive = false;
    private _baseX = 0;
    private _baseY = 0;
    private _offY = 0;
    private _velY = 0;
    private _slideOmega = 26;

    // Ticker number state
    private _tickerLbl: Label | null = null;
    private _tickCur = 0;
    private _tickFrom = 0;
    private _tickTo = 0;
    private _tickElapsed = 1;
    private _tickDur = 0.2;
    private _tickBaseColor = new Color(255, 255, 255, 255);
    private _tickFlashColor = new Color(255, 255, 255, 255);
    private _tickFormat: (v: number) => string = (v) => Math.round(v).toLocaleString();

    public enableTapFeedback(): void {
        if (this._tapEnabled) return;
        this._tapEnabled = true;
        this.node.on(Node.EventType.TOUCH_START, this._onDown, this);
        this.node.on(Node.EventType.TOUCH_END, this._onUp, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this._onUp, this);
    }

    public playSlideFromOffset(offsetY: number, omega = 26): void {
        this._baseX = this.node.position.x;
        this._baseY = this.node.position.y;
        this._offY = offsetY;
        this._velY = 0;
        this._slideOmega = omega;
        this._slideActive = true;
        this.node.setPosition(this._baseX, this._baseY + offsetY, 0);
    }

    public bindTicker(label: Label, initial: number, format: (v: number) => string, baseColor: Color): void {
        this._tickerLbl = label;
        this._tickCur = initial;
        this._tickFrom = initial;
        this._tickTo = initial;
        this._tickElapsed = 1;
        this._tickFormat = format;
        this._tickBaseColor = baseColor.clone();
        this._tickerLbl.string = format(initial);
        this._tickerLbl.color = this._tickBaseColor;
    }

    public rollTickerTo(target: number, duration = 0.2): void {
        if (!this._tickerLbl?.isValid) return;
        if (Math.abs(target - this._tickTo) < 0.001) return;
        const gain = target > this._tickCur;
        this._tickFrom = this._tickCur;
        this._tickTo = target;
        this._tickDur = Math.max(0.12, duration);
        this._tickElapsed = 0;
        this._tickFlashColor = gain
            ? new Color(86, 255, 110, 255)
            : new Color(255, 118, 128, 255);
    }

    protected onDisable(): void {
        if (this._tapEnabled) {
            this.node.off(Node.EventType.TOUCH_START, this._onDown, this);
            this.node.off(Node.EventType.TOUCH_END, this._onUp, this);
            this.node.off(Node.EventType.TOUCH_CANCEL, this._onUp, this);
            this._tapEnabled = false;
        }
        this._scale = 1;
        this._scaleVel = 0;
        this._scaleTarget = 1;
        this.node.setScale(1, 1, 1);
    }

    private _onDown(): void {
        this._scale = 0.94;
        this._scaleVel = -1.6;
        this._scaleTarget = 0.94;
        this.node.setScale(0.94, 0.94, 1);
        Haptics.tap();
        UITweens.sfx('clink', 1.28);
    }

    private _onUp(): void {
        this._scaleTarget = 1.0;
        this._scaleVel = Math.max(this._scaleVel, 2.2);
    }

    update(dt: number): void {
        if (this._scale !== this._scaleTarget || this._scaleVel !== 0) {
            const [ns, nv] = stepCriticallyDamped(this._scale, this._scaleVel, this._scaleTarget, this._scaleOmega, dt);
            this._scale = ns;
            this._scaleVel = nv;
            this.node.setScale(ns, ns, 1);
        }

        if (this._slideActive) {
            const [ny, nv] = stepCriticallyDamped(this._offY, this._velY, 0, this._slideOmega, dt);
            this._offY = ny;
            this._velY = nv;
            this.node.setPosition(this._baseX, this._baseY + ny, 0);
            if (ny === 0 && nv === 0) this._slideActive = false;
        }

        if (this._tickerLbl?.isValid && this._tickElapsed < this._tickDur) {
            this._tickElapsed = Math.min(this._tickDur, this._tickElapsed + Math.min(dt, 0.05));
            const t = this._tickElapsed / this._tickDur;
            const ease = 1 - Math.pow(1 - t, 3);
            this._tickCur = this._tickFrom + (this._tickTo - this._tickFrom) * ease;
            this._tickerLbl.string = this._tickFormat(this._tickCur);
            const f = 1 - t;
            this._tickerLbl.color = new Color(
                Math.round(this._tickBaseColor.r + (this._tickFlashColor.r - this._tickBaseColor.r) * f),
                Math.round(this._tickBaseColor.g + (this._tickFlashColor.g - this._tickBaseColor.g) * f),
                Math.round(this._tickBaseColor.b + (this._tickFlashColor.b - this._tickBaseColor.b) * f),
                255,
            );
        }
    }
}

/**
 * Facade for critically damped springs, 1-frame tap confirmation, rolling ticker numbers,
 * and pooled non-blocking transaction toasts.
 */
export class SpringMotion {
    private static readonly _toastPool: Node[] = [];

    private static _driver(node: Node): SpringMotionDriver {
        return node.getComponent(SpringMotionDriver) ?? node.addComponent(SpringMotionDriver);
    }

    public static attachTapFeedback(node: Node | null | undefined): void {
        if (!node?.isValid) return;
        SpringMotion._driver(node).enableTapFeedback();
    }

    public static springSlideIn(node: Node | null | undefined, offsetY = -28, omega = 28): void {
        if (!node?.isValid) return;
        SpringMotion._driver(node).playSlideFromOffset(offsetY, omega);
    }

    public static bindTicker(
        node: Node | null | undefined,
        label: Label,
        initial: number,
        format: (v: number) => string,
        baseColor: Color,
    ): SpringMotionDriver | null {
        if (!node?.isValid) return null;
        const d = SpringMotion._driver(node);
        d.bindTicker(label, initial, format, baseColor);
        return d;
    }

    /** Show a pooled, non-blocking SC Mobile toast pill that springs in and recycles cleanly. */
    public static showPooledToast(
        parent: Node | null | undefined,
        text: string,
        x: number,
        y: number,
        width = 360,
        duration = 1.9,
    ): void {
        if (!parent?.isValid) return;
        let toast: Node | null = null;
        while (SpringMotion._toastPool.length > 0) {
            const cand = SpringMotion._toastPool.pop()!;
            if (cand?.isValid) { toast = cand; break; }
        }
        if (!toast) {
            toast = new Node('PooledScToast');
            toast.addComponent(UITransform);
            toast.addComponent(Graphics);
            const ln = new Node('Lbl');
            toast.addChild(ln);
            ln.addComponent(UITransform);
            const lbl = ln.addComponent(Label);
            lbl.useSystemFont = true;
            lbl.fontFamily = 'Segoe UI, -apple-system, Roboto, sans-serif';
            lbl.isBold = true;
            lbl.fontSize = 15;
            lbl.lineHeight = 20;
            lbl.color = new Color(255, 255, 255, 255);
            lbl.overflow = Label.Overflow.SHRINK;
            lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
            lbl.verticalAlign = Label.VerticalAlign.CENTER;
        }
        toast.layer = parent.layer;
        if (toast.parent !== parent) parent.addChild(toast);
        toast.setSiblingIndex(parent.children.length - 1);
        toast.active = true;
        toast.setPosition(x, y, 0);
        toast.setScale(Vec3.ONE);
        toast.getComponent(UITransform)!.setContentSize(width, 42);

        const g = toast.getComponent(Graphics)!;
        g.clear();
        g.fillColor = new Color(6, 24, 84, 242);
        g.roundRect(-width / 2, -21, width, 42, 21);
        g.fill();
        g.strokeColor = new Color(56, 210, 0, 255);
        g.lineWidth = 1.8;
        g.roundRect(-width / 2, -21, width, 42, 21);
        g.stroke();

        const ln = toast.getChildByName('Lbl')!;
        ln.layer = parent.layer;
        ln.getComponent(UITransform)!.setContentSize(width - 24, 34);
        ln.getComponent(Label)!.string = text;

        SpringMotion.springSlideIn(toast, -22, 30);

        const hostComp = parent.getComponent(Component);
        const token = ((toast as unknown as { __toastTok?: number }).__toastTok ?? 0) + 1;
        (toast as unknown as { __toastTok?: number }).__toastTok = token;
        const recycle = () => {
            if (!toast?.isValid) return;
            if ((toast as unknown as { __toastTok?: number }).__toastTok !== token) return;
            toast.active = false;
            toast.removeFromParent();
            if (SpringMotion._toastPool.length < 6) SpringMotion._toastPool.push(toast);
            else toast.destroy();
        };
        if (hostComp) {
            hostComp.scheduleOnce(recycle, duration);
        } else {
            setTimeout(recycle, Math.round(duration * 1000));
        }
    }
}
