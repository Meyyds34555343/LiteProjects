import { _decorator, CircleCollider2D, Color, ERigidBody2DType, Graphics, Node, RigidBody2D, UITransform, Vec2, Vec3 } from 'cc';
import type { GameLogic } from '../GameLogic';
import { CoinController } from '../CoinController';
import { BehaviorBase, BehaviorMode } from './BehaviorBase';
import { BehaviorRegistry } from './BehaviorRegistry';
import { BehaviorVisual, BehaviorVisualConfig } from './BehaviorVisual';
import { ArchetypeMark } from './ArchetypeMark';
import { JuiceKit } from '../UI/JuiceKit';
import { SoundManager } from '../SoundManager';

const { ccclass, property } = _decorator;

/**
 * Pulse Coin (passive archetype).
 * When it comes to rest after moving during a shot, it emits ONE gentle pull pulse:
 * every coin inside `range` slides toward it by a fixed distance (max `nudge` px) and
 * always stops short of touching it. The distance is converted into an exact launch
 * speed from the board damping, so the result is deterministic and plannable.
 * Pulse nudges never count as fouls (see GameLogic contact handling).
 */
@ccclass('PulseBehavior')
export class PulseBehavior extends BehaviorBase {
    public priority = 60;
    public mode: BehaviorMode = 'passive';
    public exclusive = false;

    @property({ tooltip: 'Pulse range (px, from coin centre)' })
    public range = 150;

    @property({ tooltip: 'Max pull distance per pulled coin (px)' })
    public nudge = 34;

    /** Coins nudged by a pulse during the current shot (exempt from chain-contact fouls). */
    private static readonly _nudged = new Set<Node>();
    /** Speed above which the coin counts as "moving" (well above the settle threshold). */
    private static readonly MOVING_SPEED = 0.8;

    private _wasMoving = false;

    public static isNudged(node: Node | null | undefined): boolean {
        return !!node && PulseBehavior._nudged.has(node);
    }

    /** Called by GameLogic at every launch. */
    public static resetShot(): void {
        PulseBehavior._nudged.clear();
    }

    protected start(): void {
        ArchetypeMark.draw(this.node, 'pulse');
        const ring = BehaviorVisual.showRangeRing(this.node, this.range, 'PulseRange');
        const g = ring.getComponent(Graphics);
        if (g) {
            g.clear();
            g.strokeColor = new Color(150, 96, 220, 150);
            g.lineWidth = 2;
            g.circle(0, 0, this.range);
            g.stroke();
        }
    }

    protected onDestroy(): void {
        BehaviorVisual.hideRangeRing(this.node, 'PulseRange');
    }

    public getVisualConfig(): BehaviorVisualConfig {
        return { color: new Color(150, 96, 220, 255), label: 'PULSE!', idlePulse: false };
    }

    public onTick(_dt: number, gl: GameLogic): void {
        if (!gl.isAnimating) {
            this._wasMoving = false;
            return;
        }
        const rb = this.getComponent(RigidBody2D);
        if (!rb) return;
        const v = rb.linearVelocity;
        const sp = Math.hypot(v.x, v.y);
        if (sp > PulseBehavior.MOVING_SPEED) {
            this._wasMoving = true;
            return;
        }
        if (this._wasMoving) {
            this._wasMoving = false;
            this._pulse(gl);
        }
    }

    private _radiusOf(node: Node, fallback: number): number {
        const cc = node.getComponent(CircleCollider2D);
        if (cc && cc.radius > 0) return cc.radius * Math.abs(node.scale.x || 1);
        const ut = node.getComponent(UITransform);
        return ut && ut.width > 0 ? Math.min(ut.width, ut.height) / 2 : fallback;
    }

    private _pulse(gl: GameLogic): void {
        const group = gl.coinGroup;
        if (!group?.isValid || !this.node.activeInHierarchy) return;
        const self = this.node;
        const sr = this._radiusOf(self, gl.coinRadius);
        const ppm = 32;
        const damping = Math.max(0.1, gl.coinDamping);
        let pulled = 0;

        for (const coin of group.children) {
            if (coin === self || !coin.active) continue;
            const ctrl = coin.getComponent(CoinController);
            if (!ctrl || ctrl.isKnockingOut) continue;
            const rb = coin.getComponent(RigidBody2D);
            if (!rb || rb.type !== ERigidBody2DType.Dynamic) continue;
            const dx = self.position.x - coin.position.x;
            const dy = self.position.y - coin.position.y;
            const d = Math.hypot(dx, dy);
            if (d > this.range || d < 0.001) continue;
            const gap = d - (sr + this._radiusOf(coin, gl.coinRadius)) - 6;
            const move = Math.min(this.nudge, gap);
            if (move < 2) continue;
            // Exponential damping: travel distance (px) = v * ppm / damping
            const speed = (move * damping) / ppm;
            const cur = rb.linearVelocity;
            rb.linearVelocity = new Vec2(cur.x + (dx / d) * speed, cur.y + (dy / d) * speed);
            PulseBehavior._nudged.add(coin);
            pulled++;
        }

        if (pulled > 0) {
            this._fireVisual(self);
            JuiceKit.impactRing(group, new Vec3(self.position.x, self.position.y, 0), 1, 0, 0.7);
            SoundManager.instance?.playCollisionCoin(1.5);
        }
    }
}

BehaviorRegistry.register('PulseBehavior', PulseBehavior);
