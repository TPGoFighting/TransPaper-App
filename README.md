<div align="center">

<img src="./assets/brand/tp-logo.png" alt="TransPaper App Logo" width="88" height="88" />

# TransPaper App

**让每一次刷题，像刷短视频一样顺滑沉浸**

基于 Expo 58 与 React Native 0.88 New Architecture 构建的原生移动端考场，将静态 PDF、课堂资料与真题转化为可随时随地单手刷题的移动学习引擎

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)
[![Expo SDK](https://img.shields.io/badge/Expo_SDK-58-000020?style=flat-square&logo=expo)](https://expo.dev/)
[![React Native](https://img.shields.io/badge/React_Native-0.88_New_Arch-61DAFB?style=flat-square&logo=react)](https://reactnative.dev/)
[![React](https://img.shields.io/badge/React-19.3-149ECA?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Backend](https://img.shields.io/badge/Backend-TPaper--2.0-1D63ED?style=flat-square&logo=nextdotjs)](https://github.com/TPGoFighting/TPaper-2.0)

[后端与网页端仓库](https://github.com/TPGoFighting/TPaper-2.0) · [线上服务](https://tpaper.tpgofighting.top) · [产品亮点](#-核心体验与产品亮点) · [本地运行](#-本地开发与运行) · [OTA 热更新](#-ci-构建与-ota-热更新)

</div>

---

## 🧭 TransPaper 开源生态

| 仓库 | 定位 | 链接 |
| :--- | :--- | :--- |
| **TransPaper-App** *(本仓库)* | Expo Router + RN 0.88 原生双端客户端，内置沉浸式刷题、代码/全英阅读专项优化、离线缓存、双向云同步与自托管 OTA | [github.com/TPGoFighting/TransPaper-App](https://github.com/TPGoFighting/TransPaper-App) |
| **TPaper-2.0** | Next.js 15 后端 API、AI 制卷/模拟出卷流水线、Better Auth 鉴权、SQLite 持久化与自托管 OTA 资源服务 | [github.com/TPGoFighting/TPaper-2.0](https://github.com/TPGoFighting/TPaper-2.0) |

---

## ✨ 核心体验与产品亮点

- **🪄 AI 制卷工坊 · 原卷转录与资料模拟出卷 (`UploadWorkbench`)**
  - 一键拍照、选图、导入文件或粘贴文本，4 阶段实时可视化进度追踪（`读取/分析 -> 提取 -> 生成 -> 试卷就绪`）。
  - 支持直接导入 **学习资料 / 往年真题 / 站内试卷**，按 **基础 / 标准 / 拔高** 难度与 **与原卷一致 / 按资料规定 / 自定义** 题量秒级定制专属模拟卷。
- **📱 上下滑动丝滑刷题 · 单手沉浸式做题体验**
  - 支持「刷题」与「模拟考」双模式瞬切、答题卡全局跳转、草稿演算区、题目收藏与错题自动归档；上下切换连贯如刷短视频。
- **💻 理工科代码显示专项优化 (`VisualBlock`)**
  - 原生语法高亮与清晰行号，智能提供 **横滑 / 折行** 切换；长代码一键进入 **全屏代码阅读器**，支持 `A- / A+` 字号缩放、一键复制与高对比暗黑配色。
- **🌍 全英专业课与英语阅读专项优化**
  - 支持题目 **双语 / EN / 中** 毫秒级切换对照；阅读理解搭配可展开「阅读原文」面板与客观题即时判分反馈。
- **💡 深度结构化解析与多色原文批注 (`ExplanationSheet` / `PassageCard`)**
  - 上拉 `DragSheet` 展示参考答案、AI 主观题批改评分、**分色要点卡片（关键思路 / 核心要素 / 易错陷阱）**、逐步推理与多色荧光笔「原文批注」证据定位。
- **☁️ 离线优先缓存与全端双向云同步**
  - 本地 `AsyncStorage` 试卷清单与题库快照支持断网作答；登录后通过 Better Auth `@better-auth/expo` 与后端完成作答进度、错题、收藏的双向合并同步。
- **🎨 Apple HIG 陶瓷光感设计与深空暗黑模式**
  - 遵循原生质感与弹簧物理动效（Reanimated 4 + Gesture Handler + Haptics），支持浅色白瓷与 OLED 纯黑深空模式一键切换，数学公式由 KaTeX 离线高质量渲染。

---

## 🏛 客户端架构

```mermaid
flowchart TD
  Router["Expo Router (src/app/)<br/>工作台 / 试卷库 / 我的 / 做题页 / 错题 / 历史"] --> UI["原生组件层 (src/components/)"]
  UI --> Exam["NativeExamRunner<br/>QuestionStage · VisualBlock · ExplanationSheet · PassageCard"]
  UI --> Workshop["UploadWorkbench<br/>MockConfigControls · PipelineProgressCard"]

  Router --> AuthCtx["AuthProvider<br/>(@better-auth/expo + SecureStore)"]
  Exam --> Store["离线缓存 & 状态层<br/>exam-store.ts · progress-sync.ts"]
  Workshop --> API["TransPaper API Client<br/>(src/api/tpaper.ts)"]
  Store --> API
  AuthCtx --> API
  API <--> Backend["TPaper-2.0 Server<br/>https://tpaper.tpgofighting.top"]
```

---

## 🛠 技术栈

| 类别 | 技术选型 | 版本 |
| :--- | :--- | :--- |
| 运行时与路由 | Expo + Expo Router | `~58.0` |
| UI 框架与渲染 | React Native (New Architecture) + React | `0.88.1` / `19.3.0` |
| 语言与样式 | TypeScript + Uniwind / Tailwind CSS 4 | `~6.0` / `^4.3` |
| 动效与交互 | `react-native-reanimated` + `gesture-handler` + `haptics` | `4.7.1` / `~3.3` |
| 公式与富文本 | `katex` + `react-native-webview` + `react-native-svg` | `^0.19.1` |
| 鉴权与存储 | `better-auth` + `@better-auth/expo` + `AsyncStorage` + `SecureStore` | `^1.7.28` |
| 热更新与媒体 | `expo-updates` + `expo-image` + `expo-document-picker` | `~58.0` |

---

## 📂 目录结构

```text
TransPaper-App/
├── src/
│   ├── app/
│   │   ├── (tabs)/               # 底部悬浮导航三大主 Tab：工作台 / 试卷 / 我的
│   │   ├── paper/[slug].tsx      # 试卷详情与沉浸式作答路由
│   │   ├── auth.tsx / history.tsx / mistakes.tsx / settings.tsx / pricing.tsx
│   ├── components/
│   │   ├── exam/                 # NativeExamRunner、VisualBlock、ExplanationSheet、PassageCard 等
│   │   ├── motion/               # DragSheet、PressableScale、ProgressLine、SegmentedControl
│   │   ├── apple/ & me/ & ui/    # GlassSurface、打卡趋势卡、基础原子组件
│   │   ├── UploadWorkbench.tsx & MockConfigControls.tsx & PipelineProgressCard.tsx
│   ├── api/                      # 后端 REST 客户端与类型定义
│   ├── storage/ & lib/           # 本地离线缓存、进度压缩编码与双向云同步引擎
│   ├── context/ & hooks/ & theme/# AuthProvider、轻重触感、明暗主题 tokens
├── assets/                       # 应用图标、品牌 3D 陶瓷插画与 KaTeX 字体资源
├── scripts/                      # 状态/公式/渲染校验测试脚本与 publish-ota.sh
├── .github/workflows/            # iOS IPA 自动签名构建工作流
├── app.json & eas.json           # Expo 原生配置与构建 Profile
└── package.json
```

---

## 🚀 本地开发与运行

### 环境要求

- **Node.js** `>= 20.x`
- **iOS 调试**：macOS + Xcode + CocoaPods
- **Android 调试**：Android Studio + Android SDK / 模拟器

### 启动开发

```bash
# 1. 克隆仓库
git clone https://github.com/TPGoFighting/TransPaper-App.git
cd TransPaper-App

# 2. 安装依赖
npm install

# 3. 启动 Metro 开发服务器
npx expo start
```

按需运行对应平台：

```bash
npm run ios       # 构建并运行 iOS 原生调试版
npm run android   # 构建并运行 Android 原生调试版
npm run web       # 启动 Expo Web 预览
```

> 默认 API 基址配置在 [`src/lib/config.ts`](./src/lib/config.ts)，对接自部署的 [`TPaper-2.0`](https://github.com/TPGoFighting/TPaper-2.0) 后端服务；本地联调可按需指向你的内网或自托管域名。

---

## 🧪 质量验证

```bash
# 代码规范检查与类型检查
npm run lint
npx tsc --noEmit

# 核心状态机、数学/代码 HTML 解析与属性测试
node scripts/test-exam-state.cjs
node scripts/test-math-html.mjs
node scripts/test-bug-properties.cjs
node scripts/verify-exam-rendering.cjs
```

---

## 🔄 CI 构建与 OTA 热更新

- **iOS IPA 自动化构建**：仓库内置 [`.github/workflows/build-ios-ipa.yml`](./.github/workflows/build-ios-ipa.yml)，支持在 GitHub Actions 上完成 iOS 原生归档打包。
- **自托管 Expo OTA 热更新**：通过 [`scripts/publish-ota.sh`](./scripts/publish-ota.sh) 导出全平台静态包并签名推送至自托管 `TPaper-2.0` OTA 接口：

```bash
# 发布 Android 通道热更新
npm run ota:android

# 或指定平台与 runtimeVersion 发布
./scripts/publish-ota.sh android 1.4.0
./scripts/publish-ota.sh ios 1.4.0
```

---

## 🗺 路线图

- [x] 原生双端刷题 / 模拟考双模式与离线题库缓存
- [x] 代码全屏阅读（字号缩放 / 横滑切换 / 一键复制）
- [x] 全英试卷 `双语 / EN / 中` 瞬切与多色原文证据批注
- [x] 云端登录、作答进度双向同步与自托管 OTA 热更新
- [ ] 更多错题重练模式与跨设备学习统计洞察

---

## 🤝 参与贡献

欢迎提交 Issue 或 Pull Request 共同完善移动端体验：

1. Fork 本仓库并创建分支（`git checkout -b feat/your-feature`）。
2. 修改前请注意保持 New Architecture 兼容性并遵循原主题 `tokens.ts` 规范。
3. 提交前请确认 `npm run lint`、`npx tsc --noEmit` 与 `scripts/test-*.cjs` 验证通过。

---

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
