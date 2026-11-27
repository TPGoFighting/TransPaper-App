# TransPaper Android App 架构与动效设计规格书 (APP_SPEC)

> 所有编码 Subagent 必须严格遵守本规格书及 `/animate-expo`（Emil Kowalski 移动端动效规范）。

## 1. 视觉与排版系统（白底网格 · 黑白主色 · 淡蓝次色 · 红橙黄绿语义色）
- **背景**：纯白 `#FFFFFF` + 24px 细灰蓝网格线 `rgba(15, 23, 42, 0.045)`（`WhiteGridBackground` 使用 `react-native-svg` `<Pattern>` 铺满，`pointerEvents="none"`）。
- **主色**：Ink `#0F172A`、White `#FFFFFF`、SurfaceSubtle `#F8FAFC`、Border `#E2E8F0`、TextSecondary `#475569`、TextMuted `#94A3B8`。
- **次色（淡蓝）**：BlueSoft `#EFF6FF`、BlueSurface `#DBEAFE`、BlueBorder `#93C5FD`、BlueAccent `#2563EB`。
- **辅助语义色（纯平色，零渐变）**：
  - 红：`#DC2626` / `#FEF2F2` / `#FECACA`（错误、错题本、失败）
  - 橙：`#EA580C` / `#FFF7ED` / `#FED7AA`（AI 解析中、主观题、计时提醒）
  - 黄：`#CA8A04` / `#FEFCE8` / `#FEF08A`（标星收藏、易错警示）
  - 绿：`#059669` / `#ECFDF5` / `#A7F3D0`（正确、通过、就绪）
- **严禁事项**：零 Emoji（全部用 `lucide-react-native` 图标）、零装饰性渐变、避免冗余辅助说明文字。

## 2. `/animate-expo` 硬性动效规范（Never-Ship 清单）
1. **底部 Tab 切换**：严格 `animation: 'none'`（Tab 是平级关系，绝不滑动）。
2. **按压反馈 (`PressableScale`)**：
   - 使用 Reanimated CSS Transition（`transitionProperty: 'transform'`, `transitionDuration: '120ms'`, `transitionTimingFunction: 'cubic-bezier(0.23, 1, 0.32, 1)'`, 按下 `scale: 0.97`）。
   - `hitSlop={10}`、`pressRetentionOffset={16}`，可点区域最小 48dp。
   - **禁止**在普通点击按钮中使用共享值或 Android Ripple 替代。
3. **手势与弹簧（全部 UI 线程）**：
   - 仅使用 `react-native-gesture-handler` (`Gesture.Pan()`) + `react-native-reanimated` (`useSharedValue` + `useAnimatedStyle`)。
   - **禁止** `PanResponder`、核心 `Animated`、或动画 `height` / `width`（仅绝对定位无子元素的进度条填充与 SegmentedControl 滑块允许 `width`）。
   - **必须**使用 `.get()` / `.set()` 访问共享值（禁用 `.value`）。
   - Worklet 函数首行必须写 `'worklet';`。
   - 从 worklet 回调 RN 线程**必须**用 `scheduleOnRN`（来自 `react-native-worklets`），**严禁**废弃的 `runOnJS`，且**严禁**在 `onUpdate` 中每帧调用。
   - 手势必须包裹在 `useMemo` 中，显式声明 `activeOffsetX` / `activeOffsetY`（防止与垂直滚动冲突）；`onStart` 调用 `cancelAnimation(...)` 并从当前在屏值继续（防打断跳变）；边界使用 `rubberband()`；松手使用 `project(velocity)` 速度投影 + `withSpring({ duration: 300, dampingRatio: 0.8, velocity })`；抽屉关闭加 `overshootClamping: true`。
4. **分段控制器 (`SegmentedControl`)**：
   - 用 `onLayout` 一次测量各段 `x` 和 `width`，再用 `withTiming(..., { duration: 250, easing: EASE_IN_OUT })` 驱动绝对定位药丸滑块，按下时触发 `Haptics.selectionAsync()`。
5. **虚拟列表 (`FlatList`)**：
   - **严禁**给 `FlatList` 的行加 `entering`（避免复用闪烁）。
6. **Reduced Motion**：
   - 全程支持 `useReducedMotion()` 与 `ReduceMotion.System`，原生栈在减弱动态模式下退化为 `animation: 'fade'`。

## 3. 后端接口契约（`https://tpaper.tpgofighting.top`）
- `GET /api/papers` -> `{ success: true, papers: PaperSummary[] }`
- `POST /api/papers/upload` (`FormData`: `file` 或 `text`) -> `{ success: true, jobId }`
- `POST /api/papers/generate` (`{ fileName, paperId }`) -> `{ success: true, jobId }`
- `GET /api/papers/status/[jobId]` -> `{ success: true, job: { id, status, progressPercent, liveActivity, paperId, paper, hasCustomHtml, error } }`
- `GET /api/papers/[id]` -> `{ success: true, paper, html, hasCustomHtml }`
- `POST /api/papers/grade` (`{ question, answer, referenceAnswer, explanation, points }`) -> `{ success: true, grade: { score, feedback, strengths, missingPoints, confidence } }`
