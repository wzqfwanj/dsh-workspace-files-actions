# 工作区文件操作 · Workspace files actions

> DSH plugin · MIT License · [wzqfwanj/dsh-workspace-files-actions](https://github.com/wzqfwanj/dsh-workspace-files-actions)

给 DSH 右侧「工作区文件」面板加右键操作：**新建文件**、**新建文件夹**、**删除**。新建/删除都有确认弹窗，操作直接由 Host 在当前会话的工作区里执行。

Right-click actions for the Workspace Files panel of DeepSeek Harness: **New file**, **New folder**, and **Delete**. Each action opens a small confirmation dialog and runs on the Host inside the current Session workspace.

## 功能 · Features

- **文件行右键**（面板目录树里的文件）：新建文件 / 新建文件夹（建在同一个文件夹里）、删除文件。
- **文件夹行右键**：新建文件、新建文件夹、删除文件夹（连同内部全部内容）。
- **根路径右键**：右键面板顶部的根目录路径，新建文件或文件夹（根目录本身不可删除，菜单里不出现删除项）。
- 菜单项排在内置的「在文件管理器中显示 / 复制路径」之后，带 SVG 图标；删除操作为危险色。
- 新建时输入名称，输入框自动聚焦；回车确认，Esc（中文输入法组合中按 Esc 只取消候选、不关窗）/ 点遮罩 / 右上角关闭取消，Tab 焦点限制在弹窗内，关闭后焦点回到打开它的控件。
- 删除前二次确认；对话框里说明目标相对路径与「不可撤销」。
- 名称为空或含分隔符、Windows 非法字符、系统保留名、结尾点/空格、过长时，「创建」按钮不可用；Host 端再按自身平台规则做最终校验。
- 创建/删除成功后用 DSH 共享 Toast 提示，并靠面板自带的目录监视自动刷新列表；失败时错误显示在弹窗内，弹窗保持打开可重试；提交进行中不会重复提交。
- 界面文案跟随 DSH 语言（中文 / English）。
- 只对**当前会话工作区内**的路径、且只在「工作区文件」面板的树行（文件行的 `paneId` 属于该面板）上显示操作；对话里的文件引用、工具结果文件行、交付卡片等其它位置的右键菜单不会出现「删除文件」。
- 文件夹的「新建」按目录目标族注册，因此任何绑定「工作区目录」目标的位置（例如会话面板的项目行）右键也能新建；这些位置的删除项仅在能解析出工作目录、且不是根目录时出现。

## 用法 · Usage

1. 打开「工作区文件」面板（开始页卡片，或 `Ctrl+P`）。
2. 在文件行、文件夹行或面板顶部的根路径上点右键。
3. 选「新建」→「新建文件 / 新建文件夹」，输入名称后按「创建」；或选「删除文件 / 删除文件夹」，确认后删除。
4. 删除是**永久删除**：不会移入系统回收站；删除文件夹会连同其中全部内容一起删除。执行前请确认弹窗里的路径。

## 安全与边界 · Safety and limits

- **Host 执行、仅限所有者**：浏览器端只负责弹窗与提示，真正的文件操作由 Host 上一条同源认证路由完成（`POST /workspace-files-actions/mutate`）。该路由要求认证且只允许 Host 所有者（owner）调用，远程非所有者页面调用会被拒绝。
- **限定在当前会话工作区**：Host 用会话的工作目录解析请求路径，并对真实（realpath 规范化后的）父目录做包含性校验；`..`/绝对路径越界、指向工作区外的链接目录都会被拒绝；工作区根目录本身（含尾分隔符、`.`、大小写变体、以及经链接访问的真实根目录）不可删除。执行前会再次解析父目录，发现它在请求过程中被替换为目标改变并拒绝。
- **不跟随链接删除目标**：删除符号链接/目录联接（junction）时只删除链接本身，不会删除它指向的外部文件。
- **删除不可撤销**：没有回收站、没有 Undo；文件夹删除是递归删除。
- **残留竞态**：校验与真正的 `rm`/创建之间仍有极短的时间窗口，同一台机器上的其它进程理论上可在窗口内替换父目录（Node 没有相对句柄的 API 可彻底消除）；插件已在执行前复核一次并会拒绝变化，仍建议在可信的本地环境中使用。
- **不做的事**：不提供重命名、移动、复制、多选、上传、拖放；不写入会话日志、不发起模型请求、不访问外部网络。
- **看不到的条目**：面板默认隐藏以 `.` 开头的条目，因此新建 `.env` 之类的文件后需要点搜索栏右侧的「显示隐藏项」眼睛按钮才能看到；列表确实刷新了，只是条目被过滤。
- **会话状态**：只有当会话在当前 Host 上处于活动状态、且能解析出工作目录时才能删除文件夹；根路径和文件行的删除在无法解析工作目录时同样不会显示。无法解析时新建文件仍可用（对话框会保留全路径）。
- **列表刷新与预览**：面板本身会监视工作区目录，正常情况下新建/删除后自动刷新；刷新按钮只在「工作区文件」页面的头部，如果从预览旁的目录树操作且列表没有自动更新，可以打开文件页点刷新。删除当前正在预览的文件时，预览标签不会被自动关闭（与内置行为一致，预览会提示文件不存在）。
- **无配置项**：插件没有需要修改的 Config；启用即生效。

## 安装 · Installation

本目录是一个 DSH bundle。克隆到本地后，用 `plugin_manager` 的 `install_bundle` 把仓库目录安装进当前 profile（本机以 `link:` 方式记录该目录）：

```powershell
git clone https://github.com/wzqfwanj/dsh-workspace-files-actions.git
```

然后让 DSH 把这个目录安装为 bundle（等价于在 Plugins 里添加本地目录）。Host 端路由会随安装立即生效；**浏览器前端代码需要刷新一次页面**后才会加载（DSH 的客户端插件在页面已打开时不会自动替换新代码）。

## 实现 · How it works

- `index.js`（Host 半）：注册 `POST /workspace-files-actions/mutate`。请求体：
  ```json
  {
    "action": "create-file | create-directory | delete",
    "sessionId": "<当前会话 id>",
    "path": "<工作区内的绝对路径>",
    "name": "<新建时的单个路径段>"
  }
  ```
  成功返回 `{ "ok": true }`；失败返回 `{ "ok": false, "error": { "code": "...", "message": "..." } }`。Host 校验所有者、JSON/大小上限、动作、会话、工作目录与目标包含性，并按文件系统错误给出稳定错误码。
- `client.js`（浏览器半）：通过 DSH 的上下文菜单服务给 `file` 和 `directory` 两个目标族各注册一个贡献（`order: 300`）：文件目标只接受带 `paneId` 的目录树行，目录目标在能解析工作目录时提供「新建」与「删除文件夹」、根目录只提供「新建」。在 `contextMenu.icon` 里注册菜单图标，在 `shell.overlay` 里注册一个居中模态框，用同源相对地址 `fetch('workspace-files-actions/mutate')` 提交操作；提示复用 DSH 的共享 Toast。对话框中的位置使用相对工作区的路径并从左侧截断（保住末尾的文件/文件夹名），并带 `role="dialog"`、`aria-labelledby`/`aria-describedby`、焦点约束与焦点返回。
- 样式只用 DSH 主题 token（`--dsw-alias-*`、`--dsh-*`），跟随明暗主题；不替换面板本身，也不读写其他插件的 DOM。
- `locale/en.json`、`locale/zh.json`：插件在 Plugins 页面显示的名称与说明；界面文案在 `client.js` 内的两套字典中。
- `test/`：Host 路由的行为/安全测试，以及浏览器半的注册与请求载荷测试（Node 内置测试器，无需额外依赖）。

## 开发与测试 · Development

```powershell
node --test test/host.test.mjs test/client.test.mjs
```

修改 `client.js` 后，已打开的页面需要刷新才会拿到新代码；`index.js` 的改动由 Host 重新组合生效。

## 语言 · Languages

界面文案提供中文与英文两套，跟随 DSH 的界面语言切换。

## 许可证 · License

[MIT](./LICENSE)
