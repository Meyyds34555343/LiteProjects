import { _decorator, Color } from 'cc';
import type { GameLogic } from '../GameLogic';
import { BehaviorBase, BehaviorMode } from './BehaviorBase';
import { BehaviorRegistry } from './BehaviorRegistry';
import { BehaviorVisualConfig } from './BehaviorVisual';
import { ArchetypeMark } from './ArchetypeMark';

const { ccclass, property } = _decorator;

/**
 * Ricochet Coin (passive archetype).
 * Gains speed off walls instead of losing it: the first `boostedBounces` wall hits per
 * shot use `wallRestitution` (> 1) on the wall-normal component; later hits use the
 * normal table restitution, so energy can never run away in a corner.
 * The aim preview uses the same restitution, so the first-bounce line is exact.
 */
@ccclass('RicochetBehavior')
export class RicochetBehavior extends BehaviorBase {
    public priority = 30;
    public mode: BehaviorMode = 'passive';
    public exclusive = false;

    @property({ tooltip: 'Wall restitution for boosted bounces (normal coins = 0.82)' })
    public wallRestitution = 1.12;

    @property({ tooltip: 'Boosted wall bounces per shot' })
    public boostedBounces = 2;

    private _bouncesThisShot = 0;

    protected start(): void {
        ArchetypeMark.draw(this.node, 'ricochet');
    }

    public getVisualConfig(): BehaviorVisualConfig {
        return { color: new Color(240, 132, 40, 255), label: 'RICOCHET!', idlePulse: false };
    }

    /** Restitution to use for the next wall bounce (consumes one boosted bounce). */
    public consumeBounce(fallback: number): number {
        if (this._bouncesThisShot >= this.boostedBounces) return fallback;
        this._bouncesThisShot++;
        if (this._bouncesThisShot === 1) this._fireVisual(this.node);
        return Math.max(fallback, Math.min(1.4, this.wallRestitution));
    }

    /** Restitution preview for the aim line (does not consume). */
    public previewRestitution(fallback: number): number {
        return this._bouncesThisShot >= this.boostedBounces ? fallback : Math.max(fallback, Math.min(1.4, this.wallRestitution));
    }

    public onTick(_dt: number, gl: GameLogic): void {
        if (!gl.isAnimating) this._bouncesThisShot = 0;
    }
}

BehaviorRegistry.register('RicochetBehavior', RicochetBehavior);
