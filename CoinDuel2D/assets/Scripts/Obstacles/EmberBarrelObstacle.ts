import {
    _decorator, CircleCollider2D, Collider2D, Color, Component, Contact2DType,
    ERigidBody2DType, Graphics, IPhysics2DContact, Node, resources, RigidBody2D,
    Sprite, SpriteFrame, tween, UIOpacity, UITransform, Vec2, Vec3,
} from 'cc';
import { SoundManager } from '../SoundManager';
import { Haptics } from '../UI/Haptics';
import { CoinController } from '../CoinController';
import { FireTrailVfx } from './FireTrailVfx';
import { CrateObstacle } from './CrateObstacle';
import { CrystalObstacle } from './CrystalObstacle';
import type { GameLogic } from '../GameLogic';

const { ccclass } = _decorator;

/**
 * 1-HP Explosive Ember Barrel (Scenario AI art + kibbitz fallback):
 *  - Explodes on first contact with a 1.5-cell radial shockwave (~195px).
 *  - Blasts nearby coins outward and applies pooled FireTrailVfx to affected coins.
 *  - Triggers chain damage to adjacent Crates, Ember Barrels, and Crystals.
 *  - All debris fades cleanly within 0.8s.
 */
@ccclass('EmberBarrelObstacle')
export class EmberBarrelObstacle extends Component {
    public radius: number = 34;

    private _gl: GameLogic | null = null;
    private _exploded = false;
    private _sprite: Sprite | null = null;
    private _shadowNode: Node | null = null;
    private _frames: (SpriteFrame | null)[] = [null, null, null, null];

    public init(radius: number, gl?: GameLogic | null): void {
        this.radius = Math.max(24, radius);
        this._gl = gl ?? null;
        this._exploded = false;
        const size = this.radius * 2;

        const ut = this.node.getComponent(UITransform) ?? this.node.addComponent(UITransform);
        ut.setContentSize(size, size);

        const rb = this.node.getComponent(RigidBody2D) ?? this.node.addComponent(RigidBody2D);
        rb.type = ERigidBody2DType.Static;
        rb.enabledContactListener = true;
        const cc = this.node.getComponent(CircleCollider2D) ?? this.node.addComponent(CircleCollider2D);
        cc.radius = this.radius * 0.90;
        cc.restitution = 0.65;
        cc.apply();
        cc.on(Contact2DType.BEGIN_CONTACT, this._onContact, this);

        // Standard 5-step contact drop shadow + subtle warm molten glow under barrel
        const shadow = new Node('BarrelShadow');
        shadow.layer = this.node.layer;
        this.node.addChild(shadow);
        shadow.addComponent(UITransform).setContentSize(size * 1.5, size * 1.5);
        const sg = shadow.addComponent(Graphics);
        sg.fillColor = new Color(255, 110, 24, 26);
        sg.circle(0, -2, this.radius * 1.28);
        sg.fill();
        const steps: [number, number][] = [[1.18, 12], [1.08, 22], [0.98, 34], [0.86, 48], [0.72, 60]];
        for (const [s, a] of steps) {
            sg.fillColor = new Color(10, 8, 6, a);
            sg.ellipse(3, -5, this.radius * s, this.radius * s * 0.86);
            sg.fill();
        }
        this._shadowNode = shadow;

        // Procedural fallback
        const fbNode = new Node('BarrelFallback');
        fbNode.layer = this.node.layer;
        this.node.addChild(fbNode);
        fbNode.addComponent(UITransform).setContentSize(size, size);
        const fb = fbNode.addComponent(Graphics);
        fb.fillColor = new Color(148, 72, 34, 255);
        fb.circle(0, 0, this.radius * 0.9);
        fb.fill();
        fb.fillColor = new Color(255, 136, 32, 230);
        fb.circle(0, 0, this.radius * 0.42);
        fb.fill();

        const spNode = new Node('BarrelSprite');
        spNode.layer = this.node.layer;
        this.node.addChild(spNode);
        spNode.addComponent(UITransform).setContentSize(size * 1.26, size * 1.26);
        const sp = spNode.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        this._sprite = sp;

        for (let i = 0; i < 4; i++) {
            const idx = i;
            resources.load(`textures/obstacles/ember_barrel_${idx}/spriteFrame`, SpriteFrame, (err, sf) => {
                if (!err && sf) {
                    this._frames[idx] = sf;
                    if (idx === 0 && !this._exploded && sp.isValid) {
                        sp.spriteFrame = sf;
                        if (fb.isValid) fb.clear();
                    }
                }
            });
        }
    }

    public takeExplosionDamage(): void {
        if (this._exploded) return;
        this.scheduleOnce(() => this._explode(), 0.08);
    }

    private _onContact(_self: Collider2D, other: Collider2D, _contact: IPhysics2DContact | null): void {
        if (this._exploded) return;
        if (!other?.node?.getComponent(CoinController)) return;
        this._explode();
    }

    private _explode(): void {
        if (this._exploded || !this.node?.isValid) return;
        this._exploded = true;

        // Immediately remove collider so no further physics hang occurs
        const cc = this.node.getComponent(CircleCollider2D);
        if (cc) cc.enabled = false;
        const rb = this.node.getComponent(RigidBody2D);
        if (rb) rb.enabled = false;
        if (this._shadowNode?.isValid) this._shadowNode.active = false;

        SoundManager.instance?.playSecondaryCollision(1.15);
        Haptics.hit(0.9);
        const origin = this.node.position.clone();
        const blastR = Math.max(165, (this._gl?.tableWidth ?? 1120) / 8 * 1.5); // 1.5-cell radius

        // Blast nearby coins outward + ignite pooled fire trail
        const coinGroup = this._gl?.coinGroup;
        if (coinGroup?.isValid) {
            for (const coin of coinGroup.children) {
                if (!coin?.isValid || !coin.active || !coin.getComponent(CoinController)) continue;
                const dx = coin.position.x - origin.x;
                const dy = coin.position.y - origin.y;
                const dist = Math.hypot(dx, dy);
                if (dist > blastR) continue;
                const crb = coin.getComponent(RigidBody2D);
                if (crb) {
                    const nx = dist > 1 ? dx / dist : 1;
                    const ny = dist > 1 ? dy / dist : 0;
                    const power = 22 * (1 - (dist / blastR) * 0.55);
                    const cur = crb.linearVelocity;
                    crb.linearVelocity = new Vec2(cur.x + nx * power, cur.y + ny * power);
                }
                FireTrailVfx.ignite(coin, 2.5);
            }
        }

        // Chain damage to adjacent destructible crates / ember barrels / crystals
        const parent = this.node.parent;
        if (parent?.isValid) {
            for (const sib of parent.children) {
                if (!sib?.isValid || sib === this.node) continue;
                if (Math.hypot(sib.position.x - origin.x, sib.position.y - origin.y) > blastR) continue;
                sib.getComponent(CrateObstacle)?.takeExplosionDamage();
                sib.getComponent(EmberBarrelObstacle)?.takeExplosionDamage();
                sib.getComponent(CrystalObstacle)?.takeExplosionDamage();
            }
        }

        this._gl?.onDestructibleBreak('ember_barrel', origin, 15);
        this._playShockwaveVfx(blastR);
    }

    private _playShockwaveVfx(blastR: number): void {
        const parent = this.node.parent;
        // Expanding radial fire shockwave ring
        if (parent?.isValid) {
            const ring = new Node('BarrelShockwave');
            ring.layer = this.node.layer;
            parent.addChild(ring);
            ring.setPosition(this.node.position);
            ring.addComponent(UITransform).setContentSize(blastR * 2, blastR * 2);
            const rg = ring.addComponent(Graphics);
            rg.strokeColor = new Color(255, 138, 36, 225);
            rg.lineWidth = 6;
            rg.circle(0, 0, blastR * 0.85);
            rg.stroke();
            rg.fillColor = new Color(255, 110, 24, 48);
            rg.circle(0, 0, blastR * 0.85);
            rg.fill();
            const rop = ring.addComponent(UIOpacity);
            rop.opacity = 240;
            ring.setScale(0.22, 0.22, 1);
            tween(ring).to(0.32, { scale: new Vec3(1.05, 1.05, 1) }, { easing: 'quadOut' }).start();
            tween(rop).delay(0.08).to(0.26, { opacity: 0 }).call(() => { if (ring.isValid) ring.destroy(); }).start();
        }

        // Play Scenario AI explosion -> embers frames and fade out cleanly inside 0.72s
        if (this._sprite?.isValid) {
            const sp = this._sprite;
            const op = sp.node.getComponent(UIOpacity) ?? sp.node.addComponent(UIOpacity);
            op.opacity = 255;
            if (this._frames[2]) sp.spriteFrame = this._frames[2];
            sp.node.setScale(1.15, 1.15, 1);
            tween(sp.node).to(0.24, { scale: new Vec3(1.65, 1.65, 1) }, { easing: 'quadOut' }).start();
            this.scheduleOnce(() => {
                if (sp.isValid && this._frames[3]) sp.spriteFrame = this._frames[3];
            }, 0.22);
            tween(op)
                .delay(0.30)
                .to(0.42, { opacity: 0 })
                .call(() => { if (this.node?.isValid) this.node.destroy(); })
                .start();
        } else {
            this.scheduleOnce(() => { if (this.node?.isValid) this.node.destroy(); }, 0.35);
        }
    }
}
