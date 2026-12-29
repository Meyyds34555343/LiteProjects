import {
    _decorator, Collider2D, Color, Component, Contact2DType, Graphics,
    IPhysics2DContact, Node, resources, RigidBody2D, Sprite, SpriteFrame,
    tween, UIOpacity, UITransform, Vec3,
} from 'cc';

const { ccclass } = _decorator;

/**
 * Attached to a coin when it rolls over a Lava Grate / Fire Brazier:
 *  - Emits glowing ember trail particles while moving (~2.5s duration).
 *  - Triggers an animated ember burst on its next coin/wall collision.
 */
@ccclass('FireTrailVfx')
export class FireTrailVfx extends Component {
    private _ttl = 0;
    private _emitAcc = 0;
    private _burstArmed = false;
    private static _sparkFrames: (SpriteFrame | null)[] | null = null;

    public static ignite(coin: Node, duration = 2.5): void {
        if (!coin?.isValid) return;
        const comp = coin.getComponent(FireTrailVfx) ?? coin.addComponent(FireTrailVfx);
        comp._ttl = Math.max(comp._ttl, duration);
        comp._burstArmed = true;
        FireTrailVfx._preloadSparks();
    }

    private static _preloadSparks(): void {
        if (FireTrailVfx._sparkFrames) return;
        FireTrailVfx._sparkFrames = new Array(6).fill(null);
        for (let i = 0; i < 6; i++) {
            const idx = i;
            resources.load(`textures/tileset/volcano/ember-spark-0${idx}/spriteFrame`, SpriteFrame, (err, sf) => {
                if (!err && sf && FireTrailVfx._sparkFrames) FireTrailVfx._sparkFrames[idx] = sf;
            });
        }
    }

    protected onEnable(): void {
        const col = this.node.getComponent(Collider2D);
        col?.on(Contact2DType.BEGIN_CONTACT, this._onContact, this);
    }

    protected onDisable(): void {
        const col = this.node.getComponent(Collider2D);
        col?.off(Contact2DType.BEGIN_CONTACT, this._onContact, this);
    }

    private _onContact(_self: Collider2D, _other: Collider2D, _contact: IPhysics2DContact | null): void {
        if (!this._burstArmed || this._ttl <= 0) return;
        this._burstArmed = false;
        this._spawnEmberBurst();
    }

    protected update(dt: number): void {
        if (this._ttl <= 0) return;
        const safeDt = Math.min(dt, 0.05);
        this._ttl -= safeDt;
        const rb = this.node.getComponent(RigidBody2D);
        const speed = rb ? Math.hypot(rb.linearVelocity.x, rb.linearVelocity.y) : 0;
        if (speed < 1.2) return;

        this._emitAcc += safeDt;
        if (this._emitAcc >= 0.045) {
            this._emitAcc = 0;
            this._spawnEmberDot();
        }
    }

    private _spawnEmberDot(): void {
        const parent = this.node.parent;
        if (!parent?.isValid) return;
        const p = new Node('FireEmber');
        p.layer = this.node.layer;
        parent.addChild(p);
        p.setSiblingIndex(Math.max(0, this.node.getSiblingIndex()));
        const jitterX = (Math.random() - 0.5) * 18;
        const jitterY = (Math.random() - 0.5) * 18;
        p.setPosition(this.node.position.x + jitterX, this.node.position.y + jitterY, 0);
        const r = 4 + Math.random() * 4;
        p.addComponent(UITransform).setContentSize(r * 2.4, r * 2.4);
        const g = p.addComponent(Graphics);
        g.fillColor = Math.random() > 0.45 ? new Color(255, 132, 36, 230) : new Color(255, 208, 72, 235);
        g.circle(0, 0, r);
        g.fill();
        const op = p.addComponent(UIOpacity);
        op.opacity = 230;
        tween(p).to(0.28, { scale: new Vec3(0.25, 0.25, 1) }).start();
        tween(op).to(0.28, { opacity: 0 }).call(() => { if (p.isValid) p.destroy(); }).start();
    }

    private _spawnEmberBurst(): void {
        const parent = this.node.parent;
        if (!parent?.isValid) return;
        const origin = this.node.position;
        // Animated tileset ember spark sprite if loaded, plus crisp radial ember particles
        const sf = FireTrailVfx._sparkFrames?.[2] ?? FireTrailVfx._sparkFrames?.[0];
        if (sf) {
            const burst = new Node('EmberBurstSprite');
            burst.layer = this.node.layer;
            parent.addChild(burst);
            burst.setPosition(origin.x, origin.y, 0);
            burst.addComponent(UITransform).setContentSize(96, 96);
            const sp = burst.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            sp.spriteFrame = sf;
            const op = burst.addComponent(UIOpacity);
            op.opacity = 255;
            burst.setScale(0.6, 0.6, 1);
            tween(burst).to(0.24, { scale: new Vec3(1.25, 1.25, 1) }, { easing: 'quadOut' }).start();
            tween(op).delay(0.06).to(0.18, { opacity: 0 }).call(() => { if (burst.isValid) burst.destroy(); }).start();
        }
        for (let i = 0; i < 8; i++) {
            const e = new Node('EmberBurstDot');
            e.layer = this.node.layer;
            parent.addChild(e);
            e.setPosition(origin.x, origin.y, 0);
            e.addComponent(UITransform).setContentSize(10, 10);
            const g = e.addComponent(Graphics);
            g.fillColor = i % 2 === 0 ? new Color(255, 118, 28, 255) : new Color(255, 220, 88, 255);
            g.circle(0, 0, 3.8);
            g.fill();
            const op = e.addComponent(UIOpacity);
            op.opacity = 255;
            const ang = (Math.PI * 2 * i) / 8 + (Math.random() - 0.5) * 0.4;
            const dist = 28 + Math.random() * 28;
            tween(e).to(0.24, { position: new Vec3(origin.x + Math.cos(ang) * dist, origin.y + Math.sin(ang) * dist, 0) }, { easing: 'quadOut' }).start();
            tween(op).delay(0.06).to(0.18, { opacity: 0 }).call(() => { if (e.isValid) e.destroy(); }).start();
        }
    }
}
