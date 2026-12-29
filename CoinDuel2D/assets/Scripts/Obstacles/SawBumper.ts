import {
    _decorator, CircleCollider2D, Collider2D, Color, Component, Contact2DType,
    ERigidBody2DType, Graphics, IPhysics2DContact, Node, resources, RigidBody2D,
    Sprite, SpriteFrame, tween, UIOpacity, UITransform, Vec2, Vec3,
} from 'cc';
import { SoundManager } from '../SoundManager';
import { Haptics } from '../UI/Haptics';
import { CoinController } from '../CoinController';

const { ccclass } = _decorator;

/**
 * Spinning Saw / Spike Bumper from the kibbitz tileset:
 *  - Animates saw-00..05 at 12 FPS + continuous rotation.
 *  - Deflects colliding coins at boosted speed (~1.18x) with metallic sparks.
 */
@ccclass('SawBumper')
export class SawBumper extends Component {
    public biome: 'castle' | 'jungle' | 'volcano' = 'castle';
    public radius: number = 34;

    private _frames: (SpriteFrame | null)[] = [];
    private _sprite: Sprite | null = null;
    private _artNode: Node | null = null;
    private _frameIdx = 0;
    private _frameAcc = 0;
    private _lastKickMap = new WeakMap<Node, number>();

    public init(biome: 'castle' | 'jungle' | 'volcano', radius: number): void {
        this.biome = biome;
        this.radius = Math.max(24, radius);
        const size = this.radius * 2;

        const ut = this.node.getComponent(UITransform) ?? this.node.addComponent(UITransform);
        ut.setContentSize(size, size);

        const rb = this.node.getComponent(RigidBody2D) ?? this.node.addComponent(RigidBody2D);
        rb.type = ERigidBody2DType.Static;
        rb.enabledContactListener = true;
        const cc = this.node.getComponent(CircleCollider2D) ?? this.node.addComponent(CircleCollider2D);
        cc.radius = this.radius * 0.94;
        cc.restitution = 1.25;
        cc.apply();
        cc.on(Contact2DType.BEGIN_CONTACT, this._onContact, this);

        // Contact drop shadow
        const shadow = new Node('SawShadow');
        shadow.layer = this.node.layer;
        this.node.addChild(shadow);
        shadow.addComponent(UITransform).setContentSize(size * 1.4, size * 1.4);
        const sg = shadow.addComponent(Graphics);
        const steps: [number, number][] = [[1.14, 18], [1.02, 32], [0.9, 46], [0.76, 56]];
        for (const [s, a] of steps) {
            sg.fillColor = new Color(10, 10, 14, a);
            sg.ellipse(3, -5, this.radius * s, this.radius * s * 0.9);
            sg.fill();
        }

        // Rotating saw node
        const art = new Node('SawArt');
        art.layer = this.node.layer;
        this.node.addChild(art);
        art.addComponent(UITransform).setContentSize(size * 1.12, size * 1.12);
        this._artNode = art;

        // Procedural fallback steel gear
        const fb = art.addComponent(Graphics);
        fb.fillColor = new Color(168, 178, 194, 255);
        fb.circle(0, 0, this.radius * 0.85);
        fb.fill();
        fb.strokeColor = new Color(36, 42, 54, 255);
        fb.lineWidth = 3;
        fb.circle(0, 0, this.radius * 0.85);
        fb.stroke();

        const spNode = new Node('SawSprite');
        spNode.layer = this.node.layer;
        art.addChild(spNode);
        spNode.addComponent(UITransform).setContentSize(size * 1.14, size * 1.14);
        const sp = spNode.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        this._sprite = sp;

        const texBiome = biome === 'volcano' ? 'castle' : biome;
        this._frames = new Array(6).fill(null);
        for (let i = 0; i < 6; i++) {
            const idx = i;
            resources.load(`textures/tileset/${texBiome}/saw-0${idx}/spriteFrame`, SpriteFrame, (err, sf) => {
                if (!err && sf) {
                    this._frames[idx] = sf;
                    if (idx === 0 && sp.isValid) {
                        sp.spriteFrame = sf;
                        if (fb.isValid) fb.clear();
                    }
                }
            });
        }
    }

    protected update(dt: number): void {
        const safeDt = Math.min(dt, 0.05);
        if (this._artNode?.isValid) {
            this._artNode.angle -= 180 * safeDt;
        }
        this._frameAcc += safeDt;
        if (this._frameAcc >= 1 / 12) {
            this._frameAcc -= 1 / 12;
            this._frameIdx = (this._frameIdx + 1) % 6;
            const sf = this._frames[this._frameIdx];
            if (sf && this._sprite?.isValid) this._sprite.spriteFrame = sf;
        }
    }

    private _onContact(_self: Collider2D, other: Collider2D, _contact: IPhysics2DContact | null): void {
        const coin = other?.node;
        if (!coin?.isValid || !coin.getComponent(CoinController)) return;
        const now = performance.now();
        if (now - (this._lastKickMap.get(coin) ?? 0) < 90) return;
        this._lastKickMap.set(coin, now);

        const rb = coin.getComponent(RigidBody2D);
        if (rb) {
            const dx = coin.position.x - this.node.position.x;
            const dy = coin.position.y - this.node.position.y;
            const dist = Math.hypot(dx, dy) || 1;
            const nx = dx / dist;
            const ny = dy / dist;
            const cur = rb.linearVelocity;
            const speed = Math.min(58, Math.max(18, Math.hypot(cur.x, cur.y) * 1.18));
            // Schedule on next micro-tick after Box2D resolves contact impulse
            this.scheduleOnce(() => {
                if (!rb.isValid) return;
                const v = rb.linearVelocity;
                const vLen = Math.hypot(v.x, v.y);
                if (vLen > 0.5) {
                    const scale = Math.min(58, Math.max(speed, vLen * 1.15)) / vLen;
                    rb.linearVelocity = new Vec2(v.x * scale, v.y * scale);
                } else {
                    rb.linearVelocity = new Vec2(nx * speed, ny * speed);
                }
            }, 0);
        }

        SoundManager.instance?.playCollisionWall();
        Haptics.hit(0.65);
        this._spawnSparks(
            (coin.position.x + this.node.position.x) * 0.5,
            (coin.position.y + this.node.position.y) * 0.5,
        );
    }

    private _spawnSparks(x: number, y: number): void {
        const parent = this.node.parent;
        if (!parent?.isValid) return;
        for (let i = 0; i < 8; i++) {
            const sp = new Node('MetalSpark');
            sp.layer = this.node.layer;
            parent.addChild(sp);
            sp.setPosition(x, y, 0);
            sp.addComponent(UITransform).setContentSize(14, 4);
            const g = sp.addComponent(Graphics);
            g.fillColor = i % 2 === 0 ? new Color(254, 240, 138, 255) : new Color(255, 255, 255, 255);
            g.roundRect(-6, -1.5, 12, 3, 1.5);
            g.fill();
            const op = sp.addComponent(UIOpacity);
            op.opacity = 255;
            const ang = (Math.PI * 2 * i) / 8 + (Math.random() - 0.5) * 0.45;
            const dist = 26 + Math.random() * 34;
            sp.angle = (ang * 180) / Math.PI;
            tween(sp)
                .to(0.20, { position: new Vec3(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, 0) }, { easing: 'quadOut' })
                .start();
            tween(op)
                .delay(0.06)
                .to(0.14, { opacity: 0 })
                .call(() => { if (sp.isValid) sp.destroy(); })
                .start();
        }
    }
}
