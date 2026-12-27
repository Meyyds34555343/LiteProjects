# CoinDuel — Google Play Store Listing & Submission Kit

Use this file to copy-paste every required field into **Google Play Console**.

---

## 1. App Identity
- **App Name:** `CoinDuel`
- **Package Name (Application ID):** `com.shadowcandle.coinduel`
- **App / Game:** `Game`
- **Category:** `Arcade` *(or `Puzzle`)*
- **Free or Paid:** `Free`
- **Privacy Policy URL:** `https://meyyds34555343.github.io/LiteProjects/privacy.html` *(host `docs/privacy.html` via GitHub Pages or your studio domain)*

---

## 2. Store Listing Text (English — Default)

### Short Description *(76 / 80 chars)*
```
Flick, aim, and trigger massive Chain Strikes in this hand-drawn coin game!
```

### Full Description *(English)*
```
Flick one coin. Shatter the whole board.

CoinDuel is a tactile, hand-drawn coin-flicking arcade puzzle game set on a charming colored-pencil sketchbook tabletop. Pull back, line up your angle, and hit ONE coin cleanly — then watch matching meme coins inside its shape zone explode together in an instant Chain Strike!

WHY YOU'LL LOVE COINDUEL
• Instant Chain Strikes: Every meme coin has its own clear pattern — Circle, Row, Cross, or Diamond. Hit the right target and shatter the entire cluster in one satisfying burst.
• Precision 1-Coin Physics: Clean hits keep your combo alive, rail bank shots multiply your score (×2 / ×3), and red hitbox rings warn you before a 2-coin foul.
• Level Mode: Hand-crafted Chain Strike puzzles with obstacles, mud traps, edge holes, and stage clear replays.
• Ladder Mode vs. AI: Fast-paced turn-based duels with matching rules (same color or same meme), tactical Pass tokens, a shot clock, and climbable ranks from Bronze to Diamond.
• Meme Codex: Collect and unlock meme coins as you play, listen to their voices, and discover each coin's special Chain Strike pattern.
• Play Anywhere: Offline-friendly, crisp haptic feedback (toggleable anytime), and zero intrusive ads or paywalls.

Pull back. Find the sweet spot. Clear the table!
```

---

## 3. Store Listing Text (简体中文 — Optional Localization)

### Short Description *(34 / 80 chars)*
```
手绘彩铅风弹币消除！一杆瞄准触发全屏形状连消，闯关与天梯对决停不下来！
```

### Full Description *(简体中文)*
```
拉动一枚硬币，一杆炸碎全场！

《CoinDuel》是一款采用手绘彩铅素描风格的物理弹射连消游戏。向后拉动瞄准、精准撞击单枚硬币，触发每枚 Meme 硬币专属的搜索形状（圆形、横排矩形、十字、菱形），把范围内的同款硬币同步炸裂清除！

核心亮点：
• 形状连消（Chain Strike）：不用纠结硬币朝向，看准每枚币的专属消除形状，一杆触发全屏同步碎裂！
• 精准弹射物理：支持库边反弹加倍（×2 / ×3）、实时碰撞圈预警防犯规，手感顺滑解压。
• 闯关模式：从3秒上手连消教学到障碍、泥潭、桌边洞口与冰冻/击退等趣味机制，步步进阶。
• 天梯对决：与 AI 轮流交锋，同色或同 Meme 才能击打，搭配限时出杆、战术让过（Pass）与段位晋升。
• Meme 图鉴：收集解锁各具特色的 Meme 硬币与专属语音，离线也能随时畅玩，纯净无广告。
```

---

## 4. Release Notes (`v1.0.0`, Version Code `1`)
- **EN:** `Initial release of CoinDuel! Play handcrafted Chain Strike stages, climb Ladder ranks against AI, and collect meme coins in the Codex.`
- **ZH:** `《CoinDuel》首个正式版本上线！体验形状连消闯关、天梯 AI 对决与 Meme 图鉴收集。`

---

## 5. Google Play Console Questionnaire Answers
- **App Access:** All functionality is available without special access (no login required).
- **Ads:** `No, my app does not contain ads.`
- **In-App Purchases:** `No`
- **Data Safety:**
  - *Does your app collect or share any of the required user data types?* → **`No`**
  - *(All saves stay local on the device; optional CDN asset sync is read-only.)*
- **Content Rating (IARC):**
  - Violence / Gore / Gambling / Chat / User-generated sharing / Purchases → **`No`** to all → rates **Everyone / PEGI 3**.
- **Target Audience:** Recommend **`13–15, 16–17, 18+`** (unless you specifically want to go through Google's stricter Families Policy review).

---

## 6. Store Graphic Assets (in `docs/google-play/`)
| Asset | File | Exact Spec | Status |
|---|---|---|---|
| **App Icon** | `docs/google-play/app_icon_512x512.png` | `512 × 512` PNG (opaque) | Ready |
| **Feature Graphic** | `docs/google-play/feature_graphic_1024x500.png` | `1024 × 500` PNG (opaque) | Ready |
| **Phone Screenshots** | *(capture 3–4 landscape 16:9 shots from Release build, Debug OFF)* | `1280 × 720` or `1920 × 1080` PNG/JPG | Capture on device / clean preview |
