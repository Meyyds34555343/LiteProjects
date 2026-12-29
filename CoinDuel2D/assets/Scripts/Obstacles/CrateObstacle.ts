import {
    _decorator, CircleCollider2D, Collider2D, Color, Component, Contact2DType,
    ERigidBody2DType, Graphics, IPhysics2DContact, Node, resources, RigidBody2D,
    Sprite, SpriteFrame, Tween, tween, UIOpacity, UITransform, Vec2, Vec3,
} from 'cc';
import { SoundManager } from '../SoundManager';
import { Haptics } from '../UI/Haptics';
import { CoinController } from '../CoinController';
import { VaultProgress } from '../Meta/VaultProgress';
import type { GameLogic } from '../GameLogic';

const { ccclass } = _decorator;

/**
 * 2-HP Destructible Wooden Crate (Scenario AI art + kibbitz break fallback):
 *  - Hit 1: Swaps to cracked visual (`crate_1`), spawns 4 wood-splinter particles, wood thud, normal rebound.
 *  - Hit 2 (or 1 hit from equipped DOGE BULLION Heavy Impact):
 *    Immediately disables collider so coin plows through, plays shatter sequence (`crate_2`->`crate_3` + kibbitz
 *    `crate-break-00..05`), triggers 30ms hit-stop + 4px screen shake, and awards +10 bonus points.
 *  - All debris fades out within 0.8s.
 */
@ccclass('CrateObstacle')
export class CrateObstacle extends Component {
    public biome: 'castle' | 'jungle' | 'volcano' = 'castle';
    public radius: number = 34;

    private _gl: GameLogic | null = null;
    private _hp = 2;
    private _lastHitTime = -1;
    private _sprite: Sprite | null = null;
    private _shadowNode: Node | null = null;
    private _crackGfx: Graphics | null = null;
    private _scenarioFrames: (SpriteFrame | null)[] = [null, null, null, null];
    private _kibbitzBreakFrames: (SpriteFrame | null)[] = [];
    private _breaking = false;
    private _breakIdx = 0;
    private _breakAcc = 0;
    private _preHitVel: Vec2 | null = null;
    private _preHitCoin: Node | null = null;

    public init(biome: 'castle' | 'jungle' | 'volcano', radius: number, gl?: GameLogic | null): void {
        this.biome = biome;
        this.radius = Math.max(24, radius);
        this._gl = gl ?? null;
        this._hp = 2;
        this._breaking = false;

        const size = this.radius * 2;
        const ut = this.node.getComponent(UITransform) ?? this.node.addComponent(UITransform);
        ut.setContentSize(size, size);

        // Physics: static circle collider so coins rebound cleanly on Hit 1
        const rb = this.node.getComponent(RigidBody2D) ?? this.node.addComponent(RigidBody2D);
        rb.type = ERigidBody2DType.Static;
        rb.enabledContactListener = true;
        const cc = this.node.getComponent(CircleCollider2D) ?? this.node.addComponent(CircleCollider2D);
        cc.radius = this.radius * 0.90;
        cc.restitution = 0.72;
        cc.apply();
        cc.on(Contact2DType.BEGIN_CONTACT, this._onContact, this);

        // Standard 5-step feathered contact drop shadow
        const shadow = new Node('CrateShadow');
        shadow.layer = this.node.layer;
        this.node.addChild(shadow);
        shadow.addComponent(UITransform).setContentSize(size * 1.45, size * 1.45);
        const sg = shadow.addComponent(Graphics);
        const steps: [number, number][] = [[1.18, 12], [1.08, 22], [0.98, 34], [0.86, 48], [0.72, 60]];
        for (const [s, a] of steps) {
            sg.fillColor = new Color(10, 8, 6, a);
            sg.ellipse(3, -5, this.radius * s, this.radius * s * 0.86);
            sg.fill();
        }
        this._shadowNode = shadow;

        // Procedural fallback while sprites load
        const art = new Node('CrateArt');
        art.layer = this.node.layer;
        this.node.addChild(art);
        art.addComponent(UITransform).setContentSize(size * 1.08, size * 1.08);
        const fallback = art.addComponent(Graphics);
        fallback.fillColor = new Color(156, 104, 54, 255);
        fallback.roundRect(-this.radius, -this.radius, size, size, 6);
        fallback.fill();
        fallback.strokeColor = new Color(56, 34, 16, 255);
        fallback.lineWidth = 2.5;
        fallback.roundRect(-this.radius, -this.radius, size, size, 6);
        fallback.stroke();

        const spNode = new Node('CrateSprite');
        spNode.layer = this.node.layer;
        this.node.addChild(spNode);
        spNode.addComponent(UITransform).setContentSize(size * 1.24, size * 1.24);
        const sp = spNode.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        this._sprite = sp;

        const crackNode = new Node('CrateCrack');
        crackNode.layer = this.node.layer;
        this.node.addChild(crackNode);
        crackNode.addComponent(UITransform).setContentSize(size, size);
        this._crackGfx = crackNode.addComponent(Graphics);

        // Load approved Scenario AI 4-frame sequence (intact, cracked, burst, debris)
        for (let i = 0; i < 4; i++) {
            const idx = i;
            resources.load(`textures/obstacles/crate_${idx}/spriteFrame`, SpriteFrame, (err, sf) => {
                if (!err && sf) {
                    this._scenarioFrames[idx] = sf;
                    if (idx === 0 && this._hp === 2 && !this._breaking && sp.isValid) {
                        sp.spriteFrame = sf;
                        if (fallback.isValid) fallback.clear();
                    }
                }
            });
        }
        // Fallback: kibbitz tileset crate & 6-frame break sequence
        const texBiome = biome === 'volcano' ? 'castle' : biome;
        resources.load(`textures/tileset/${texBiome}/crate/spriteFrame`, SpriteFrame, (err, sf) => {
            if (!err && sf && sp.isValid && !sp.spriteFrame) {
                sp.spriteFrame = sf;
                if (fallback.isValid) fallback.clear();
            }
        });
        this._kibbitzBreakFrames = new Array(6).fill(null);
        for (let i = 0; i < 6; i++) {
            const idx = i;
            resources.load(`textures/tileset/${texBiome}/crate-break-0${idx}/spriteFrame`, SpriteFrame, (err, sf) => {
                if (!err && sf) this._kibbitzBreakFrames[idx] = sf;
            });
        }
    }

    /** External chain damage from an adjacent Ember Barrel explosion. */
    public takeExplosionDamage(): void {
        if (this._breaking) return;
        this._hp = 1; // Ensure blast shatters or cracks decisively
        this._takeHit(null, true);
    }

    private _onContact(_self: Collider2D, other: Collider2D, _contact: IPhysics2DContact | null): void {
        if (this._breaking) return;
        const coin = other?.node;
        if (!coin?.isValid || !coin.getComponent(CoinController)) return;
        const now = performance.now();
        if (now - this._lastHitTime < 140) return;
        this._lastHitTime = now;

        const isDogeHeavy = VaultProgress.load().equippedId === 'doge';
        const willBreak = this._hp <= 1 || isDogeHeavy;
        if (willBreak) {
            // Capture pre-contact velocity so coin plows cleanly through without bouncing backward
            const rb = coin.getComponent(RigidBody2D);
            if (rb) {
                this._preHitVel = rb.linearVelocity.clone();
                this._preHitCoin = coin;
            }
        }
        this._takeHit(coin, isDogeHeavy);
    }

    private _takeHit(coin: Node | null, heavyOneShot: boolean): void {
        this._hp = heavyOneShot ? 0 : this._hp - 1;
        SoundManager.instance?.playCollisionWall();
        Haptics.hit(this._hp <= 0 ? 0.78 : 0.45);

        if (this._hp >= 1) {
            // Hit 1: Cracked visual state + 4 wood-splinter particles
            if (this._sprite?.isValid) {
                const cracked = this._scenarioFrames[1] ?? this._kibbitzBreakFrames[0];
                if (cracked) this._sprite.spriteFrame = cracked;
                else this._sprite.color = new Color(224, 188, 152, 255);
            }
            if (!this._scenarioFrames[1] && this._crackGfx?.isValid) {
                const g = this._crackGfx;
                const r = this.radius * 0.72;
                g.clear();
                g.strokeColor = new Color(28, 18, 12, 220);
                g.lineWidth = 2.4;
                g.moveTo(-r * 0.5, r * 0.6);
                g.lineTo(-r * 0.1, r * 0.1);
                g.lineTo(r * 0.45, -r * 0.4);
                g.moveTo(-r * 0.1, r * 0.1);
                g.lineTo(-r * 0.55, -r * 0.35);
                g.stroke();
            }
            const p = this.node.position.clone();
            Tween.stopAllByTarget(this.node);
            tween(this.node)
                .to(0.035, { position: new Vec3(p.x + 4, p.y - 2, p.z) })
                .to(0.035, { position: new Vec3(p.x - 4, p.y + 2, p.z) })
                .to(0.04, { position: p })
                .start();
            this._spawnSplinters(4, 0.45);
            return;
        }

        // Hit 2 (or DOGE BULLION 1-hit): Shatter & plow through!
        this._breaking = true;
        this._breakIdx = 0;
        this._breakAcc = 0;

        // Immediately disable collider so coin plows through
        const cc = this.node.getComponent(CircleCollider2D);
        if (cc) cc.enabled = false;
        const rb = this.node.getComponent(RigidBody2D);
        if (rb) rb.enabled = false;
        if (this._shadowNode?.isValid) this._shadowNode.active = false;
        if (this._crackGfx?.isValid) this._crackGfx.clear();

        // Restore plowing momentum (85% retained) on next micro-tick after Box2D contact
        if (this._preHitCoin?.isValid && this._preHitVel) {
            const c = this._preHitCoin;
            const v = this._preHitVel.clone();
            this.scheduleOnce(() => {
                const crb = c?.isValid ? c.getComponent(RigidBody2D) : null;
                if (crb && v.length() > 1) {
                    crb.linearVelocity = new Vec2(v.x * 0.85, v.y * 0.85);
                }
            }, 0);
        }

        // 30ms hit-stop + 4px screen shake + +10 bonus points
        this._gl?.onDestructibleBreak('crate', this.node.position.clone(), 10);

        if (this._sprite?.isValid) {
            const burst = this._scenarioFrames[2] ?? this._kibbitzBreakFrames[1];
            if (burst) this._sprite.spriteFrame = burst;
            this._sprite.node.setScale(1.18, 1.18, 1);
            const op = this._sprite.node.getComponent(UIOpacity) ?? this._sprite.node.addComponent(UIOpacity);
            op.opacity = 255;
            tween(this._sprite.node).to(0.55, { scale: new Vec3(1.38, 1.38, 1) }, { easing: 'quadOut' }).start();
            tween(op).delay(0.32).to(0.36, { opacity: 0 }).start();
        }
        this._spawnSplinters(10, 0.72);
    }

    protected update(dt: number): void {
        if (!this._breaking) return;
        this._breakAcc += Math.min(dt, 0.05);
        const frameDur = 1 / 10;
        if (this._breakAcc < frameDur) return;
        this._breakAcc -= frameDur;
        this._breakIdx++;
        if (this._breakIdx === 2 && this._sprite?.isValid && this._scenarioFrames[3]) {
            this._sprite.spriteFrame = this._scenarioFrames[3];
        } else if (!this._scenarioFrames[2] && this._sprite?.isValid && this._kibbitzBreakFrames[this._breakIdx]) {
            this._sprite.spriteFrame = this._kibbitzBreakFrames[this._breakIdx];
        }
        if (this._breakIdx >= 7) {
            if (this.node?.isValid) this.node.destroy();
        }
    }

    private _spawnSplinters(count: number, maxDur = 0.68): void {
        const parent = this.node.parent;
        if (!parent?.isValid) return;
        const origin = this.node.position;
        const dur = Math.min(0.75, maxDur);
        for (let i = 0; i < count; i++) {
            const p = new Node('WoodSplinter');
            p.layer = this.node.layer;
            parent.addChild(p);
            p.setPosition(origin.x, origin.y, 0);
            p.addComponent(UITransform).setContentSize(14, 6);
            const g = p.addComponent(Graphics);
            g.fillColor = i % 2 === 0 ? new Color(188, 128, 68, 255) : new Color(128, 82, 38, 255);
            g.rect(-6, -2.5, 12, 5);
            g.fill();
            const op = p.addComponent(UIOpacity);
            op.opacity = 240;
            const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
            const dist = 28 + Math.random() * 48;
            const endPos = new Vec3(origin.x + Math.cos(ang) * dist, origin.y + Math.sin(ang) * dist, 0);
            p.angle = Math.random() * 360;
            tween(p)
                .to(dur, { position: endPos, angle: p.angle + (Math.random() > 0.5 ? 180 : -180) }, { easing: 'quadOut' })
                .start();
            tween(op)
                .delay(dur * 0.4)
                .to(dur * 0.6, { opacity: 0 })
                .call(() => { if (p.isValid) p.destroy(); })
                .start();
        }
    }
}
