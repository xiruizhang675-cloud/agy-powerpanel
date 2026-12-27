<div align="center">

<img src="./assets/logo.svg" width="112" height="112" alt="Powerpanel Logo" />

# Agy Powerpanel

**专为 Antigravity 打造的 4 态 AI 实况剧场与 Swarm Rebuild 右侧栏插件**

[![Pre-Release](https://img.shields.io/github/v/release/xiruizhang675-cloud/agy-powerpanel?include_prereleases&color=38bdf8&label=Pre-Release)](https://github.com/xiruizhang675-cloud/agy-powerpanel/releases)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-5e737b.svg)](https://github.com/xiruizhang675-cloud/agy-powerpanel/releases)
[![Antigravity](https://img.shields.io/badge/Antigravity-MCP%20App%20%2B%20Hooks-34d399.svg)](#核心特性)
[![License: MIT](https://img.shields.io/badge/License-MIT-a78bfa.svg)](./LICENSE)

[下载体验版](https://github.com/xiruizhang675-cloud/agy-powerpanel/releases) · [界面预览](#界面预览) · [核心特性](#核心特性) · [快速安装](#快速安装) · [使用说明](#使用说明)

</div>

---

**Agy Powerpanel** 通过 Antigravity 原生 **Lifecycle Hooks + MCP App** 零侵入捕获 AI 的每一步工作状态，把原本黑盒等待的右侧栏变成随任务自动切换的**动态实况舞台**——不额外消耗对话 Token，且支持点击报错行、代码行或网页元素直接挂载上下文纠偏。

> ⚠️ 当前为 `v0.1.0-beta.1` **Pre-Release** 公测版本，欢迎安装体验并提 Issue / 反馈建议！

---

## 界面预览

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/xhs/01-cover.jpg" alt="Agy Powerpanel 封面总览" />
      <br />
      <strong>🚀 AI 干活不再黑盒 · 4 态 AI 实况剧场</strong>
    </td>
    <td align="center" width="50%">
      <img src="./docs/xhs/02-modes.jpg" alt="4 大模式自动切换" />
      <br />
      <strong>🎛️ 4 大模式 · 0 Token 无感自动切换</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/xhs/03-swarm.png" alt="Swarm Rebuild 多人光标重建画布" />
      <br />
      <strong>✦ Swarm Rebuild · 多人光标拼装 + 点选纠偏</strong>
    </td>
    <td align="center" width="50%">
      <img src="./docs/xhs/04-themes.png" alt="独立设置中心与 5 色昼夜主题" />
      <br />
      <strong>⚙ 独立设置中心 · 白天 / 夜晚 × 5 套配色</strong>
    </td>
  </tr>
</table>

---

## 核心特性

| 模式 / 模块 | 触发方式 | 视觉与交互亮点 |
| :--- | :--- | :--- |
| **◉ Telemetry 遥测终端** | AI 思考 / 等待中 | 复古黑屏遥测日志、实时耗时、渐近脉冲进度条 |
| **`>_ CLI` 复古命令行** | 运行终端命令 | 磷光打字回显 + 流式输出，报错行自动高亮，点击即可挂载给 AI 修复 |
| **`</>` 经典 IDE 剧场** | 编写 / 修改 / 阅读代码 | 语法高亮 + 逐行写入与红/绿 Diff 动画，点击任意行挂载 `文件:行号` 上下文 |
| **✦ Swarm Rebuild 画布** | 生成/修改 `.html` 或 `localhost` 预览 | Shadow DOM 无沙箱拦截渲染，多人 AI 光标拉参考线、画尺寸框、逐字拼装网页；支持 `⌖ Inspect` 点选元素反馈 |
| **⚙ 独立设置中心** | 点击左侧常驻栏 **Powerpanel** | 专属全页设置中心：支持 **白天 / 夜晚模式**、**白 / 米白 / 蓝 / 绿 / 粉** 5 套配色、防抖节奏、微音效、CRT 扫描线与 Swarm 速度，实时同步右侧分屏 |

---

## 快速安装

### 方式一：下载预编译压缩包（推荐，免构建）

1. 前往 [Releases](https://github.com/xiruizhang675-cloud/agy-powerpanel/releases) 下载最新 `agy-powerpanel-v0.1.0-beta.1.zip`。
2. 解压到 Antigravity 插件目录：
   * **Windows**：`%USERPROFILE%\.gemini\config\plugins\agy-powerpanel\`
   * **macOS / Linux**：`~/.gemini/config/plugins/agy-powerpanel/`
3. 刷新或重启 Antigravity 客户端即可自动识别启用。

### 方式二：源码一键构建部署

需要 Node.js `>= 20`：

```bash
git clone https://github.com/xiruizhang675-cloud/agy-powerpanel.git
cd agy-powerpanel
npm install
npm run deploy
```

`npm run deploy` 会自动编译前端单文件、MCP Server 与 Hooks 采集器，并同步到 `~/.gemini/config/plugins/agy-powerpanel/`。

---

## 使用说明

* **打开实况剧场**：点击 Antigravity 右侧栏顶部 **`+`** → 选择 **Powerpanel**，或在任意对话中输入 `/powerpanel`。
* **打开独立设置中心**：点击 Antigravity **左侧常驻栏** 中的 **Powerpanel** 图标，调整配色与参数后自动热同步到右侧剧场。
* **双向纠偏**：在命令行点击报错行、在 IDE 点击代码行、或在 Swarm 画布开启 **`⌖ Inspect`**（或按住 `Alt + 点击`）选中网页元素，默认将引用标签挂载到输入框，并浮现一键直发气泡。

---

## License

[MIT](./LICENSE)
