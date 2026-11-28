# Publish Helper · 短视频多平台一键发布助手

参考 `yijianfa-cli` 设计的轻量级多平台短视频发布工具，包含 **Chrome MV3 扩展工作台** 与 **零依赖本地 CLI 桥接**。

## 核心特性

- **免账号登录 · 无发布组合**：打开扩展即用，不设插件账号体系，不维护复杂组合预设。
- **平铺 7 平台状态检测**：工作台启动自动并发检测 **抖音、小红书、微信视频号、快手、B站、TikTok、YouTube Shorts** 登录状态，支持顶部「全部刷新」与卡片右上角「单个刷新」。
- **直观交互状态**：
  - **已登录**：高亮卡片，展示当前账号头像/昵称/ID，可直接勾选参与本次发布。
  - **未登录**：卡片置灰且禁止勾选，**卡片中间显示「登录」按钮**，点击新开登录页并在登录完成后自动刷新状态。
- **双模式与全量短视频参数**：默认「仅上传并填入（停在发布页人工确认）」，可选显式「自动提交发布」；支持通用视频/封面/标题/简介/标签/定时发布与分平台专属参数（合集、地点、声明、下载权限、B站分区/转载来源、TikTok 权限、YouTube 可见性等）。
- **轻量本地 CLI 桥接**：基于极简 Native Messaging 控制面 + 临时 `127.0.0.1` HTTP 视频流服务（支持大文件 Range 分片与一次性随机 Token）。

---

## 目录结构

```text
publish_helper/
├── cli/         # 零第三方依赖 Node.js >= 20 CLI 与 Native Host（含 shared 协议与校验）
├── extension/   # React + TypeScript + Vite + Tailwind CSS Chrome MV3 扩展
└── package.json
```

---

## 快速开始

### 1. 构建 Chrome 扩展

```bash
cd extension
npm install
npm run build
```

打开 Chrome `chrome://extensions/`，开启右上角 **开发者模式**，点击 **加载已解压的扩展程序**，选择 `extension/dist` 目录。记录生成的 32 位扩展 ID，点击浏览器工具栏扩展图标即可打开工作台。

### 2. 安装本地 CLI 与 Native Host

要求 Node.js >= 20：

```bash
npm install -g ./cli
publish-helper install-host --extension-id <你的32位扩展ID>
publish-helper doctor --wait 10
```

若无需传递 `--extension-id`，`install-host` 也会自动扫描 Chrome `Default` / `Profile N` 目录下的已安装扩展清单。

---

## CLI 常用命令

所有命令均向 `stdout` 输出单行 JSON，错误向 `stderr` 输出 JSON。

```bash
# 检查连接与扩展存活
publish-helper ping
publish-helper doctor

# 查询 7 个平台实时登录状态与账号信息
publish-helper platforms

# 离线校验任务 JSON 与本地视频/封面文件
publish-helper prepare --input task.json

# 填入各平台发布页（不触发提交）
publish-helper fill --input task.json

# 显式确认后触发自动发布
publish-helper publish --yes --input task.json

# 查询任务进度 / 中止任务
publish-helper status <requestId>
publish-helper cancel <requestId>
```

### `task.json` 示例

```json
{
  "platforms": ["douyin", "xiaohongshu", "shipinhao", "bilibili"],
  "data": {
    "title": "春日工作流分享",
    "description": "一条短视频同步分发演示",
    "tags": ["效率工具", "Vlog"],
    "extra": {
      "xiaohongshu": {
        "contentDeclaration": "内容来源声明 / 自主拍摄",
        "shootLocation": "北京",
        "personalDeclaration": true
      },
      "bilibili": {
        "copyright": "自制",
        "category": "科技"
      }
    }
  },
  "assets": [
    { "role": "video", "path": "/absolute/path/to/demo.mp4" },
    { "role": "cover", "path": "/absolute/path/to/cover.jpg" }
  ]
}
```
