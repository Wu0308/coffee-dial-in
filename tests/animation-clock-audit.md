# BrewCraft 動畫審計與沖煮模式單一時鐘重構報告

## 1. 全站動畫與計時驅動點審計（重構前基線）

重構前對 `index.html` 全檔進行 `requestAnimationFrame`、`setInterval`、`setTimeout`、CSS `@keyframes` 與 `transition` 審計，完整盤點如下：

### A. 沖煮模式（Zen Mode / `#zen-barista-modal`）原有驅動點與漂移根因

| 視覺 / 模組 | 重構前驅動機制 | 時間來源 | 發現之漂移與不同步根因 |
| --- | --- | --- | --- |
| **計時器主迴圈** | `timerInterval = setInterval(onTimerTick, 200)`（5 Hz） | `Date.now()` 牆鐘（每 tick 重複呼叫 2–3 次） | 1. 200ms 輪詢未與螢幕 VSync 對齊，流速曲線游標以 5 fps 跳動。<br>2. `Date.now()` 非單調時鐘，易受系統校時跳動。<br>3. 單一 tick 內多次重讀 `Date.now()`，三視覺拿到不同毫秒值。 |
| **沖煮前 3 秒倒數** | `brewCountdownTimer = setInterval(..., 1000)` | 獨立 1000ms interval | 與主計時器分離，受事件迴圈排程累積誤差影響。 |
| **流速曲線** (`#zen-water-curve-svg`) | `updateWaterCurvePlayback()` → `updateZenWaterCurvePlayback()` | 連續浮點 `liveSec` + `effectivePourSec` | 每 200ms 重寫整塊 `innerHTML`（無謂 DOM 重建）；與剖視圖/俯視導引盤使用不同注水窗邊界。 |
| **沖煮剖視圖** (`#zen-dripper-host`) | `applyMorphingDripperState('zen', ...)` + 7 組獨立 CSS `@keyframes` (`directorStreamFlow` 0.55s, `directorDropFall` 1.15s, `directorBloomExpand` 2.2s, `streamDown` 0.8s, `steamRise` 2.2–2.8s, `iceBob` 3.2/3.8s) + 6 組 CSS `transition` (0.25–0.45s) | 整數 `timerSeconds` + 整數 `tPour` + 獨立 CSS 動畫時間軸 | 1. **注停邊界分裂**：流速曲線以 `effectivePourSec = amount / flowRate` 切換注水/停壺，剖視圖卻以 `Math.floor(timerSec - startSec) < tPour` 切換，導致「曲線已停壺 0.0 g/s 但剖視圖仍在注水」或反向錯位；且四六法最後一注 `amount > 0` 標為 `drain_rest` 時 `resolveLiveStepDirective` 短路，造成注水窗內曲線爬升但剖視/導引盤仍停在「停壺落水」。<br>2. **延遲落後**：液面 `transition: y 0.45s ease` 與粉層 `transition: d 0.42s` 落後流速曲線近半秒。<br>3. **獨立 CSS 時鐘**：水流、點滴、悶蒸膨脹、蒸氣、冰塊皆依節點插入時刻各自起跑，跳段或前景回復時與沖煮時間脫鉤。 |
| **俯視導引盤** (`#zen-choreography-host`) | `updateChoreographyRing()` + 8 組獨立 CSS `@keyframes` (`choreoRotate` 1.6–2.8s, `choreoSpiralRadius` 4.8s, `choreoBloomRadius` 5.6s, `choreoVigorousRadius` 3.2s, `choreoCenterPulse` 1.5s, `choreoDripRipple` 1.6s, `choreoDrainContract` 2.4s, `choreoSteepBreath` 2.6s) | 整數 `timerSeconds` + 整數 `tPour` + 獨立 CSS 動畫時間軸 | 1. 同剖視圖，注停邊界與流速曲線錯位。<br>2. 繞圈角度與半徑依瀏覽器 CSS 時間軸各自運行，非由沖煮經過時間驅動。 |
| **圓形進度環** (`#zen-progress-ring-arc`) | `updateZenProgressRing()` + CSS `transition: stroke-dashoffset 0.45s` | 連續 `liveSec` + CSS 0.45s 補間 | 0.45s 補間在 60fps 逐幀更新時會持續重啟並使進度環落後流速曲線游標。 |

### B. 非沖煮模式之既有驅動點（審計保留，不跨界改動）

| 位置 | 驅動機制 | 用途與狀態 |
| --- | --- | --- |
| 首頁手法剖視輪播 (`methodCutawayLoop`) | 獨立 `methodCutawayRAF` (`performance.now()`) | 6 張手法預覽卡片展示用，已有 `prefers-reduced-motion: reduce` 停跑與 `change` 監聽，屬首頁決策區。 |
| 首頁按住烘焙 (`roastHoldTick`) | 互動期 `roastHoldRAF` | 僅在按住烘焙豆子手勢期間啟動，放開即 `cancelAnimationFrame`。 |
| 一次性 UI 回饋 | `setTimeout` / 單次 `requestAnimationFrame` | Toast 進退場 (`showBrewNotice`)、Zen 進場 850ms class 清理、兩段式重設 3s 逾時、靈感翻牌、震動視覺降級脈動、參數自動儲存 debounce 等。 |
| 歷史遺留常數 (`STEP_ANIMATION_SVGS`) | 靜態字串表（無執行期引用） | 本批維持不動，避免越界變動。 |

---

## 2. 單一時鐘重構設計（Single Brew Clock Engine）

### 核心架構

1. **單一單調時間源**：
   - `getBrewClockNowMs()` 採用單調遞增的 `performance.now()`（環境無支援時才降級 `Date.now()`），徹底不受牆鐘回撥影響。
   - `brewClockRAF` 為沖煮模式**唯一**的 `requestAnimationFrame` 迴圈，同時驅動**沖煮前 3 秒倒數**與**沖煮計時**；透過 `scheduleBrewClockLoop()` 單例守衛保證任何時刻最多只有 1 條 rAF。
   - **背景分頁音訊安全備援**：僅在 `document.hidden === true`（瀏覽器暫停 rAF）且正在沖煮/倒數時啟動 `brewBgFallbackTimer`（500ms）以維持換段與完成提示音；一旦回到前景（`visibilitychange` → `visible`），立即清除備援 interval 並以同一 `elapsedSec` 同幀校正三大視覺。

2. **單幀快照不變量 (`computeBrewFrameSnapshot(elapsedSec)`)**：
   - 每個 rAF 幀只計算**一次** `frame = computeBrewFrameSnapshot(elapsedSec)`，產出統一的：
     - `elapsedSec`、`wholeSec`、`tClamped`、`profile`（來自既有 `getWaterProfileState`，公式零改動）
     - `activeIndex`、`stepProgress`、`remainingSec`、`overtimeSec`
     - `directive`（`resolveLiveStepDirective` 與 `getWaterProfileState` 共用同一 `effectivePourSec` 與精確邊界 `currentSec < startSec + pourWindowSec`，徹底消除注停邊界錯位）
     - `phaseElapsedSec`（由 `elapsedSec` 推導之子階段經過秒數）、`fillPct`（由連續 `exactWater / totalWater` 映射至 `[0.12, 0.88]`）、`reducedMotion`
   - 同一幀依序同步更新：
     1. **流速曲線** (`renderZenWaterCurveAtFrame(frame)`)：複用持久 SVG 節點 (`#zen-curve-elapsed-area`、`#zen-curve-elapsed-line`、`#zen-curve-playhead-dot`) 以 `setAttribute` 更新，零 60fps `innerHTML` 重建。
     2. **俯視導引盤** (`renderZenChoreographyAtFrame(frame)` → `applyChoreographyRingAtTime`)：移除 8 組獨立 CSS `@keyframes`，直接依 `frame.phaseElapsedSec` 計算 SVG `transform` 與 `opacity`（維持完全相同週期、半徑與圖形元素數量）。
     3. **沖煮剖視圖** (`renderZenDripperAtFrame(frame)` → `applyMorphingDripperState`)：移除 `#zen-dripper-host` 內獨立 CSS `@keyframes` 與 0.42–0.45s 延遲 `transition`，直接依 `frame.elapsedSec` / `frame.phaseElapsedSec` / `frame.fillPct` 計算液面高度、粉水層平滑內插、水流/點滴/下濾 dashoffset、悶蒸膨脹、蒸氣與冰塊律動。
     4. **圓形進度環與注水終點標記**：移除 `#zen-progress-ring-arc` 的 `stroke-dashoffset 0.45s` CSS transition，與三大視覺零延遲同幀推進。
   - **Chrome UI 節流分離** (`syncZenChromeUI`)：頂部摘要與音效/震動/操作按鈕僅在狀態切換或強制刷新時更新，避免 60fps 重建按鈕 SVG。

3. **維持原版密度與零假精確**：
   - 三大視覺 SVG 元素數量與細節與 v1.x/v2.13.4 原版完全一致（不增不減）。
   - `#zen-timer-digits` 維持 `MM:SS` 整秒、`#zen-target-water` 維持整數克數、`#zen-step-countdown` 維持整秒、`#zen-curve-flow-rate` 維持步驟既定一位小數流速（停壺為 `0.0`），不新增任何偽造精度小數位。
   - `prefers-reduced-motion: reduce` 行為不變：計時器、克數、進度環、流速曲線游標與離散狀態照常推進，所有連續循環律動凍結於乾淨靜態姿態，且支援執行期即時切換 `matchMedia('change')`。

---

## 3. 自動化驗證

執行單一時鐘回歸測試（驅動真實 `index.html`）：

```bash
node tests/brew-clock.mjs
```

並必跑黃金參數矩陣確認參數公式零變動：

```bash
node tests/golden-matrix.mjs --diff
```
