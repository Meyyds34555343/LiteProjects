import { Color, Component, Node, Sprite, SpriteFrame, UITransform, Vec3, _decorator } from 'cc';
import { KidArt } from './KidArt';
import type { CoinController } from '../CoinController';

const { ccclass } = _decorator;

export type MedallionColor = 'red' | 'blue' | 'green' | 'purple';

const COLOR_BY_INDEX: MedallionColor[] = ['red', 'blue', 'green', 'purple'];

interface MedallionNodeData {
    __idleSf?: SpriteFrame | null;
    __starSf?: SpriteFrame | null;
    __starOn?: boolean;
}

@ccclass('CoinHitBlinkRunner')
class CoinHitBlinkRunner extends Component {
    private _timer = 0;

    public trigger(duration = 0.34): void {
        this._timer = duration;
        this._apply(true);
    }

    public get isBlinking(): boolean {
        return this._timer > 0;
    }

    update(dt: number): void {
        if (this._timer <= 0) return;
        this._timer = Math.max(0, this._timer - dt);
        if (this._timer <= 0) {
            this._apply(false);
            return;
        }
        const flashOn = Math.floor(this._timer / 0.055) % 2 === 0;
        this._apply(flashOn);
    }

    private _apply(flashOn: boolean): void {
        const frameNode = this.node.getChildByName(CoinMedallionFrame.NODE_NAME);
        const frameSp = frameNode?.getComponent(Sprite);
        const faceSp = this.node.getChildByName('Sprite')?.getComponent(Sprite);
        if (flashOn) {
            if (frameSp) frameSp.color = new Color(255, 255, 210, 255);
            if (faceSp) faceSp.color = new Color(255, 250, 220, 255);
            if (frameNode) {
                const d = frameNode as unknown as MedallionNodeData;
                if (frameSp && d.__starSf) frameSp.spriteFrame = d.__starSf;
            }
        } else {
            if (frameSp) frameSp.color = Color.WHITE;
            if (faceSp) faceSp.color = Color.WHITE;
            if (frameNode) {
                const d = frameNode as unknown as MedallionNodeData;
                const want = d.__starOn ? d.__starSf : (d.__idleSf ?? d.__starSf);
                if (frameSp && want) frameSp.spriteFrame = want;
            }
        }
    }
}

/**
 * Wraps any gameplay coin node with the Scenario clean-rim One Piece manga gold
 * medallion frame:
 * - Stationary (idle): exact same shiny metallic gold medallion WITHOUT the top-left star.
 * - Moving: top-left 4-point anime star turns ON.
 * - On Hit: sharp anime hit-blink flash + star glint.
 */
export class CoinMedallionFrame {
    public static readonly NODE_NAME = 'MedallionFrame';

    public static colorForIndex(colorIdx: number): MedallionColor {
        const idx = ((Math.floor(colorIdx) % COLOR_BY_INDEX.length) + COLOR_BY_INDEX.length) % COLOR_BY_INDEX.length;
        return COLOR_BY_INDEX[idx];
    }

    public static framePath(color: MedallionColor): string {
        return `textures/medallions/frame_${color}`;
    }

    public static idleFramePath(color: MedallionColor): string {
        return `textures/medallions/frame_idle_${color}`;
    }

    public static fullMedallionPath(color: MedallionColor): string {
        return `textures/medallions/medallion_${color}`;
    }

    /**
     * Attach or update the medallion frame on a coin node.
     * Loads both idle (no-star) and moving (star) frames so switching on movement is instant.
     */
    public static attach(coin: Node, colorIdx: number, radiusOverride?: number): void {
        if (!coin?.isValid) return;
        const idx = ((Math.floor(colorIdx) % 4) + 4) % 4;
        (coin as unknown as { __dvdColorIndex?: number }).__dvdColorIndex = idx;
        (coin as unknown as { __medallionColorIdx?: number }).__medallionColorIdx = idx;
        const ctrl = coin.getComponent('CoinController') as CoinController | null;
        ctrl?.applyMassTier(idx);

        const color = COLOR_BY_INDEX[idx];
        const ut = coin.getComponent(UITransform);
        const r = radiusOverride && radiusOverride > 0
            ? radiusOverride
            : Math.max(16, ut ? Math.min(ut.width, ut.height) / 2 : 28);
        const size = Math.round(r * 2.72);

        const applyFrame = (sf: SpriteFrame, isIdle: boolean) => {
            if (!coin.isValid) return;
            if ((coin as unknown as { __medallionColorIdx?: number }).__medallionColorIdx !== idx) return;

            let frameNode = coin.getChildByName(CoinMedallionFrame.NODE_NAME);
            if (!frameNode) {
                frameNode = new Node(CoinMedallionFrame.NODE_NAME);
                frameNode.layer = coin.layer;
                coin.addChild(frameNode);
                frameNode.addComponent(UITransform);
            }
            frameNode.getComponent(UITransform)!.setContentSize(size, size);
            const sp = frameNode.getComponent(Sprite) ?? frameNode.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            sp.type = Sprite.Type.SIMPLE;

            const data = frameNode as unknown as MedallionNodeData;
            if (isIdle) data.__idleSf = sf;
            else data.__starSf = sf;

            const showStar = !!data.__starOn;
            const chosen = showStar ? (data.__starSf ?? data.__idleSf) : (data.__idleSf ?? data.__starSf);
            if (chosen) sp.spriteFrame = chosen;

            const sprNode = coin.getChildByName('Sprite');
            if (sprNode?.isValid) {
                const targetIdx = Math.min(coin.children.length - 1, sprNode.getSiblingIndex() + 1);
                frameNode.setSiblingIndex(targetIdx);
                const sprUt = sprNode.getComponent(UITransform);
                if (sprUt && !(sprNode as unknown as { __medallionTucked?: boolean }).__medallionTucked) {
                    (sprNode as unknown as { __medallionTucked?: boolean }).__medallionTucked = true;
                    sprUt.setContentSize(Math.round(r * 1.62), Math.round(r * 1.62));
                }
            }

            const gloss = coin.getChildByName('CoinGloss');
            if (gloss?.isValid) gloss.active = false;
            const ring = coin.getChildByName('ColorRing');
            if (ring?.isValid) ring.active = false;

            frameNode.setScale(Vec3.ONE);
        };

        KidArt.loadFrame(CoinMedallionFrame.idleFramePath(color), (sf) => {
            if (sf) applyFrame(sf, true);
        });
        KidArt.loadFrame(CoinMedallionFrame.framePath(color), (sf) => {
            if (sf) applyFrame(sf, false);
        });
    }

    /** Switch between no-star idle medallion and star-glint moving medallion (zero allocation). */
    public static setStarActive(coin: Node, active: boolean): void {
        if (!coin?.isValid) return;
        const frameNode = coin.getChildByName(CoinMedallionFrame.NODE_NAME);
        if (!frameNode?.isValid) return;
        const data = frameNode as unknown as MedallionNodeData;
        if (data.__starOn === active) return;
        data.__starOn = active;

        const blinker = coin.getComponent(CoinHitBlinkRunner);
        if (blinker?.isBlinking) return;

        const sp = frameNode.getComponent(Sprite);
        const target = active ? (data.__starSf ?? data.__idleSf) : (data.__idleSf ?? data.__starSf);
        if (sp && target) sp.spriteFrame = target;
    }

    /** Trigger a crisp anime hit-blink flash on a coin when struck. */
    public static blinkOnHit(coin: Node | null | undefined, duration = 0.34): void {
        if (!coin?.isValid) return;
        const blinker = coin.getComponent(CoinHitBlinkRunner) ?? coin.addComponent(CoinHitBlinkRunner);
        blinker.trigger(duration);
    }
}
