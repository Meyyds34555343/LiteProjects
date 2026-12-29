import { CircleCollider2D, Color, Component, Graphics, Label, Node, UIOpacity, UITransform, _decorator } from 'cc';
import type { GameLogic } from '../GameLogic';
import { CoinController } from '../CoinController';
import { LevelPovCamera } from './LevelPovCamera';
import { MechanicInteractHUD } from './MechanicInteractHUD';
import { SKETCH_INK, SketchDraw } from './SketchDraw';
import { I18n } from '../I18n';
import { isCoinInLinkShape, LinkableCoin, MemeLinkProfile } from '../Meme/MemeLinkConfig';

const { ccclass } = _decorator;

/**
 * Crisp exact-hitbox visualizer so players clearly see:
 *  1. While aiming: exact physics collider rings on all coins, highlighting the 1st coin
 *     on the aim path (green) and warning in bright red if the shot path grazes a 2nd coin.
 *  2. On a 2+ coin foul (direct or chain): flashes bold red exact-hitbox rings around all
 *     touched coins, connects them with a red impact line, and tags `#1` / `#2 FOUL`!
 */
@ccclass('HitboxIndicator')
export class HitboxIndicator extends Component {
    private static _instance: HitboxIndicator | null = null;

    private _gl: GameLogic | null = null;
    private _aimGfx: Graphics | null = null;
    private _zoomGfx: Graphics | null = null;
    private _foulGfx: Graphics | null = null;
    private _badgeRoot: Node | null = null;
    private _touchTag: Node | null = null;
    private _touchTagLbl: Label | null = null;
    private _gapTag: Node | null = null;
    private _gapTagLbl: Label | null = null;
    private _scanPhase = 0;

    private _foulCoins: Node[] = [];
    private _foulRadii: number[] = [];
    private _foulTimer: number = 0;
    private _foulDuration: number = 1.35;

    public static get instance(): HitboxIndicator | null {
        return HitboxIndicator._instance?.isValid ? HitboxIndicator._instance : null;
    }

    public static attach(gl: GameLogic): HitboxIndicator | null {
        const coinGroup = gl.coinGroup;
        const parent = coinGroup?.parent;
        if (!coinGroup || !parent) return null;

        let node = parent.getChildByName('HitboxIndicator');
        if (!node) {
            node = new Node('HitboxIndicator');
            node.layer = 1; // WORLD
            parent.addChild(node);
            node.setPosition(coinGroup.position);
            node.addComponent(UITransform).setContentSize(gl.tableWidth, gl.tableHeight);
            node.addComponent(Graphics);

            const zoomNode = new Node('ZoomHitboxGfx');
            zoomNode.layer = 1;
            node.addChild(zoomNode);
            zoomNode.addComponent(UITransform).setContentSize(gl.tableWidth, gl.tableHeight);
            zoomNode.addComponent(Graphics);

            const foulNode = new Node('FoulHitboxGfx');
            foulNode.layer = 1;
            node.addChild(foulNode);
            foulNode.addComponent(UITransform).setContentSize(gl.tableWidth, gl.tableHeight);
            foulNode.addComponent(Graphics);

            const badges = new Node('FoulHitboxBadges');
            badges.layer = 1;
            node.addChild(badges);

            const touchTag = new Node('ZoomTouchTag');
            touchTag.layer = 1;
            node.addChild(touchTag);
            touchTag.addComponent(UITransform).setContentSize(150, 26);
            const tLbl = touchTag.addComponent(Label);
            tLbl.useSystemFont = true;
            tLbl.fontFamily = 'Arial';
            tLbl.fontSize = 16;
            tLbl.lineHeight = 20;
            tLbl.isBold = true;
            tLbl.horizontalAlign = Label.HorizontalAlign.CENTER;
            tLbl.verticalAlign = Label.VerticalAlign.CENTER;
            tLbl.enableOutline = true;
            tLbl.outlineColor = new Color(255, 250, 238, 245);
            tLbl.outlineWidth = 3;
            touchTag.active = false;

            const gapTag = new Node('ZoomGapTag');
            gapTag.layer = 1;
            node.addChild(gapTag);
            gapTag.addComponent(UITransform).setContentSize(96, 22);
            const gLbl = gapTag.addComponent(Label);
            gLbl.useSystemFont = true;
            gLbl.fontFamily = 'Arial';
            gLbl.fontSize = 13;
            gLbl.lineHeight = 16;
            gLbl.isBold = true;
            gLbl.horizontalAlign = Label.HorizontalAlign.CENTER;
            gLbl.verticalAlign = Label.VerticalAlign.CENTER;
            gLbl.enableOutline = true;
            gLbl.outlineColor = new Color(255, 250, 238, 245);
            gLbl.outlineWidth = 2.5;
            gapTag.active = false;
        }

        // Render right ABOVE CoinGroup so hitbox rings & #1/#2 badges are never hidden under coins.
        const afterCoins = coinGroup.getSiblingIndex() + 1;
        if (node.getSiblingIndex() < afterCoins) {
            node.setSiblingIndex(afterCoins);
        }

        const comp = node.getComponent(HitboxIndicator) ?? node.addComponent(HitboxIndicator);
        comp._gl = gl;
        comp._aimGfx = node.getComponent(Graphics);
        comp._zoomGfx = node.getChildByName('ZoomHitboxGfx')?.getComponent(Graphics) ?? null;
        comp._foulGfx = node.getChildByName('FoulHitboxGfx')?.getComponent(Graphics) ?? null;
        comp._badgeRoot = node.getChildByName('FoulHitboxBadges');
        comp._touchTag = node.getChildByName('ZoomTouchTag');
        comp._touchTagLbl = comp._touchTag?.getComponent(Label) ?? null;
        comp._gapTag = node.getChildByName('ZoomGapTag');
        comp._gapTagLbl = comp._gapTag?.getComponent(Label) ?? null;
        HitboxIndicator._instance = comp;
        return comp;
    }

    protected onDestroy(): void {
        if (HitboxIndicator._instance === this) HitboxIndicator._instance = null;
        this._foulCoins.length = 0;
        this._foulRadii.length = 0;
    }

    /** Draw exact physics hitbox rings on all coins while aiming, flagging 1st & potential 2nd hits. */
    public showAimHitboxes(
        gl: GameLogic,
        shooter: Node | null | undefined,
        pts: { x: number; y: number }[],
        launchSpeed?: number,
    ): void {
        const g = this._aimGfx;
        if (!g?.isValid || !gl.coinGroup?.isValid) return;
        g.clear();
        if (pts.length < 2) return;

        const shooterCol = shooter?.getComponent(CircleCollider2D);
        const sr = shooterCol && shooterCol.radius > 0
            ? shooterCol.radius * Math.abs(shooter!.scale.x || 1)
            : gl.coinRadius;
        const candidates: { node: Node; x: number; y: number; r: number; hitDist: number }[] = [];

        // Extend final aim segment past the 1st contact so 2nd coins right behind the
        // 1st target are still flagged with the red 2-coin warning ring in Stage Mode.
        const probePts = pts.slice();
        if (probePts.length >= 2) {
            const p0 = probePts[probePts.length - 2];
            const p1 = probePts[probePts.length - 1];
            const ex = p1.x - p0.x;
            const ey = p1.y - p0.y;
            const eLen = Math.hypot(ex, ey);
            if (eLen > 1) {
                probePts.push({ x: p1.x + (ex / eLen) * (sr * 3.2), y: p1.y + (ey / eLen) * (sr * 3.2) });
            }
        }

        for (const child of gl.coinGroup.children) {
            if (!child?.isValid || !child.active || child === shooter) continue;
            const ctrl = child.getComponent(CoinController);
            if (!ctrl || ctrl.isKnockingOut) continue;
            const col = child.getComponent(CircleCollider2D);
            const ut = child.getComponent(UITransform);
            const r = col && col.radius > 0
                ? col.radius * Math.abs(child.scale.x || 1)
                : (ut && ut.width > 0 ? Math.min(ut.width, ut.height) / 2 : sr);
            const hitDist = this._pathHitDistance(probePts, child.position.x, child.position.y, sr + r);
            candidates.push({ node: child, x: child.position.x, y: child.position.y, r, hitDist });
        }

        // Sort coins intersected by the aim path by travel distance
        const hitOrder = candidates
            .filter((c) => Number.isFinite(c.hitDist))
            .sort((a, b) => a.hitDist - b.hitDist);
        const firstHit = hitOrder[0]?.node ?? null;
        const multiHit = new Set<Node>(hitOrder.slice(1).map((c) => c.node));

        // Exact hitbox ring on shooter
        if (shooter?.isValid) {
            g.strokeColor = new Color(255, 224, 96, 175);
            g.lineWidth = 1.8;
            g.circle(shooter.position.x, shooter.position.y, sr);
            g.stroke();
        }

        // Exact hitbox ring on every target coin
        for (const c of candidates) {
            if (multiHit.has(c.node)) {
                // Warning: path grazes/hits a 2nd coin -> bright red hitbox!
                g.fillColor = new Color(255, 58, 58, 55);
                g.circle(c.x, c.y, c.r);
                g.fill();
                g.strokeColor = new Color(255, 58, 58, 240);
                g.lineWidth = 3;
                g.circle(c.x, c.y, c.r);
                g.stroke();
            } else if (c.node === firstHit) {
                // Primary hit target -> crisp green hitbox ring
                g.strokeColor = new Color(72, 238, 148, 235);
                g.lineWidth = 2.6;
                g.circle(c.x, c.y, c.r);
                g.stroke();
            } else {
                // Clean subtle exact-collider outline on all other coins
                g.strokeColor = new Color(28, 36, 48, 125);
                g.lineWidth = 1.4;
                g.circle(c.x, c.y, c.r);
                g.stroke();
            }
        }

        // Coin Strike landing scanner (Level + Ladder): where will the struck coin stop, and does it land in a CHAIN ZONE?
        if (hitOrder[0] && multiHit.size === 0) {
            this._drawChainLanding(g, gl, shooter, probePts, pts, hitOrder[0], launchSpeed);
        } else if (this._chainTag?.isValid) {
            this._chainTag.active = false;
        }

        // Hitbox Scanner / ZOOM mode precision detail: draw ghost impact hitbox, exact contact dot & TOUCH / NO TOUCH tag
        const isScanner = MechanicInteractHUD.scannerEnabled || (!gl.ladder && LevelPovCamera.instance?.mode === 'focus');
        if (isScanner && this._touchTag?.isValid && this._touchTagLbl?.isValid) {
            const first = hitOrder[0];
            if (first) {
                const ghost = this._pointAlongPath(probePts, first.hitDist);
                const isFoul = multiHit.size > 0;
                const col = isFoul ? new Color(235, 62, 58, 245) : new Color(46, 178, 96, 245);
                // Projected ghost shooter hitbox at the exact moment of touch
                g.fillColor = isFoul ? new Color(235, 62, 58, 38) : new Color(46, 178, 96, 38);
                g.circle(ghost.x, ghost.y, sr);
                g.fill();
                g.strokeColor = col;
                g.lineWidth = 2.4;
                g.circle(ghost.x, ghost.y, sr);
                g.stroke();
                // Exact edge-to-edge contact point dot
                const dx = first.x - ghost.x;
                const dy = first.y - ghost.y;
                const d = Math.hypot(dx, dy) || 1;
                const cx = ghost.x + (dx / d) * sr;
                const cy = ghost.y + (dy / d) * sr;
                g.fillColor = col;
                g.circle(cx, cy, 5.5);
                g.fill();
                g.strokeColor = SKETCH_INK;
                g.lineWidth = 1.8;
                g.circle(cx, cy, 5.5);
                g.stroke();

                this._touchTag.active = true;
                this._touchTag.setPosition(first.x, first.y + first.r + 22, 0);
                this._touchTagLbl.color = col;
                this._touchTagLbl.string = isFoul ? 'FOUL · 2 TOUCH' : 'TOUCH · 1 HIT';
            } else {
                const endPt = pts[pts.length - 1];
                g.strokeColor = new Color(96, 108, 124, 180);
                g.lineWidth = 1.8;
                g.circle(endPt.x, endPt.y, sr);
                g.stroke();
                this._touchTag.active = true;
                this._touchTag.setPosition(endPt.x, endPt.y + sr + 20, 0);
                this._touchTagLbl.color = new Color(96, 108, 124, 245);
                this._touchTagLbl.string = 'NO TOUCH';
            }
        } else if (this._touchTag?.isValid) {
            this._touchTag.active = false;
        }
    }

    /** Hide the aiming hitbox rings. */
    public clearAimHitboxes(): void {
        this._aimGfx?.clear();
        if (this._touchTag?.isValid) this._touchTag.active = false;
        if (this._chainTag?.isValid) this._chainTag.active = false;
    }

    private _chainTag: Node | null = null;
    private _chainTagLbl: Label | null = null;

    private _ensureChainTag(): void {
        if (this._chainTag?.isValid) return;
        const n = new Node('ChainLandTag');
        n.layer = this.node.layer;
        this.node.addChild(n);
        n.addComponent(UITransform).setContentSize(260, 28);
        const lbl = n.addComponent(Label);
        lbl.fontSize = 17;
        lbl.lineHeight = 22;
        lbl.overflow = Label.Overflow.SHRINK;
        lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
        SketchDraw.styleLabel(lbl, true);
        this._chainTag = n;
        this._chainTagLbl = lbl;
    }

    /** Outline a coin's chain search shape centred on (cx, cy). Shapes are symmetric, so this is also the landing zone. */
    private _traceShape(g: Graphics, p: MemeLinkProfile, cx: number, cy: number): void {
        if (p.shape === 'rect') {
            g.rect(cx - p.halfW, cy - p.halfH, p.halfW * 2, p.halfH * 2);
        } else if (p.shape === 'cross') {
            g.rect(cx - p.halfW, cy - p.halfH, p.halfW * 2, p.halfH * 2);
            g.rect(cx - p.halfH, cy - p.halfW, p.halfH * 2, p.halfW * 2);
        } else if (p.shape === 'diamond') {
            g.moveTo(cx, cy + p.radius);
            g.lineTo(cx + p.radius, cy);
            g.lineTo(cx, cy - p.radius);
            g.lineTo(cx - p.radius, cy);
            g.close();
        } else {
            g.circle(cx, cy, p.radius);
        }
    }

    /**
     * Predict where the struck coin B will stop (equal-mass head-on transfer along the line of centres,
     * board damping), then show every same-type twin's CHAIN ZONE (green) and whether B lands inside one.
     * Teaches the core idea: hit a coin INTO the right place to trigger a Coin Strike.
     */
    private _drawChainLanding(
        g: Graphics,
        gl: GameLogic,
        shooter: Node | null | undefined,
        probePts: { x: number; y: number }[],
        pts: { x: number; y: number }[],
        first: { node: Node; x: number; y: number; r: number; hitDist: number },
        launchSpeed?: number,
    ): void {
        type LinkMeta = { memeId: string | null; colorIdx: number; profile: MemeLinkProfile };
        const meta = (first.node as Node & { __memeLink?: LinkMeta }).__memeLink;
        if (!meta?.profile) {
            if (this._chainTag?.isValid) this._chainTag.active = false;
            return;
        }
        const keyOf = (m: LinkMeta) => (m.memeId ? `m:${m.memeId}` : `c:${m.colorIdx}`);
        const key = keyOf(meta);
        const twins: { x: number; y: number }[] = [];
        for (const child of gl.coinGroup.children) {
            if (!child?.isValid || !child.active || child === shooter || child === first.node) continue;
            if (!child.getComponent(CoinController)) continue;
            const m = (child as Node & { __memeLink?: LinkMeta }).__memeLink;
            if (m && keyOf(m) === key) twins.push({ x: child.position.x, y: child.position.y });
        }
        if (twins.length === 0) {
            if (this._chainTag?.isValid) this._chainTag.active = false;
            return;
        }

        // Impact geometry
        const contact = this._pointAlongPath(probePts, first.hitDist);
        let nx = first.x - contact.x;
        let ny = first.y - contact.y;
        const nLen = Math.hypot(nx, ny) || 1;
        nx /= nLen;
        ny /= nLen;
        const a = pts[Math.max(0, pts.length - 2)];
        const b = pts[pts.length - 1];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const dLen = Math.hypot(dx, dy) || 1;
        dx /= dLen;
        dy /= dLen;
        const cos = Math.max(0, dx * nx + dy * ny);
        const ppm = 32;
        const damping = Math.max(0.1, gl.coinDamping);
        const v0 = Math.max(0, launchSpeed ?? 0);
        const vImpact = Math.max(0, v0 - (first.hitDist * damping) / ppm);
        const vB = vImpact * cos;
        const travel = Math.max(0, ((vB - gl.speedThreshold) * ppm) / damping);
        const limX = (gl.tableWidth || 800) / 2 - (gl.wallThickness || 64) - first.r;
        const limY = (gl.tableHeight || 600) / 2 - (gl.wallThickness || 64) - first.r;
        const landX = Math.max(-limX, Math.min(limX, first.x + nx * travel));
        const landY = Math.max(-limY, Math.min(limY, first.y + ny * travel));

        // Which twins would be inside B's search shape at the landing spot?
        const landing: LinkableCoin = { id: -1, x: landX, y: landY, matchKey: key, profile: meta.profile };
        let hits = 0;
        twins.forEach((t, i) => {
            if (isCoinInLinkShape(landing, { id: i, x: t.x, y: t.y, matchKey: key, profile: meta.profile })) hits++;
        });
        const good = hits > 0;

        // 1. Soft green CHAIN ZONES around every twin (where B must stop)
        g.fillColor = new Color(110, 200, 120, good ? 46 : 30);
        for (const t of twins) {
            this._traceShape(g, meta.profile, t.x, t.y);
            g.fill();
        }
        g.strokeColor = new Color(62, 150, 78, good ? 220 : 150);
        g.lineWidth = 2.2;
        for (const t of twins) {
            this._traceShape(g, meta.profile, t.x, t.y);
            g.stroke();
        }

        // 2. Predicted slide of the struck coin + ghost ring where it stops
        if (travel > 4) {
            const steps = Math.max(3, Math.floor(travel / 16));
            g.fillColor = good ? new Color(62, 160, 78, 230) : new Color(120, 112, 104, 200);
            for (let s = 1; s <= steps; s++) {
                const f = s / steps;
                g.circle(first.x + (landX - first.x) * f, first.y + (landY - first.y) * f, s === steps ? 3.6 : 2.4);
            }
            g.fill();
        }
        g.strokeColor = good ? new Color(40, 150, 64, 245) : new Color(120, 112, 104, 220);
        g.lineWidth = good ? 3.2 : 2.2;
        g.circle(landX, landY, first.r);
        g.stroke();
        if (good) {
            g.strokeColor = new Color(255, 230, 110, 230);
            g.lineWidth = 1.6;
            g.circle(landX, landY, first.r + 6);
            g.stroke();
        }

        // 3. Tag
        this._ensureChainTag();
        if (this._chainTag?.isValid && this._chainTagLbl?.isValid) {
            this._chainTag.active = true;
            this._chainTag.setPosition(landX, landY - first.r - 20, 0);
            this._chainTagLbl.color = good ? new Color(36, 120, 52, 255) : new Color(110, 98, 88, 255);
            this._chainTagLbl.string = good
                ? I18n.t('chain_land_yes', { n: hits + 1 })
                : I18n.t('chain_land_no');
        }
    }

    /** Flash bold red hitbox rings + connector line + `#1` / `#2 FOUL` tags on all coins involved in a 2+ hit. */
    public flashFoulHitboxes(gl: GameLogic, touchedCoins: Node[]): void {
        const live = touchedCoins.filter((n) => n?.isValid && n.active);
        if (live.length < 2) return;

        this._foulCoins = live.slice(0, 4);
        this._foulRadii = this._foulCoins.map((c) => {
            const ut = c.getComponent(UITransform);
            return ut && ut.width > 0 ? Math.min(ut.width, ut.height) / 2 : gl.coinRadius;
        });
        this._foulTimer = this._foulDuration;
        this._rebuildBadges();
        this._drawFoulOverlay();
    }

    /** Clear both aiming and foul hitbox visuals. */
    public clearAll(): void {
        this._aimGfx?.clear();
        this._zoomGfx?.clear();
        if (this._touchTag?.isValid) this._touchTag.active = false;
        if (this._chainTag?.isValid) this._chainTag.active = false;
        this._clearFoul();
    }

    private _clearFoul(): void {
        this._foulTimer = 0;
        this._foulCoins.length = 0;
        this._foulRadii.length = 0;
        this._foulGfx?.clear();
        if (this._badgeRoot?.isValid) this._badgeRoot.removeAllChildren();
    }

    private _rebuildBadges(): void {
        if (!this._badgeRoot?.isValid) return;
        this._badgeRoot.removeAllChildren();

        for (let i = 0; i < this._foulCoins.length; i++) {
            const coin = this._foulCoins[i];
            const r = this._foulRadii[i] ?? 24;
            const isFoul = i >= 1;
            const pw = isFoul ? 86 : 54;
            const ph = 20;

            const n = new Node(`HitTag_${i + 1}`);
            n.layer = 1;
            this._badgeRoot.addChild(n);
            n.setPosition(coin.position.x, coin.position.y + r + 15, 0);
            n.addComponent(UITransform).setContentSize(pw, ph);
            n.addComponent(UIOpacity).opacity = 255;

            // Sleek compact dark translucent pill rgba(15, 15, 18, 0.85) with subtle border
            const bg = n.addComponent(Graphics);
            bg.fillColor = new Color(15, 15, 18, 217);
            bg.roundRect(-pw / 2, -ph / 2, pw, ph, ph / 2);
            bg.fill();
            bg.strokeColor = isFoul
                ? new Color(248, 113, 113, 115)
                : new Color(252, 211, 77, 115);
            bg.lineWidth = 1.2;
            bg.roundRect(-pw / 2, -ph / 2, pw, ph, ph / 2);
            bg.stroke();

            const txtNode = new Node('Text');
            txtNode.layer = 1;
            n.addChild(txtNode);
            txtNode.addComponent(UITransform).setContentSize(pw - 8, ph);
            const lbl = txtNode.addComponent(Label);
            lbl.useSystemFont = true;
            lbl.fontFamily = 'Arial';
            lbl.fontSize = 11;
            lbl.lineHeight = 14;
            lbl.isBold = true;
            lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
            lbl.verticalAlign = Label.VerticalAlign.CENTER;
            lbl.color = isFoul ? new Color(248, 113, 113, 245) : new Color(252, 211, 77, 245);
            lbl.enableOutline = false;
            lbl.string = isFoul ? `HIT #${i + 1} FOUL` : 'HIT #1';
        }
    }

    protected update(dt: number): void {
        this._drawZoomHitboxes(dt);
        if (this._foulTimer <= 0) return;
        this._foulTimer -= Math.min(dt, 0.05);
        if (this._foulTimer <= 0) {
            this._clearFoul();
            return;
        }
        this._drawFoulOverlay();
    }

    /**
     * School-Ruler Blueprint Hitbox Scanner: active whenever `SCAN` is ON or `CAM: ZOOM` (`focus`)
     * is selected in Level Mode. Sweeps a soft blueprint ruler line across the sketchbook and
     * reveals exact physics colliders on all coins, blockers, mud traps & slide tiles, plus
     * live coin-to-coin `TOUCH!` dots and pixel clearance readouts.
     */
    private _drawZoomHitboxes(dt = 0.016): void {
        const g = this._zoomGfx;
        const gl = this._gl;
        if (!g?.isValid) return;
        const active = !!gl?.isValid
            && (MechanicInteractHUD.scannerEnabled || (!gl.ladder && LevelPovCamera.instance?.mode === 'focus'))
            && !!gl.coinGroup?.isValid;
        if (!active) {
            g.clear();
            if (this._gapTag?.isValid) this._gapTag.active = false;
            return;
        }
        g.clear();
        this._scanPhase = (this._scanPhase + Math.min(dt, 0.05) * 0.42) % 1;

        // 0. Gentle blueprint ruler sweep line across the sketchbook
        const innerW = Math.max(80, (gl!.tableWidth || 800) - (gl!.wallThickness || 64) * 2);
        const innerH = Math.max(80, (gl!.tableHeight || 600) - (gl!.wallThickness || 64) * 2);
        const sweepX = -innerW / 2 + innerW * this._scanPhase;
        g.strokeColor = new Color(68, 138, 198, 72);
        g.lineWidth = 2.0;
        g.moveTo(sweepX, -innerH / 2 + 4);
        g.lineTo(sweepX, innerH / 2 - 4);
        g.stroke();

        // 1. Exact physics hitboxes for Blockers, Mud Traps, and Slide Tiles
        const hazards = gl!.getScanHazards?.();
        if (hazards) {
            for (const hc of hazards.circles) {
                g.strokeColor = hc.kind === 'block'
                    ? new Color(214, 92, 86, 215)
                    : new Color(142, 98, 56, 200);
                g.lineWidth = 2.0;
                g.circle(hc.x, hc.y, hc.r);
                g.stroke();
            }
            for (const hs of hazards.slides) {
                const rad = (hs.angle * Math.PI) / 180;
                const c = Math.cos(rad);
                const s = Math.sin(rad);
                const pts = [
                    { x: -hs.hw, y: -hs.hh },
                    { x: hs.hw, y: -hs.hh },
                    { x: hs.hw, y: hs.hh },
                    { x: -hs.hw, y: hs.hh },
                ];
                g.strokeColor = new Color(58, 134, 198, 220);
                g.lineWidth = 2.0;
                for (let k = 0; k < 4; k++) {
                    const rx = hs.x + pts[k].x * c - pts[k].y * s;
                    const ry = hs.y + pts[k].x * s + pts[k].y * c;
                    if (k === 0) g.moveTo(rx, ry);
                    else g.lineTo(rx, ry);
                }
                g.close();
                g.stroke();
            }
        }

        const coins: { x: number; y: number; r: number }[] = [];
        for (const child of gl!.coinGroup.children) {
            if (!child?.isValid || !child.active) continue;
            const ctrl = child.getComponent(CoinController);
            if (!ctrl || ctrl.isKnockingOut) continue;
            const col = child.getComponent(CircleCollider2D);
            const ut = child.getComponent(UITransform);
            const r = col && col.radius > 0
                ? col.radius * Math.abs(child.scale.x || 1)
                : (ut && ut.width > 0 ? Math.min(ut.width, ut.height) / 2 : gl!.coinRadius);
            coins.push({ x: child.position.x, y: child.position.y, r });
        }

        // 2. Exact physics boundary + 4-way precision protractor ticks on every coin
        g.strokeColor = new Color(36, 30, 26, 210);
        g.lineWidth = 1.9;
        for (const c of coins) {
            g.circle(c.x, c.y, c.r);
            const tick = 5;
            g.moveTo(c.x - c.r - tick, c.y); g.lineTo(c.x - c.r + tick, c.y);
            g.moveTo(c.x + c.r - tick, c.y); g.lineTo(c.x + c.r + tick, c.y);
            g.moveTo(c.x, c.y - c.r - tick); g.lineTo(c.x, c.y - c.r + tick);
            g.moveTo(c.x, c.y + c.r - tick); g.lineTo(c.x, c.y + c.r + tick);
        }
        g.stroke();

        // 3. Live edge-to-edge touch vs pixel clearance readout between closest pair
        let closestPair: { mx: number; my: number; gap: number } | null = null;
        for (let i = 0; i < coins.length; i++) {
            for (let j = i + 1; j < coins.length; j++) {
                const a = coins[i];
                const b = coins[j];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const dist = Math.hypot(dx, dy);
                if (dist < 0.001) continue;
                const gap = dist - (a.r + b.r);
                const ux = dx / dist;
                const uy = dy / dist;

                if (gap <= 3.0) {
                    const cx = a.x + ux * a.r;
                    const cy = a.y + uy * a.r;
                    g.fillColor = new Color(235, 78, 72, 245);
                    g.circle(cx, cy, 5.2);
                    g.fill();
                    g.strokeColor = new Color(255, 250, 238, 250);
                    g.lineWidth = 1.8;
                    g.circle(cx, cy, 5.2);
                    g.stroke();
                    if (!closestPair || gap < closestPair.gap) closestPair = { mx: cx, my: cy, gap };
                } else if (gap <= 34) {
                    const ax = a.x + ux * a.r;
                    const ay = a.y + uy * a.r;
                    const bx = b.x - ux * b.r;
                    const by = b.y - uy * b.r;
                    g.strokeColor = new Color(62, 136, 204, 225);
                    g.lineWidth = 2.0;
                    g.moveTo(ax, ay);
                    g.lineTo(bx, by);
                    g.stroke();
                    if (!closestPair || gap < closestPair.gap) {
                        closestPair = { mx: (ax + bx) / 2, my: (ay + by) / 2, gap };
                    }
                }
            }
        }
        if (this._gapTag?.isValid && this._gapTagLbl?.isValid) {
            if (closestPair) {
                this._gapTag.active = true;
                this._gapTag.setPosition(closestPair.mx, closestPair.my + 16, 0);
                const touching = closestPair.gap <= 3.0;
                this._gapTagLbl.color = touching ? new Color(220, 56, 50, 255) : new Color(46, 114, 182, 255);
                this._gapTagLbl.string = touching ? 'TOUCH!' : `${Math.round(closestPair.gap)}px CLEAR`;
            } else {
                this._gapTag.active = false;
            }
        }
    }

    /** Point at arc-length `targetDist` along polyline `pts`. */
    private _pointAlongPath(pts: { x: number; y: number }[], targetDist: number): { x: number; y: number } {
        let acc = 0;
        for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i];
            const b = pts[i + 1];
            const seg = Math.hypot(b.x - a.x, b.y - a.y);
            if (seg < 0.001) continue;
            if (acc + seg >= targetDist) {
                const t = Math.max(0, Math.min(1, (targetDist - acc) / seg));
                return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
            }
            acc += seg;
        }
        return pts[pts.length - 1] ?? { x: 0, y: 0 };
    }

    private _drawFoulOverlay(): void {
        const g = this._foulGfx;
        if (!g?.isValid) return;
        g.clear();
        if (this._foulCoins.length < 2) return;

        const fade = Math.min(1, this._foulTimer / 0.35);
        const elapsed = Math.max(0, this._foulDuration - this._foulTimer);
        // Connecting red lines fade out cleanly after 0.3s so coins stay unobstructed
        const lineFade = Math.max(0, 1 - elapsed / 0.30);
        const pulse = 1 + 0.06 * Math.sin(this._foulTimer * 20);

        if (lineFade > 0.02) {
            g.strokeColor = new Color(248, 113, 113, Math.round(165 * lineFade));
            g.lineWidth = 2.0;
            for (let i = 0; i < this._foulCoins.length - 1; i++) {
                const a = this._foulCoins[i];
                const b = this._foulCoins[i + 1];
                if (!a?.isValid || !b?.isValid) continue;
                g.moveTo(a.position.x, a.position.y);
                g.lineTo(b.position.x, b.position.y);
            }
            g.stroke();
        }

        // Subtle hitbox rings on touched coins + compact dark pills tracking them
        const badges = this._badgeRoot?.children ?? [];
        for (let i = 0; i < this._foulCoins.length; i++) {
            const c = this._foulCoins[i];
            if (!c?.isValid) continue;
            const r = this._foulRadii[i] ?? 24;
            const x = c.position.x;
            const y = c.position.y;
            const isFoul = i >= 1;

            g.fillColor = isFoul
                ? new Color(248, 113, 113, Math.round(34 * fade))
                : new Color(252, 211, 77, Math.round(26 * fade));
            g.circle(x, y, r);
            g.fill();

            g.strokeColor = isFoul
                ? new Color(248, 113, 113, Math.round(205 * fade))
                : new Color(252, 211, 77, Math.round(195 * fade));
            g.lineWidth = isFoul ? 2.6 : 2.0;
            g.circle(x, y, r * pulse);
            g.stroke();

            if (badges[i]?.isValid) {
                badges[i].setPosition(x, y + r + 15, 0);
                const op = badges[i].getComponent(UIOpacity);
                if (op) op.opacity = Math.round(255 * fade);
            }
        }
    }

    /** Distance along polyline `pts` to first circle intersection of radius `sumR`, or Infinity on miss. */
    private _pathHitDistance(pts: { x: number; y: number }[], cx: number, cy: number, sumR: number): number {
        let traveled = 0;
        const r2 = sumR * sumR;
        for (let i = 0; i < pts.length - 1; i++) {
            const ax = pts[i].x;
            const ay = pts[i].y;
            const dx = pts[i + 1].x - ax;
            const dy = pts[i + 1].y - ay;
            const segLen = Math.hypot(dx, dy);
            if (segLen < 0.001) continue;
            const ux = dx / segLen;
            const uy = dy / segLen;
            const fx = ax - cx;
            const fy = ay - cy;
            const b = fx * ux + fy * uy;
            const c = fx * fx + fy * fy - r2;
            if (c <= 0) return traveled;
            const disc = b * b - c;
            if (disc >= 0) {
                const t = -b - Math.sqrt(disc);
                if (t >= -1e-2 && t <= segLen + 1e-2) return traveled + Math.max(0, t);
            }
            traveled += segLen;
        }
        return Number.POSITIVE_INFINITY;
    }
}
