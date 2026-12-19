<p align="center"><img src="icons/icon128.png" width="88" alt="PenguinShot"></p>
<h1 align="center">PenguinShot · 企鹅截图</h1>

Chrome 扩展，用于按指定视口和倍率截取网页。支持滚动框选、整页长图、元素截图和冻结悬停状态。

[下载 v1.0.0 ZIP](https://github.com/doraFX/PenguinShot/raw/main/dist/PenguinShot-1.0.0.zip) · [English](README.en.md) · [隐私与权限](PRIVACY.md) · [更新记录](CHANGELOG.md)

## 安装

1. 下载并解压 ZIP，保留解压后的文件夹。如果使用 Git 克隆，可直接使用仓库根目录。
2. 在 Chrome 打开 `chrome://extensions/`，开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的文件夹。
4. 固定工具栏中的企鹅图标，打开普通网页试截。更新后在扩展管理页重新加载，再刷新目标网页。

## 使用

| 功能 | 默认快捷键 | 操作 |
| --- | --- | --- |
| 当前画面 | Alt + Shift + S | 按所选倍率保存截图 |
| 冻结或恢复 | Alt + Shift + F | 鼠标停在菜单上时冻结，截图后再按一次恢复 |
| 滚动框选 | Alt + Shift + R | 按住左键拖动，用滚轮或靠近上下边缘延伸，松开截图 |
| 选择元素 | Alt + Shift + E | 指向元素，用滚轮或 ↑ ↓ 切换层级，点击截图 |
| 完整页面 | 在截图菜单选择 | 自动滚动并拼接长图 |

按 Esc 取消选择。按住 Shift 点击菜单里的框选，可使用整页预览裁剪器并填写精确坐标。快捷键可在 `chrome://extensions/shortcuts` 修改，实际绑定以浏览器为准。

### 视口与倍率

- 设置 1920 × 1080 和 2×，开启强制视口后，当前画面输出 3840 × 2160。需要保留当前排版时关闭强制视口。
- 框选时起点固定在页面上。例如视口高 1000 px，从页面顶部拖至 800 px，再向下滚动 700 px，松开可截取 0–1500 px。2× 输出高度为 3000 px。
- 选择尺寸预设会尝试调整浏览器窗口。调试器连接时 Chrome 可能显示提示条。预连接可以提前完成这一变化。

### 限制

浏览器内部页、扩展商店等受限页面无法截图。冻结仅覆盖部分动画、视频和交互状态。动态广告、虚拟列表、多滚动容器和无限加载页面可能影响拼接。拼接输出受 1 亿像素、单边 32767 px、240 个分块及 8 次高度扩展限制。超限请降低倍率或分段框选。

## 开发与打包

使用原生 JavaScript 和 Manifest V3，无需安装 npm 依赖。在仓库根目录运行 PowerShell 脚本：

```powershell
.\scripts\package.ps1
```

脚本需要 Node.js 和 PowerShell，读取清单版本，检查脚本语法及语言文件，并生成和校验 `dist/PenguinShot-<版本>.zip`。

- `background.js` 负责调试会话、截图、拼接和下载。
- `content.js` 负责选区、冻结和滚动控制。
- `popup.*`、`presets.js` 和 `i18n.js` 负责界面、预设和翻译。
- [Inter 字体](https://github.com/rsms/inter) 随附 [SIL Open Font License 1.1](fonts/OFL.txt)。
