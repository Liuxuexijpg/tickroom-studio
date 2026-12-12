# 版本记录

## [0.8.0](https://github.com/Liuxuexijpg/tickroom-studio/releases/tag/v0.8.0) · 2026-12-13

- 提供 Windows x64 单用户安装包。关闭窗口后可保留在系统托盘，支持登录后启动、定时任务与专注结束通知。系统通知默认隐藏任务标题。
- 从 GitHub 查询新版本，下载后校验安装包，确认重启才执行安装。支持取消下载和关闭自动检查。
- 学习中心可按需列出已授权报告仓库中的笔记路径。已归档报告支持另存后直接在 Obsidian 打开。
- 本地整理安排支持「每周三九点半」等汉字时间。开发版和安装版默认分开存放工作区。
- 网页版用户可以先导出 JSON 再导入桌面版。v0.6 和 v0.7 的桌面数据由安装版沿用。[迁移说明](docs/storage.md)

## [0.7.0](https://github.com/Liuxuexijpg/tickroom-studio/tree/v0.7.0) · 2026-12-13

- 增加长期目标拆解、时间窗、练习频率、任务预计用时和自动进度。
- 根据现有日程在本机排期，提示冲突，支持预览与重排。保护正在执行、已完成和重复的任务。
- 桌面版可通过本机进程请求 OpenAI 兼容的 Chat Completions 服务。

## [0.6.0](https://github.com/Liuxuexijpg/tickroom-studio/tree/v0.6.0) · 2026-12-13

- 增加 SQLite 工作区、自选目录、旧备份预览导入和上次恢复点。
- 支持将日报、周报及阶段汇报另存到 Obsidian。可开启自动副本，同名不同内容另存新稿。

## [0.5.0](https://github.com/Liuxuexijpg/tickroom-studio/tree/v0.5.0) · 2026-12-13

- 新增跨工作、学习和生活的总日程，支持优先级、重复任务和定时提醒。
- AI 安排可将自然语言拆成待确认事项，学习中心可绑定 Obsidian 仓库和笔记。
