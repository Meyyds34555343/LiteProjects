import {
    _decorator,
    Color,
    Component,
    director,
    ERigidBody2DType,
    Game,
    game,
    Graphics,
    Label,
    Node,
    RigidBody2D,
    tween,
    Tween,
    UIOpacity,
    UITransform,
    Vec2,
    Vec3,
    Widget,
} from 'cc';
import { CoinController } from '../CoinController';
import type { GameLogic } from '../GameLogic';
import { HudSafeArea } from '../UI/HudSafeArea';
import { JuiceKit } from '../UI/JuiceKit';
import { UITweens } from '../UI/UITweens';
import { Haptics } from '../UI/Haptics';
import { DvdBackdrop } from '../UI/DvdBackdrop';
import { TableController, GapInfo } from '../TableController';
import { SoundManager } from '../SoundManager';
import { SketchDraw, SKETCH_BLUE, SKETCH_GREEN, SKETCH_INK, SKETCH_PAPER, SKETCH_RED, SKETCH_YELLOW } from '../UI/SketchDraw';
import { MemeChainLink } from '../Meme/MemeChainLink';
import { KidArt } from '../UI/KidArt';
import { CoinMedallionFrame } from '../UI/CoinMedallionFrame';
import { ScMobileTheme } from '../UI/ScMobileTheme';
import { DisasterBackdrop } from '../UI/DisasterBackdrop';
import { ParallaxBackdrop } from '../UI/ParallaxBackdrop';
import { LadderContent } from './LadderContent';
import { dealFaces, facesMatch, legalTargets, MatchFace } from './LadderContentSchema';
import type { LadderTier } from './LadderContentSchema';

const { ccclass, property } = _decorator;

type LadderSide = 'player' | 'ai';
type LadderState = LadderSide | 'resolving' | 'ended';
/** Final outcome of one ladder match. */
export type LadderResult = 'win' | 'lose' | 'draw';

/** Ring colours for colour groups 0..3. */
const RING_COLORS = [
    new Color(255, 92, 92, 255),   // red
    new Color(92, 168, 255, 255),  // blue
    new Color(110, 220, 120, 255), // green
    new Color(255, 205, 70, 255),  // gold
];
const SCORE_GOLD = new Color(255, 214, 90, 255);
const FOUL_RED = new Color(255, 96, 96, 255);
const PASS_CYAN = new Color(120, 230, 255, 255);
const WILD_PINK = new Color(255, 130, 230, 255);
const TIER_TEXT = new Color(200, 210, 235, 235);
const DEMO_SEEN_KEY = 'coinduel_ladder_demo_seen';

/** Applies a meme face (memes.json key or codex id) to a coin. Injected by GameScene. */
export type LadderSkinApplier = (coin: Node, memeKey: string) => void;

interface Obstacle { x: number; y: number; r: number }

/**
 * 天梯「配对模式」控制器（玩家 vs AI，共享一枚发射硬币，每发轮换）。
 *
 * 规则（类似 UNO）：
 * - 桌上每枚硬币有「颜色」（外圈）和「meme」（头像）。
 * - 发射硬币只能打「同颜色」或「同 meme」的硬币；桌上没有可配对的硬币时，发射硬币变成 WILD（任意可打）。
 * - 合法命中：发射硬币消失、得分 += 倍率、倍率 +1，第一枚被直接命中的硬币成为新的发射硬币。
 * - 犯规（直接碰到不配对的硬币）或未命中：发射硬币留在原地，该方倍率清 1。
 * - 不论结果，每发之后都轮到对方，用同一枚发射硬币。
 * - 胜负：打中「最后一枚」硬币（命中后桌上只剩新的发射硬币）的一方获胜；
 *   达到 maxShots 仍未分胜负 → 比分高者胜，同分和局。
 * - 让过：玩家每局有 passes 次机会把这一回合直接让给 AI（不计分、不扣倍率）。
 * - 障碍：tiers 中的 walls（静态墙块）与 mud（泥潭）随机布置在桌上。
 */
@ccclass('LadderManager')
export class LadderManager extends Component {
    @property({ tooltip: '每回合限时（秒）' })
    public turnSeconds: number = 9;

    @property({ tooltip: 'AI 命中率 0..1（越高抖动越小）' })
    public aiAccuracy: number = 0.7;

    @property({ tooltip: 'AI 发射力度倍数' })
    public aiShotPower: number = 1;

    @property({ tooltip: 'AI 出手前等待（秒）' })
    public aiDelay: number = 0.48;

    /** Set by GameScene before setup(). */
    public skinApplier: LadderSkinApplier | null = null;

    private _gl: GameLogic | null = null;
    private _tier: LadderTier | null = null;
    private _memes: string[] = [];

    /** Every coin on the table, shooter included. */
    private _coins: Node[] = [];
    private _faces = new Map<Node, MatchFace>();
    private _shooter: Node | null = null;
    /** Legal targets for the current turn (computed at turn start). */
    private _legal = new Set<Node>();
    private _wild = false;
    private _obstacles: Obstacle[] = [];

    private _playerScore = 0;
    private _aiScore = 0;
    private _playerMult = 1;
    private _aiMult = 1;
    private _passesLeft = 0;
    private _shots = 0;
    private _maxShots = 40;
    private _currentSide: LadderSide = 'player';
    private _state: LadderState = 'ended';
    private _timeLeft = 0;
    /** 1-minute Ladder match clock (whoever has the most points at 0:00 wins). */
    public matchSeconds = 60;
    private _matchTimeLeft = 60;
    private _turnToken = 0;
    private _started = false;
    /** 退出确认弹窗打开时暂停计时与 AI。 */
    private _paused = false;
    /** App 切到后台时自动暂停计时与 AI（独立于弹窗暂停）。 */
    private _bgPaused = false;
    private _result: LadderResult | null = null;
    private _hintShown = false;
    private _finishing = false;
    /** Side that made the previous legal shot (used to award Trap bonus if opponent fouls next). */
    private _lastLegalSide: LadderSide | null = null;
    /** Last side to legally score a coin in this match (wins if the final coin cannot match). */
    private _lastScorerSide: LadderSide | null = null;

    private _tierIndex = 0;
    private _tierName = '';
    private _streak = 0;

    private _hudRoot: Node | null = null;
    private _cornerBadge: Node | null = null;
    private _cornerMetaLabel: Label | null = null;
    private _scoreLabel: Label | null = null;
    private _statusLabel: Label | null = null;
    private _tierLabel: Label | null = null;
    private _progressGfx: Graphics | null = null;
    private _progressLbl: Label | null = null;
    private _progressShown: number = 0;
    private _totalTargets: number = 6;
    private _selfMarker: Node | null = null;
    private _selfMarkerBg: Graphics | null = null;
    private _selfMarkerLbl: Label | null = null;
    private _selfBobTime: number = 0;
    private _passBtn: Node | null = null;
    private _passLabel: Label | null = null;
    private _demoBtn: Node | null = null;
    /** 0 = real match; 1..3 = watchable example rounds before play. */
    private _demoStep = 0;
    private _lastScoreText = '';
    private _lastStatusText = '';
    private _lastLowTime = false;
    private _lastTickSecond = -1;

    // ── GameScene API ────────────────────────────────────────────────────

    /** Apply one difficulty tier (from ladder.json) + the player's current streak. Call before setup(). */
    public applyTier(tier: LadderTier, tierIndex: number, streak: number, memePool: string[]): void {
        this._tier = { ...tier };
        this.turnSeconds = tier.turnSeconds;
        this.aiAccuracy = tier.aiAccuracy;
        this.aiShotPower = tier.aiShotPower;
        this.aiDelay = tier.aiDelay;
        this._passesLeft = tier.passes;
        this._maxShots = tier.maxShots;
        this._tierIndex = Math.max(0, tierIndex);
        this._tierName = tier.name || '';
        this._streak = Math.max(0, streak);
        const pool = (memePool && memePool.length ? memePool : ['1', '2']).slice();
        this._memes = pool.slice(0, Math.max(1, Math.min(pool.length, tier.memes)));
    }

    public get playerScore(): number { return this._playerScore; }
    public get aiScore(): number { return this._aiScore; }
    public get hudNode(): Node | null { return this._hudRoot; }
    public get passBtnNode(): Node | null { return this._passBtn; }
    public get demoBtnNode(): Node | null { return this._demoBtn; }
    public get result(): LadderResult | null { return this._result; }
    public get tierIndex(): number { return this._tierIndex; }
    public get tierName(): string { return this._tierName; }

    /** Build the table and HUD. Returns false when a required prefab is missing. */
    public setup(gl: GameLogic): boolean {
        if (this._started) return true;
        if (!gl?.coinPrefab) {
            console.warn('[Ladder] GameLogic.coinPrefab 未设置，无法建立天梯桌面');
            return false;
        }
        if (!this._tier) this.applyTier(LadderContent.tierFor(0), 0, 0, LadderContent.data.memePool);
        this._started = true;
        this._gl = gl;
        game.on(Game.EVENT_HIDE, this._onAppHide, this);
        game.on(Game.EVENT_SHOW, this._onAppShow, this);
        this._buildHud();
        return true;
    }

    public startGame(): void {
        if (!this._gl || this._result) return;
        // First time in Ladder (at streak 0): show 2 quick watchable example rounds (skippable anytime).
        if (this._streak === 0 && !this._hasSeenDemo()) {
            this._startDemo(1);
            return;
        }
        this._startRealMatch();
    }

    private _startRealMatch(): void {
        if (!this._gl || this._result) return;
        this._demoStep = 0;
        this._turnToken++;
        this.unscheduleAllCallbacks();
        this._clearBoard();
        this._playerScore = 0;
        this._aiScore = 0;
        this._playerMult = 1;
        this._aiMult = 1;
        this._shots = 0;
        this._passesLeft = this._tier?.passes ?? 2;
        this._hintShown = false;
        this._finishing = false;
        MemeChainLink.attach(this._gl);
        MemeChainLink.setVisible(true);
        // Earlier Ladder ranks have grippier tabletops; higher ranks glide slicker like waxed Carrom.
        this._gl.setDifficultyRound(1 + this._tierIndex * 3);
        this._spawnObstacles();
        this._spawnBoard();
        this._lastThunderShot = -1;
        this._planThunder();
        // Multi-layer clipped parallax arena background (Bronze=River, Silver=Desert, Gold/Diamond=Sunset)
        const world = this._gl.node.parent;
        if (world?.isValid) {
            DisasterBackdrop.clear(world);
            ParallaxBackdrop.show(
                world,
                ParallaxBackdrop.themeForLadderTier(this._tierIndex),
                this._gl.tableWidth,
                this._gl.tableHeight,
                this._gl.wallThickness,
            );
        }
        // _state starts as 'ended' (nothing to update before setup); _beginTurn ignores ended matches.
        this._matchTimeLeft = Math.max(10, this.matchSeconds);
        this._state = 'resolving';
        this._beginTurn('player');
    }

    /** Replay the 2 example rounds (from the "?" HUD button). */
    public watchExampleRounds(): void {
        if (this._state === 'ended' || this._finishing || this._paused || !this._gl || this._demoStep > 0 || MemeChainLink.instance?.isCascading) return;
        this._shooter?.getComponent(CoinController)?.cancelDrag();
        this._startDemo(1);
    }

    /** Skip the example rounds and jump straight into the real match. */
    public skipDemo(): void {
        if (this._demoStep === 0) return;
        this._markDemoSeen();
        UITweens.sfx('clink', 1.15);
        this._startRealMatch();
    }

    public setHudVisible(visible: boolean): void {
        if (this._hudRoot?.isValid) this._hudRoot.active = visible;
        if (this._cornerBadge?.isValid) this._cornerBadge.active = visible;
        if (this._passBtn?.isValid) this._passBtn.active = visible;
        if (this._demoBtn?.isValid) this._demoBtn.active = visible;
    }

    public setPaused(paused: boolean): void {
        this._paused = paused;
    }

    private _onAppHide(): void {
        this._bgPaused = true;
        this._shooter?.getComponent(CoinController)?.cancelDrag();
    }

    private _onAppShow(): void {
        this._bgPaused = false;
    }

    // ── GameLogic ladder runtime ─────────────────────────────────────────

    public canPlayerLaunch(coin: Node): boolean {
        return this._demoStep === 0 && coin === this._shooter && this._state === 'player';
    }

    public onShotLaunched(_coin: Node): void {
        if (this._state !== 'player' && this._state !== 'ai') return;
        this._state = 'resolving';
        this._showLegal(false);
        this._refreshHud();
    }

    /** Award bonus points (e.g., +10 from shattering a Wooden Crate) to the active side in Ladder Mode. */
    public addBonusPoints(pts: number, _pos?: Vec3): void {
        if (this._state === 'ended' || this._demoStep > 0 || pts <= 0) return;
        if (this._currentSide === 'player') this._playerScore += pts;
        else this._aiScore += pts;
        this._refreshHud();
    }

    /** Chain contacts are not used by the match rule (only the shooter's direct hits count). */
    public onCoinContact(_a: Node, _b: Node): void { /* intentionally empty */ }

    /** True when hitting `hitCoin` legally clears the very last target and wins the match. */
    public isLastCoinFinisher(hitCoin: Node): boolean {
        if (this._liveCoins().length !== 2 || !this._legal.has(hitCoin)) return false;
        const sf = this._shooter ? this._faces.get(this._shooter) : null;
        const hf = this._faces.get(hitCoin);
        return !!sf && !!hf && facesMatch(sf, hf);
    }

    public onShotSettled(): void {
        if (this._state === 'ended' || !this._gl) return;
        if (this._demoStep > 0) {
            this._onDemoShotSettled();
            return;
        }
        const side = this._currentSide;
        const shooter = this._shooter;
        const mult = side === 'player' ? this._playerMult : this._aiMult;
        const fxAt = shooter?.isValid ? shooter.position.clone() : new Vec3();

        const direct = this._gl.ladderHitCoins.filter((c) => this._isLive(c) && c !== shooter && this._faces.has(c));
        const allTouched = this._gl.ladderTouchedCoins.filter((c) => this._isLive(c) && c !== shooter && this._faces.has(c));

        // Edge-hole fall check: prune any coins that fell out of table holes and treat as a foul.
        if (this._gl.coinFallCount > 0) {
            for (let i = this._coins.length - 1; i >= 0; i--) {
                const c = this._coins[i];
                if (!c?.isValid || !c.active) {
                    this._faces.delete(c);
                    this._coins.splice(i, 1);
                }
            }
            this._resetMult(side);
            this._lastLegalSide = null;
            SoundManager.instance?.playSecondaryCollision(0.8);
            this._fxCaption(fxAt, 'HOLE FOUL!', FOUL_RED, 30);
            if (side === 'player') Haptics.foul();

            const live = this._liveCoins();
            if (live.length <= 1) {
                const winner = side === 'player' ? 'ai' : 'player';
                this._refreshHud();
                this._finishing = true;
                this._state = 'resolving';
                this._refreshPassButton();
                this.scheduleOnce(() => this._finish(winner === 'player' ? 'win' : 'lose'), 0.6);
                return;
            }
            if (!this._shooter?.isValid || !this._shooter.active) {
                this._shooter = live[0];
            }
            this._shots++;
            this._refreshHud();
            this._afterTurn(side);
            return;
        }

        const shooterFace = shooter ? this._faces.get(shooter) : null;
        const allFacesMatch = !!shooterFace
            && direct.length === 1
            && allTouched.length === 1
            && allTouched.every((c) => {
                const cf = this._faces.get(c);
                return !!cf && facesMatch(shooterFace, cf) && this._legal.has(c);
            });

        if (direct.length === 0) {
            this._resetMult(side);
            this._lastLegalSide = null;
            this._fxCaption(fxAt, LadderContent.t('ladder_miss'), new Color(220, 220, 230, 255), 26);
        } else if (allTouched.length >= 2 || !allFacesMatch) {
            // Core CoinDuel rule: hitting 2+ coins (direct or chain) OR touching a coin with different color AND different meme is ALWAYS a foul.
            this._resetMult(side);
            SoundManager.instance?.playSecondaryCollision(0.8);
            this._fxCaption(fxAt, LadderContent.t('ladder_foul'), FOUL_RED, 30);
            if (this._scoreLabel) UITweens.shakeX(this._scoreLabel.node, 8, 0.3);
            if (side === 'player') Haptics.foul();

            // Final-coin mismatch rule: if only the last coin remains and it doesn't match color or meme,
            // the side that landed the previous round's coin wins.
            if (this._liveCoins().length === 2 && direct.length === 1) {
                const sf = shooter ? this._faces.get(shooter) : null;
                const df = this._faces.get(direct[0]);
                if (sf && df && !facesMatch(sf, df)) {
                    const winner = this._lastScorerSide ?? (side === 'player' ? 'ai' : 'player');
                    this._fxCaption(direct[0].position.clone(), 'NO MATCH · LAST HIT WINS', SCORE_GOLD, 30);
                    this._refreshHud();
                    this._finishing = true;
                    this._state = 'resolving';
                    this._refreshPassButton();
                    this.scheduleOnce(() => this._finish(winner === 'player' ? 'win' : 'lose'), 0.65);
                    return;
                }
            }

            // Trap / Snooker bonus: forcing the opponent into a foul after your legal shot rewards +2 (+1 Pass for player).
            if (this._lastLegalSide && this._lastLegalSide !== side) {
                const trapper = this._lastLegalSide;
                let refundedPass = false;
                if (trapper === 'player') {
                    this._playerScore += 2;
                    if (this._tier && this._passesLeft < this._tier.passes) {
                        this._passesLeft++;
                        refundedPass = true;
                        this._refreshPassButton();
                    }
                    Haptics.tap();
                } else {
                    this._aiScore += 2;
                }
                const trapLabel = refundedPass ? 'TRAP! +2 · +1 PASS' : 'TRAP! +2';
                this._fxCaption(new Vec3(fxAt.x, fxAt.y + 42, 0), trapLabel, trapper === 'player' ? SCORE_GOLD : PASS_CYAN, 24);
            }
            this._lastLegalSide = null;
        } else {
            const first = direct[0];
            const banks = this._gl.preHitWallBounces;
            const bankMult = banks >= 2 ? 3 : banks === 1 ? 2 : 1;
            const gained = mult * bankMult;
            if (side === 'player') { this._playerScore += gained; this._playerMult = mult + 1; }
            else { this._aiScore += gained; this._aiMult = mult + 1; }
            const chainCheck = MemeChainLink.instance;
            const willChain = Boolean(chainCheck && first?.isValid && first.active && this._demoStep === 0 && chainCheck.hasChain(first, shooter));
            if (shooter) this._removeCoin(shooter);
            this._shooter = first;
            this._lastLegalSide = side;
            this._lastScorerSide = side;

            let refundedPass = false;
            if (banks >= 1 && side === 'player' && this._tier && this._passesLeft < this._tier.passes) {
                this._passesLeft++;
                refundedPass = true;
                this._refreshPassButton();
            }

            SoundManager.instance?.playCollisionCoin(JuiceKit.comboPitch(mult + (banks > 0 ? 1 : 0)));
            this._fxCaption(fxAt, `+${gained}`, side === 'player' ? SCORE_GOLD : PASS_CYAN, 26 + Math.min(14, mult * 3));
            if (banks >= 1) {
                const bankTag = banks >= 2 ? '2-RAIL BANK! ×3' : '1-RAIL BANK! ×2';
                const tag = refundedPass ? `${bankTag} · +1 PASS` : bankTag;
                this._fxCaption(new Vec3(first.position.x, first.position.y + 46, 0), tag, SCORE_GOLD, 25);
            }
            UITweens.burst(this._gl.coinGroup, mult >= 3 || banks >= 1 ? 'burst' : 'spark', first.position.clone(), 0.8 + Math.min(0.6, mult * 0.1));
            if (this._scoreLabel) UITweens.punch(this._scoreLabel.node, 1.1 + Math.min(0.15, mult * 0.03));
            if (side === 'player') Haptics.combo(mult + (banks > 0 ? 1 : 0));

            // Resolve Meme Chain-Link ("消消乐"连线消除) before checking victory / next turn.
            const finishLegalHit = () => {
                if (this._state === 'ended' || this._finishing || !this._gl?.isValid) return;
                const live = this._liveCoins();
                // 0 or 1 coin left → that side wins outright!
                if (live.length <= 1) {
                    const winPos = live[0]?.isValid ? live[0].position.clone() : fxAt.clone();
                    this._fxCaption(winPos, LadderContent.t('ladder_last_coin'), SCORE_GOLD, 40);
                    this._gl.hitEffectManager?.shakeCamera(0.4, new Vec2(0, 1), 24);
                    this._refreshHud();
                    this._finishing = true;
                    this._state = 'resolving';
                    this._refreshPassButton();
                    this.scheduleOnce(() => this._finish(side === 'player' ? 'win' : 'lose'), 0.6);
                    return;
                }

                // If the struck anchor coin also popped in the chain, pick a surviving coin as next shooter.
                if (!this._shooter?.isValid || !this._shooter.active) {
                    this._shooter = live[0];
                }
                const nextShooter = this._shooter;
                const remaining = live.filter((c) => c !== nextShooter);

                // Final-coin checkmate: if only 1 target coin remains and it shares neither color nor meme
                // with the new shooter, the last round's hitter (this side) wins immediately.
                if (remaining.length === 1 && nextShooter) {
                    const ff = this._faces.get(nextShooter);
                    const rf = this._faces.get(remaining[0]);
                    if (ff && rf && !facesMatch(ff, rf)) {
                        this._fxCaption(remaining[0].position.clone(), 'NO MATCH · LAST HIT WINS', SCORE_GOLD, 32);
                        this._gl.hitEffectManager?.shakeCamera(0.35, new Vec2(0, 1), 20);
                        this._refreshHud();
                        this._finishing = true;
                        this._state = 'resolving';
                        this._refreshPassButton();
                        this.scheduleOnce(() => this._finish(side === 'player' ? 'win' : 'lose'), 0.75);
                        return;
                    }
                }

                this._shots++;
                this._refreshHud();
                this._afterTurn(side);
            };

            const chain = MemeChainLink.instance;
            if (willChain && chain && first?.isValid && first.active) {
                this._state = 'resolving';
                chain.resolveFromAnchor(first, {
                    onCoinEliminated: (popped, stepIndex) => {
                        const bonus = stepIndex;
                        if (side === 'player') this._playerScore += bonus;
                        else this._aiScore += bonus;
                        this._faces.delete(popped);
                        const idx = this._coins.indexOf(popped);
                        if (idx >= 0) this._coins.splice(idx, 1);
                        this._refreshHud();
                    },
                    onComplete: () => finishLegalHit(),
                }, shooter);
                return;
            }
            finishLegalHit();
            return;
        }

        this._shots++;
        this._refreshHud();
        this._afterTurn(side);
    }

    // ── turns ────────────────────────────────────────────────────────────

    update(deltaTime: number): void {
        if (this._demoStep > 0) return;
        if (this._state === 'ended' || this._finishing) return;
        if (!this._gl || this._paused || this._bgPaused) return;
        // Both match clock and turn timer start only after the arena entry fade finishes.
        if (UITweens.isRevealing) return;

        // Clamp huge resume/lag frames so returning from background never instantly times out.
        const dt = Math.min(deltaTime, 0.1);

        // 1-minute match countdown: whoever has the most points when 0:00 hits wins!
        this._matchTimeLeft = Math.max(0, this._matchTimeLeft - dt);
        if (this._matchTimeLeft <= 0) {
            this._shooter?.getComponent(CoinController)?.cancelDrag();
            this._showLegal(false);
            const at = this._shooter?.isValid ? this._shooter.position.clone() : new Vec3();
            this._fxCaption(at, "TIME'S UP!", SCORE_GOLD, 34);
            this._refreshHud();
            const p = this._playerScore;
            const a = this._aiScore;
            this._finish(p > a ? 'win' : p < a ? 'lose' : 'draw');
            return;
        }

        if (this._state !== 'player' && this._state !== 'ai') {
            this._refreshHud();
            return;
        }

        this._timeLeft -= dt;
        this._selfBobTime += dt;
        this._updateSelfMarker();
        this._updateProgressBar(dt);
        this._tickLowTime();
        this._refreshHud();
        if (this._timeLeft > 0) return;

        // Time up = a miss: shooter stays, multiplier resets, turn passes.
        const side = this._currentSide;
        if (side === 'player') {
            this._shooter?.getComponent(CoinController)?.cancelDrag();
            SoundManager.instance?.playSecondaryCollision(0.8);
            Haptics.foul();
        }
        const at = this._shooter?.isValid ? this._shooter.position.clone() : new Vec3();
        this._fxCaption(at, LadderContent.t('ladder_time_up'), FOUL_RED, 28);
        this._resetMult(side);
        this._showLegal(false);
        this._shots++;
        this._state = 'resolving';
        this._afterTurn(side);
    }

    /** Player gives this turn to the AI (limited per match). */
    public passTurn(): void {
        if (this._state !== 'player' || this._paused || this._passesLeft <= 0) return;
        const ctrl = this._shooter?.getComponent(CoinController);
        if (ctrl?.isDragging) return;
        this._passesLeft--;
        this._showLegal(false);
        this._gl?.setOnlyCoinInteractive(null);
        UITweens.sfx('clink', 1.1);
        Haptics.tap();
        const at = this._shooter?.isValid ? this._shooter.position.clone() : new Vec3();
        this._fxCaption(at, LadderContent.t('ladder_pass'), PASS_CYAN, 30);
        if (this._passBtn) UITweens.punch(this._passBtn, 1.1);
        this._state = 'resolving';
        this._refreshPassButton();
        this._afterTurn('player');
    }

    private _afterTurn(side: LadderSide): void {
        if (this._state === 'ended') return;
        if (this._shots >= this._maxShots) {
            const p = this._playerScore;
            const a = this._aiScore;
            this._finish(p > a ? 'win' : p < a ? 'lose' : 'draw');
            return;
        }
        this._state = 'resolving';
        const token = ++this._turnToken;
        // Thunder: every 2nd shot, lightning zaps the telegraphed zone before the next turn.
        if (this._demoStep === 0 && this._tier?.thunder && this._shots >= 2
            && this._shots % 2 === 0 && this._shots !== this._lastThunderShot) {
            this._lastThunderShot = this._shots;
            this._strikeThunder();
        }
        // Royal Match-style snappy loop pacing: trim dead air between settled shot and next turn.
        this.scheduleOnce(() => {
            if (token !== this._turnToken || this._state === 'ended') return;
            this._beginTurn(side === 'player' ? 'ai' : 'player');
        }, 0.26);
    }

    private _beginTurn(side: LadderSide): void {
        if (this._state === 'ended' || !this._gl) return;
        if (!this._isLive(this._shooter)) {
            // Should not happen (the table is closed), but never leave a turn without a shooter.
            this._shooter = this._liveCoins()[0] ?? null;
            if (!this._shooter) { this._finish('draw'); return; }
        }

        const gl = this._gl;
        const token = ++this._turnToken;
        const changed = this._currentSide !== side;
        this._currentSide = side;
        this._state = side;
        this._timeLeft = Math.max(1, this.turnSeconds);
        this._lastTickSecond = -1;

        this._computeLegal();
        const others = this._liveCoins().filter((c) => c !== this._shooter);
        // Never allow hitting a coin with different color AND different meme:
        // if no coin on the table matches the current shooter, either end by checkmate (last hitter wins)
        // or, on the opening turn before any shot, align a playable match so the board is never deadlocked.
        if (others.length > 0 && this._legal.size === 0) {
            if (this._lastScorerSide) {
                const winner = this._lastScorerSide;
                const fxPos = (others[0] ?? this._shooter)!.position.clone();
                this._fxCaption(fxPos, 'NO MATCH · LAST HIT WINS', SCORE_GOLD, 30);
                this._finishing = true;
                this._state = 'resolving';
                this._refreshPassButton();
                this.scheduleOnce(() => this._finish(winner === 'player' ? 'win' : 'lose'), 0.65);
                return;
            }
            const sf = this._shooter ? this._faces.get(this._shooter) : null;
            const target = others[0];
            const tf = target ? this._faces.get(target) : null;
            if (sf && tf && target) {
                tf.color = sf.color;
                const oldRing = target.getChildByName('ColorRing');
                if (oldRing?.isValid) {
                    oldRing.removeFromParent();
                    oldRing.destroy();
                }
                this._addColorRing(target, tf.color % RING_COLORS.length);
                MemeChainLink.tagCoin(target, tf.meme, tf.color % RING_COLORS.length);
                this._computeLegal();
            }
        }
        gl.waitingPlayerOperation();
        gl.setOnlyCoinInteractive(this._shooter);
        if (this._demoStep === 0) {
            MemeChainLink.attach(gl);
            MemeChainLink.setVisible(true);
            MemeChainLink.instance?.clearAimPreview();
        }
        if (side === 'player') this._showLegal(true);
        this._refreshHud();
        this._refreshPassButton();
        if (changed && this._statusLabel) UITweens.punch(this._statusLabel.node, 1.12);
        // "Your turn" nudge so a player looking away feels it.
        if (changed && side === 'player') Haptics.tap();

        if (side === 'player' && !this._hintShown) {
            this._hintShown = true;
            this._fxCaption(new Vec3(0, 60, 0), LadderContent.t('ladder_match_hint'), SCORE_GOLD, 26);
        }

        if (side === 'ai') {
            // Calm puzzle duel: the AI telegraphs its intended target lane before it shoots.
            const plannedTarget = this._planAiTarget();
            this._showAiTelegraph(plannedTarget);
            this.scheduleOnce(() => {
                if (token === this._turnToken && this._state === 'ai') this._aiShoot();
            }, Math.max(0.15, this.aiDelay) + LadderManager.TELEGRAPH_SECONDS);
        } else {
            this._hideAiTelegraph();
        }
    }

    /** Extra read time for the AI's target telegraph (calm, readable duels). */
    private static readonly TELEGRAPH_SECONDS = 0.55;
    private _aiPlannedTarget: Node | null = null;
    private _telegraphNode: Node | null = null;

    /** Pick the AI's target: nearest legal coin with a clean straight lane, else the nearest legal coin. */
    private _planAiTarget(): Node | null {
        const gl = this._gl;
        const shooter = this._shooter;
        this._aiPlannedTarget = null;
        if (!gl || !this._isLive(shooter)) return null;
        const origin = shooter.position;
        const targets = Array.from(this._legal).filter((c) => this._isLive(c));
        if (!targets.length) return null;
        const illegal = this._liveCoins().filter((c) => c !== shooter && !this._legal.has(c));
        const r = gl.coinRadius;
        let target: Node | null = null;
        let best = Number.POSITIVE_INFINITY;
        let nearest = targets[0];
        let bestNearest = Number.POSITIVE_INFINITY;
        for (const t of targets) {
            const d = Math.hypot(t.position.x - origin.x, t.position.y - origin.y);
            if (d < bestNearest) { bestNearest = d; nearest = t; }
            const clearCoins = illegal.every((c) => this._pointSegDist(c.position.x, c.position.y, origin, t.position) >= 2 * r);
            const clearWalls = this._obstacles.every((o) => o.r <= 0 || this._pointSegDist(o.x, o.y, origin, t.position) >= o.r + r);
            if (clearCoins && clearWalls && d < best) { best = d; target = t; }
        }
        this._aiPlannedTarget = target ?? nearest;
        return this._aiPlannedTarget;
    }

    /** Dashed red lane from the AI shooter to its target + target ring + "AI ▸" tag. */
    private _showAiTelegraph(target: Node | null): void {
        this._hideAiTelegraph();
        const gl = this._gl;
        const shooter = this._shooter;
        if (!gl?.coinGroup?.isValid || !target || !this._isLive(shooter)) return;
        const node = new Node('AiTelegraph');
        node.layer = gl.coinGroup.layer;
        gl.coinGroup.addChild(node);
        node.addComponent(UITransform).setContentSize(gl.tableWidth || 1280, gl.tableHeight || 720);
        const g = node.addComponent(Graphics);
        const r = gl.coinRadius;
        const ax = shooter.position.x;
        const ay = shooter.position.y;
        const bx = target.position.x;
        const by = target.position.y;
        const len = Math.hypot(bx - ax, by - ay);
        const red = new Color(222, 72, 64, 230);
        if (len > 2 * r + 4) {
            const ux = (bx - ax) / len;
            const uy = (by - ay) / len;
            const start = r + 4;
            const end = len - r - 4;
            g.strokeColor = red;
            g.lineWidth = 3;
            for (let s = start; s < end; s += 18) {
                const e = Math.min(end, s + 10);
                g.moveTo(ax + ux * s, ay + uy * s);
                g.lineTo(ax + ux * e, ay + uy * e);
            }
            g.stroke();
        }
        g.fillColor = new Color(222, 72, 64, 40);
        g.circle(bx, by, r + 10);
        g.fill();
        g.strokeColor = red;
        g.lineWidth = 3;
        g.circle(bx, by, r + 10);
        g.stroke();
        g.strokeColor = SKETCH_INK;
        g.lineWidth = 1.6;
        g.circle(bx, by, r + 15);
        g.stroke();

        const tag = new Node('AiTelegraphTag');
        tag.layer = node.layer;
        node.addChild(tag);
        tag.setPosition(bx, by + r + 28, 0);
        tag.addComponent(UITransform).setContentSize(120, 26);
        const lbl = tag.addComponent(Label);
        lbl.fontSize = 16;
        lbl.lineHeight = 22;
        lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
        SketchDraw.styleLabel(lbl, true);
        lbl.color = new Color(200, 56, 50, 255);
        lbl.string = 'AI ▸ TARGET';

        const op = node.addComponent(UIOpacity);
        op.opacity = 0;
        tween(op).to(0.16, { opacity: 255 }).start();
        this._telegraphNode = node;
    }

    private _hideAiTelegraph(): void {
        const n = this._telegraphNode;
        this._telegraphNode = null;
        if (n?.isValid) {
            const op = n.getComponent(UIOpacity);
            if (op) Tween.stopAllByTarget(op);
            n.destroy();
        }
    }

    private _tickLowTime(): void {
        if (this._currentSide !== 'player') return;
        const sec = Math.ceil(this._timeLeft);
        if (sec > 3 || sec <= 0 || sec === this._lastTickSecond) return;
        this._lastTickSecond = sec;
        UITweens.sfx('tick', 1 + (3 - sec) * 0.12);
        Haptics.tap();
        if (this._statusLabel) UITweens.punch(this._statusLabel.node, 1.08, 0.12);
    }

    private _computeLegal(): void {
        this._legal.clear();
        this._wild = false;
        const shooter = this._shooter;
        const face = shooter ? this._faces.get(shooter) : null;
        const others = this._liveCoins().filter((c) => c !== shooter);
        if (!face) return;
        for (const n of others) {
            const otherFace = this._faces.get(n);
            if (otherFace && facesMatch(face, otherFace)) {
                this._legal.add(n);
            }
        }
    }

    /** Green pulse on legal targets during the player's turn (CoinController's built-in highlight). */
    private _showLegal(show: boolean): void {
        for (const c of this._liveCoins()) {
            if (c === this._shooter) continue;
            c.getComponent(CoinController)?.showTargetable(show && this._legal.has(c));
        }
    }

    private _aiShoot(): void {
        if (this._paused || this._bgPaused) {
            const token = this._turnToken;
            this.scheduleOnce(() => {
                if (token === this._turnToken && this._state === 'ai') this._aiShoot();
            }, 0.2);
            return;
        }
        const gl = this._gl;
        const shooter = this._shooter;
        this._hideAiTelegraph();
        if (!gl || !this._isLive(shooter)) return;

        const origin = shooter.position;
        const targets = Array.from(this._legal).filter((c) => this._isLive(c));
        if (!targets.length) return; // turn will time out

        // Shoot at the telegraphed target if it is still a live legal coin; otherwise re-plan.
        let target: Node | null = this._isLive(this._aiPlannedTarget) && this._legal.has(this._aiPlannedTarget)
            ? this._aiPlannedTarget
            : this._planAiTarget();
        this._aiPlannedTarget = null;
        if (!target) return;

        let angle = Math.atan2(target.position.y - origin.y, target.position.x - origin.x);
        const accuracy = Math.min(1, Math.max(0, this.aiAccuracy));
        angle += (Math.random() * 2 - 1) * (1 - accuracy) * 0.55;
        const dist = Math.hypot(target.position.x - origin.x, target.position.y - origin.y);
        const speed = Math.min(1350, Math.max(720, dist * 5.4)) * Math.max(0.2, this.aiShotPower);

        // Leave _state as 'ai' so onShotLaunched() runs and refreshes the HUD; fallback ensures resolving.
        gl.launchCoin(shooter, new Vec2(Math.cos(angle) * speed, Math.sin(angle) * speed));
        this._state = 'resolving';
    }

    private _finish(result: LadderResult): void {
        if (this._state === 'ended') return;
        this._state = 'ended';
        this._result = result;
        this._turnToken++;
        this._hideAiTelegraph();
        this._showLegal(false);
        this._hideSelfMarker();
        this.setHudVisible(false);
        this._gl?.endLadderRound(result === 'win');
    }

    // ── helpers ──────────────────────────────────────────────────────────

    private _isLive(c: Node | null | undefined): c is Node {
        return !!c && c.isValid && c.active && this._coins.indexOf(c) >= 0;
    }

    private _liveCoins(): Node[] {
        return this._coins.filter((c) => c.isValid && c.active);
    }

    private _resetMult(side: LadderSide): void {
        if (side === 'player') this._playerMult = 1;
        else this._aiMult = 1;
    }

    private _pointSegDist(px: number, py: number, a: Vec3, b: Vec3): number {
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const len2 = vx * vx + vy * vy;
        if (len2 < 1e-6) return Math.hypot(px - a.x, py - a.y);
        let t = ((px - a.x) * vx + (py - a.y) * vy) / len2;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (a.x + t * vx), py - (a.y + t * vy));
    }

    // ── watchable example rounds ─────────────────────────────────────────

    private _hasSeenDemo(): boolean {
        try {
            return typeof localStorage !== 'undefined' && localStorage.getItem(DEMO_SEEN_KEY) === '1';
        } catch {
            return false;
        }
    }

    private _markDemoSeen(): void {
        try {
            if (typeof localStorage !== 'undefined') localStorage.setItem(DEMO_SEEN_KEY, '1');
        } catch { /* ignore */ }
    }

    private _clearBoard(): void {
        const gl = this._gl;
        if (!gl) return;
        MemeChainLink.instance?.cancelCascade();
        gl.hitEffectManager?.cancelHitStop();
        JuiceKit.clearFx();
        this._hideAiTelegraph();
        this._aiPlannedTarget = null;
        this._clearThunderMark();
        this._thunderSpot = null;
        for (const c of this._coins) {
            if (c?.isValid) {
                Tween.stopAllByTarget(c);
                c.removeFromParent();
                c.destroy();
            }
        }
        this._coins.length = 0;
        this._faces.clear();
        this._legal.clear();
        this._obstacles.length = 0;
        this._lastLegalSide = null;
        this._lastScorerSide = null;
        this._shooter = null;
        gl.clearProps();
    }

    private _spawnDemoCoin(x: number, y: number, color: number, meme: string): Node {
        const gl = this._gl!;
        const r = gl.coinRadius;
        const coin = gl.spawnCoinAt(gl.coinPrefab!, x, y, r);
        this._coins.push(coin);
        this._faces.set(coin, { color, meme });
        this._addColorRing(coin, color % RING_COLORS.length);
        this.skinApplier?.(coin, meme);
        const rb = coin.getComponent(RigidBody2D);
        if (rb) rb.linearDamping = gl.coinDamping;
        return coin;
    }

    private _startDemo(step: 1 | 2 | 3): void {
        const gl = this._gl;
        if (!gl?.coinPrefab) return;
        this._demoStep = step;
        this._state = 'resolving';
        this._applyTableHazard('none');
        MemeChainLink.setVisible(false);
        this._hideSelfMarker();
        const token = ++this._turnToken;
        this.unscheduleAllCallbacks();
        this._clearBoard();
        const world = gl.node.parent;
        if (world?.isValid) {
            DisasterBackdrop.clear(world);
            ParallaxBackdrop.show(
                world,
                ParallaxBackdrop.themeForLadderTier(this._tierIndex),
                gl.tableWidth,
                gl.tableHeight,
                gl.wallThickness,
            );
        }

        const m0 = this._memes[0] ?? '1';
        const m1 = this._memes[1] ?? m0;
        let aimX = 0;
        let aimY = 0;

        if (step === 1) {
            // Example 1/3: hit a coin sharing your COLOR (or MEME); ignore the non-matching coin.
            this._shooter = this._spawnDemoCoin(-190, -110, 0, m0);
            const t = this._spawnDemoCoin(10, 20, 0, m1);      // same color -> legal
            this._spawnDemoCoin(210, -40, 1, m1);              // different color & meme -> illegal
            aimX = t.position.x;
            aimY = t.position.y;
        } else if (step === 2) {
            // Example 2/3: hitting 2+ coins in one shot is a FOUL!
            // Two matching coins sit 70px apart (> 64px diameter, no overlap); shooting the seam hits both.
            this._shooter = this._spawnDemoCoin(-190, 0, 0, m0);
            this._spawnDemoCoin(60, 35, 0, m1);
            this._spawnDemoCoin(60, -35, 0, m0);
            aimX = 60;
            aimY = 0;
        } else {
            // Example 3/3: last coin on the board (with a wall obstacle) -> K.O. finisher!
            if (gl.blockerPrefab) {
                const wallR = 38;
                gl.spawnBlockerAt(30, -115, wallR);
                this._obstacles.push({ x: 30, y: -115, r: wallR });
            }
            this._shooter = this._spawnDemoCoin(-190, -70, 1, m0);
            const t = this._spawnDemoCoin(150, 70, 1, m1);
            aimX = t.position.x;
            aimY = t.position.y;
        }

        this._computeLegal();
        gl.waitingPlayerOperation();
        gl.setOnlyCoinInteractive(null);
        this._showLegal(true);
        this._refreshHud();
        this._refreshPassButton();

        // Pause briefly so the player can read the board, then fire the clean example shot.
        this.scheduleOnce(() => {
            if (token !== this._turnToken || this._demoStep !== step || !this._isLive(this._shooter)) return;
            const dx = aimX - this._shooter.position.x;
            const dy = aimY - this._shooter.position.y;
            const len = Math.max(1, Math.hypot(dx, dy));
            const speed = step === 3 ? 1080 : 920;
            this._showLegal(false);
            gl.launchCoin(this._shooter, new Vec2((dx / len) * speed, (dy / len) * speed));
        }, 1.05);
    }

    private _onDemoShotSettled(): void {
        const gl = this._gl;
        if (!gl) return;
        const step = this._demoStep;
        const token = ++this._turnToken;
        const shooter = this._shooter;
        const direct = gl.ladderHitCoins.filter((c) => this._isLive(c) && c !== shooter && this._faces.has(c));
        const first = direct[0] ?? null;

        if (step === 2) {
            // Foul demo: 2+ coins hit -> shooter stays, show FOUL!
            const at = shooter?.isValid ? shooter.position.clone() : new Vec3();
            SoundManager.instance?.playSecondaryCollision(0.8);
            this._fxCaption(at, LadderContent.t('ladder_foul'), FOUL_RED, 34);
            if (this._scoreLabel) UITweens.shakeX(this._scoreLabel.node, 8, 0.3);
        } else if (first && shooter) {
            this._removeCoin(shooter);
            this._shooter = first;
            SoundManager.instance?.playCollisionCoin(step === 3 ? 1.35 : 1.15);
            this._fxCaption(
                first.position.clone(),
                step === 3 ? LadderContent.t('ladder_last_coin') : '+1',
                SCORE_GOLD,
                step === 3 ? 36 : 30,
            );
        }

        this.scheduleOnce(() => {
            if (token !== this._turnToken || this._demoStep !== step) return;
            if (step === 1) {
                this._startDemo(2);
            } else if (step === 2) {
                this._startDemo(3);
            } else {
                this._markDemoSeen();
                this._startRealMatch();
            }
        }, step === 3 ? 1.3 : 1.15);
    }

    // ── table ────────────────────────────────────────────────────────────

    private _area(): { maxX: number; maxY: number; shooterY: number } {
        const gl = this._gl!;
        const r = gl.coinRadius;
        const tableW = gl.tableWidth || 1280;
        const tableH = gl.tableHeight || 720;
        const wall = gl.wallThickness;
        const maxX = Math.max(120, Math.min(tableW / 2 - wall - r - 24, 460));
        const maxY = Math.max(80, Math.min(tableH / 2 - wall - r - 36, 200));
        const safeY = Math.max(80, tableH / 2 - wall - r - 12);
        return { maxX, maxY, shooterY: -safeY * 0.75 };
    }

    /** Random point in the play area at least `gap` away from every point in `taken`. */
    private _freeSpot(taken: Obstacle[], gap: number, maxX: number, maxY: number, tries = 400): Vec3 | null {
        for (let i = 0; i < tries; i++) {
            const x = (Math.random() * 2 - 1) * maxX;
            const y = (Math.random() * 2 - 1) * maxY;
            if (taken.every((t) => Math.hypot(t.x - x, t.y - y) >= t.r + gap)) return new Vec3(x, y, 0);
        }
        return null;
    }

    private _spawnObstacles(): void {
        const gl = this._gl!;
        const tier = this._tier!;
        const { maxX, maxY, shooterY } = this._area();
        const r = gl.coinRadius;
        // Keep the shooter's start and the lane above it open.
        const reserved: Obstacle[] = [{ x: 0, y: shooterY, r: r * 3 }];
        // Mud is stored with a negative radius ("not solid"); spacing uses its real size.
        const placed = () => [...reserved, ...this._obstacles.map((o) => ({ x: o.x, y: o.y, r: Math.abs(o.r) }))];

        const wallR = 38;
        for (let i = 0; i < tier.walls && gl.blockerPrefab; i++) {
            const p = this._freeSpot(placed(), wallR + r * 2.4, maxX * 0.9, maxY * 0.85);
            if (!p) break;
            gl.spawnBlockerAt(p.x, p.y, wallR);
            this._obstacles.push({ x: p.x, y: p.y, r: wallR });
        }

        const mudR = 68;
        for (let i = 0; i < tier.mud && gl.mudPrefab; i++) {
            const p = this._freeSpot(placed(), mudR + r, maxX, maxY);
            if (!p) break;
            gl.spawnMudAt(p.x, p.y, mudR);
            // Mud is a sensor: coins may roll through it, but none should *start* inside it.
            this._obstacles.push({ x: p.x, y: p.y, r: -mudR });
        }

        // Dragon fire lanes (harder ranks): deterministic gust strips coins roll through, never start in.
        const fireW = 285;
        const fireH = 74;
        const angles = [0, 180, 18, -18];
        const solidOnly = () => [reserved[0], ...this._obstacles.filter((o) => o.r > 0)];
        for (let i = 0; i < (tier.fire ?? 0); i++) {
            const p = this._freeSpot(solidOnly(), fireH + r * 0.8, maxX * 0.82, maxY * 0.8);
            if (!p) break;
            const angle = angles[Math.floor(Math.random() * angles.length)];
            gl.spawnSlideAt(p.x, p.y, fireW, fireH, angle, 36, 'fire');
            this._obstacles.push({ x: p.x, y: p.y, r: -fireH });
        }

        // Destructible tileset obstacles in Ladder: Wooden Crate (2 HP), Ember Barrel (1 HP), Fragile Crystal (1 HP), Spinning Saw
        const propR = 34;
        if (Math.random() < 0.70) {
            const p = this._freeSpot(placed(), propR + r * 1.4, maxX * 0.78, maxY * 0.72);
            if (p) {
                gl.spawnCrateAt(p.x, p.y, propR);
                this._obstacles.push({ x: p.x, y: p.y, r: propR });
            }
        }
        if (Math.random() < 0.50) {
            const p = this._freeSpot(placed(), propR + r * 1.4, maxX * 0.78, maxY * 0.72);
            if (p) {
                gl.spawnEmberBarrelAt(p.x, p.y, propR);
                this._obstacles.push({ x: p.x, y: p.y, r: propR });
            }
        }
        if (Math.random() < 0.55) {
            const p = this._freeSpot(placed(), propR + r * 1.4, maxX * 0.78, maxY * 0.72);
            if (p) {
                gl.spawnCrystalAt(p.x, p.y, 32);
                this._obstacles.push({ x: p.x, y: p.y, r: 32 });
            }
        }
        if (this._tierIndex >= 1 && Math.random() < 0.45) {
            const p = this._freeSpot(placed(), propR + r * 1.4, maxX * 0.78, maxY * 0.72);
            if (p) {
                gl.spawnSawAt(p.x, p.y, propR);
                this._obstacles.push({ x: p.x, y: p.y, r: propR });
            }
        }
    }

    // ── Thunder cloud (harder ranks): every 2 shots lightning zaps a telegraphed zone ──
    private static readonly THUNDER_R = 115;
    private _thunderSpot: Vec3 | null = null;
    private _thunderNode: Node | null = null;
    private _lastThunderShot = -1;

    /** Pick (and telegraph) where the next lightning will strike. */
    private _planThunder(): void {
        this._clearThunderMark();
        const gl = this._gl;
        if (!gl?.coinGroup?.isValid || !(this._tier?.thunder)) return;
        const { maxX, maxY } = this._area();
        const spot = new Vec3((Math.random() * 2 - 1) * maxX * 0.8, (Math.random() * 2 - 1) * maxY * 0.8, 0);
        this._thunderSpot = spot;
        const R = LadderManager.THUNDER_R;
        const node = new Node('ThunderMark');
        node.layer = gl.coinGroup.layer;
        gl.coinGroup.addChild(node);
        node.setSiblingIndex(0); // under the coins
        node.setPosition(spot);
        node.addComponent(UITransform).setContentSize(R * 2.4, R * 2.4);
        const g = node.addComponent(Graphics);
        g.fillColor = new Color(255, 226, 90, 46);
        g.circle(0, 0, R);
        g.fill();
        g.strokeColor = new Color(214, 160, 20, 230);
        g.lineWidth = 3;
        const dashes = 22;
        for (let k = 0; k < dashes; k++) {
            const a0 = (k / dashes) * Math.PI * 2;
            const a1 = a0 + (Math.PI * 2) / dashes * 0.55;
            g.arc(0, 0, R, a0, a1, false);
            g.stroke();
        }
        // Kid-drawn angry storm cloud hovering over the zone (crayon ring stays as fallback)
        const cloud = new Node('ThunderCloud');
        cloud.layer = node.layer;
        node.addChild(cloud);
        cloud.setPosition(0, R * 0.15, 0);
        cloud.addComponent(UITransform).setContentSize(R * 1.1, R * 1.1);
        KidArt.attach(cloud, KidArt.THUNDER, R * 1.1, R * 1.1);
        const op = node.addComponent(UIOpacity);
        op.opacity = 0;
        tween(op).to(0.25, { opacity: 220 }).start();
        this._thunderNode = node;
    }

    private _clearThunderMark(): void {
        const n = this._thunderNode;
        this._thunderNode = null;
        if (n?.isValid) {
            const op = n.getComponent(UIOpacity);
            if (op) Tween.stopAllByTarget(op);
            n.destroy();
        }
    }

    /** Lightning strike: every coin centred in the zone switches to the next ring colour (changes what it matches). */
    private _strikeThunder(): void {
        const gl = this._gl;
        const spot = this._thunderSpot;
        if (!gl || !spot) return;
        const R = LadderManager.THUNDER_R;
        const colors = Math.max(1, Math.min(RING_COLORS.length, this._tier?.colors ?? 2));
        let zapped = 0;
        if (colors > 1) {
            for (const c of this._liveCoins()) {
                if (Math.hypot(c.position.x - spot.x, c.position.y - spot.y) > R) continue;
                const face = this._faces.get(c);
                if (!face) continue;
                face.color = (face.color + 1) % colors;
                const oldRing = c.getChildByName('ColorRing');
                if (oldRing?.isValid) {
                    oldRing.removeFromParent();
                    oldRing.destroy();
                }
                this._addColorRing(c, face.color % RING_COLORS.length);
                MemeChainLink.tagCoin(c, face.meme, face.color % RING_COLORS.length);
                zapped++;
            }
        }
        this._fxCaption(spot.clone(), zapped > 0 ? `⚡ ZAP! ×${zapped}` : '⚡ ZAP!', SCORE_GOLD, 30);
        gl.hitEffectManager?.shakeCamera(0.22, new Vec2(0, -1), 14);
        SoundManager.instance?.playCollisionWall();
        Haptics.hit(0.8);
        this._planThunder();
    }

    private _spawnBoard(): void {
        const gl = this._gl!;
        const tier = this._tier!;
        const prefab = gl.coinPrefab!;
        const r = gl.coinRadius;
        const { maxX, maxY, shooterY } = this._area();

        const faces = dealFaces(tier.coins, Math.max(1, tier.colors), this._memes);
        const taken: Obstacle[] = this._obstacles.map((o) => ({ x: o.x, y: o.y, r: Math.abs(o.r) }));
        taken.push({ x: 0, y: shooterY, r: r * 2 });

        for (let i = 0; i < faces.length; i++) {
            let pos: Vec3;
            if (i === 0) {
                pos = new Vec3(0, shooterY, 0);
            } else {
                pos = this._freeSpot(taken, r * 3.8 + 24, maxX, maxY)
                    ?? this._freeSpot(taken, r * 2.8 + 16, maxX, maxY)
                    ?? new Vec3(((i % 6) - 2.5) * (r * 3.2 + 24), (Math.floor(i / 6) - 1) * (r * 3.2 + 24), 0);
                taken.push({ x: pos.x, y: pos.y, r: r });
            }
            const coin = gl.spawnCoinAt(prefab, pos.x, pos.y, r);
            const face = faces[i];
            this._coins.push(coin);
            this._faces.set(coin, face);
            this._addColorRing(coin, face.color % RING_COLORS.length);
            this.skinApplier?.(coin, face.meme);
            MemeChainLink.tagCoin(coin, face.meme, face.color % RING_COLORS.length);
            const rb = coin.getComponent(RigidBody2D);
            if (rb) rb.linearDamping = gl.coinDamping;
        }
        // Coin archetypes learned in Level Mode (Heavy / Ricochet / Pulse) on harder ranks (never the shooter).
        const specials = Math.min(this._tier?.specials ?? 0, Math.max(0, this._coins.length - 2));
        if (specials > 0) {
            const ids = ['HeavyBehavior', 'RicochetBehavior', 'PulseBehavior'];
            const pool = this._coins.slice(1);
            for (let i = pool.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
            }
            for (let i = 0; i < specials; i++) gl.attachCoinBehavior(pool[i], ids[i % ids.length]);
        }
        this._shooter = this._coins[0] ?? null;
        this._totalTargets = Math.max(1, this._coins.length - 1);
        this._progressShown = 0;
        // Random mutually-exclusive table hazard: EITHER Bounce DVD OR Edge Holes (never both!).
        if (this._tier?.dvd) {
            this._applyTableHazard('dvd');
        } else {
            const roll = Math.random();
            if (roll < 0.35) this._applyTableHazard('holes');
            else if (roll < 0.50) this._applyTableHazard('dvd');
            else this._applyTableHazard('none');
        }
    }

    /** Apply mutually-exclusive table edge holes or bouncing DVD (guaranteed never active together). */
    private _applyTableHazard(mode: 'none' | 'dvd' | 'holes'): void {
        const gl = this._gl;
        if (!gl?.isValid) return;
        const table = gl.node.scene?.getComponentInChildren(TableController) ?? null;
        if (mode === 'holes' && table) {
            const count = Math.random() < 0.5 ? 2 : 3;
            const holeW = 108;
            const holes: GapInfo[] = TableController.randomEdgeHoles(table.tableWidth, table.tableHeight, count);
            table.gaps = holes;
            table.gapWidth = holeW;
            gl.gaps = holes;
            gl.gapWidth = holeW;
            table.drawTable();
            DvdBackdrop.setActive(false);
        } else {
            if (table) {
                table.gaps = [];
                table.gapWidth = 0;
                gl.gaps = [];
                gl.gapWidth = 0;
                table.drawTable();
            } else {
                gl.gaps = [];
                gl.gapWidth = 0;
            }
            DvdBackdrop.setActive(mode === 'dvd');
        }
    }

    /** Beveled enamel color ring: dark outer bezel + vibrant color band + top-left specular highlight. */
    private _addColorRing(coin: Node, colorIdx: number): void {
        const color = RING_COLORS[colorIdx % RING_COLORS.length];
        (coin as unknown as { __dvdColorIndex?: number }).__dvdColorIndex = colorIdx % RING_COLORS.length;
        const ring = new Node('ColorRing');
        ring.layer = coin.layer;
        coin.addChild(ring);
        ring.setPosition(0, 0, 0);
        const r0 = this._gl?.coinRadius ?? 32;
        ring.addComponent(UITransform).setContentSize(r0 * 2.2, r0 * 2.2);
        const g = ring.addComponent(Graphics);
        const r = r0 * 0.94;
        // Dark outer bezel for crisp separation against green felt
        g.strokeColor = new Color(14, 18, 26, 225);
        g.lineWidth = 9;
        g.circle(0, 0, r);
        g.stroke();
        // Saturated team color enamel ring
        g.strokeColor = color;
        g.lineWidth = 5.5;
        g.circle(0, 0, r);
        g.stroke();
        // Subtle top-left specular arc
        g.strokeColor = new Color(255, 255, 255, 130);
        g.lineWidth = 2;
        g.arc(0, 0, r + 1, Math.PI * 0.58, Math.PI * 1.05, false);
        g.stroke();
        // Overlay clean-rim manga gold medallion frame matching the coin's color index
        CoinMedallionFrame.attach(coin, colorIdx, r0);
    }

    private _removeCoin(coin: Node): void {
        const idx = this._coins.indexOf(coin);
        if (idx >= 0) this._coins.splice(idx, 1);
        this._faces.delete(coin);
        this._legal.delete(coin);

        const rb = coin.getComponent(RigidBody2D);
        if (rb) {
            rb.linearVelocity = new Vec2(0, 0);
            rb.angularVelocity = 0;
            rb.type = ERigidBody2DType.Static;
        }
        const ctrl = coin.getComponent(CoinController);
        if (ctrl) ctrl.isKnockingOut = true;

        Tween.stopAllByTarget(coin);
        tween(coin)
            .to(0.12, { scale: new Vec3(1.25, 1.25, 1) }, { easing: 'quadOut' })
            .to(0.18, { scale: new Vec3(0, 0, 1) }, { easing: 'quadIn' })
            .call(() => {
                if (coin.isValid) {
                    coin.removeFromParent();
                    coin.destroy();
                }
            })
            .start();
    }

    private _fxCaption(at: Vec3, text: string, color: Color, size: number): void {
        const parent = this._gl?.coinGroup;
        if (!parent?.isValid || !text) return;
        JuiceKit.caption(parent, at, text, color, size, true);
    }

    // ── HUD ──────────────────────────────────────────────────────────────

    private _buildHud(): void {
        const uiCanvas = director.getScene()?.getChildByName('UICanvas');
        if (!uiCanvas?.isValid) return;
        const uiManagerNode = uiCanvas.getChildByName('UIManager');
        const below = uiManagerNode ? uiManagerNode.getSiblingIndex() : Math.max(0, uiCanvas.children.length - 1);

        // Single slim translucent dark top bar: Left "You 0" · Center thin timer bar (8.9s) · Right "AI 0"
        const root = new Node('Ladder_HUD');
        root.layer = uiCanvas.layer;
        uiCanvas.addChild(root);
        root.setSiblingIndex(below);
        const canvasW = uiCanvas.getComponent(UITransform)?.width || 720;
        const inset = HudSafeArea.insets();
        const hudW = Math.max(220, Math.min(316, Math.round(canvasW - (inset.left + inset.right + 280))));
        const hudH = 44;
        root.addComponent(UITransform).setContentSize(hudW, hudH);
        const widget = root.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAbsoluteTop = true;
        widget.top = 16 + HudSafeArea.insets().top;
        widget.isAlignHorizontalCenter = true;
        widget.horizontalCenter = 0;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        widget.updateAlignment();

        root.angle = 0;
        const bg = root.addComponent(Graphics);
        bg.fillColor = new Color(12, 16, 24, 184);
        bg.roundRect(-hudW / 2, -hudH / 2, hudW, hudH, 22);
        bg.fill();
        bg.strokeColor = new Color(255, 255, 255, 36);
        bg.lineWidth = 1.0;
        bg.roundRect(-hudW / 2, -hudH / 2, hudW, hudH, 22);
        bg.stroke();

        // Thin 4px timer bar centered in the translucent top bar
        const barNode = new Node('DuoProgressBar');
        barNode.layer = root.layer;
        root.addChild(barNode);
        barNode.setPosition(0, -10, 0);
        barNode.angle = 0;
        barNode.addComponent(UITransform).setContentSize(112, 6);
        this._progressGfx = barNode.addComponent(Graphics);
        this._progressLbl = null;

        this._hudRoot = root;
        // Left: player score, Center: timer countdown, Right: AI score
        const sideW = Math.max(66, Math.round(hudW * 0.29));
        const sideX = Math.round(hudW * 0.5 - sideW * 0.5 - 12);
        const midW = Math.max(78, hudW - sideW * 2 - 20);
        this._scoreLabel = this._makeLabel(root, -sideX, 0, sideW, 15, new Color(242, 246, 252, 245));
        this._scoreLabel.horizontalAlign = Label.HorizontalAlign.LEFT;
        this._statusLabel = this._makeLabel(root, 0, 6, midW, 13, new Color(216, 226, 240, 235));
        this._tierLabel = this._makeLabel(root, sideX, 0, sideW, 15, new Color(242, 246, 252, 245));
        this._tierLabel.horizontalAlign = Label.HorizontalAlign.RIGHT;
        this._cornerMetaLabel = null;
        this._cornerBadge = null;

        this._buildPassButton(uiCanvas, below);
        this._buildDemoButton(uiCanvas, below);
        this._refreshHud();
        this._updateProgressBar(1);
    }

    /** Clean thin 4px timer bar inside the slim translucent top scoreboard. */
    private _updateProgressBar(dt: number): void {
        const g = this._progressGfx;
        if (!g?.isValid) return;

        const barW = 108;
        const barH = 4;
        const turnMax = Math.max(1, this._tier?.turnSeconds ?? 12);
        const targetRatio = this._demoStep > 0
            ? this._demoStep / 3
            : Math.max(0, Math.min(1, this._timeLeft / turnMax));

        this._progressShown += (targetRatio - this._progressShown) * Math.min(1, dt * 12);
        const fillRatio = Math.max(0.03, Math.min(1, this._progressShown));
        const low = this._demoStep === 0 && this._timeLeft <= 3;

        g.clear();
        g.fillColor = new Color(255, 255, 255, 34);
        g.roundRect(-barW / 2, -barH / 2, barW, barH, 2);
        g.fill();

        const fillW = Math.max(barH, Math.round(barW * fillRatio));
        g.fillColor = low
            ? new Color(235, 86, 76, 235)
            : this._currentSide === 'player'
                ? new Color(76, 214, 146, 230)
                : new Color(224, 168, 72, 220);
        g.roundRect(-barW / 2, -barH / 2, fillW, barH, 2);
        g.fill();
    }

    /** Subtle pulsing glowing ring directly underneath the active coin (replaces bright green YOU / AI bubble). */
    private _updateSelfMarker(): void {
        const gl = this._gl;
        const shooter = this._shooter;
        if (!gl?.coinGroup?.isValid || !this._isLive(shooter) || this._demoStep > 0 || this._state === 'ended') {
            this._hideSelfMarker();
            return;
        }
        const ctrl = shooter.getComponent(CoinController);
        if (ctrl?.isDragging || this._state === 'resolving') {
            this._hideSelfMarker();
            return;
        }

        if (!this._selfMarker?.isValid) {
            const m = new Node('LadderSelfMarker');
            m.layer = gl.coinGroup.layer;
            gl.coinGroup.addChild(m);
            m.setSiblingIndex(0);
            m.addComponent(UITransform).setContentSize(112, 112);
            this._selfMarkerBg = m.addComponent(Graphics);
            this._selfMarkerLbl = null;
            this._selfMarker = m;
        }

        const isYou = this._state === 'player';
        if (isYou) {
            // Player's playable coin uses CoinController's soft pulsing white selection ring (rgba(255,255,255,0.45)).
            this._hideSelfMarker();
            return;
        }
        const r = gl.coinRadius;
        const pulse = 0.5 + 0.5 * Math.sin(this._selfBobTime * 4.8);
        this._selfMarker.active = true;
        this._selfMarker.setSiblingIndex(0);
        this._selfMarker.setPosition(shooter.position.x, shooter.position.y, 0);

        if (this._selfMarkerBg?.isValid) {
            const g = this._selfMarkerBg;
            g.clear();
            const outerR = r + 7 + pulse * 4.5;
            const innerR = r + 3.5 + pulse * 2.0;
            g.strokeColor = new Color(235, 92, 78, Math.round(44 + pulse * 36));
            g.lineWidth = 5.0;
            g.circle(0, 0, outerR);
            g.stroke();
            g.strokeColor = new Color(248, 130, 114, Math.round(135 + pulse * 60));
            g.lineWidth = 2.0;
            g.circle(0, 0, innerR);
            g.stroke();
        }
    }

    private _hideSelfMarker(): void {
        if (this._selfMarker?.isValid) this._selfMarker.active = false;
    }

    private _buildPassButton(uiCanvas: Node, siblingIndex: number): void {
        const btn = new Node('Ladder_Pass');
        btn.layer = uiCanvas.layer;
        uiCanvas.addChild(btn);
        btn.setSiblingIndex(siblingIndex);
        // Landscape Left Side Panel: Pass button sits cleanly below PULL/PUSH toggle
        const w = 106;
        const h = 36;
        btn.addComponent(UITransform).setContentSize(w, h);
        const widget = btn.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAbsoluteTop = true;
        widget.top = 118 + HudSafeArea.insets().top;
        widget.isAlignLeft = true;
        widget.isAbsoluteLeft = true;
        widget.left = 14 + HudSafeArea.insets().left;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        widget.updateAlignment();
        btn.addComponent(UIOpacity);

        // Sleek dark obsidian pill matching left side panel
        btn.angle = 0;
        const g = btn.addComponent(Graphics);
        g.fillColor = new Color(15, 15, 18, 217);
        g.roundRect(-w / 2, -h / 2, w, h, 18);
        g.fill();
        g.strokeColor = new Color(255, 255, 255, 26);
        g.lineWidth = 1.0;
        g.roundRect(-w / 2, -h / 2, w, h, 18);
        g.stroke();

        this._passLabel = this._makeLabel(btn, 0, 0, w - 12, 12, new Color(232, 234, 237, 240));
        btn.on(Node.EventType.TOUCH_END, () => {
            if (this._demoStep > 0) this.skipDemo();
            else this.passTurn();
        }, this);
        this._passBtn = btn;
        this._refreshPassButton();
    }

    /** Landscape Right Side Panel "?" utility icon (below Quit / Audio / Haptics). */
    private _buildDemoButton(uiCanvas: Node, siblingIndex: number): void {
        const btn = new Node('Ladder_DemoBtn');
        btn.layer = uiCanvas.layer;
        uiCanvas.addChild(btn);
        btn.setSiblingIndex(siblingIndex);
        const s = 38;
        btn.addComponent(UITransform).setContentSize(s, s);
        const widget = btn.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAbsoluteTop = true;
        widget.top = 216 + HudSafeArea.insets().top;
        widget.isAlignRight = true;
        widget.isAbsoluteRight = true;
        widget.right = 16 + HudSafeArea.insets().right;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        widget.updateAlignment();

        btn.angle = 0;
        const g = btn.addComponent(Graphics);
        g.fillColor = new Color(15, 15, 18, 217);
        g.circle(0, 0, s / 2);
        g.fill();
        g.strokeColor = new Color(255, 255, 255, 26);
        g.lineWidth = 1.0;
        g.circle(0, 0, s / 2);
        g.stroke();

        const lbl = this._makeLabel(btn, 0, 0, s, 18, new Color(235, 242, 252, 200));
        lbl.string = '?';
        btn.on(Node.EventType.TOUCH_END, () => this.watchExampleRounds(), this);
        this._demoBtn = btn;
    }

    private _refreshPassButton(): void {
        if (!this._passBtn?.isValid || !this._passLabel) return;
        if (this._demoStep > 0) {
            this._passBtn.active = true;
            this._passLabel.string = LadderContent.t('ladder_demo_skip');
            const op = this._passBtn.getComponent(UIOpacity);
            if (op) op.opacity = 255;
            if (this._demoBtn?.isValid) this._demoBtn.active = false;
            return;
        }
        if (this._demoBtn?.isValid) this._demoBtn.active = this._state !== 'ended' && !this._finishing;
        if (!this._tier || this._tier.passes <= 0) {
            this._passBtn.active = false;
            return;
        }
        this._passBtn.active = true;
        this._passLabel.string = LadderContent.t('ladder_pass_btn', { n: this._passesLeft });
        const usable = this._state === 'player' && this._passesLeft > 0;
        const op = this._passBtn.getComponent(UIOpacity);
        if (op) op.opacity = usable ? 255 : 110;
    }

    private _makeLabel(parent: Node, x: number, y: number, width: number, size: number, color: Color): Label {
        const node = new Node('Label');
        node.layer = parent.layer;
        parent.addChild(node);
        node.setPosition(x, y, 0);
        node.addComponent(UITransform).setContentSize(width, size + 8);
        const lbl = node.addComponent(Label);
        lbl.useSystemFont = true;
        lbl.fontFamily = 'Menlo, Consolas, monospace';
        lbl.fontSize = size;
        lbl.lineHeight = size + 4;
        lbl.isBold = true;
        lbl.horizontalAlign = Label.HorizontalAlign.CENTER;
        lbl.verticalAlign = Label.VerticalAlign.CENTER;
        lbl.overflow = Label.Overflow.SHRINK;
        lbl.color = color;
        lbl.enableOutline = false;
        return lbl;
    }

    private _refreshHud(): void {
        if (!this._scoreLabel || !this._statusLabel) return;

        if (this._demoStep > 0) {
            if (this._tierLabel) this._tierLabel.string = `DEMO ${this._demoStep}/3`;
            const key = this._demoStep === 1 ? 'ladder_demo_1' : this._demoStep === 2 ? 'ladder_demo_foul' : 'ladder_demo_2';
            const title = LadderContent.t(key);
            if (title !== this._lastScoreText) {
                this._lastScoreText = title;
                this._scoreLabel.string = title;
            }
            const sub = LadderContent.t('ladder_demo_watch');
            if (sub !== this._lastStatusText) {
                this._lastStatusText = sub;
                this._statusLabel.string = sub;
                this._statusLabel.color = new Color(216, 226, 240, 235);
                this._lastLowTime = false;
            }
            return;
        }

        const isZh = LadderContent.t('ladder_your_turn').indexOf('你') >= 0;
        const youPrefix = isZh ? '你' : 'You';
        const pMult = this._playerMult > 1 ? ` ×${this._playerMult}` : '';
        const aMult = this._aiMult > 1 ? ` ×${this._aiMult}` : '';
        const leftText = `${youPrefix} ${this._playerScore}${pMult}`;
        const rightText = `AI ${this._aiScore}${aMult}`;

        if (leftText !== this._lastScoreText) {
            this._lastScoreText = leftText;
            this._scoreLabel.string = leftText;
        }
        if (this._tierLabel && this._tierLabel.string !== rightText) {
            this._tierLabel.string = rightText;
        }

        if (this._state === 'ended') {
            if (this._lastStatusText !== '') { this._lastStatusText = ''; this._statusLabel.string = ''; }
            return;
        }

        const matchSec = Math.ceil(Math.max(0, this._matchTimeLeft));
        const mm = Math.floor(matchSec / 60);
        const ss = String(matchSec % 60).padStart(2, '0');
        const turnTime = Math.max(0, this._timeLeft);
        const statusText = `${mm}:${ss} · ${turnTime.toFixed(1)}s`;
        if (statusText !== this._lastStatusText) {
            this._lastStatusText = statusText;
            this._statusLabel.string = statusText;
        }
        const low = matchSec <= 10 || turnTime <= 3;
        if (low !== this._lastLowTime) {
            this._lastLowTime = low;
            this._statusLabel.color = low
                ? new Color(242, 98, 88, 255)
                : new Color(216, 226, 240, 235);
        }
    }

    protected onDestroy(): void {
        game.off(Game.EVENT_HIDE, this._onAppHide, this);
        game.off(Game.EVENT_SHOW, this._onAppShow, this);
        this.unscheduleAllCallbacks();
        if (this._hudRoot?.isValid) this._hudRoot.destroy();
        if (this._cornerBadge?.isValid) this._cornerBadge.destroy();
        if (this._passBtn?.isValid) this._passBtn.destroy();
        if (this._demoBtn?.isValid) this._demoBtn.destroy();
        if (this._selfMarker?.isValid) this._selfMarker.destroy();
        this._coins.length = 0;
        this._faces.clear();
        this._legal.clear();
        this._gl = null;
        this._hudRoot = null;
        this._passBtn = null;
        this._demoBtn = null;
        this._selfMarker = null;
    }
}
