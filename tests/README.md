# BrewCraft QA Harness & Golden Matrix

可重跑的參數快照比對工具，用來確保重構與版本演進期間**手沖參數計算公式零飄移**。

## 設計原則

- **驅動真實 App 邏輯**：`tests/app-harness.mjs` 直接讀取專案根目錄的 `index.html`，解析其 HTML 元素與 `<script>` 區塊，在 Node.js `vm` 環境觸發 `DOMContentLoaded` 並呼叫既有函式（`selectRoast`、`selectMethod`、`selectBrewMode`、`onDoseCommit`、`calculateAndRender`、`getStepPourDuration`、`getStepWrittenFlowRate`），**不複製任何平行公式**。
- **零外部相依**：僅使用 Node.js 內建模組（無需 `npm install`）。
- **同步檢查 app 執行期例外與物理不變量**：若初始化或任一組合出現 `console.error`、未攔截例外、DOM 顯示值與狀態不一致、時間軸斷裂或累計水量不合，均判定失敗並回傳非零 exit code。

## 測試矩陣（240 組）

| 維度 | 數量 | 項目 |
| --- | ---: | --- |
| 手法 (`method`) | 6 | `four_six`, `single_pour`, `three_stage`, `hoffmann`, `matsuya`, `immersion` |
| 烘焙度 (`roast`) | 5 | `light`, `medium_light`, `medium`, `medium_dark`, `dark` |
| 粉量 (`dose`) | 4 | `10`, `15`, `20`, `30` (g) |
| 冰熱 (`brewMode`) | 2 | `hot`, `iced` |
| **總計** | **240** | `6 × 5 × 4 × 2 = 240` |

> 各組合在預設平衡風味（`balance`）、錐形濾杯（`conical`）、零手動微調下，依 `selectRoast → selectMethod → selectBrewMode → onDoseCommit` 順序套用（與 `applyOriginalMethodConfig()` 行為一致，確保順序無關且可重現）。

## 快照欄位

每組 key 為 `<method>|<roast>|<dose>g|<brewMode>`，包含：

- `waterTemp`：水溫 (°C)
- `ratio` / `ratioLabel`：粉水比（如 `15` / `"1:15"`）
- `grind`：起始研磨度
- `totalWater`：總注水熱水量 (g，與 `#param-water` 一致)
- `iceWeight`：下壺冰量 (g；熱沖固定 `0`，冰沖為總液重 40%)
- `totalLiquidMass`：總液重 (`totalWater + iceWeight`)
- `totalDurationSec`：總沖煮秒數
- `steps[]`：每段步驟陣列
  - `index`, `name`
  - `amount`（本段注水量 g）、`cumulative`（累計注水量 g）
  - `startSec`, `endSec`, `durationSec`（起訖時間與段長秒數）
  - `pourDurationSec`（實際注水秒數）、`flowType`、`flowRateGps`（流速 g/s）

## 執行方式

需 Node.js 18+（於專案根目錄執行）：

### 1. 比對 diff（預設模式，供日常回歸與各批次驗收）

```bash
node tests/golden-matrix.mjs
# 或明確指定 diff 模式
node tests/golden-matrix.mjs --diff
```

- 全部 240 組一致且無 app 例外 → 輸出 `PASS: 240/240 ...`，exit code `0`。
- 任一組欄位差異、缺漏、多出或發生 app 例外 → 逐組逐欄位列出預期值與實際值，exit code `1`。

### 2. 產生 / 更新 golden 快照

僅在**預期且經審核的參數基線建立或變更**時使用：

```bash
node tests/golden-matrix.mjs --update
# 別名：node tests/golden-matrix.mjs generate
```

會覆寫 `tests/golden-matrix.json`（若偵測到 app 錯誤或物理不變量失敗則拒絕寫入並回傳 exit code `1`）。

### 3. 沖煮模式單一時鐘同步驗證

驗證沖煮模式剖視圖、俯視導引盤、流速曲線與圓形進度環是否完全由單一 `requestAnimationFrame` 時鐘同步驅動，含暫停/繼續/重設/3 秒倒數/跳段/完成/背景分頁/`prefers-reduced-motion` 與原版 SVG 密度檢查：

```bash
node tests/brew-clock.mjs
```

### 4. v2.14.0 功能與舊資料相容驗證

驗證按住烘焙雙擊回退（不與 hold 衝突、最淺停住不循環、鍵盤無障礙）、評分記錄濾杯與口感標籤（寫入 `methodRatings`、顯示與搜尋、零參數影響、舊資料相容）、版本號全同步與沖煮模式克數字級規則：

```bash
node tests/v214-features.mjs
```

### 5. 進階參數

```bash
node tests/golden-matrix.mjs --diff --verbose
node tests/golden-matrix.mjs --diff --json
node tests/golden-matrix.mjs --diff --golden tests/golden-matrix.json --html index.html
```

## 檔案清單

- `tests/app-harness.mjs`：`index.html` 無頭載入器與輕量 DOM 驅動層
- `tests/golden-matrix.mjs`：240 組矩陣執行、不變量驗證、golden 產生與 diff CLI
- `tests/golden-matrix.json`：已凍結之 240 組 golden 參數快照
- `tests/brew-clock.mjs`：沖煮模式單一時鐘（剖視圖／俯視導引盤／流速曲線）同步回歸測試
- `tests/v214-features.mjs`：v2.14.0 雙擊回退、評分記錄濾杯／口感標籤、舊資料相容與版本同步自動化測試
- `tests/animation-clock-audit.md`：全站動畫驅動點審計與單一時鐘重構說明
- `tests/color-tokens.md`：色彩 Token 收斂表（230 → 38 種 hex 完整映射與驗證指令）
- `tests/README.md`：本說明文件
