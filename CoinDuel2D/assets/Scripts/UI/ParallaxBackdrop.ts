import { _decorator, Color, Component, Graphics, Mask, Node, resources, Sprite, SpriteFrame, UITransform } from 'cc';
import { KidArt } from './KidArt';

const { ccclass } = _decorator;

export type ParallaxTheme = 'castle' | 'jungle' | 'volcano' | 'river' | 'desert' | 'sunset';

export type ArenaBiome = 'castle' | 'jungle' | 'volcano';

interface LayerSpec {
    path: string;
    /** 0 = fixed far sky, 1 = fastest foreground plane. */
    depth: number;
}

const THEME_LAYERS: Record<ParallaxTheme, LayerSpec[]> = {
    // kibbitz Platformer Tileset biomes (3-layer 1280px landscape parallax)
    castle: [
        { path: 'textures/tileset/castle/bg/castle-far', depth: 0.14 },
        { path: 'textures/tileset/castle/bg/castle-mid', depth: 0.44 },
        { path: 'textures/tileset/castle/bg/castle-near', depth: 0.78 },
    ],
    jungle: [
        { path: 'textures/tileset/jungle/bg/jungle-far', depth: 0.14 },
        { path: 'textures/tileset/jungle/bg/jungle-mid', depth: 0.44 },
        { path: 'textures/tileset/jungle/bg/jungle-near', depth: 0.78 },
    ],
    volcano: [
        { path: 'textures/tileset/volcano/bg/volcano-far', depth: 0.14 },
        { path: 'textures/tileset/volcano/bg/volcano-mid', depth: 0.44 },
        { path: 'textures/tileset/volcano/bg/volcano-near', depth: 0.78 },
    ],
    // Legacy painterly parallax fallback themes
    river: [
        { path: 'textures/parallax/river/08_layer8', depth: 0.10 },
        { path: 'textures/parallax/river/07_layer7', depth: 0.22 },
        { path: 'textures/parallax/river/06_layer6', depth: 0.34 },
        { path: 'textures/parallax/river/05_layer5', depth: 0.46 },
        { path: 'textures/parallax/river/04_layer4', depth: 0.58 },
        { path: 'textures/parallax/river/03_layer3', depth: 0.68 },
        { path: 'textures/parallax/river/02_layer2', depth: 0.78 },
        { path: 'textures/parallax/river/01_layer1', depth: 0.88 },
        { path: 'textures/parallax/river/00_layer0', depth: 1.00 },
    ],
    desert: [
        { path: 'textures/parallax/desert/03_layer3', depth: 0.12 },
        { path: 'textures/parallax/desert/02_layer2', depth: 0.42 },
        { path: 'textures/parallax/desert/01_layer1', depth: 0.72 },
        { path: 'textures/parallax/desert/00_layer0', depth: 1.00 },
    ],
    sunset: [
        { path: 'textures/parallax/sunset/00_sky', depth: 0.08 },
        { path: 'textures/parallax/sunset/01_mountains_ice', depth: 0.22 },
        { path: 'textures/parallax/sunset/02_mountains', depth: 0.36 },
        { path: 'textures/parallax/sunset/03_trees', depth: 0.50 },
        { path: 'textures/parallax/sunset/04_refl_ice', depth: 0.28 },
        { path: 'textures/parallax/sunset/05_refl_mountains', depth: 0.40 },
        { path: 'textures/parallax/sunset/06_refl_trees', depth: 0.54 },
        { path: 'textures/parallax/sunset/07_refl_ground', depth: 0.66 },
        { path: 'textures/parallax/sunset/08_water_filter', depth: 0.72 },
        { path: 'textures/parallax/sunset/09_ground', depth: 0.86 },
        { path: 'textures/parallax/sunset/10_foreground', depth: 1.00 },
    ],
};

interface ActivePlane {
    node: Node;
    depth: number;
    baseY: number;
}

/**
 * Tactile Top-Down Tabletop + Outer Multi-Layer Parallax Scenery:
 * - Renders the painterly multi-layer River / Desert / Sunset parallax OUTSIDE the wooden
 *   frame (behind `TableApron`), replacing the plain dark-blue outer background.
 * - Keeps the entire playable floor INSIDE the wooden frame 100% flat 90-degree top-down
 *   matte sand/stone (`TopDownArenaFloor`), so side-view grass never looks like a wall!
 * - Purely visual; never affects coin physics or collisions.
 */
@ccclass('ParallaxBackdrop')
export class ParallaxBackdrop extends Component {
    private _outerRoot: Node | null = null;
    private _floorNode: Node | null = null;
    private _planes: ActivePlane[] = [];
    private _theme: ParallaxTheme | null = null;
    private _tableW = 720;
    private _tableH = 1040;
    private _wallT = 28;
    private _time = 0;
    private _curX = 0;
    private _curY = 0;

    public static show(
        parent: Node | null | undefined,
        theme: ParallaxTheme,
        tableW = 720,
        tableH = 1040,
        wallThickness = 28,
    ): ParallaxBackdrop | null {
        if (!parent?.isValid) return null;
        const coinGroup = parent.getChildByName('CoinGroup');
        const paper = parent.getChildByName('TableGreen');
        const worldLayer = coinGroup?.layer ?? paper?.layer ?? 1;

        let host = parent.getChildByName('ParallaxBackdrop');
        if (!host) {
            host = new Node('ParallaxBackdrop');
            host.layer = worldLayer;
            parent.addChild(host);
            host.addComponent(UITransform).setContentSize(2200, 2600);
        } else {
            host.layer = worldLayer;
        }
        const comp = host.getComponent(ParallaxBackdrop) ?? host.addComponent(ParallaxBackdrop);
        comp._tableW = tableW;
        comp._tableH = tableH;
        comp._wallT = wallThickness;
        comp._build(theme);
        comp._syncOrder();
        return comp;
    }

    public static clear(parent: Node | null | undefined): void {
        if (!parent?.isValid) return;
        const floor = parent.getChildByName('TopDownArenaFloor');
        if (floor?.isValid) floor.destroy();
        const host = parent.getChildByName('ParallaxBackdrop');
        if (!host?.isValid) return;
        host.getComponent(ParallaxBackdrop)?._clear();
        host.destroy();
    }

    public static themeForStage(stageIndex: number): ArenaBiome {
        if (stageIndex <= 7) return 'castle';
        if (stageIndex <= 14) return 'jungle';
        return 'volcano';
    }

    public static themeForLadderTier(tierIndex: number): ArenaBiome {
        if (tierIndex <= 0) return 'castle';
        if (tierIndex === 1) return 'jungle';
        return 'volcano';
    }

    protected update(dt: number): void {
        const safeDt = Math.min(dt, 0.05);
        this._time += safeDt;
        this._syncOrder();

        if (this._planes.length === 0) return;

        let focusX = Math.sin(this._time * 0.40) * 0.68;
        let focusY = Math.cos(this._time * 0.28) * 0.25;

        const coinGroup = this.node.parent?.getChildByName('CoinGroup');
        if (coinGroup?.isValid) {
            let sumX = 0;
            let sumY = 0;
            let count = 0;
            for (const ch of coinGroup.children) {
                if (!ch?.isValid || !ch.active) continue;
                const ut = ch.getComponent(UITransform);
                if (!ut || ut.width > 180) continue;
                sumX += ch.position.x;
                sumY += ch.position.y;
                count++;
            }
            if (count > 0) {
                const avgX = Math.max(-1, Math.min(1, (sumX / count) / Math.max(120, this._tableW * 0.45)));
                const avgY = Math.max(-1, Math.min(1, (sumY / count) / Math.max(120, this._tableH * 0.45)));
                focusX = focusX * 0.55 + avgX * 0.45;
                focusY = focusY * 0.55 + avgY * 0.45;
            }
        }

        const lerp = Math.min(1, safeDt * 3.8);
        this._curX += (focusX - this._curX) * lerp;
        this._curY += (focusY - this._curY) * lerp;

        const maxShiftX = 140;
        const maxShiftY = 26;
        for (const p of this._planes) {
            if (!p.node.isValid) continue;
            p.node.setPosition(
                -this._curX * maxShiftX * p.depth,
                p.baseY - this._curY * maxShiftY * p.depth,
                0,
            );
        }
    }

    protected onDestroy(): void {
        this._clear();
    }

    /**
     * Layering order:
     *  - `ParallaxBackdrop` sits BEHIND `TableApron` (outside the wooden rails, replacing the dark-blue surround).
     *  - `TopDownArenaFloor` sits ABOVE `TableGreen` and BELOW `TableDress` / `Walls` / `CoinGroup` (flat top-down floor).
     */
    private _syncOrder(): void {
        const parent = this.node.parent;
        if (!parent?.isValid) return;

        // Always keep legacy opaque table/backdrop layers hidden while ParallaxBackdrop is active
        // (guards against async TableController.start() or applyTableConfig() re-enabling them).
        const paper = parent.getChildByName('TableGreen');
        const paperSp = paper?.isValid ? paper.getComponent(Sprite) : null;
        if (paperSp && paperSp.enabled) paperSp.enabled = false;
        const apron = parent.getChildByName('TableApron');
        const apronG = apron?.isValid ? apron.getComponent(Graphics) : null;
        if (apronG && apronG.enabled) apronG.enabled = false;
        const scBg = parent.getChildByName('ScArenaBackdrop');
        if (scBg?.isValid && scBg.active) scBg.active = false;
        const memeBg = parent.getChildByName('MemeBackdrop');
        if (memeBg?.isValid && memeBg.active) memeBg.active = false;

        // 1. Place outer parallax right before TableApron (or TableGreen if apron not yet spawned)
        const anchor = apron ?? paper ?? parent.getChildByName('CoinGroup');
        if (anchor?.isValid) {
            const anchorIdx = anchor.getSiblingIndex();
            const myIdx = this.node.getSiblingIndex();
            if (myIdx > anchorIdx) {
                this.node.setSiblingIndex(Math.max(0, anchorIdx));
            } else if (anchorIdx - myIdx > 1) {
                this.node.setSiblingIndex(Math.max(0, anchorIdx - 1));
            }
        }

        // 2. Keep flat top-down sand/stone floor right above TableGreen (below grid, walls & coins)
        if (this._floorNode?.isValid) {
            if (paper?.isValid) {
                const desired = Math.min(parent.children.length - 1, paper.getSiblingIndex() + 1);
                if (this._floorNode.getSiblingIndex() !== desired) {
                    this._floorNode.setSiblingIndex(desired);
                }
            } else {
                const coinGroup = parent.getChildByName('CoinGroup');
                if (coinGroup?.isValid) {
                    const desired = Math.max(0, coinGroup.getSiblingIndex() - 1);
                    if (this._floorNode.getSiblingIndex() !== desired) {
                        this._floorNode.setSiblingIndex(desired);
                    }
                }
            }
        }
    }

    private _clear(): void {
        const parent = this.node.parent;
        const paper = parent?.getChildByName('TableGreen');
        const paperSp = paper?.isValid ? paper.getComponent(Sprite) : null;
        if (paperSp) paperSp.enabled = true;
        const apron = parent?.getChildByName('TableApron');
        const apronG = apron?.isValid ? apron.getComponent(Graphics) : null;
        if (apronG) apronG.enabled = true;
        const scBg = parent?.getChildByName('ScArenaBackdrop');
        if (scBg?.isValid) scBg.active = true;
        const memeBg = parent?.getChildByName('MemeBackdrop');
        if (memeBg?.isValid) memeBg.active = true;

        if (this._outerRoot?.isValid) this._outerRoot.destroy();
        this._outerRoot = null;
        if (this._floorNode?.isValid) this._floorNode.destroy();
        this._floorNode = null;
        this._planes.length = 0;
        this._theme = null;
    }

    private _build(theme: ParallaxTheme): void {
        this._clear();
        this._theme = theme;

        const parent = this.node.parent;
        const worldLayer = this.node.layer;

        // 1. Full-screen outer multi-layer parallax (visible around all 4 sides of the wooden frame!)
        const outer = new Node('OuterParallaxStack');
        outer.layer = worldLayer;
        this.node.addChild(outer);
        outer.setPosition(0, 0, 0);
        outer.addComponent(UITransform).setContentSize(2400, 2600);
        this._outerRoot = outer;

        // Base obsidian atmosphere fill behind transparent edges (zero bright flash)
        const baseFill = new Node('OuterBaseFill');
        baseFill.layer = worldLayer;
        outer.addChild(baseFill);
        baseFill.addComponent(UITransform).setContentSize(3600, 2200);
        const bgG = baseFill.addComponent(Graphics);
        bgG.fillColor = theme === 'volcano'
            ? new Color(18, 13, 17, 255)
            : theme === 'jungle'
                ? new Color(13, 19, 17, 255)
                : new Color(13, 16, 21, 255);
        bgG.rect(-1800, -1100, 3600, 2200);
        bgG.fill();

        const isTilesetBiome = theme === 'castle' || theme === 'jungle' || theme === 'volcano';
        const planeH = isTilesetBiome ? 1160 : 1920;
        const planeW = isTilesetBiome ? 2480 : Math.round(planeH * (1024 / 576));
        const baseY = isTilesetBiome ? 0 : (theme === 'river' ? 210 : theme === 'desert' ? 90 : 120);
        const specs = THEME_LAYERS[theme];
        specs.forEach((spec, idx) => {
            const layerNode = new Node(`OuterParallaxPlane_${idx}`);
            layerNode.layer = worldLayer;
            outer.addChild(layerNode);
            layerNode.setPosition(0, baseY, 0);
            layerNode.addComponent(UITransform).setContentSize(planeW, planeH);
            const sp = layerNode.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            if (isTilesetBiome) {
                sp.color = new Color(185, 190, 205, 255);
            }
            this._planes.push({ node: layerNode, depth: spec.depth, baseY });

            KidArt.loadFrame(spec.path, (sf) => {
                if (!layerNode.isValid || !sp.isValid || !sf) return;
                sp.spriteFrame = sf;
            });
        });

        // Dark obsidian vignette over outer scenery so side HUD panels stay ultra-legible
        const outerVignette = new Node('OuterHudVignette');
        outerVignette.layer = worldLayer;
        outer.addChild(outerVignette);
        outerVignette.addComponent(UITransform).setContentSize(3600, 2200);
        const vg = outerVignette.addComponent(Graphics);
        vg.fillColor = new Color(13, 16, 21, isTilesetBiome ? 118 : 68);
        vg.rect(-1800, -1100, 3600, 2200);
        vg.fill();

        // Hide opaque TableGreen & TableApron while parallax is active
        const paper = parent?.getChildByName('TableGreen');
        const paperSp = paper?.isValid ? paper.getComponent(Sprite) : null;
        if (paperSp) paperSp.enabled = false;
        const apron = parent?.getChildByName('TableApron');
        const apronG = apron?.isValid ? apron.getComponent(Graphics) : null;
        if (apronG) apronG.enabled = false;

        // 2. Low-contrast top-down tiled stone/plank playable floor INSIDE the rails
        if (parent?.isValid) {
            let floor = parent.getChildByName('TopDownArenaFloor');
            if (floor?.isValid) floor.destroy();
            floor = new Node('TopDownArenaFloor');
            floor.layer = worldLayer;
            parent.addChild(floor);
            const innerW = Math.max(120, this._tableW - this._wallT * 2 + 4);
            const innerH = Math.max(120, this._tableH - this._wallT * 2 + 4);
            floor.setPosition(0, 0, 0);
            floor.addComponent(UITransform).setContentSize(innerW, innerH);
            const fg = floor.addComponent(Graphics);
            this._drawFlatTopDownFloor(fg, innerW, innerH, theme);
            if (isTilesetBiome) {
                this._mountTiledSurface(floor, innerW, innerH, theme);
            }
            this._floorNode = floor;
        }
    }

    /** Tile the kibbitz biome floor sprite at low contrast inside a clipped rect so coins pop clearly. */
    private _mountTiledSurface(floor: Node, innerW: number, innerH: number, biome: ArenaBiome): void {
        const maskNode = new Node('TileSurfaceClip');
        maskNode.layer = floor.layer;
        floor.addChild(maskNode);
        maskNode.addComponent(UITransform).setContentSize(innerW, innerH);
        const mask = maskNode.addComponent(Mask);
        mask.type = Mask.Type.GRAPHICS_RECT;

        const gridRoot = new Node('TileGrid');
        gridRoot.layer = floor.layer;
        maskNode.addChild(gridRoot);
        gridRoot.addComponent(UITransform).setContentSize(innerW, innerH);

        const tileSize = 80;
        const cols = Math.ceil(innerW / tileSize) + 1;
        const rows = Math.ceil(innerH / tileSize) + 1;
        const startX = -((cols - 1) * tileSize) * 0.5;
        const startY = -((rows - 1) * tileSize) * 0.5;

        const tileTint = biome === 'castle'
            ? new Color(138, 144, 158, 224)
            : biome === 'jungle'
                ? new Color(148, 134, 118, 220)
                : new Color(132, 126, 136, 230);

        const tilePath = `textures/tileset/${biome}/terrain-46/spriteFrame`;
        resources.load(tilePath, SpriteFrame, (err, sf) => {
            if (err || !sf || !gridRoot.isValid) return;
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    const t = new Node(`T_${c}_${r}`);
                    t.layer = floor.layer;
                    gridRoot.addChild(t);
                    t.setPosition(startX + c * tileSize, startY + r * tileSize, 0);
                    t.addComponent(UITransform).setContentSize(tileSize + 1, tileSize + 1);
                    const sp = t.addComponent(Sprite);
                    sp.sizeMode = Sprite.SizeMode.CUSTOM;
                    sp.spriteFrame = sf;
                    sp.color = tileTint;
                }
            }
            // Soft dark low-contrast wash on top so coins & trajectories pop effortlessly
            const wash = new Node('TileContrastWash');
            wash.layer = floor.layer;
            maskNode.addChild(wash);
            wash.addComponent(UITransform).setContentSize(innerW, innerH);
            const wg = wash.addComponent(Graphics);
            wg.fillColor = new Color(13, 16, 21, 74);
            wg.rect(-innerW / 2, -innerH / 2, innerW, innerH);
            wg.fill();
            // Subtle warm center pool
            wg.fillColor = biome === 'volcano'
                ? new Color(255, 138, 60, 14)
                : new Color(230, 190, 110, 10);
            wg.ellipse(0, 0, innerW * 0.36, innerH * 0.36);
            wg.fill();
            // Soft inner-rail depth vignette
            wg.strokeColor = new Color(8, 10, 14, 72);
            wg.lineWidth = 18;
            wg.rect(-innerW / 2 + 9, -innerH / 2 + 9, innerW - 18, innerH - 18);
            wg.stroke();
        });
    }

    /**
     * Draw a 100% flat 90-degree top-down matte stone/plank arena surface (instant fallback while tiles load).
     */
    private _drawFlatTopDownFloor(g: Graphics, w: number, h: number, theme: ParallaxTheme): void {
        g.clear();
        const hw = w * 0.5;
        const hh = h * 0.5;

        const baseColor = theme === 'castle'
            ? new Color(34, 38, 48, 245)
            : theme === 'jungle'
                ? new Color(46, 40, 34, 245)
                : theme === 'volcano'
                    ? new Color(32, 28, 34, 245)
                    : theme === 'sunset'
                        ? new Color(36, 40, 50, 108)
                        : theme === 'desert'
                            ? new Color(214, 178, 132, 108)
                            : new Color(202, 180, 152, 108);

        g.fillColor = baseColor;
        g.rect(-hw, -hh, w, h);
        g.fill();

        // Ultra-smooth 6-step radial overhead tabletop studio light (zero visible ellipse edges)
        for (let step = 0; step < 6; step++) {
            const frac = 1 - step / 6;
            g.fillColor = theme === 'sunset'
                ? new Color(255, 168, 110, 5)
                : new Color(255, 248, 232, 6);
            g.ellipse(0, 18, w * (0.16 + frac * 0.34), h * (0.14 + frac * 0.32));
            g.fill();
        }

        // Fine deterministic matte sand/stone mineral specks for real tabletop texture
        let seed = 1337;
        const rand = () => {
            seed = (seed * 9301 + 49297) % 233280;
            return seed / 233280;
        };
        const speckDark = theme === 'sunset'
            ? new Color(22, 24, 30, 32)
            : new Color(112, 88, 62, 24);
        const speckLight = theme === 'sunset'
            ? new Color(180, 186, 204, 18)
            : new Color(255, 248, 234, 28);

        for (let i = 0; i < 140; i++) {
            const sx = (rand() * 2 - 1) * (hw - 12);
            const sy = (rand() * 2 - 1) * (hh - 12);
            const sr = 1.0 + rand() * 1.8;
            g.fillColor = i % 2 === 0 ? speckDark : speckLight;
            g.circle(sx, sy, sr);
            g.fill();
        }

        // Soft inner-edge bevel vignette around the wooden rails
        g.strokeColor = new Color(18, 14, 10, 34);
        g.lineWidth = 14;
        g.rect(-hw + 7, -hh + 7, w - 14, h - 14);
        g.stroke();
    }
}
