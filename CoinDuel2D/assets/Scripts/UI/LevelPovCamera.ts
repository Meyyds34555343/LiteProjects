import { _decorator, Camera, Component, Node, Vec3 } from 'cc';
import type { GameLogic } from '../GameLogic';

const { ccclass } = _decorator;

export type LevelPovMode = 'dynamic' | 'focus' | 'top';

/**
 * Silky-smooth Level Mode camera POV director (inspired by Roblox TDS smooth camera transitions).
 *
 * - **Stage Intro Fly-In**: glides smoothly from a close-up on the stage's Chain Strike cluster
 *   out to the full tactical tabletop (cancels immediately if the player grabs a coin).
 * - **3 Smooth POV Modes** (1-tap switchable):
 *   - `dynamic` (default): gently leans toward your aim vector & breathes in (`0.94×`) while dragging.
 *   - `focus`: tighter, closer tactical framing (`0.86×`) centered smoothly between shooter and aim.
 *   - `top`: classic steady full-table overhead view.
 * - Never fights `HitEffectManager`: yields cleanly whenever hit-tracking or screen shake is active.
 */
@ccclass('LevelPovCamera')
export class LevelPovCamera extends Component {
    private static _instance: LevelPovCamera | null = null;

    private _gl: GameLogic | null = null;
    private _camNode: Node | null = null;
    private _cam: Camera | null = null;
    private _mode: LevelPovMode = 'dynamic';

    private _basePos = new Vec3();
    private _baseOrtho = 360;
    private _hasBase = false;

    // Intro fly-in state
    private _introT = 1;
    private _introDur = 0.85;
    private _introFromPos = new Vec3();
    private _introFromOrtho = 260;

    // Live aim lean state
    private _aimActive = false;
    private _aimOffsetX = 0;
    private _aimOffsetY = 0;

    // Smoothed camera offset & ortho multiplier
    private _curOffX = 0;
    private _curOffY = 0;
    private _curZoom = 1;

    public static get instance(): LevelPovCamera | null {
        return LevelPovCamera._instance?.isValid ? LevelPovCamera._instance : null;
    }

    public get mode(): LevelPovMode {
        return this._mode;
    }

    public bind(gl: GameLogic, camNode: Node | null): void {
        this._gl = gl;
        this._camNode = camNode;
        this._cam = camNode?.getComponent(Camera) ?? null;
        this.captureBase();
    }

    /** Record the fitted full-table resting camera pose (call after `fitCameraToTable`). */
    public captureBase(): void {
        if (!this._camNode?.isValid || !this._cam?.isValid) return;
        this._basePos.set(this._camNode.position);
        this._baseOrtho = this._cam.orthoHeight;
        this._hasBase = true;
    }

    /** Cycle POV mode smoothly: DYNAMIC -> FOCUS -> TOP -> DYNAMIC. */
    public cycleMode(): LevelPovMode {
        this._mode = this._mode === 'dynamic' ? 'focus' : this._mode === 'focus' ? 'top' : 'dynamic';
        return this._mode;
    }

    /** Play a smooth TDS-style opening fly-in from `(focusX, focusY)` back to the full table. */
    public playStageIntro(focusX: number, focusY: number): void {
        if (!this._hasBase || !this._camNode?.isValid || !this._cam?.isValid) return;
        this._introFromPos.set(
            this._basePos.x + focusX * 0.38,
            this._basePos.y + focusY * 0.38,
            this._basePos.z,
        );
        this._introFromOrtho = Math.max(160, this._baseOrtho * 0.74);
        this._introT = 0;
        this._curOffX = 0;
        this._curOffY = 0;
        this._curZoom = 1;
        this._camNode.setPosition(this._introFromPos);
        this._cam.orthoHeight = this._introFromOrtho;
    }

    /** Feed live drag aim direction so `dynamic` & `focus` POV smoothly lean into your shot. */
    public setAimLean(active: boolean, dirX = 0, dirY = 0, power01 = 0): void {
        if (active) {
            // Cancel intro immediately when the player starts dragging
            this._introT = 1;
            const lean = this._mode === 'focus' ? 62 : 38;
            const p = Math.min(1, Math.max(0.2, power01));
            this._aimActive = true;
            this._aimOffsetX = dirX * lean * p;
            this._aimOffsetY = dirY * lean * p;
        } else {
            this._aimActive = false;
            this._aimOffsetX = 0;
            this._aimOffsetY = 0;
        }
    }

    protected onLoad(): void {
        LevelPovCamera._instance = this;
    }

    protected onDestroy(): void {
        if (LevelPovCamera._instance === this) LevelPovCamera._instance = null;
        this._gl = null;
        this._camNode = null;
        this._cam = null;
    }

    protected lateUpdate(dt: number): void {
        const gl = this._gl;
        if (!this._hasBase || !gl?.isValid || !this._camNode?.isValid || !this._cam?.isValid) return;
        // Yield completely while shooting/tracking/shaking or in Ladder Mode so HitEffectManager owns the camera.
        const hem = gl.hitEffectManager;
        if (gl.ladder || !gl.isWaitingPlayer || hem?.isShaking || hem?.isTrackingHitCoin) return;

        const safeDt = Math.min(dt, 0.05);

        // 1. Smooth opening stage fly-in (cubic ease-out)
        if (this._introT < 1) {
            this._introT = Math.min(1, this._introT + safeDt / this._introDur);
            const ease = 1 - Math.pow(1 - this._introT, 3);
            const x = this._introFromPos.x + (this._basePos.x - this._introFromPos.x) * ease;
            const y = this._introFromPos.y + (this._basePos.y - this._introFromPos.y) * ease;
            const h = this._introFromOrtho + (this._baseOrtho - this._introFromOrtho) * ease;
            this._camNode.setPosition(x, y, this._basePos.z);
            this._cam.orthoHeight = h;
            return;
        }

        // 2. Smooth POV framing & aim lean
        let targetX = 0;
        let targetY = 0;
        let targetZoom = 1.0;

        if (this._mode === 'dynamic') {
            if (this._aimActive) {
                targetX = this._aimOffsetX;
                targetY = this._aimOffsetY;
                targetZoom = 0.94;
            }
        } else if (this._mode === 'focus') {
            targetZoom = this._aimActive ? 0.85 : 0.90;
            if (this._aimActive) {
                targetX = this._aimOffsetX;
                targetY = this._aimOffsetY;
            }
        }

        const k = Math.min(1, safeDt * 7.5);
        this._curOffX += (targetX - this._curOffX) * k;
        this._curOffY += (targetY - this._curOffY) * k;
        this._curZoom += (targetZoom - this._curZoom) * k;

        this._camNode.setPosition(
            this._basePos.x + this._curOffX,
            this._basePos.y + this._curOffY,
            this._basePos.z,
        );
        this._cam.orthoHeight = this._baseOrtho * this._curZoom;
    }
}
