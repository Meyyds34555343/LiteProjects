import { _decorator, BlockInputEvents, Color, Component, Graphics, Node, instantiate, Prefab, Label, Button, director, UITransform, Widget } from 'cc';
import { LevelManager } from '../LevelManager';
import { LevelData, LevelState } from '../LevelData';
import { DataProvider } from '../DataProvider';
import { UIStageItem } from '../UI/UIStageItem';
import { SoundManager } from '../SoundManager';
import { CampaignProgress } from '../Campaign/CampaignProgress';
import { CdnLevelSource } from '../Campaign/CdnLevelSource';
import { AssetSyncManager } from '../Meme/AssetSyncManager';
import { UITweens } from '../UI/UITweens';
import { GameMode, GameScene } from './GameScene';
import { ScreenFit } from '../UI/ScreenFit';
import { AndroidBack } from '../UI/AndroidBack';
import { HudSafeArea } from '../UI/HudSafeArea';
import { Haptics } from '../UI/Haptics';
import { StageExamplePlayer } from '../UI/StageExamplePlayer';
import { JuiceKit } from '../UI/JuiceKit';
import { SketchDraw, SKETCH_BLUE, SKETCH_GREEN, SKETCH_INK, SKETCH_PAPER, SKETCH_RED, SKETCH_YELLOW } from '../UI/SketchDraw';
import { ScLevelsShellUI } from '../UI/ScLevelsShellUI';
import { FintechTheme } from '../UI/FintechTheme';
import { MainScene } from './MainScene';
const { ccclass, property } = _decorator;

/**
 * Stage select (闖關模式).
 *
 * Responsibilities:
 *  - build the grid from `levels.json`
 *  - translate campaign progress (stars / best score) into lock states
 *  - reload states every time the scene is re-enabled (after a win / retry)
 *
 * Uses `UIStageItem` when present on the prefab, otherwise falls back to the
 * legacy `UILevelItem` / plain Label so old prefabs keep working.
 */
@ccclass('LevelsScene')
export class LevelsScene extends Component {
    @property(Prefab)
    levelButtonPrefab: Prefab = null!;

    @property(Button)
    backButton: Button = null!;

    @property(Node)
    levelsContainer: Node = null!;

    /**
     * Columns in the grid. The scroll content is 640px wide and each cell is
     * 160px, so 4 columns fill it exactly without horizontal scrolling.
     */
    @property
    public columns: number = 4;

    /** Horizontal / vertical spacing between stage buttons (prefab is 128x128). */
    @property
    public cellSpacingX: number = 160;
    @property
    public cellSpacingY: number = 168;

    private _levelFiles: string[] = [];
    private _items: Node[] = [];
    private _built = false;
    private _sync: AssetSyncManager | null = null;

    /** A stage fetch is in flight; extra taps must not start a second load. */
    private _loadingStage = false;
    private _guideBtn: Node | null = null;
    private _guideModal: Node | null = null;
    private _starBanner: Node | null = null;
    private _scLevelsShell: ScLevelsShellUI | null = null;

    private _loadLevelAndGo(levelFile: string, index: number): void {
        if (this._loadingStage || UITweens.isNavigating) return;
        // Campaign stages: unlock rule comes from saved stars, not raw index.
        const stageId = index + 1;
        if (!CampaignProgress.isUnlocked(stageId)) {
            return;
        }
        this._loadingStage = true;
        UITweens.squashStretch(this._items[index]);

        const go = (levelData: LevelData) => {
            if (!this.node?.isValid) return;
            LevelManager.setLevelList(this._levelFiles, index);
            LevelManager.setCurrent(levelData);
            GameScene.mode = GameMode.Level;
            GameScene.exampleStageMode = false;
            UITweens.coinWipe(this.node, () => director.loadScene('game'));
        };

        // CDN wins when the web editor has saved this stage (no rebuild needed).
        CdnLevelSource.load(stageId, (remote) => {
            if (remote) {
                go(remote);
                return;
            }
            const path = LevelManager.toDataPath(levelFile);
            DataProvider.loadJson(path, (err, data) => {
                if (err || !data) {
                    console.error(`Failed to load ${path}:`, err);
                    this._loadingStage = false;
                    return;
                }
                go(data as LevelData);
            });
        });
    }

    onLoad(): void {
        ScreenFit.install();
        // 250ms obsidian matte entry so menus never pop in or flash bright.
        UITweens.matteEnter(this.node);
        AndroidBack.setHandler(this._onBack);
        if (this.backButton?.node) {
            this.backButton.node.on(Button.EventType.CLICK, () => {
                if (UITweens.isNavigating) return;
                UITweens.squashStretch(this.backButton.node);
                UITweens.coinWipe(this.node, () => director.loadScene('main'));
            });
        }
    }

    start(): void {
        JuiceKit.hideProfilerStats();
        const host = this._uiRoot();
        this._scLevelsShell = this.getComponent(ScLevelsShellUI) ?? this.addComponent(ScLevelsShellUI);
        this._scLevelsShell.init(host, {
            onBackHome: () => {
                if (UITweens.isNavigating) return;
                UITweens.coinWipe(this.node, () => director.loadScene('main'));
            },
            onOpenGuide: () => this._toggleGuideModal(),
            onSelectStage: (index: number) => {
                const file = this._levelFiles[index];
                if (file) this._loadLevelAndGo(file, index);
            },
            onReplayStage: (stageId: number, index: number) => this._openStageExample(stageId, index),
            isLadderUnlocked: () => MainScene.isLadderUnlocked(),
            onGoLadder: () => {
                if (UITweens.isNavigating) return;
                GameScene.mode = GameMode.Ladder;
                LevelManager.clear();
                UITweens.coinWipe(this.node, () => director.loadScene('game'));
            },
        });
        this.loadLevels();
        SoundManager.instance?.stopBGM();
    }

    /** Android Back on stage select: close example player / guide popup first if open, otherwise return to main menu. */
    private _onBack = (): boolean => {
        if (StageExamplePlayer.closeIfOpen()) return true;
        if (this._guideModal?.isValid && this._guideModal.active) {
            this._guideModal.active = false;
            return true;
        }
        if (!UITweens.isNavigating) UITweens.coinWipe(this.node, () => director.loadScene('main'));
        return true;
    };

    protected onDestroy(): void {
        AndroidBack.clearHandler(this._onBack);
        if (this._guideBtn?.isValid) this._guideBtn.destroy();
        if (this._guideModal?.isValid) this._guideModal.destroy();
        if (this._starBanner?.isValid) this._starBanner.destroy();
        this._guideBtn = null;
        this._guideModal = null;
        this._starBanner = null;
    }


    /** Resolve the rendered UI Canvas in LevelsScene (never a 0×0 non-Canvas root). */
    private _uiRoot(): Node {
        const scene = director.getScene();
        return scene?.getChildByName('Canvas')
            ?? scene?.getChildByName('UICanvas')
            ?? this.backButton?.node?.parent
            ?? this.node;
    }


    private _toggleGuideModal(): void {
        if (this._guideModal?.isValid) {
            const card = this._guideModal.getChildByName('Card');
            if (this._guideModal.active) {
                this._guideModal.active = false;
                return;
            }
            this._guideModal.active = true;
            const parent = this._guideModal.parent;
            if (parent) this._guideModal.setSiblingIndex(parent.children.length - 1);
            if (card) UITweens.panelSwap(null, card);
            return;
        }

        const T = FintechTheme;
        const host = this._uiRoot();
        const modal = new Node('Levels_GuideModal');
        modal.layer = host.layer;
        host.addChild(modal);
        modal.addComponent(BlockInputEvents);
        const ut = modal.addComponent(UITransform);
        const hostUt = host.getComponent(UITransform);
        ut.setContentSize(hostUt?.width || 1280, hostUt?.height || 720);
        const mw = modal.addComponent(Widget);
        mw.isAlignTop = mw.isAlignBottom = mw.isAlignLeft = mw.isAlignRight = true;
        mw.top = mw.bottom = mw.left = mw.right = 0;
        mw.updateAlignment();

        // Obsidian dim backdrop (tap outside card to close)
        const dim = modal.addComponent(Graphics);
        dim.fillColor = new Color(13, 16, 21, 200);
        dim.rect(-2400, -2400, 4800, 4800);
        dim.fill();
        modal.on(Node.EventType.TOUCH_END, (e: { propagationStopped: boolean }) => {
            e.propagationStopped = true;
            modal.active = false;
        }, this);

        // Dark glass rules card (Meme Dictionary modal style)
        const w = 600;
        const h = 420;
        const card = T.card(modal, 'Card', w, h, T.RAIL_W / 2, 0, { fill: T.CARD_GLASS, shadow: true, accent: T.GOLD_LINE });
        card.on(Node.EventType.TOUCH_END, (e: { propagationStopped: boolean }) => {
            e.propagationStopped = true;
        }, this);

        T.label(card, 'HOW TO PLAY', 12, T.GOLD, { bold: true, w: w - 56, h: 18, x: 0, y: h / 2 - 34, align: 'left' });
        T.label(card, 'Level Mode rules', 24, T.TEXT, { bold: true, w: w - 56, h: 32, x: 0, y: h / 2 - 62, align: 'left' });
        const rules = T.label(card,
            '1.  1-COIN RELAY: pull back & release to hit ONLY 1 coin. The coin you hit becomes your next shooter.\n' +
            '2.  NO 2-COIN FOULS: green ring = clean hit, red hitbox ring = 2+ coins (foul).\n' +
            '3.  BANK SHOTS (×2 / ×3): bounce off a rail first for bonus score.\n' +
            '4.  CHAIN STRIKE: each meme has a shape zone (circle / row / cross). Hit 1 coin to pop all matching coins inside.\n' +
            '5.  TAP TO REWIND: missed or fouled? Tap anywhere to rewind.',
            15, T.MUTED, { w: w - 56, h: 240, x: 0, y: -8, align: 'left', wrap: true, vTop: true });
        rules.lineHeight = 23;

        T.pill(card, 'Got it', 160, 46, w / 2 - 28 - 80, -h / 2 + 40, 'primary', () => {
            modal.active = false;
        }, 16);

        this._guideModal = modal;
        UITweens.panelSwap(null, card);
    }

    /** Re-apply lock / star visuals (cheap; no re-instantiation). */
    private _refreshLevelStates(): void {
        for (let i = 0; i < this._items.length; i++) {
            const node = this._items[i];
            if (!node?.isValid) continue;
            const stageId = i + 1;
            const state = CampaignProgress.getStars(stageId) > 0
                ? LevelState.Passed
                : (CampaignProgress.isUnlocked(stageId) ? LevelState.Unlocked : LevelState.Locked);

            const stageItem = node.getComponent(UIStageItem) ?? node.addComponent(UIStageItem);
            stageItem.setStage(stageId, state);
            this._syncExampleBadge(node, stageId, state === LevelState.Passed, i);
        }
    }

    /** Small "▶" replay-example badge on the corner of every completed stage tile. */
    private _syncExampleBadge(tile: Node, stageId: number, completed: boolean, index: number): void {
        let badge = tile.getChildByName('ExamplePlayBadge');
        if (!completed) {
            if (badge?.isValid) badge.active = false;
            return;
        }
        if (!badge?.isValid) {
            badge = new Node('ExamplePlayBadge');
            badge.layer = tile.layer;
            tile.addChild(badge);
            const s = 38;
            badge.addComponent(UITransform).setContentSize(s, s);
            badge.setPosition(44, -44, 0);
            badge.addComponent(BlockInputEvents);

            const g = badge.addComponent(Graphics);
            SketchDraw.circle(g, 0, 0, s / 2, SKETCH_BLUE, 210 + stageId);

            // Crisp hand-drawn play triangle
            g.fillColor = new Color(255, 252, 240, 255);
            g.moveTo(-4, 7);
            g.lineTo(-4, -7);
            g.lineTo(8, 0);
            g.close();
            g.fill();
            g.strokeColor = SKETCH_INK;
            g.lineWidth = 1.6;
            g.stroke();

            const playBtn = badge.addComponent(Button);
            playBtn.transition = Button.Transition.SCALE;
            badge.on(Button.EventType.CLICK, () => {
                Haptics.tap();
                this._openStageExample(stageId, index);
            }, this);
        }
        badge.active = true;
    }

    private _openStageExample(stageId: number, index: number): void {
        if (this._loadingStage || UITweens.isNavigating) return;
        const levelFile = this._levelFiles[index];
        if (!levelFile) return;
        this._loadingStage = true;

        const goExample = (data: LevelData) => {
            if (!this.node?.isValid) return;
            LevelManager.setLevelList(this._levelFiles, index);
            LevelManager.setCurrent(data);
            GameScene.mode = GameMode.Level;
            GameScene.exampleStageMode = true;
            UITweens.coinWipe(this.node, () => director.loadScene('game'));
        };

        // Match _loadLevelAndGo: CDN wins when edited in the web editor, fallback to bundled JSON.
        CdnLevelSource.load(stageId, (remote) => {
            if (remote) { goExample(remote); return; }
            const path = LevelManager.toDataPath(levelFile);
            DataProvider.loadJson(path, (err, data) => {
                if (!err && data) {
                    goExample(data as LevelData);
                } else {
                    this._loadingStage = false;
                }
            });
        });
    }

    loadLevels(): void {
        if (this._built) {
            this._refreshLevelStates();
            return;
        }

        // 關卡列表一律來自 levels.json（DataProvider 優先 serverdata，回退 Resources）
        let manager = AssetSyncManager.instance;
        if (!manager || !manager.isValid) {
            manager = this.node.getComponent(AssetSyncManager)
                ?? this.node.addComponent(AssetSyncManager);
        }
        const sync: AssetSyncManager = manager;
        this._sync = sync;

        // 等本地資產庫還原完成，讓按鈕名稱能使用關卡 JSON 的 id
        sync.whenReady(() => {
            DataProvider.loadJson('levels', (err, data) => {
                if (err) {
                    console.error('Failed to load levels.json:', err);
                    return;
                }
                const list = data as { levels: string[] };
                this._renderLevels(list.levels ?? []);
            });
        });
    }

    private _renderLevels(files: string[]): void {
        this._levelFiles = files;

        // Initialize LevelManager states, then overlay campaign progress.
        LevelManager.setLevelList(this._levelFiles, 0);
        CampaignProgress.applyToLevelManager();

        // Clear any previous instances (scene reload safety).
        this.levelsContainer.removeAllChildren();
        this._items = [];

        const total = files.length;
        const cols = Math.max(1, this.columns);
        const rows = Math.ceil(total / cols);
        const contentHeight = Math.max(0, (rows - 1) * this.cellSpacingY);
        const startY = contentHeight / 2;

        for (let i = 0; i < total; i++) {
            const levelFile = files[i];
            const btn = instantiate(this.levelButtonPrefab);

            // 顯示關卡 JSON 裡的 id；回退 levels.json 時用檔名（去掉路徑與 .json）
            const levelId = this._sync?.getLevelIdForFile(levelFile) ?? null;
            const name = levelId != null
                ? String(levelId)
                : levelFile.replace(/^.*[\\/]/, '').replace(/\.json$/i, '');
            // Node 名稱不能包含 '/'，保險再清理一次
            btn.name = name.replace(/[\\/]/g, '_');
            this.levelsContainer.addChild(btn);

            // Grid placement keeps the scroll content vertically centred.
            const col = i % cols;
            const row = Math.floor(i / cols);
            const rowCount = (row === rows - 1) ? (total - row * cols) : cols;
            const x = (col - (rowCount - 1) / 2) * this.cellSpacingX;
            const y = startY - row * this.cellSpacingY;
            btn.setPosition(x, y, 0);
            // Playful kid-drawing uneven tilt on each stage tile
            btn.angle = ((i * 7) % 5 - 2) * 1.4;

            const stageId = i + 1;
            const state = CampaignProgress.getStars(stageId) > 0
                ? LevelState.Passed
                : (CampaignProgress.isUnlocked(stageId) ? LevelState.Unlocked : LevelState.Locked);

            // Self-attach on the instantiated button: no prefab editing needed.
            const stageItem = btn.getComponent(UIStageItem) ?? btn.addComponent(UIStageItem);
            stageItem.setStage(stageId, state);
            this._syncExampleBadge(btn, stageId, state === LevelState.Passed, i);

            const button = btn.getComponent(Button);
            if (button) {
                const idx = i;
                btn.on(Button.EventType.CLICK, () => {
                    this._loadLevelAndGo(levelFile, idx);
                }, this);
            }

            this._items.push(btn);
        }
        UITweens.tuneButtons(this.levelsContainer);
        if (this.backButton?.node) UITweens.tuneButtons(this.backButton.node);

        // Scroll content must grow to fit the new rows.
        const contentTransform = this.levelsContainer.getComponent(UITransform);
        if (contentTransform) {
            const colsWidth = cols * this.cellSpacingX;
            contentTransform.setContentSize(
                Math.max(contentTransform.width, colsWidth),
                Math.max(contentTransform.height, contentHeight + this.cellSpacingY),
            );
        }

        this._built = true;
        this._scLevelsShell?.setStageCount(total);
    }

    /** Returning from GameScene: refresh locks + stars immediately. */
    onEnable(): void {
        if (this._built) {
            CampaignProgress.applyToLevelManager();
            this._refreshLevelStates();
            this._scLevelsShell?.refresh();
        }
    }
}
