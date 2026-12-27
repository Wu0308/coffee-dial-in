# BrewCraft 色彩 Token 收斂對照表

將 `index.html` 內原本分散的 **230 種** hex 色值收斂為 **38 種**標準設計 Token（目標 ≤ 40 種），並於 `:root` 建立統一語意色票表。

## 驗證指令與結果

```bash
grep -oiE '#[0-9a-f]{3,8}\b' index.html | tr A-Z a-z | sort -u | wc -l
# 輸出：38
```

- 收斂前唯一 hex 數：**230**
- 收斂後唯一 hex 數：**38**（符合 ≤ 40 門檻）
- 視覺保留原則：
  - **零換色相、零改版面**：僅將同色系微差歸併至代表色。
  - **深色 Zen 模式層次保留**：保留 `--bg-dark (#140E0B)`、`--surface-dark (#261B14)`、`--ink-soft / --border-dark (#3E2D22)` 三段深焙暗階與高對比 `--bg (#FAF6F0)`／`--amber-soft (#FCD34D)`／`--success-light (#34D399)`。
  - **五階烘焙 Aura 與按住烘焙豆色梯度保留**：`ROAST_AURA_THEMES` 五階茶湯（`#D97706` → `#B4703A` → `#7D4522` → `#522A12` → `#3B2213`）與 `ROAST_STAGE_COLORS`／`ROAST_BEAN_*`（相容 `lerpHexColor` 6 碼 hex）維持單調遞深與明確辨識度。
  - **風味色票條辨識度保留**：柑橘／花香／莓果／焦糖／茶韻／可可／清爽維持獨立色相。
  - **靜態 `tailwind.css` 零斷裂**：Tailwind arbitrary 類別優先轉用 `tailwind.css` 既有之 `var(--...)`、標準 Tailwind 色階或規範 hex 類別；少數未收錄於靜態 `tailwind.css` 之 token utility 類別以 `var(--...)` 補充於 `index.html` `<style>` 尾端（不新增任何 hex）。
  - **`#zen-dripper-host` SVG 屬性選擇器同步**：`[fill="#FFFFFF"]`、`[stroke="#CFC2B7"]`、`[stroke="#A39285"]` 與 `buildMorphingDripperSVG` 輸出完全一致。

---

## 一、標準 38 色 `:root` Token 清單

### Light Surfaces & Borders

| Token | Hex | `index.html` 出現次數 | 視覺用途 |
| --- | --- | ---: | --- |
| `--surface` | `#FFFFFF` | 45 | 純白卡片、彈窗表面、玻璃高光 |
| `--bg` | `#FAF6F0` | 29 | 主頁面溫潤羊皮紙底色與深色 Zen 高對比字色（brew-clock 驗證） |
| `--surface-subtle` | `#F3EAE0` | 23 | 啟用態按鈕淡底、柔和徽章與漸層底色 |
| `--surface-muted` | `#EFE6DB` | 36 | 按鈕 hover 淺底、進度軌與等待段色條 |
| `--line` | `#E8DFD4` | 14 | 標準分隔線與卡片邊框 |
| `--line-strong` | `#CFC2B7` | 94 | 強調邊框、刻度線、分享壺玻璃外框（#zen-dripper-host 匹配） |

### Ink & Warm Neutrals

| Token | Hex | `index.html` 出現次數 | 視覺用途 |
| --- | --- | ---: | --- |
| `--muted-light` | `#A39285` | 22 | Zen 深色次要標籤、上升蒸氣與濾杯底座線（#zen-dripper-host 匹配） |
| `--muted` | `#8A7663` | 10 | 次要說明文字、滑桿軌道與靜音圖示 |
| `--text-sub` | `#75665C` | 66 | WCAG AA 輔助文字、placeholder 與停壺靜置色 |
| `--accent-deep` | `#654D3F` | 26 | 主咖啡棕按鈕、焦點框、啟用徽章與次要正文 |
| `--accent-deep-hover` | `#523D32` | 7 | 主咖啡棕 hover 加深與深色標籤按鈕底 |
| `--ink-soft` | `#3E2D22` | 16 | 柔和濃焙字色、Zen 深色邊框／按鈕 hover（亦作 --border-dark） |
| `--ink` | `#2B1D14` | 3 | 主文字濃縮咖啡墨色與深色主 CTA 按鈕 |

### Zen Dark Surfaces

| Token | Hex | `index.html` 出現次數 | 視覺用途 |
| --- | --- | ---: | --- |
| `--surface-dark` | `#261B14` | 10 | Zen 深色按鈕、流速圖卡框與網格線 |
| `--bg-dark` | `#140E0B` | 3 | Zen 全螢幕沉浸舞台底色與最深豆溝陰影 |

### Coffee Roast & Liquor

| Token | Hex | `index.html` 出現次數 | 視覺用途 |
| --- | --- | ---: | --- |
| `--roast-hi` | `#DFB892` | 2 | 淺焙咖啡豆高光（按住烘焙） |
| `--roast-light` | `#C99E75` | 4 | 淺焙代表色與中淺焙高光 |
| `--accent` | `#B4703A` | 39 | 品牌焦糖銅強調色、中淺焙代表色與中焙高光 |
| `--liquor-light` | `#9E5D34` | 30 | 中焙茶湯高光與溫潤中焙色（預設 --liquor-light） |
| `--liquor-color` | `#7D4522` | 15 | 中焙茶湯主色、中深焙高光與咖啡粉層（預設 --liquor-color） |
| `--liquor-dark` | `#522A12` | 24 | 中深焙茶湯主色、深焙高光與濕粉床（預設 --liquor-dark） |
| `--roast-dark` | `#3B2213` | 10 | 深焙濃醇茶湯與焙度條最深端 |

### Amber & Gold

| Token | Hex | `index.html` 出現次數 | 視覺用途 |
| --- | --- | ---: | --- |
| `--amber-soft` | `#FCD34D` | 3 | Zen 圓形進度環主色與深色焦點框 |
| `--amber` | `#E0A458` | 4 | 暖金強調、淺焙茶湯高光與交替注水段 |
| `--amber-vivid` | `#F59E0B` | 15 | 注水命中標記（brew-clock 驗證）、星等與明亮果酸色票 |
| `--amber-deep` | `#D97706` | 11 | 淺焙茶湯／曲線主色、悶蒸導引與柑橘清香色票 |
| `--amber-dark` | `#B45309` | 8 | 深琥珀警示字色、焦糖甜感色票與淺焙雷達邊框 |

### Success & Tea

| Token | Hex | `index.html` 出現次數 | 視覺用途 |
| --- | --- | ---: | --- |
| `--success-light` | `#34D399` | 3 | Zen 完成態進度環（brew-clock 驗證）與乾淨清爽色票 |
| `--success` | `#059669` | 9 | 浸泡開閥狀態、完成圓點與正向回饋文字 |
| `--flavor-tea` | `#0D9488` | 2 | 高山茶韻色票（保留青茶色相辨識） |

### Ice & Water Blue

| Token | Hex | `index.html` 出現次數 | 視覺用途 |
| --- | --- | ---: | --- |
| `--ice-bg` | `#E0F2FE` | 7 | 冰手沖冰塊淺藍填充 |
| `--ice-ripple` | `#6BA3BE` | 13 | 濾杯剖視圖水波紋柔和藍灰線條 |
| `--ice-sky` | `#38BDF8` | 13 | 冰塊描邊、點滴慢注與純水稀釋導引 |
| `--ice-stream` | `#0EA5E9` | 14 | 壺嘴注水水流與螺旋繞圈導引 |
| `--ice-deep` | `#0369A1` | 3 | 急冷標示文字與大水流導引深藍 |

### Danger & Flavor

| Token | Hex | `index.html` 出現次數 | 視覺用途 |
| --- | --- | ---: | --- |
| `--danger` | `#B23A2E` | 2 | 危險操作按鈕、重設警告與超區間紅點 |
| `--flavor-berry` | `#BE185D` | 2 | 莓果熟果色票（保留紫紅漿果辨識） |
| `--flavor-floral` | `#E879A9` | 2 | 茉莉花香色票（保留粉紅花香辨識） |

---

## 二、完整 230 → 38 色值映射表

> CSS `<style>` 區塊內已改寫為 `var(--token)`（僅 `:root` 定義與 4 處 SVG 屬性選擇器保留標準 hex）；HTML/Tailwind 與 JS/SVG 依下表收斂。

| 原色值 | 收斂目標 | 對應 Token | 備註 |
| --- | --- | --- | --- |
| `#000` | `black` | (keyword) | CSS mask-image 改用關鍵字 black |
| `#0284C7` | `#0EA5E9` | `--ice-stream` | 同色系微差歸併 |
| `#0369A1` | `#0369A1` | `--ice-deep` | 保留為代表色 |
| `#059669` | `#059669` | `--success` | 保留為代表色 |
| `#065F46` | `#059669` | `--success` | 同色系微差歸併 |
| `#0D9488` | `#0D9488` | `--flavor-tea` | 保留為代表色 |
| `#0EA5E9` | `#0EA5E9` | `--ice-stream` | 保留為代表色 |
| `#120D0A` | `#140E0B` | `--bg-dark` | 同色系微差歸併 |
| `#140904` | `#140E0B` | `--bg-dark` | 同色系微差歸併 |
| `#140E0B` | `#140E0B` | `--bg-dark` | 保留為代表色 |
| `#17110D` | `#140E0B` | `--bg-dark` | 同色系微差歸併 |
| `#1A120D` | `#140E0B` | `--bg-dark` | 同色系微差歸併 |
| `#1A130F` | `#140E0B` | `--bg-dark` | 同色系微差歸併 |
| `#1C1410` | `#140E0B` | `--bg-dark` | 同色系微差歸併 |
| `#1E140E` | `#140E0B` | `--bg-dark` | 同色系微差歸併 |
| `#211007` | `#261B14` | `--surface-dark` | 同色系微差歸併 |
| `#211108` | `#261B14` | `--surface-dark` | 同色系微差歸併 |
| `#241914` | `#2B1D14` | `--ink` | 同色系微差歸併 |
| `#241C17` | `#2B1D14` | `--ink` | 同色系微差歸併 |
| `#261309` | `#261B14` | `--surface-dark` | 同色系微差歸併 |
| `#261B14` | `#261B14` | `--surface-dark` | 保留為代表色 |
| `#2A1F18` | `#261B14` | `--surface-dark` | 同色系微差歸併 |
| `#2B1D14` | `#2B1D14` | `--ink` | 保留為代表色 |
| `#2C2019` | `#261B14` | `--surface-dark` | 同色系微差歸併 |
| `#2C2521` | `#2B1D14` | `--ink` | 同色系微差歸併 |
| `#2E221A` | `#261B14` | `--surface-dark` | 同色系微差歸併 |
| `#32241B` | `#3E2D22` | `--ink-soft` | 同色系微差歸併 |
| `#34D399` | `#34D399` | `--success-light` | 保留為代表色 |
| `#361B0B` | `#3B2213` | `--roast-dark` | 同色系微差歸併 |
| `#38BDF8` | `#38BDF8` | `--ice-sky` | 保留為代表色 |
| `#3A2012` | `#3B2213` | `--roast-dark` | 同色系微差歸併 |
| `#3B2012` | `#3B2213` | `--roast-dark` | 同色系微差歸併 |
| `#3B2213` | `#3B2213` | `--roast-dark` | 保留為代表色 |
| `#3C2211` | `#3B2213` | `--roast-dark` | 同色系微差歸併 |
| `#3D271D` | `#3E2D22` | `--ink-soft` | 同色系微差歸併 |
| `#3D2A20` | `#261B14` | `--surface-dark` | 深色 Zen 導引盤外框與導引線維持雙層對比 |
| `#3D2C22` | `#3E2D22` | `--ink-soft` | 同色系微差歸併 |
| `#3D3028` | `#3E2D22` | `--ink-soft` | 同色系微差歸併 |
| `#3E2414` | `#3B2213` | `--roast-dark` | 同色系微差歸併 |
| `#3E2D22` | `#3E2D22` | `--ink-soft` | 保留為代表色 |
| `#3F2C22` | `#3E2D22` | `--ink-soft` | 同色系微差歸併 |
| `#4A2C18` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#4A2C1D` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#4A3327` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#4A362B` | `#3E2D22` | `--ink-soft` | 同色系微差歸併 |
| `#4A382D` | `#3E2D22` | `--ink-soft` | 同色系微差歸併 |
| `#4A3B32` | `#3E2D22` | `--ink-soft` | 同色系微差歸併 |
| `#4D362A` | `#3E2D22` | `--ink-soft` | 同色系微差歸併 |
| `#522A12` | `#522A12` | `--liquor-dark` | 保留為代表色 |
| `#523A2D` | `#523D32` | `--accent-deep-hover` | 同色系微差歸併 |
| `#523D32` | `#523D32` | `--accent-deep-hover` | 保留為代表色 |
| `#54311E` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#563520` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#573018` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#57341B` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#5A3722` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#5A3A25` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#5A4633` | `#3E2D22` | `--ink-soft` | 同色系微差歸併 |
| `#5C3D18` | `#B45309` | `--amber-dark` | Tailwind 改用內建 amber 色階（bg-amber-50 / bg-amber-100 / text-amber-900） |
| `#5C4A3E` | `#654D3F` | `--accent-deep` | 同色系微差歸併 |
| `#5C4E45` | `#654D3F` | `--accent-deep` | 同色系微差歸併 |
| `#5E3821` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#5E3A21` | `#522A12` | `--liquor-dark` | 同色系微差歸併 |
| `#5E4B3C` | `#654D3F` | `--accent-deep` | 同色系微差歸併 |
| `#633F26` | `#7D4522` | `--liquor-color` | 同色系微差歸併 |
| `#635044` | `#654D3F` | `--accent-deep` | 同色系微差歸併 |
| `#654D3F` | `#654D3F` | `--accent-deep` | 保留為代表色 |
| `#685B52` | `#75665C` | `--text-sub` | 同色系微差歸併 |
| `#6B3F26` | `#7D4522` | `--liquor-color` | 同色系微差歸併 |
| `#6B4F3E` | `#654D3F` | `--accent-deep` | 同色系微差歸併 |
| `#6BA3BE` | `#6BA3BE` | `--ice-ripple` | 保留為代表色 |
| `#6D3F22` | `#7D4522` | `--liquor-color` | 同色系微差歸併 |
| `#6E482C` | `#7D4522` | `--liquor-color` | 同色系微差歸併 |
| `#6E6056` | `#75665C` | `--text-sub` | 同色系微差歸併 |
| `#734427` | `#7D4522` | `--liquor-color` | 同色系微差歸併 |
| `#73472B` | `#7D4522` | `--liquor-color` | 同色系微差歸併 |
| `#756052` | `#75665C` | `--text-sub` | 同色系微差歸併 |
| `#75665C` | `#75665C` | `--text-sub` | 保留為代表色 |
| `#785E4F` | `#75665C` | `--text-sub` | 同色系微差歸併 |
| `#78685C` | `#75665C` | `--text-sub` | 同色系微差歸併 |
| `#786B63` | `#75665C` | `--text-sub` | 同色系微差歸併 |
| `#78716C` | `#75665C` | `--text-sub` | 同色系微差歸併 |
| `#7A4E33` | `#7D4522` | `--liquor-color` | 同色系微差歸併 |
| `#7A5424` | `#B45309` | `--amber-dark` | Tailwind 改用內建 amber 色階（bg-amber-50 / bg-amber-100 / text-amber-900） |
| `#7C4114` | `#7D4522` | `--liquor-color` | 同色系微差歸併 |
| `#7D4522` | `#7D4522` | `--liquor-color` | 保留為代表色 |
| `#7D5436` | `#7D4522` | `--liquor-color` | 同色系微差歸併 |
| `#84522C` | `#7D4522` | `--liquor-color` | 同色系微差歸併 |
| `#8A5636` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#8A7160` | `#8A7663` | `--muted` | 同色系微差歸併 |
| `#8A7663` | `#8A7663` | `--muted` | 保留為代表色 |
| `#8A7A6D` | `#8A7663` | `--muted` | 同色系微差歸併 |
| `#8C5338` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#8C583A` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#8C5D3B` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#8C5D3D` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#8C705F` | `#8A7663` | `--muted` | 同色系微差歸併 |
| `#8C7E75` | `#8A7663` | `--muted` | 同色系微差歸併 |
| `#8D522C` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#8E5228` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#8E7F74` | `#8A7663` | `--muted` | 同色系微差歸併 |
| `#8F7F72` | `#8A7663` | `--muted` | 同色系微差歸併 |
| `#92400E` | `#B45309` | `--amber-dark` | 同色系微差歸併 |
| `#932E24` | `#B23A2E` | `--danger` | Tailwind 危險按鈕 hover 改用 hover:brightness-90 |
| `#9A2E23` | `#B23A2E` | `--danger` | 同色系微差歸併 |
| `#9A4E1A` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#9A5416` | `#B45309` | `--amber-dark` | 同色系微差歸併 |
| `#9A552A` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#9A8B80` | `#A39285` | `--muted-light` | 同色系微差歸併 |
| `#9B8D83` | `#A39285` | `--muted-light` | 同色系微差歸併 |
| `#9C704B` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#9E5D34` | `#9E5D34` | `--liquor-light` | 保留為代表色 |
| `#9E6746` | `#9E5D34` | `--liquor-light` | 同色系微差歸併 |
| `#9E9085` | `#A39285` | `--muted-light` | 同色系微差歸併 |
| `#A26D4F` | `#B4703A` | `--accent` | 同色系微差歸併 |
| `#A39285` | `#A39285` | `--muted-light` | 保留為代表色 |
| `#A65E24` | `#B4703A` | `--accent` | 同色系微差歸併 |
| `#A66D46` | `#B4703A` | `--accent` | 同色系微差歸併 |
| `#A7F3D0` | `#34D399` | `--success-light` | CSS .honest-feedback-tag 改用半透明 emerald rgba |
| `#A87650` | `#B4703A` | `--accent` | 同色系微差歸併 |
| `#A8A29E` | `#A39285` | `--muted-light` | 同色系微差歸併 |
| `#B23A2E` | `#B23A2E` | `--danger` | 保留為代表色 |
| `#B45309` | `#B45309` | `--amber-dark` | 保留為代表色 |
| `#B4703A` | `#B4703A` | `--accent` | 保留為代表色 |
| `#B57C4C` | `#B4703A` | `--accent` | 同色系微差歸併 |
| `#B5834B` | `#B4703A` | `--accent` | 同色系微差歸併 |
| `#B7A698` | `#A39285` | `--muted-light` | 同色系微差歸併 |
| `#B86B38` | `#B4703A` | `--accent` | 同色系微差歸併 |
| `#B87B52` | `#B4703A` | `--accent` | 同色系微差歸併 |
| `#B97A2E` | `#B4703A` | `--accent` | 同色系微差歸併 |
| `#BAE6FD` | `#E0F2FE` | `--ice-bg` | 同色系微差歸併 |
| `#BE185D` | `#BE185D` | `--flavor-berry` | 保留為代表色 |
| `#C2670F` | `#B45309` | `--amber-dark` | 同色系微差歸併 |
| `#C4B7AA` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#C87A38` | `#B4703A` | `--accent` | 同色系微差歸併 |
| `#C8B5A6` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#C8B8A8` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#C97B2B` | `#D97706` | `--amber-deep` | 同色系微差歸併 |
| `#C99066` | `#C99E75` | `--roast-light` | 同色系微差歸併 |
| `#C99E75` | `#C99E75` | `--roast-light` | 保留為代表色 |
| `#C9BEB2` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#CB7C3A` | `#E0A458` | `--amber` | 中淺焙 liquorLight 保留亮金高光漸層 |
| `#CC9565` | `#C99E75` | `--roast-light` | 同色系微差歸併 |
| `#CFC2B7` | `#CFC2B7` | `--line-strong` | 保留為代表色 |
| `#CFC5B9` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#D2C3B2` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#D4C7B8` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#D6CCC2` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#D6D3D1` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#D7CCC2` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#D8C9B8` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#D8CCC4` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#D97706` | `#D97706` | `--amber-deep` | 保留為代表色 |
| `#DC2626` | `#B23A2E` | `--danger` | 同色系微差歸併 |
| `#DCABA5` | `#CFC2B7` | `--line-strong` | CSS .settings-action-btn--danger 改用半透明 danger rgba |
| `#DCD2C6` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#DDD0C1` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#DDD4CA` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#DED5CC` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#DF9F53` | `#E0A458` | `--amber` | 同色系微差歸併 |
| `#DFB892` | `#DFB892` | `--roast-hi` | 保留為代表色 |
| `#DFCBB5` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#DFD3C3` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#E0A458` | `#E0A458` | `--amber` | 保留為代表色 |
| `#E0F2FE` | `#E0F2FE` | `--ice-bg` | 保留為代表色 |
| `#E2D9CE` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#E5A14E` | `#E0A458` | `--amber` | 同色系微差歸併 |
| `#E5DDD4` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#E6DBD2` | `#FAF6F0` | `--bg` | 同色系微差歸併 |
| `#E6DCD0` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#E6DFD7` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#E6E0D8` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#E7C9C5` | `#E8DFD4` | `--line` | CSS .settings-action-btn--danger 改用半透明 danger rgba |
| `#E879A9` | `#E879A9` | `--flavor-floral` | 保留為代表色 |
| `#E8D8C8` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#E8DEC8` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#E8DFD4` | `#E8DFD4` | `--line` | 保留為代表色 |
| `#E8E4DF` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#EAB671` | `#E0A458` | `--amber` | 同色系微差歸併 |
| `#EAD6BE` | `#CFC2B7` | `--line-strong` | 同色系微差歸併 |
| `#EAE2D8` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#EAE3DA` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#EBE3DA` | `#E8DFD4` | `--line` | 同色系微差歸併 |
| `#ECE2D5` | `#EFE6DB` | `--surface-muted` | 同色系微差歸併 |
| `#ECE6DE` | `#EFE6DB` | `--surface-muted` | 同色系微差歸併 |
| `#ECFDF5` | `#FAF6F0` | `--bg` | CSS .honest-feedback-tag 改用半透明 emerald rgba |
| `#EDE7DF` | `#EFE6DB` | `--surface-muted` | 同色系微差歸併 |
| `#EDE8E2` | `#EFE6DB` | `--surface-muted` | 同色系微差歸併 |
| `#EFE6DB` | `#EFE6DB` | `--surface-muted` | 保留為代表色 |
| `#EFE7DC` | `#EFE6DB` | `--surface-muted` | 同色系微差歸併 |
| `#EFE8DF` | `#EFE6DB` | `--surface-muted` | 同色系微差歸併 |
| `#EFE9E1` | `#EFE6DB` | `--surface-muted` | 同色系微差歸併 |
| `#EFEAE3` | `#EFE6DB` | `--surface-muted` | 同色系微差歸併 |
| `#F0E4D2` | `#EFE6DB` | `--surface-muted` | 同色系微差歸併 |
| `#F0EAE2` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F0EAE3` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F0F9FF` | `#E0F2FE` | `--ice-bg` | 同色系微差歸併 |
| `#F1E8DF` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F2E7D8` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F2E7DA` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F2ECE4` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F3EAE0` | `#F3EAE0` | `--surface-subtle` | 保留為代表色 |
| `#F3EEE7` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F4EFEA` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F59E0B` | `#F59E0B` | `--amber-vivid` | 保留為代表色 |
| `#F5EFEB` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F5F1EC` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F6F2EC` | `#F3EAE0` | `--surface-subtle` | 同色系微差歸併 |
| `#F9EAE8` | `#F3EAE0` | `--surface-subtle` | CSS .settings-action-btn--danger 改用半透明 danger rgba |
| `#FAF4EE` | `#FAF6F0` | `--bg` | 同色系微差歸併 |
| `#FAF5F0` | `#FAF6F0` | `--bg` | 同色系微差歸併 |
| `#FAF6F0` | `#FAF6F0` | `--bg` | 保留為代表色 |
| `#FAF6F2` | `#FAF6F0` | `--bg` | 同色系微差歸併 |
| `#FAF8F5` | `#FAF6F0` | `--bg` | 同色系微差歸併 |
| `#FAF9F7` | `#FAF6F0` | `--bg` | 同色系微差歸併 |
| `#FB923C` | `#D97706` | `--amber-deep` | 同色系微差歸併 |
| `#FBBF24` | `#FCD34D` | `--amber-soft` | 同色系微差歸併 |
| `#FBF0D9` | `#F3EAE0` | `--surface-subtle` | Tailwind 改用內建 amber 色階（bg-amber-50 / bg-amber-100 / text-amber-900） |
| `#FCD34D` | `#FCD34D` | `--amber-soft` | 保留為代表色 |
| `#FDE68A` | `#FCD34D` | `--amber-soft` | CSS .honest-custom-tag 改用半透明 amber rgba |
| `#FDF6F5` | `#FAF6F0` | `--bg` | CSS .settings-action-btn--danger 改用半透明 danger rgba |
| `#FDF9F4` | `#FAF6F0` | `--bg` | 同色系微差歸併 |
| `#FDFCFA` | `#FFFFFF` | `--surface` | 同色系微差歸併 |
| `#FDFCFB` | `#FFFFFF` | `--surface` | 同色系微差歸併 |
| `#FEF3C7` | `#F3EAE0` | `--surface-subtle` | CSS .honest-custom-tag 改用半透明 amber rgba |
| `#FFF7EE` | `#FAF6F0` | `--bg` | 同色系微差歸併 |
| `#FFF8EB` | `#FAF6F0` | `--bg` | Tailwind 改用內建 amber 色階（bg-amber-50 / bg-amber-100 / text-amber-900） |
| `#FFFDF9` | `#FFFFFF` | `--surface` | 同色系微差歸併 |
| `#FFFDFB` | `#FFFFFF` | `--surface` | 同色系微差歸併 |
| `#FFFFFF` | `#FFFFFF` | `--surface` | 保留為代表色 |
