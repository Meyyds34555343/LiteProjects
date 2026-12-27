import { Node, Sprite, SpriteFrame, Texture2D, UITransform, resources } from 'cc';

/**
 * Loads the hand-drawn kid crayon art (Resources/textures/kid/*) with a safe fallback:
 * 1) `<path>/spriteFrame`, 2) `<path>/texture` wrapped into a SpriteFrame,
 * 3) otherwise `onMissing()` so callers keep their procedural crayon Graphics.
 * Frames are cached so every obstacle shares one texture.
 */
export class KidArt {
    public static readonly TABLE = 'textures/kid/kid_table_paper';
    public static readonly BLOCKER = 'textures/kid/kid_blocker_tree';
    public static readonly MUD = 'textures/kid/kid_mud_puddle';
    public static readonly SLIDE = 'textures/kid/kid_slide_road';
    public static readonly BOMB = 'textures/kid/kid_bomb';
    public static readonly FIRE = 'textures/kid/kid_dragon_fire';
    public static readonly THUNDER = 'textures/kid/kid_thunder_cloud';

    private static readonly _cache = new Map<string, SpriteFrame | null>();
    private static readonly _waiting = new Map<string, ((sf: SpriteFrame | null) => void)[]>();

    public static loadFrame(path: string, cb: (sf: SpriteFrame | null) => void): void {
        if (KidArt._cache.has(path)) {
            cb(KidArt._cache.get(path) ?? null);
            return;
        }
        const queue = KidArt._waiting.get(path);
        if (queue) {
            queue.push(cb);
            return;
        }
        KidArt._waiting.set(path, [cb]);
        const done = (sf: SpriteFrame | null) => {
            KidArt._cache.set(path, sf);
            const list = KidArt._waiting.get(path) ?? [];
            KidArt._waiting.delete(path);
            for (const fn of list) fn(sf);
        };
        resources.load(`${path}/spriteFrame`, SpriteFrame, (err, sf) => {
            if (!err && sf) {
                done(sf);
                return;
            }
            resources.load(`${path}/texture`, Texture2D, (err2, tex) => {
                if (!err2 && tex) {
                    const frame = new SpriteFrame();
                    frame.texture = tex;
                    done(frame);
                } else {
                    done(null);
                }
            });
        });
    }

    /**
     * Add (or reuse) a child Sprite named `name` under `host`, sized `w x h`.
     * `onReady` fires once the art is visible; `onMissing` if the asset is unavailable.
     */
    public static attach(
        host: Node,
        path: string,
        w: number,
        h: number,
        onReady?: () => void,
        onMissing?: () => void,
        name = 'KidArt',
    ): void {
        if (!host?.isValid) return;
        KidArt.loadFrame(path, (sf) => {
            if (!host.isValid) return;
            if (!sf) {
                onMissing?.();
                return;
            }
            let n = host.getChildByName(name);
            if (!n) {
                n = new Node(name);
                n.layer = host.layer;
                host.addChild(n);
                n.addComponent(UITransform);
            }
            n.getComponent(UITransform)!.setContentSize(w, h);
            const sp = n.getComponent(Sprite) ?? n.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            sp.type = Sprite.Type.SIMPLE;
            sp.spriteFrame = sf;
            onReady?.();
        });
    }
}
