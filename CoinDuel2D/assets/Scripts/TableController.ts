import { _decorator, Color, Component, Graphics, Label, Node, Sprite, SpriteFrame, resources, UITransform, Prefab, instantiate } from 'cc';
import { DvdBackdrop } from './UI/DvdBackdrop';
import { SketchDraw, SKETCH_BROWN, SKETCH_INK, SKETCH_YELLOW } from './UI/SketchDraw';
import { KidArt } from './UI/KidArt';
const { ccclass, property } = _decorator;

/** 单个缺口的定义 */
export interface GapInfo {
    side: number;  // 0=上 1=右 2=下 3=左
    center: number; // 沿墙方向的位置
}

@ccclass('TableController')
export class TableController extends Component {

    public tableWidth: number = 1280;

    public tableHeight: number = 720;

    @property(Prefab)
    public wallPrefab: Prefab | null = null;
    @property(Prefab)
    public cornerPrefab: Prefab | null = null;

    @property({ tooltip: "围墙厚度（像素）" })
    public wallThickness: number = 8;

    @property({ tooltip: "围墙颜色" })
    public wallColor: string = '#8B5A2B';

    @property({ tooltip: "缺口宽度基数（不含增量）" })
    public gapWidth: number = 80;

    @property({ tooltip: "缺口宽度每关增量" })
    public gapWidthIncrement: number = 10;

    /** 本局所有缺口 */
    public gaps: GapInfo[] = [];

    public static readonly GRID_COLS: number = 8;
    public static readonly GRID_ROWS: number = 5;

    /** Generate 2–4 well-spaced random holes along the table edges (never touching corners). */
    public static randomEdgeHoles(tableWidth: number, tableHeight: number, count = 2): GapInfo[] {
        const safeX = Math.max(0, Math.round(tableWidth * 0.24));
        const safeY = Math.max(0, Math.round(tableHeight * 0.20));
        const pool: GapInfo[] = [
            { side: 0, center: -safeX },
            { side: 0, center: safeX },
            { side: 2, center: -safeX },
            { side: 2, center: safeX },
            { side: 1, center: 0 },
            { side: 3, center: 0 },
            { side: 1, center: safeY },
            { side: 3, center: -safeY },
        ];
        // Fisher-Yates shuffle
        for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = pool[i];
            pool[i] = pool[j];
            pool[j] = tmp;
        }
        const picked: GapInfo[] = [];
        const usedSides = new Set<number>();
        const target = Math.max(2, Math.min(4, count));
        for (const g of pool) {
            if (picked.length >= target) break;
            // Spread across distinct edges first so holes look balanced
            if (picked.length < 4 && usedSides.has(g.side)) continue;
            usedSides.add(g.side);
            picked.push(g);
        }
        return picked;
    }

    /** Convert a table-local (x, y) position into a chess-style coordinate like "D3" (A–H, 1–5). */
    public static worldToCoord(
        x: number,
        y: number,
        tableWidth: number,
        tableHeight: number,
        wallThickness: number = 8,
    ): string {
        const innerW = Math.max(80, tableWidth - wallThickness * 2);
        const innerH = Math.max(80, tableHeight - wallThickness * 2);
        const u = Math.max(0, Math.min(0.9999, (x + innerW / 2) / innerW));
        const v = Math.max(0, Math.min(0.9999, (innerH / 2 - y) / innerH));
        const col = Math.floor(u * TableController.GRID_COLS);
        const row = Math.floor(v * TableController.GRID_ROWS) + 1;
        return `${String.fromCharCode(65 + col)}${row}`;
    }

    private _tableSprite: Sprite | null = null;
    private _tableApron: Graphics | null = null;
    private _dvdBackdrop: DvdBackdrop | null = null;
    private _feltDress: Graphics | null = null;
    private _gridLabelsNode: Node | null = null;
    private _wallNode: Node | null = null;
    private _wallSpriteFrame: SpriteFrame | null = null;

    protected start(): void {
        const parent = this.node.parent;
        if (!parent) return;

        // 2.5D 桌体底座（外框厚度裙边 + 桌面大投影，位于 TableGreen 之下）
        const apronNode = new Node('TableApron');
        apronNode.layer = 1;
        parent.addChild(apronNode);
        apronNode.setPosition(0, 0, 0);
        apronNode.addComponent(UITransform).setContentSize(this.tableWidth + 80, this.tableHeight + 100);
        this._tableApron = apronNode.addComponent(Graphics);

        // 桌面底图节点（加载 table_1.png，位于 DVD 弹跳标志之下）
        const tableNode = new Node('TableGreen');
        tableNode.layer = 1; // WORLD
        parent.addChild(tableNode);
        tableNode.setPosition(0, 0, 0);
        const tableTransform = tableNode.addComponent(UITransform);
        tableTransform.setContentSize(this.tableWidth, this.tableHeight);
        this._tableSprite = tableNode.addComponent(Sprite);
        this._tableSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this._tableSprite.type = Sprite.Type.SIMPLE;

        // Kid crayon sketchbook paper page (falls back to the bundled table_1 texture if not imported yet)
        KidArt.loadFrame(KidArt.TABLE, (kidSf) => {
            if (!this.isValid || !this._tableSprite?.isValid) return;
            if (kidSf) {
                this._tableSprite.spriteFrame = kidSf;
                return;
            }
            resources.load('textures/table_1/spriteFrame', SpriteFrame, (err, sf) => {
                if (!this.isValid) return;
                if (!err && sf && this._tableSprite?.isValid) {
                    this._tableSprite.spriteFrame = sf;
                } else {
                    console.warn('[TableController] 加载桌面纹理失败:', err);
                }
            });
        });

        // 经典 DVD 弹跳屏保标志（叠加在桌面底图之上，与同色硬币碰撞时会推开硬币）
        const dvdNode = new Node('TableDvdBackdrop');
        dvdNode.layer = 1;
        parent.addChild(dvdNode);
        dvdNode.setPosition(0, 0, 0);
        dvdNode.addComponent(UITransform).setContentSize(this.tableWidth, this.tableHeight);
        this._dvdBackdrop = dvdNode.addComponent(DvdBackdrop);

        // 桌面质感叠加层：网格标线与内墙阴影（在 DVD 背景之上、围墙之下）
        const dressNode = new Node('TableDress');
        dressNode.layer = 1;
        parent.addChild(dressNode);
        dressNode.setPosition(0, 0, 0);
        dressNode.addComponent(UITransform).setContentSize(this.tableWidth, this.tableHeight);
        this._feltDress = dressNode.addComponent(Graphics);

        // 围墙容器节点（子节点为各段围墙 Sprite）
        const wallNode = new Node('Walls');
        wallNode.layer = 1; // WORLD
        parent.addChild(wallNode);
        wallNode.setPosition(0, 0, 0);
        this._wallNode = wallNode;

        // 加载围墙纹理
        resources.load('textures/wall_1/spriteFrame', SpriteFrame, (err, sf) => {
            if (!this.isValid) return;
            if (!err && sf) {
                this._wallSpriteFrame = sf;
                // 如果纹理加载时围墙已创建，刷新纹理
                this._assignWallTexture();
            } else {
                console.warn('[TableController] 加载围墙纹理失败:', err);
            }
        });

        // 渲染顺序：TableApron → TableGreen → TableDvdBackdrop → TableDress → Walls → CoinGroup
        const coinGroup = parent.getChildByName('CoinGroup');
        if (coinGroup) {
            const idx = coinGroup.getSiblingIndex();
            apronNode.setSiblingIndex(idx);
            tableNode.setSiblingIndex(idx + 1);
            dvdNode.setSiblingIndex(idx + 2);
            dressNode.setSiblingIndex(idx + 3);
            wallNode.setSiblingIndex(idx + 4);
            this._dvdBackdrop?.setCoinGroup(coinGroup);
        }
        this._drawTableApron();
        // If ParallaxBackdrop is already active on this world parent, keep opaque TableGreen/TableApron disabled immediately (no 1-frame flash).
        if (this.node.parent?.getChildByName('ParallaxBackdrop')) {
            if (this._tableSprite) this._tableSprite.enabled = false;
            if (this._tableApron) this._tableApron.enabled = false;
        }
        this._dvdBackdrop?.setBounds(
            Math.max(80, this.tableWidth - this.wallThickness * 2),
            Math.max(80, this.tableHeight - this.wallThickness * 2),
        );
        this._drawFeltDress();
    }

    /** 将围墙纹理赋予所有已创建的围墙段 Sprite */
    private _assignWallTexture(): void {
        if (!this._wallNode || !this._wallSpriteFrame) return;
        for (const child of this._wallNode.children) {
            const sprite = child.getComponent(Sprite);
            if (sprite && !sprite.spriteFrame) {
                sprite.spriteFrame = this._wallSpriteFrame;
            }
        }
    }

    /** 生成 N 个缺口（每边最多一个，边不重复） */
    public generateRandomGaps(count: number): void {
        this.gaps = [];
        const sides = [0, 1, 2, 3];
        // Fisher-Yates 洗牌
        for (let i = sides.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [sides[i], sides[j]] = [sides[j], sides[i]];
        }

        const n = Math.min(count, 4);
        for (let i = 0; i < n; i++) {
            const side = sides[i];
            const halfSpanW = this.tableWidth / 2 - this.wallThickness - this.gapWidth / 2;
            const halfSpanH = this.tableHeight / 2 - this.wallThickness - this.gapWidth / 2;
            let center = 0;
            if (side === 0 || side === 2) {
                center = (Math.random() * 2 - 1) * halfSpanW;
            } else {
                center = (Math.random() * 2 - 1) * halfSpanH;
            }
            this.gaps.push({ side, center });
        }
    }

    /** 绘制桌面 + 围墙（含所有缺口） */
    public drawTable(): void {
        // 更新桌面尺寸（兼容后续尺寸变化）
        const ut = this._tableSprite?.node?.getComponent(UITransform);
        if (ut) {
            ut.setContentSize(this.tableWidth, this.tableHeight);
        }
        const dut = this._feltDress?.node?.getComponent(UITransform);
        if (dut) {
            dut.setContentSize(this.tableWidth, this.tableHeight);
        }
        const aut = this._tableApron?.node?.getComponent(UITransform);
        if (aut) {
            aut.setContentSize(this.tableWidth + 80, this.tableHeight + 100);
        }
        this._drawTableApron();
        // If ParallaxBackdrop is already active on this world parent, keep opaque TableGreen/TableApron disabled immediately (no 1-frame flash).
        if (this.node.parent?.getChildByName('ParallaxBackdrop')) {
            if (this._tableSprite) this._tableSprite.enabled = false;
            if (this._tableApron) this._tableApron.enabled = false;
        }
        this._dvdBackdrop?.setBounds(
            Math.max(80, this.tableWidth - this.wallThickness * 2),
            Math.max(80, this.tableHeight - this.wallThickness * 2),
        );
        this._drawFeltDress();

        // 重建围墙段
        this._rebuildWalls();
    }

    /**
     * Hand-drawn kid-sketchbook table frame: wobbly crayon-brown apron + double pencil outline.
     */
    private _drawTableApron(): void {
        const g = this._tableApron;
        if (!g?.isValid) return;
        g.clear();

        const hw = this.tableWidth / 2;
        const hh = this.tableHeight / 2;
        const skirtH = 28;

        // Soft pencil smudge shadow underneath
        g.fillColor = new Color(56, 48, 40, 42);
        g.rect(-hw - 6, -hh - skirtH - 8, this.tableWidth + 14, this.tableHeight + skirtH + 12);
        g.fill();

        // Hand-sketched crayon-brown wooden table frame + skirt
        SketchDraw.box(g, -hw - 4, -hh - skirtH, this.tableWidth + 8, this.tableHeight + skirtH + 4, SKETCH_BROWN, 17, {
            paperBase: true,
            scribbleDensity: 15,
            inkWidth: 3.2,
            wobble: 3.6,
        });

        // Spiral-notebook wire binder rings along the left edge of the sketchbook cover
        const ringCount = 9;
        const spanH = this.tableHeight * 0.84;
        for (let i = 0; i < ringCount; i++) {
            const ry = -spanH / 2 + (spanH / (ringCount - 1)) * i;
            // Punch hole on the cover
            g.fillColor = new Color(36, 30, 26, 210);
            g.circle(-hw + 12, ry, 5.2);
            g.fill();
            // Curved wire loop wrapping the left spine
            g.strokeColor = new Color(56, 52, 48, 235);
            g.lineWidth = 3.2;
            g.arc(-hw - 2, ry, 13, Math.PI * 0.28, Math.PI * 1.72, false);
            g.stroke();
            g.strokeColor = new Color(245, 240, 228, 170);
            g.lineWidth = 1.4;
            g.arc(-hw - 3, ry + 1, 12, Math.PI * 0.55, Math.PI * 1.25, false);
            g.stroke();
        }
    }

    /**
     * Tactile tabletop dress (Clubhouse Games / Hearthstone style):
     *  - Subtle 10% opacity coordinate hairlines (A-H x 1-5) that never compete with coins
     *  - Soft recessed inner-rail shadow for real wooden border depth
     *  - Clean, thin, un-outlined coordinate labels
     */
    private _drawFeltDress(): void {
        const g = this._feltDress;
        if (!g?.isValid) return;
        g.clear();

        const wt = this.wallThickness;
        const innerW = Math.max(80, this.tableWidth - wt * 2);
        const innerH = Math.max(80, this.tableHeight - wt * 2);
        const hw = innerW / 2;
        const hh = innerH / 2;

        const cols = TableController.GRID_COLS;
        const rows = TableController.GRID_ROWS;
        const cellW = innerW / cols;
        const cellH = innerH / rows;

        // 1. Subtle 10% opacity straight coordinate hairlines (clean on both dark stone and light boards)
        g.lineWidth = 1.0;
        g.strokeColor = new Color(255, 255, 255, 26); // ~10% white
        for (let c = 1; c < cols; c++) {
            const x = -hw + c * cellW;
            g.moveTo(x, -hh + 2);
            g.lineTo(x, hh - 2);
        }
        for (let r = 1; r < rows; r++) {
            const y = hh - r * cellH;
            g.moveTo(-hw + 2, y);
            g.lineTo(hw - 2, y);
        }
        g.stroke();

        // Subtle dark complementary hairline at 8% so grid still reads softly on bright paper boards
        g.lineWidth = 1.0;
        g.strokeColor = new Color(20, 26, 38, 20);
        for (let c = 1; c < cols; c++) {
            const x = -hw + c * cellW + 1;
            g.moveTo(x, -hh + 2);
            g.lineTo(x, hh - 2);
        }
        for (let r = 1; r < rows; r++) {
            const y = hh - r * cellH - 1;
            g.moveTo(-hw + 2, y);
            g.lineTo(hw - 2, y);
        }
        g.stroke();

        // 2. Soft recessed inner-rail directional shadow (Clubhouse Games tabletop depth)
        g.fillColor = new Color(8, 10, 16, 48);
        g.rect(-hw, hh - 10, innerW, 10);
        g.fill();
        g.fillColor = new Color(8, 10, 16, 32);
        g.rect(-hw, -hh, 8, innerH);
        g.fill();

        // Crisp subtle inner wooden lip hairline
        g.strokeColor = new Color(20, 16, 14, 130);
        g.lineWidth = 2.0;
        g.rect(-hw, -hh, innerW, innerH);
        g.stroke();

        this._rebuildGridLabels(innerW, innerH);
    }

    /** Clean, thin, low-contrast A-H and 1-5 coordinate labels without bubble outlines. */
    private _rebuildGridLabels(innerW: number, innerH: number): void {
        const dressNode = this._feltDress?.node;
        if (!dressNode?.isValid) return;
        if (!this._gridLabelsNode?.isValid) {
            const container = new Node('GridLabels');
            container.layer = dressNode.layer;
            dressNode.addChild(container);
            this._gridLabelsNode = container;
        }
        this._gridLabelsNode.removeAllChildren();

        const cols = TableController.GRID_COLS;
        const rows = TableController.GRID_ROWS;
        const hw = innerW / 2;
        const hh = innerH / 2;
        const cellW = innerW / cols;
        const cellH = innerH / rows;
        const labelColor = new Color(186, 196, 214, 118);

        const makeTick = (text: string, x: number, y: number) => {
            const n = new Node(`Coord_${text}`);
            n.layer = dressNode.layer;
            this._gridLabelsNode!.addChild(n);
            n.setPosition(x, y, 0);
            n.addComponent(UITransform).setContentSize(22, 18);
            const lbl = n.addComponent(Label);
            lbl.useSystemFont = true;
            lbl.fontFamily = 'Segoe UI, -apple-system, Roboto, Arial, sans-serif';
            lbl.fontSize = 12;
            lbl.lineHeight = 14;
            lbl.isBold = false;
            lbl.enableOutline = false;
            lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
            lbl.verticalAlign = Label.VerticalAlign.CENTER;
            lbl.color = labelColor;
            lbl.string = text;
            n.angle = 0;
        };

        for (let c = 0; c < cols; c++) {
            const x = -hw + (c + 0.5) * cellW;
            makeTick(String.fromCharCode(65 + c), x, -hh + 13);
        }
        for (let r = 0; r < rows; r++) {
            const y = hh - (r + 0.5) * cellH;
            makeTick(String(r + 1), -hw + 14, y);
        }
    }

    /**
     * 熱換桌布（世界空間 TableGreen，不碰 Canvas HUD）。
     * frame 由 AssetSyncManager / DynamicAssetLoader 在 runtime 產生。
     */
    public applyFeltSkin(frame: SpriteFrame | null, tintHex?: string): void {
        if (!this._tableSprite || !frame) return;
        this._tableSprite.spriteFrame = frame;
        if (tintHex) this._tableSprite.color = this._parseHex(tintHex);
    }

    /** 熱換圍牆貼圖並套到現有牆段。 */
    public applyWallSkin(frame: SpriteFrame | null): void {
        if (!frame) return;
        this._wallSpriteFrame = frame;
        if (!this._wallNode) return;
        for (const child of this._wallNode.children) {
            const sprite = child.getComponent(Sprite);
            if (sprite) sprite.spriteFrame = frame;
        }
    }

    private _parseHex(hex: string): Color {
        const h = hex.replace('#', '');
        const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
        if (Number.isNaN(n)) return Color.WHITE;
        return new Color((n >> 16) & 255, (n >> 8) & 255, n & 255, 255);
    }

    /** 根据当前缺口配置重建所有围墙段（实例化 wallPrefab / cornerPrefab，不旋转，仅调整 contentSize） */
    private _rebuildWalls(): void {
        if (!this._wallNode) return;
        this._wallNode.removeAllChildren();

        const segments = this._calcWallSegments();
        let lastChildIdx = 0;

        // 围墙段：实例化 wallPrefab，按段方向调整 contentSize
        if (this.wallPrefab) {
            for (const seg of segments) {
                if (seg.w <= 0 || seg.h <= 0) continue;

                const segNode = instantiate(this.wallPrefab);
                segNode.layer = 1;
                this._wallNode.addChild(segNode);
                segNode.setPosition(seg.x + seg.w / 2, seg.y + seg.h / 2, 0);
                if (this._wallSpriteFrame) {
                    const segSprite = segNode.getComponent(Sprite);
                    if (segSprite) segSprite.spriteFrame = this._wallSpriteFrame;
                }

                const ut = segNode.getComponent(UITransform) || segNode.addComponent(UITransform);
                if (seg.side === 0 || seg.side === 2) {
                    // 上/下墙：水平段，宽度为段长，高度为墙厚
                    ut.setContentSize(seg.w, this.wallThickness);
                } else {
                    // 左/右墙：垂直段，宽度为墙厚，高度为段长
                    ut.setContentSize(this.wallThickness, seg.h);
                }
                lastChildIdx++;
            }
        }

        // Softly beveled dark wooden corners + recessed circular corner pockets (replaces sharp grey boxes)
        const hw = this.tableWidth / 2;
        const hh = this.tableHeight / 2;
        const wt = this.wallThickness;
        const halfWt = wt / 2;
        const cornerPositions = [
            { x:  hw - halfWt, y:  hh - halfWt },
            { x: -hw + halfWt, y:  hh - halfWt },
            { x:  hw - halfWt, y: -hh + halfWt },
            { x: -hw + halfWt, y: -hh + halfWt },
        ];
        for (let i = 0; i < cornerPositions.length; i++) {
            const pos = cornerPositions[i];
            const cornerNode = new Node(`TableCornerPocket_${i}`);
            cornerNode.layer = 1;
            this._wallNode.addChild(cornerNode);
            cornerNode.setPosition(pos.x, pos.y, 0);
            cornerNode.addComponent(UITransform).setContentSize(wt + 4, wt + 4);
            const g = cornerNode.addComponent(Graphics);
            // Warm dark walnut beveled corner block
            g.fillColor = new Color(78, 48, 30, 255);
            g.roundRect(-halfWt - 1, -halfWt - 1, wt + 2, wt + 2, 8);
            g.fill();
            g.strokeColor = new Color(36, 22, 14, 235);
            g.lineWidth = 2.0;
            g.roundRect(-halfWt - 1, -halfWt - 1, wt + 2, wt + 2, 8);
            g.stroke();
            // Recessed dark circular cutout pocket
            const pr = Math.max(9, wt * 0.30);
            g.fillColor = new Color(16, 18, 24, 245);
            g.circle(0, 0, pr);
            g.fill();
            g.strokeColor = new Color(118, 82, 54, 150);
            g.lineWidth = 1.6;
            g.circle(0, 0, pr + 1.2);
            g.stroke();
            cornerNode.setSiblingIndex(lastChildIdx++);
        }
    }

    // ──────────────────────────────────────────
    //  围墙分段计算
    // ──────────────────────────────────────────

    /** 计算所有围墙段（含缺口切分），返回段坐标 + 所属墙面 side */
    private _calcWallSegments(): { x: number; y: number; w: number; h: number; side: number }[] {
        const wt = this.wallThickness;
        const hw = this.tableWidth / 2;
        const hh = this.tableHeight / 2;
        const ov = 2;
        const hg = this.gapWidth / 2;
        const results: { x: number; y: number; w: number; h: number; side: number }[] = [];

        // 四面墙的定义
        const walls = [
            { side: 0, x: -hw - ov, y: hh - wt, w: this.tableWidth + ov * 2, h: wt, horiz: true },
            { side: 2, x: -hw - ov, y: -hh,     w: this.tableWidth + ov * 2, h: wt, horiz: true },
            { side: 3, x: -hw,       y: -hh - ov, w: wt, h: this.tableHeight + ov * 2, horiz: false },
            { side: 1, x: hw - wt,   y: -hh - ov, w: wt, h: this.tableHeight + ov * 2, horiz: false },
        ];

        for (const wall of walls) {
            const wallGaps = this.gaps
                .filter(g => g.side === wall.side)
                .sort((a, b) => a.center - b.center);

            if (wallGaps.length === 0) {
                results.push({ x: wall.x, y: wall.y, w: wall.w, h: wall.h, side: wall.side });
                continue;
            }

            // 沿墙方向切割
            let cursor = wall.horiz ? wall.x : wall.y;
            const endPos = cursor + (wall.horiz ? wall.w : wall.h);
            const fixedPos = wall.horiz ? wall.y : wall.x;
            const fixedSize = wall.horiz ? wall.h : wall.w;

            for (const gap of wallGaps) {
                const gapL = gap.center - hg;
                const gapR = gap.center + hg;
                const segLen = gapL - cursor;
                if (segLen > 0) {
                    if (wall.horiz) {
                        results.push({ x: cursor, y: fixedPos, w: segLen, h: fixedSize, side: wall.side });
                    } else {
                        results.push({ x: fixedPos, y: cursor, w: fixedSize, h: segLen, side: wall.side });
                    }
                }
                cursor = Math.max(cursor, gapR);
            }
            const remLen = endPos - cursor;
            if (remLen > 0) {
                if (wall.horiz) {
                    results.push({ x: cursor, y: fixedPos, w: remLen, h: fixedSize, side: wall.side });
                } else {
                    results.push({ x: fixedPos, y: cursor, w: fixedSize, h: remLen, side: wall.side });
                }
            }
        }

        return results;
    }

}
