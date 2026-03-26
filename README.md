# opencode-clarify-idea-plugin

让 OpenCode 多一个专门面向“需求还没想清楚”的入口。

这个插件不会替换 OpenCode 内核，也不会改桌面端源码。它做的是给桌面端 / CLI 增加一个可直接使用的 `/clarify-idea` 命令，把一句很糙、很模糊的想法带进专门的需求梳理流程。

## 这个插件做什么

- 增加 `/clarify-idea <你的想法>` 命令
- 自动切到 `plan` agent
- 给当前会话注入“先帮用户搞清楚真正想要什么”的系统提示
- 引导模型围绕目标、选项、优先级、约束、成功标准来提问
- 让用户先把模糊想法整理成明确需求，再决定后续实现方案

## 它不是做什么

- 不是改 OpenCode 内核
- 不是新增桌面端原生按钮
- 不是替代官方 `question` 工具

当前插件 API 还不能直接往桌面输入框旁边塞一个新按钮，所以这里采用的是最接近“一键入口”的方案：安装后在桌面端输入 `/`，就能在命令列表里直接选 `/clarify-idea`。

## 安装

```powershell
npx -y opencode-clarify-idea-plugin@latest setup
```

默认会自动修改 `~/.config/opencode/opencode.json`：

- 写入 `plugin: ["opencode-clarify-idea-plugin@0.1.0"]`
- 写入 `/clarify-idea` 命令配置
- 如原文件存在，会先备份

## 手动配置示例

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": ["opencode-clarify-idea-plugin@0.1.0"],
  "command": {
    "clarify-idea": {
      "description": "Turn a rough idea into a clear requirement",
      "agent": "plan",
      "template": "[[opencode-clarify-idea-plugin:start]]\nI have a rough idea, not a fully defined requirement yet. Help me figure out what I actually need before implementation starts. Guide me through the key goals, options, priorities, tradeoffs, constraints, and success criteria one decision at a time. Do not start building yet.\n\nMy rough idea:\n$ARGUMENTS"
    }
  }
}
```

## 使用

```text
/clarify-idea 我想做一个让用户更容易描述需求的插件
```

适合这类场景：

- “我有个大概方向，但不知道该怎么描述”
- “我知道想解决什么痛点，但不知道最终功能该长什么样”
- “我想先把需求理清，再决定怎么做实现”

## 开发

```powershell
npm install
npm run check
npm run build
```
