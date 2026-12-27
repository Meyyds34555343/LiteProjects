import { _decorator, CircleCollider2D, Color, RigidBody2D, Vec2 } from 'cc';
import type { GameLogic } from '../GameLogic';
import { BehaviorBase, BehaviorMode } from './BehaviorBase';
import { BehaviorRegistry } from './BehaviorRegistry';
import { BehaviorVisualConfig } from './BehaviorVisual';
import { ArchetypeMark } from './ArchetypeMark';

const { ccclass, property } = _decorator;

/**
 * Heavy Coin (passive archetype).
 *  - 3.5x collider density: shoves light coins forward and keeps rolling instead of bouncing back.
 *  - Ploughs through mud (only a fraction of the mud drag applies).
 *  - Nudges solid blockers a fixed, deterministic distance on impact (handled by GameLogic).
 * Launch speed is unchanged because GameLogic launches with impulse = mass x velocity.
 */
@ccclass('HeavyBehavior')
export class HeavyBehavior extends BehaviorBase {
    public priority = 40;
    public mode: BehaviorMode = 'passive';
    public exclusive = false;

    @property({ tooltip: 'Collider density multiplier (normal coins = 1)' })
    public density = 3.5;

    @property({ tooltip: 'Share of extra mud drag ignored (0..1)' })
    public mudResist = 0.75;

    @property({ tooltip: 'Fixed distance a blocker is pushed per heavy impact (px)' })
    public blockerPush = 28;

    @property({ tooltip: 'Share of pre-impact speed kept after pushing a blocker' })
    public keepSpeedOnPush = 0.45;

    /** Velocity sampled every tick, used as the pre-impact velocity for blocker pushes. */
    public readonly lastVel = new Vec2();
    private _pushedThisShot = 0;

    protected start(): void {
        const cc = this.getComponent(CircleCollider2D);
        if (cc) {
            cc.density = Math.max(1, this.density);
            cc.apply();
        }
        ArchetypeMark.draw(this.node, 'heavy');
    }

    public getVisualConfig(): BehaviorVisualConfig {
        return { color: new Color(120, 128, 142, 255), label: 'HEAVY!', idlePulse: false };
    }

    /** Max 2 blocker pushes per shot so a heavy coin can never wedge-push forever. */
    public consumePush(): boolean {
        if (this._pushedThisShot >= 2) return false;
        this._pushedThisShot++;
        return true;
    }

    public playPushVisual(): void {
        this._fireVisual(this.node);
    }

    public onTick(_dt: number, gl: GameLogic): void {
        const rb = this.getComponent(RigidBody2D);
        if (rb) this.lastVel.set(rb.linearVelocity.x, rb.linearVelocity.y);
        if (!gl.isAnimating) this._pushedThisShot = 0;
    }
}

BehaviorRegistry.register('HeavyBehavior', HeavyBehavior);
