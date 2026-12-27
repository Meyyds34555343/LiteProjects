import { _decorator, Component, Graphics, Label, Node, screen, Sprite, UITransform, view } from 'cc';
import { SketchDraw, SKETCH_INK, SKETCH_YELLOW } from './SketchDraw';
const { ccclass, property } = _decorator;

@ccclass('UITips')
export class UITips extends Component {
    @property(Label)
    public message:Label = null;

    /** Invoked when wrapped text grows or shrinks the banner height so camera layout can refit. */
    public onLayoutChanged: (() => void) | null = null;

    private _currentMsg: string = '';
    private _lastBannerW: number = 0;
    private _lastBannerH: number = 0;

    protected onLoad(): void {
        screen?.on?.('window-resize', this._refitActive, this);
        view?.on?.('design-resolution-changed', this._refitActive, this);
    }

    protected onDestroy(): void {
        screen?.off?.('window-resize', this._refitActive, this);
        view?.off?.('design-resolution-changed', this._refitActive, this);
    }

    private _refitActive(): void {
        if (this.node?.active && this._currentMsg) {
            this._applyResponsiveLayout(this._currentMsg, true);
        }
    }

    /**
     * Keep a stable, centered banner height per viewport so interactive text updates
     * never resize the box or trigger camera refits while dragging.
     */
    private _applyResponsiveLayout(msg: string, notifyViewportResize: boolean): void {
        if (!this.message) return;

        const vis = view?.getVisibleSize?.();
        const visW = vis && Number.isFinite(vis.width) && vis.width > 0 ? vis.width : 1280;
        const visH = vis && Number.isFinite(vis.height) && vis.height > 0 ? vis.height : 720;
        const isNarrowPortrait = visW < visH && visW < 900;

        // Leave clear horizontal margin for top-left Level/Score HUD and top-right Back/Music/Vibrate buttons.
        const sideReserve = isNarrowPortrait ? 200 : 520;
        const bannerW = Math.min(440, Math.max(220, Math.round(visW - sideReserve)));
        const bannerH = isNarrowPortrait ? 52 : 44;
        const padX = 18;
        const padY = 6;
        const textW = Math.max(180, bannerW - padX * 2);
        const textH = Math.max(28, bannerH - padY * 2);

        const baseFontSize = isNarrowPortrait ? 17 : 18;
        const baseLineHeight = Math.round(baseFontSize * 1.18);

        this.message.enableWrapText = true;
        this.message.overflow = Label.Overflow.SHRINK;
        this.message.horizontalAlign = Label.HorizontalAlign?.CENTER ?? 1;
        this.message.verticalAlign = Label.VerticalAlign?.CENTER ?? 1;
        this.message.fontSize = baseFontSize;
        this.message.lineHeight = baseLineHeight;
        this.message.string = msg;

        this.message.node?.setPosition?.(0, 0, 0);
        const labelUt = this.message.node?.getComponent(UITransform);
        if (labelUt) {
            labelUt.setAnchorPoint?.(0.5, 0.5);
            labelUt.setContentSize(textW, textH);
        }
        this.message.updateRenderData?.(true);

        const nodeUt = this.node?.getComponent(UITransform);
        if (nodeUt) {
            nodeUt.setAnchorPoint?.(0.5, 0.5);
            nodeUt.setContentSize(bannerW, bannerH);
        }
        // Restyle the glossy teal tutorial banner into our cohesive hand-drawn crayon sketchbook pill
        const bgSprite = this.node.getComponent(Sprite);
        if (bgSprite) bgSprite.enabled = false;
        this.node.angle = -0.8;
        let sketchBg = this.node.getChildByName('SketchTipsBg');
        if (!sketchBg) {
            sketchBg = new Node('SketchTipsBg');
            sketchBg.layer = this.node.layer;
            this.node.addChild(sketchBg);
            sketchBg.setSiblingIndex(0);
            sketchBg.addComponent(UITransform);
        }
        sketchBg.getComponent(UITransform)?.setContentSize(bannerW, bannerH);
        const g = sketchBg.getComponent(Graphics) ?? sketchBg.addComponent(Graphics);
        g.clear();
        SketchDraw.box(g, -bannerW / 2, -bannerH / 2, bannerW, bannerH, SKETCH_YELLOW, 901, {
            paperBase: true,
            scribbleDensity: 13,
            inkWidth: 2.6,
            wobble: 2.2,
        });
        SketchDraw.styleLabel(this.message, true);
        this.message.color = SKETCH_INK;

        const viewportChanged = this._lastBannerW !== bannerW || this._lastBannerH !== bannerH;
        this._lastBannerW = bannerW;
        this._lastBannerH = bannerH;

        if (notifyViewportResize && viewportChanged) {
            this.onLayoutChanged?.();
        }
    }

    public open(msg:string){
        if (this.message) {
            this._currentMsg = msg;
            this.node.active = true;
            this._applyResponsiveLayout(msg, false);
        }
    }
    public close(){
        this._currentMsg = '';
        this.node.active = false;
    }
}

