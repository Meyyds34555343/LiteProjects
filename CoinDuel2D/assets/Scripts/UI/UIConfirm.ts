import { _decorator, Button, Component, Label, Node, UITransform, Widget } from 'cc';
import { I18n } from '../I18n';
import { UITweens } from './UITweens';
import { DarkGlassDialog } from './DarkGlassDialog';
import { FintechTheme } from './FintechTheme';
const { ccclass, property } = _decorator;

@ccclass('UIConfirm')
export class UIConfirm extends Component {
    @property(Label)
    public lableContent: Label | null = null;
    @property(Button)
    public btnOk: Button | null = null;
    @property(Button)
    public btnCancel: Button | null = null;

    private _onResultCallback: (ok:boolean) => void = null;

    onLoad() {
        // 翻译按钮文字
        this._translateButtons();

        // Clear the callback before invoking it so a double tap cannot fire it twice.
        this.btnOk?.node.on(Button.EventType.CLICK, () => {
            const cb = this._onResultCallback;
            this.close();
            cb?.(true);
        }, this);
        this.btnCancel?.node.on(Button.EventType.CLICK, () => {
            const cb = this._onResultCallback;
            this.close();
            cb?.(false);
        }, this);
    }

    public open(content: string, OnResult: (ok:boolean) => void) {
        if (this.lableContent) {
            this.lableContent.string = content;
        }
        this.node.active = true;
        const parent = this.node.parent;
        if (parent) this.node.setSiblingIndex(parent.children.length - 1);
        UITweens.showDim(this.node, 170);
        const board = this.node.getChildByName('Board');
        this._styleDarkGlass(board);
        DarkGlassDialog.present(board ?? this.node);
        this._onResultCallback = OnResult;
    }

    /**
     * Quit confirmation in the dark glass / slate modal style (Meme Dictionary reference):
     * #151A22 @ 92% card, 1px light border, 16px radius, gold primary (OK) + slate secondary (Cancel).
     */
    private _styleDarkGlass(board: Node | null): void {
        if (!board?.isValid) return;
        const ut = board.getComponent(UITransform);
        const w = ut?.width ?? 531;
        const h = ut?.height ?? 318;
        DarkGlassDialog.styleBoard(board, { primaryRe: /ok/i, accent: FintechTheme.GOLD_LINE, buttonY: -h / 2 + 44 });
        const content = this.lableContent;
        if (content?.isValid) {
            const wg = content.node.getComponent(Widget);
            if (wg) wg.enabled = false;
            content.node.getComponent(UITransform)?.setContentSize(w - 72, h - 120);
            content.node.setPosition(0, 30, 0);
            FintechTheme.restyleLabel(content, FintechTheme.TEXT, { bold: true, size: 22 });
            content.overflow = Label.Overflow.SHRINK;
            content.enableWrapText = true;
            content.horizontalAlign = Label.HorizontalAlign.CENTER;
            content.verticalAlign = Label.VerticalAlign.CENTER;
        }
    }

    public close() {
        this.node.active = false;
        this._onResultCallback = null;
    }

    /** Android Back on an open dialog = tapping Cancel (so callers can undo pauses). */
    public cancel(): void {
        if (!this.node.active) return;
        const cb = this._onResultCallback;
        this.close();
        cb?.(false);
    }

    public get isOpen(): boolean {
        return this.node.activeInHierarchy;
    }

    /** 翻译按钮内的 Label 文字 */
    private _translateButtons(): void {
        const btnOkLabel = this.btnOk?.node.getComponentInChildren(Label);
        if (btnOkLabel) {
            const key = btnOkLabel.string === '确定' ? 'ui_confirm' : null;
            if (key) btnOkLabel.string = I18n.t(key);
        }
        const btnCancelLabel = this.btnCancel?.node.getComponentInChildren(Label);
        if (btnCancelLabel) {
            const key = btnCancelLabel.string === '取消' ? 'ui_cancel' : null;
            if (key) btnCancelLabel.string = I18n.t(key);
        }
    }

}

