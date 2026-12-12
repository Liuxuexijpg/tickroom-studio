# Windows 桌面版

## 安装与迁移

1. 在[正式发布页](https://github.com/Liuxuexijpg/tickroom-studio/releases/latest)中选择 Windows x64 的 `Tickroom-Studio-Setup-版本号.exe`。日常使用只需这一个文件。下载目录中的 `latest.yml` 和 `.blockmap` 供更新组件使用。
2. 当前版本未配置 Windows 代码签名。请在文件所在目录打开 PowerShell，使用下方命令计算安装包的 SHA-256，核对发布说明或 `SHA256SUMS.txt`。遇到来源不明、校验不符或系统警告时，先停止安装并检查下载来源。
3. 运行安装程序。安装按当前用户进行，开始菜单和桌面显示「刻间工作室」。首次打开可选择空白、示例或导入工作区。已有数据库会直接打开。
4. 从浏览器迁移时，请在原浏览器、原地址导出完整 JSON，再在桌面版中预览并确认恢复。完成后检查任务、报告、内置笔记及模型连接。详见[本地存储与迁移](storage.md)。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\Tickroom-Studio-Setup-0.8.0.exe
```

## 后台提醒

- 默认关闭窗口时保留系统托盘图标。单击图标打开窗口，右键可查看总日程、进入设置或彻底退出。完全退出或关机时没有驻留服务。
- 在「系统设置 → 桌面与更新」选择是否登录后启动。默认关闭。开启后若同时启用托盘，登录时静默驻留。
- 为任务填写日期和提醒时间。工作台在前台时显示应用内提醒，后台运行时可发送 Windows 通知。默认隐藏任务标题。点击通知可回到任务。若有未关闭表单，先保留该表单。
- 到期当天可以补发睡眠期间错过的任务提醒。已完成任务、归档项目和往日任务不补发。重复任务需完成当前项才会生成下一项。正在运行的专注结束后也有提示。
- 若没有收到通知，可在设置中点击「发送测试通知」，并核对 Windows 通知权限、勿扰模式和托盘状态。

## 版本更新

安装版默认启动后检查一次，持续运行时每 12 小时检查。也可以关闭自动检查，按需点击「检查更新」。更新组件从本项目的 GitHub Releases 查询稳定版本。检查会访问 GitHub，不会附带项目、报告、笔记或模型密钥。

1. 发现新版本时「系统设置」显示提示。先打开发布页查看变更，选择「下载更新」。下载过程中可取消。
2. 下载后应用按清单校验文件大小和 SHA-512。请保存正在编辑的草稿，升级前建议导出工作区备份。
3. 点击「重启并安装」，在系统对话框中确认。取消、正常退出或关闭窗口都不会自动安装。再次启动后可重新检查并使用有效缓存。安装前会再次校验文件。
4. 更新失败时仍可继续使用当前版本。也可关闭程序，从正式发布页下载新版本手动安装。卸载默认保留用户数据，Obsidian 文件由用户管理。

更新文件的散列校验用于检查内容一致性，发布者身份仍需结合下载来源核对。参阅 [Electron 通知](https://www.electronjs.org/docs/latest/api/notification)、[应用生命周期](https://www.electronjs.org/docs/latest/api/app) 和 [NSIS 更新器](https://www.electron.build/docs/api/electron-updater.class.nsisupdater/)。

## 构建与发布

在 Windows x64、Node.js 24 和 npm 环境中执行以下命令。首次安装依赖和获取编译工具需要网络。

```sh
npm ci
npm test
npm run test:local
npm run dist:win
npm run test:win
```

构建只生成本地文件。安装包、差分文件、版本清单和 SHA-256 校验值位于 `release/`。测试会检查打包内容、在全新临时目录启动应用，并用真实更新组件从本机回环服务器下载本次安装包。安装动作由测试替身接收。

维护者发布时，确保包版本与带 `v` 前缀的 Git 标签一致。在对应标签下创建 GitHub Release 草稿，上传同一次构建的 `.exe`、`.exe.blockmap`、`latest.yml` 和 `SHA256SUMS.txt`，核对文件后发布为正式版本。不要上传配置文件、工作区备份、调试输出或未打包目录。正式发布后可用 `node scripts/check-release.mjs --launch --check-release` 验证已打包程序能否读到更新，用 `node scripts/test-updater.mjs --live` 从 GitHub 联测下载和校验。两条命令都不会执行安装。
