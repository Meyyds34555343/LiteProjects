import {
    _decorator, CircleCollider2D, Collider2D, Color, Component, Contact2DType,
    ERigidBody2DType, Graphics, IPhysics2DContact, Node, resources, RigidBody2D,
    Sprite, SpriteFrame, tween, UIOpacity, UITransform, Vec2, Vec3,
} from 'cc';
import { SoundManager } from '../SoundManager';
import { Haptics } from '../UI/Haptics';
import { CoinController } from '../CoinController';
import { MemeChainLink } from '../Meme/MemeChainLink';
import type { GameLogic } from '../GameLogic';

const { ccclass } = _decorator;

/**
 * 1-HP Fragile Crystal (Scenario AI art):
 *  - Sensor collider so it shatters cleanly on first contact with 0.95 velocity retention.
 *  - Extends the active CHAIN combo window & awards a crisp crystal shatter VFX (debris fades <= 0.8s).
 */
@ccclass('CrystalObstacle')
export class CrystalObstacle extends Component {
    public radius: number = 32;

    private _gl: GameLogic | null = null;
    private _shattered = false;
    private _sprite: Sprite | null = null;
    private _shadowNode: Node | null = null;
    private _frames: (SpriteFrame | null)[] = [null, null, null, null];

    public init(radius: number, gl?: GameLogic | null): void {
        this.radius = Math.max(22, radius);
        this._gl = gl ?? null;
        this._shattered = false;
        const size = this.radius * 2;

        const ut = this.node.getComponent(UITransform) ?? this.node.addComponent(UITransform);
        ut.setContentSize(size, size);

        // Sensor collider: zero bounce-back; coin passes straight through with 0.95 velocity retention
        const rb = this.node.getComponent(RigidBody2D) ?? this.node.addComponent(RigidBody2D);
        rb.type = ERigidBody2DType.Static;
        rb.enabledContactListener = true;
        const cc = this.node.getComponent(CircleCollider2D) ?? this.node.addComponent(CircleCollider2D);
        cc.sensor = true;
        cc.radius = this.radius * 0.92;
        cc.apply();
        cc.on(Contact2DType.BEGIN_CONTACT, this._onContact, this);

        // Standard 5-step contact drop shadow + soft cyan glow
        const shadow = new Node('CrystalShadow');
        shadow.layer = this.node.layer;
        this.node.addChild(shadow);
        shadow.addComponent(UITransform).setContentSize(size * 1.45, size * 1.45);
        const sg = shadow.addComponent(Graphics);
        sg.fillColor = new Color(56, 204, 255, 24);
        sg.circle(0, -2, this.radius * 1.22);
        sg.fill();
        const steps: [number, number][] = [[1.16, 12], [1.06, 22], [0.96, 34], [0.84, 46], [0.70, 58]];
        for (const [s, a] of steps) {
            sg.fillColor = new Color(10, 14, 22, a);
            sg.ellipse(3, -5, this.radius * s, this.radius * s * 0.86);
            sg.fill();
        }
        this._shadowNode = shadow;

        // Procedural fallback crystal
        const fbNode = new Node('CrystalFallback');
        fbNode.layer = this.node.layer;
        this.node.addChild(fbNode);
        fbNode.addComponent(UITransform).setContentSize(size, size);
        const fb = fbNode.addComponent(Graphics);
        fb.fillColor = new Color(56, 198, 255, 235);
        fb.moveTo(0, this.radius);
        fb.lineTo(this.radius * 0.72, 0);
        fb.lineTo(0, -this.radius * 0.88);
        fb.lineTo(-this.radius * 0.72, 0);
        fb.close();
        fb.fill();

        const spNode = new Node('CrystalSprite');
        spNode.layer = this.node.layer;
        this.node.addChild(spNode);
        spNode.addComponent(UITransform).setContentSize(size * 1.28, size * 1.28);
        const sp = spNode.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        this._sprite = sp;

        for (let i = 0; i < 4; i++) {
            const idx = i;
            resources.load(`textures/obstacles/crystal_${idx}/spriteFrame`, SpriteFrame, (err, sf) => {
                if (!err && sf) {
                    this._frames[idx] = sf;
                    if (idx === 0 && !this._shattered && sp.isValid) {
                        sp.spriteFrame = sf;
                        if (fb.isValid) fb.clear();
                    }
                }
            });
        }
    }

    public takeExplosionDamage(): void {
        if (this._shattered) return;
        this._shatter(null);
    }

    private _onContact(_self: Collider2D, other: Collider2D, _contact: IPhysics2DContact | null): void {
        if (this._shattered) return;
        const coin = other?.node;
        if (!coin?.isValid || !coin.getComponent(CoinController)) return;
        this._shatter(coin);
    }

    private _shatter(coin: Node | null): void {
        if (this._shattered || !this.node?.isValid) return;
        this._shattered = true;

        const cc = this.node.getComponent(CircleCollider2D);
        if (cc) cc.enabled = false;
        const rb = this.node.getComponent(RigidBody2D);
        if (rb) rb.enabled = false;
        if (this._shadowNode?.isValid) this._shadowNode.active = false;

        // Minimal speed loss: retain 95% of coin velocity
        const crb = coin?.isValid ? coin.getComponent(RigidBody2D) : null;
        if (crb) {
            const v = crb.linearVelocity;
            crb.linearVelocity = new Vec2(v.x * 0.95, v.y * 0.95);
        }

        // Extend active CHAIN combo window
        MemeChainLink.instance?.setBoostMultiplier(1.30);
        SoundManager.instance?.playCollisionCoin(1.45);
        Haptics.tap();
        this._gl?.onDestructibleBreak('crystal', this.node.position.clone(), 5);

        this._spawnShards();
        if (this._sprite?.isValid) {
            const sp = this._sprite;
            const op = sp.node.getComponent(UIOpacity) ?? sp.node.addComponent(UIOpacity);
            op.opacity = 255;
            if (this._frames[2]) sp.spriteFrame = this._frames[2];
            sp.node.setScale(1.12, 1.12, 1);
            tween(sp.node).to(0.24, { scale: new Vec3(1.48, 1.48, 1) }, { easing: 'quadOut' }).start();
            this.scheduleOnce(() => {
                if (sp.isValid && this._frames[3]) sp.spriteFrame = this._frames[3];
            }, 0.18);
            tween(op)
                .delay(0.24)
                .to(0.36, { opacity: 0 })
                .call(() => { if (this.node?.isValid) this.node.destroy(); })
                .start();
        } else {
            this.scheduleOnce(() => { if (this.node?.isValid) this.node.destroy(); }, 0.35);
        }
    }

    private _spawnShards(): void {
        const parent = this.node.parent;
        if (!parent?.isValid) return;
        const origin = this.node.position;
        for (let i = 0; i < 8; i++) {
            const s = new Node('CrystalShard');
            s.layer = this.node.layer;
            parent.addChild(s);
            s.setPosition(origin.x, origin.y, 0);
            s.addComponent(UITransform).setContentSize(12, 6);
            const g = s.addComponent(Graphics);
            g.fillColor = i % 2 === 0 ? new Color(110, 232, 255, 255) : new Color(224, 248, 255, 255);
            g.moveTo(6, 0);
            g.lineTo(0, 3);
            g.lineTo(-6, 0);
            g.lineTo(0, -3);
            g.close();
            g.fill();
            const op = s.addComponent(UIOpacity);
            op.opacity = 255;
            const ang = (Math.PI * 2 * i) / 8 + (Math.random() - 0.5) * 0.4;
            const dist = 30 + Math.random() * 44;
            s.angle = (ang * 180) / Math.PI;
            tween(s).to(0.55, { position: new Vec3(origin.x + Math.cos(ang) * dist, origin.y + Math.sin(ang) * dist, 0) }, { easing: 'quadOut' }).start();
            tween(op).delay(0.22).to(0.36, { opacity: 0 }).call(() => { if (s.isValid) s.destroy(); }).start();
        }
    }
}
