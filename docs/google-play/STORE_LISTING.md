# CoinDuel — Google Play Store Listing & Submission Kit

Copy-paste every required field into **Google Play Console**. All accompanying graphics, screenshots, Data Safety CSV, and Android `.aab` build configs live in `docs/google-play/` and `CoinDuel2D/tools/`.

---

## 1. App Identity
- **App Name:** `CoinDuel`
- **Package Name (Application ID):** `com.shadowcandle.coinduel`
- **App / Game:** `Game`
- **Category:** `Arcade` *(secondary tag: `Puzzle`, `Strategy`, `Casual`)*
- **Free or Paid:** `Free`
- **Privacy Policy URL:** `https://meyyds34555343.github.io/LiteProjects/privacy.html`

---

## 2. Store Listing Text (English — Default)

### Short Description *(78 / 80 chars)*
```
Flick coins, shatter crates, trigger Chain Reactions & win 1-min Ladder duels!
```

### Full Description *(English)*
```
Flick one coin. Trigger a Chain Reaction. Clear the board.

CoinDuel is a tactile 2D coin-flicking strategy & arcade game built for crisp landscape play. Aim off stone rails, smash destructible crates and explosive ember barrels, and watch matching coins detonate together in an instant Chain Reaction!

KEY FEATURES
• Instant Chain Reactions: Every coin carries a unique link pattern — Circle, Row, Cross, or Diamond. Land a clean hit to shatter linked clusters together with glowing gold ⚡ CHAIN REACTION multipliers.
• Destructible Dungeon Obstacles: Smash 2-hit Wooden Crates (+10 bonus, or 1-hit plow-through with DOGE BULLION), detonate 1-hit Ember Barrels for radial shockwaves & fire trails, slice through Fragile Crystals to extend combo windows, and bank off Spinning Saw Bumpers.
• 20-Stage Level Mode: Conquer handcrafted puzzles across 3 themed biomes — Stone Dungeon, Mossy Planks, and Lava Forge — complete with built-in winning replays and star milestones.
• 1-Minute Ranked Ladder (vs. AI): Fast-paced 60-second duels where the highest score at 0:00 wins! Match by color or meme, manage tactical Pass tokens, and climb from Bronze to Diamond.
• Coin Vault & Upgrades: Earn CDU and Shards from victories to unlock and upgrade PEPE STRIKER (+Chain radius), DOGE BULLION (Heavy Impact & payout bonus), and CAT RICOCHET (Bank Shot & Ladder bonus).
• Flexible Controls: Switch anytime between PULL (slingshot) and PUSH (direct swipe) aiming, plus a live Hitbox Scanner (SCAN) and toggleable haptics.
• Pure Play: Offline-friendly, zero ads, zero paywalls, and no account required.

Line up your shot. Smash the crates. Rule the table!
```

---

## 3. Store Listing Text (简体中文 — Optional Localization)

### Short Description *(36 / 80 chars)*
```
横屏物理弹币对决！击碎木箱与火药桶，触发全屏连消，1分钟天梯决胜负！
```

### Full Description *(简体中文)*
```
弹出一枚硬币，引爆全屏连锁反应！

《CoinDuel》是一款专为横屏打造的物理弹射策略街机游戏。精准借库反弹、击碎可破坏木箱与火药桶，一杆触发全屏 ⚡ CHAIN REACTION 连锁消除！

核心亮点：
• 连锁反应（Chain Reaction）：每枚硬币拥有专属连消形状（圆形、横排、十字、菱形），命中即可触发同款硬币同步炸裂！
• 可破坏机关与三大主题：穿梭「石砖地牢」「苔藓木板」「熔岩锻炉」三大场景，击碎 2 血木箱（+10 分）、引爆火药桶冲击波与火焰轨迹、击穿脆弱水晶延长连消窗口、借锯轮高速反弹！
• 20 关闯关模式：关卡自带通关演示回放与星级进度，步步进阶。
• 1 分钟天梯对决（vs AI）：60 秒限时积分赛，时间归零时得分最高者获胜！支持同色/同 Meme 匹配与战术让过（Pass）。
• 硬币金库与养成：赢取 CDU 与碎片，解锁并升级 PEPE STRIKER（连消范围）、DOGE BULLION（重击破箱与收益加成）、CAT RICOCHET（借库与天梯加成）。
• 双操作模式：随时切换 PULL（弹弓拉射）与 PUSH（直推滑动），纯净无广告、离线畅玩。
```

---

## 4. Release Notes (`v1.0.0`, Version Code `1`)
- **EN:** `Initial release of CoinDuel! Play 20 handcrafted stages across 3 biomes, compete in 1-minute Ranked Ladder duels against AI, smash destructible crates/barrels/crystals, and upgrade your Coin Vault.`
- **ZH:** `《CoinDuel》首个正式版本上线！体验三大主题 20 道连消关卡、1 分钟天梯积分对决、可破坏木箱/火药桶/水晶机关以及硬币金库养成。`

---

## 5. Google Play Console Questionnaire Answers
- **App Access:** All functionality is available without special access (no login required).
- **Ads:** `No, my app does not contain ads.`
- **In-App Purchases:** `No` *(CDU & Shards are 100% earned in-game; no real-money transactions).*
- **Data Safety:** Import `docs/google-play/DATA_SAFETY_CSV.csv` directly → **`No data collected`**, **`No data shared`**.
- **Content Rating (IARC):** No violence/gore, no gambling, no user chat/UGC, no purchases → **Everyone / PEGI 3**.
- **Target Audience:** **`13–15, 16–17, 18+`**.

---

## 6. Store Graphic Assets (in `docs/google-play/`)
| Asset | File | Spec | Status |
|---|---|---|---|
| **App Icon** | `docs/google-play/app_icon_512x512.png` | `512 × 512` PNG (opaque) | Ready |
| **Feature Graphic** | `docs/google-play/feature_graphic_1024x500.png` | `1024 × 500` PNG (opaque) | Ready |
| **Phone / Tablet Screenshots (16:9)** | `docs/google-play/screenshots/01..04_*.png` | `1280 × 720` PNG | Ready |
| **Android Launcher Icons** | `CoinDuel2D/settings/icons/google-play/mipmap-*/ic_launcher.png` | `mdpi`..`xxxhdpi` | Ready |
| **Data Safety CSV** | `docs/google-play/DATA_SAFETY_CSV.csv` | Play Console CSV | Ready |
| **Privacy Policy** | `docs/privacy.html` | Hosted HTTPS URL | Ready |
| **Android Build Preset** | `CoinDuel2D/tools/android-build-config.json` | Cocos 3.8.8 `.aab` API 36 | Ready |
| **Keystore Helper** | `CoinDuel2D/tools/make-android-keystore.ps1` | RSA 2048 upload key | Ready |
