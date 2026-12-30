# 随手记与 Obsidian 主库

## 选择使用方式

| 使用场景                         | 随手记                            | 查看既有笔记                       |
| -------------------------------- | --------------------------------- | ---------------------------------- |
| 个人云机主，已配置主库与输出目录 | 保存后由服务器写入主库            | 网页、手机、桌面云端窗口可阅读正文 |
| Windows 本机窗口，已授权仓库     | 保存到本机 SQLite 后写入所选仓库  | 本地列出路径，在 Obsidian 中打开   |
| 独立网页、未接入的实例或家庭成员 | 保存在各自工作区，可下载 Markdown | 可使用自己的本地目录或笔记 URL     |

个人云和本机窗口各自保存工作区。若要让多台设备看到同一条随手记，请在各端使用同一台服务器和同一个账号。已有文件同步工具继续负责把 Markdown 分发到设备。服务器写入完成后，其他设备还需要联网并完成各自的文件同步。

## 保存与续写

1. 在工作室、手机「今天」或「灵感库」新建随手记。写下原文和「我的感悟」，按需补充来源、朋友交流情况和复习安排。
2. 配置可写目录后，「同步到 Obsidian」默认勾选。在保存前取消即可只留在刻间。再次编辑时沿用选择。历史随手记在下次编辑保存时才按当前选择处理。
3. 归档目录为 `刻间/随手记`。文件名称包含创建日、首个标题和区分同名记录的短标识。改标题或完成复习仍更新原文件。请保留原文件名和位置，手动移动后原路径可能在下次保存时重新创建。
4. 在 Obsidian 中打开文件，在最末的「我的感悟」标题下继续写。标题、上方内容和注释标记由刻间维护。在刻间里只改原文时，会保留 Obsidian 的续写。
5. 需要在刻间里保留续写时，重新打开随手记，点击「重新检查 → 带回感悟」，核对后保存。两边同时修改时可选择保留其中一边或合并后继续编辑。保存前文件若再次变化，先重新核对。超过 6,000 字的感悟仍保留在文件中，需要缩短后才能带回。
6. 手动改过上方原文、移除了标记或遇到其他同名文件时，刻间暂停覆盖。先下载当前随手记的 Markdown 与文件对照。仓库不可用时，已提交的工作区记录仍保留。恢复连接后打开记录，点「重试写入 Obsidian」。

关闭同步、删除随手记、解除本机授权都保留现有文件。示例项目、批量导入与恢复备份不会触发整库写入。请将文件库和刻间工作区分别备份。工作区导出的 JSON 包含主动保存或带回的感悟及同步选择，分享前请检查私人内容。

## 追加到已有笔记

1. 打开「随手记」，填写原文和感悟，选择「追加到已有笔记」。
2. 逐层展开文件夹，或按文件名、相对路径搜索。点选目标后可看到末尾最多 320 个字符和本次新增的 Markdown。核对目录以区分同名文件。
3. 点「确认追加并保存」。这条记录存入灵感库，正文按预览追加到文件末尾，不另建单篇。若先前已生成单篇，原文件保留。取消追加可回到原有设置。
4. 后续修改和复习只更新灵感库。再次明确追加才会写入新版本，相同记录和相同内容用隐藏注释识别，避免请求重试导致重复。删除该标记会失去本次防重复识别。

若预览后文件发生变化、移动或超过 1 MiB，请从灵感库重新打开、重新预览后再试。离线重连、批量导入、恢复备份都不会重新执行追加。灵感库会保存相对路径，文件尾部预览只供当次核对，不会放入备份或发给模型。文件同步仍由原有同步软件处理。

## 阅读服务器主库

进入「知识库 → Obsidian → 服务器主库」，逐层展开目录，或按文件名和路径搜索。搜索会展开所有匹配分支，清除后恢复先前的展开状态。点开一篇才会请求其正文。支持列表、引用、表格、代码块、常用的 `[[笔记名]]` 和指向 Markdown 文件的链接。可切换源码查看元数据和原始格式。重名链接请使用明确的相对路径。

- 阅读时不改动正文。另行授权的机主可联动选中的待办。Markdown 文件按 UTF-8 读取，单篇上限 1 MiB，长文使用源码显示。目录最多列出 5,000 篇，跳过隐藏项、符号链接和多重硬链接。
- 显示正文时不执行嵌入的 HTML，不自动加载图片、附件或嵌入笔记。仅浏览的正文不写入工作区、离线缓存或 AI 上下文。「我的感悟」不会随润色和提炼请求发送。
- 单击仓库名旁的设置图标可调整本设备的库名。请先在设备上用 Obsidian 打开对应仓库，确保 [Obsidian URI](https://obsidian.md/help/uri) 可用。修改本机库名只影响打开链接，不会更换服务器目录。
- 绑定学习课题时也可以选服务器主库。绑定会记住库名和笔记路径。家庭成员使用独立账号，无法访问机主的主库。文件同步工具自身的共享权限独立生效。

## 联动已选待办

启用下方可写主库后，机主可以选一条 Markdown 待办建立任务。手动核对或在本机启用自动核对时，服务按照已保存的关联定位文件与待办，写入前重新检查文件版本和勾选位置，只修改方括号中间的一个字符。只读主库不提供此功能。详见[待办联动与解除](knowledge.md)。

## 学习日报归档

[学习日报](learning-digest.md)使用独立目录 `刻间/学习日报`。每个订阅每天最多新建一篇 `日期 · 订阅名.md`，不会覆盖已有文件。笔记末尾可直接续写「我的思考」。服务器将文件交给现有的同步工具，设备上的 Obsidian 需打开相同的已同步仓库。

先以仓库所有者身份创建子目录，使用支持硬链接的文件系统。原生直连部署将 `TICKROOM_OBSIDIAN_DIGEST_DIR` 指向该目录的绝对路径。独立文件服务可把 [60-learning.conf](../server/deploy/60-learning.conf) 放在 `tickroom-obsidian.service.d` 中，改好挂载源后执行 `systemctl daemon-reload` 和 `systemctl try-restart tickroom-obsidian.service`。文件服务的 `info` 响应中应有 `"canDigest":true`。

Compose 部署可以在下方应用覆盖文件的 `environment` 下增加 `TICKROOM_OBSIDIAN_DIGEST_DIR: /mnt/learning`，在 `volumes` 下增加 `- /srv/my-vault/刻间/学习日报:/mnt/learning:rw`。只归档学习日报时，无需挂载主库或随手记目录。不要使用指向其他文件夹的软链接。

## 部署选项

默认关闭。在仓库外配置下列选项，重启个人云服务后生效。只有首个机主账号能调用文件接口。机主登录会话也因此获得主库的阅读权限，请仅在可信设备上登录并及时退出不用的会话。

| 变量                            | 作用                                                                               |
| ------------------------------- | ---------------------------------------------------------------------------------- |
| `TICKROOM_OBSIDIAN_ROOT`        | 服务器主库的绝对路径，建议使用只读挂载。仅需写随手记时可以省略                     |
| `TICKROOM_OBSIDIAN_APPEND_ROOT` | 可选。与主库指向同一目录的可写挂载。启用已有 Markdown 追加和所选待办勾选联动时设置 |
| `TICKROOM_OBSIDIAN_DIR`         | 预先建立的专用可写目录，指向主库内的 `刻间/随手记`。只读实例可以省略               |
| `TICKROOM_OBSIDIAN_DIGEST_DIR`  | 可选，预先建立的 `刻间/学习日报` 可写子目录，供学习日报单独使用                    |
| `TICKROOM_OBSIDIAN_VAULT`       | Obsidian 打开链接使用的默认库名，可在每台设备上单独设置                            |
| `TICKROOM_OBSIDIAN_SOCKET`      | 改由独立的 Unix 套接字处理文件。设置后应用忽略自身的根目录与输出目录变量           |

只挂载实际需要的目录。不要把笔记库放进静态资源目录、Git 工作区或 Docker 构建上下文。不要把整座仓库改成所有用户可读。机主已经授权私有云浏览主库的情况下，也应保持应用进程对主库的只读权限。

### 单独启用手动追加和待办联动

默认不授予主库写权限。若使用独立文件服务，在该服务的 systemd 覆盖文件中增加下列设置，保留原来的只读目录与专用归档挂载。修改示例路径，重载单元并重启文件服务。使用套接字时只需改文件服务，Web 应用无须直接访问笔记目录。

```ini
[Service]
Environment=TICKROOM_OBSIDIAN_APPEND_ROOT=/mnt/append
BindPaths=/srv/my-vault:/mnt/append
ReadWritePaths=/mnt/append
```

这会扩大文件进程的操作系统权限。机主可预览并向已存在的可见 Markdown 末尾追加，也可核对已关联待办的勾选。没有任意路径创建、整篇覆盖或删除接口。两处挂载必须指向相同目录。临时停用可移除以上设置并重启文件服务。直接部署时可把该变量设为可写主库根目录，Compose 可在下方示例追加同一目录到 `/mnt/append:rw` 的挂载和对应环境变量。

### 使用 Docker Compose

在仓库外准备独立的覆盖文件，替换下列两个宿主机路径和库名。先以仓库所有者身份建立输出目录，确认容器内的 `node` 用户能读主库且只对专用输出目录有写权限。宿主机账号权限不兼容时，可使用下方的独立文件服务。

```yaml
services:
  app:
    environment:
      TICKROOM_OBSIDIAN_ROOT: /mnt/vault
      TICKROOM_OBSIDIAN_DIR: /mnt/archive
      TICKROOM_OBSIDIAN_VAULT: MyVault
    volumes:
      - /srv/my-vault:/mnt/vault:ro
      - /srv/my-vault/刻间/随手记:/mnt/archive:rw
```

在现有部署命令中，依次指定 `-f compose.yaml -f /etc/tickroom/obsidian.yaml`。沿用原有的项目名及环境文件，以便继续使用正确的数据库和归档卷。

### 使用 systemd 独立文件服务

适合笔记仅允许文件所有者读取的 Linux 主机。文件进程以仓库所有者身份运行，使用独立的挂载与网络命名空间，不加载 Web 应用的数据库连接或模型密钥。仅接受 systemd 传入的本机套接字。详见 [systemd 目录隔离](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html) 和 [socket 单元](https://www.freedesktop.org/software/systemd/man/latest/systemd.socket.html)。

1. 按[个人云部署](cloud.md)构建。发布目录包含 `server/out/start.cjs`、`server/out/bridge.cjs`、服务端生产依赖和前端静态资源。示例把两个入口及依赖放在 `/opt/tickroom/current` 下。
2. 复制 [service](../server/deploy/tickroom-obsidian.service) 和 [socket](../server/deploy/tickroom-obsidian.socket) 到 `/etc/systemd/system`。修改 Node 路径、部署目录、`User`、`SocketUser` 和两个挂载源。示例中 `vault-owner` 为笔记所有者，`tickroom-app` 是运行 Web 应用的独立系统用户。保留套接字权限 `0600`。
3. 将 [40-obsidian.conf](../server/deploy/40-obsidian.conf) 放在 Web 应用的 systemd 覆盖目录，例如 `/etc/systemd/system/tickroom-app.service.d/`。修改默认库名。不要把数据库或模型密钥的环境文件加给文件服务。
4. 执行下列命令，替换服务名后使用。文件服务首次请求时按需启动。后续切换应用版本时，同时更新两个入口，再执行 `systemctl try-restart tickroom-obsidian.service` 并重启应用。

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now tickroom-obsidian.socket
sudo systemctl restart tickroom-app
sudo -u tickroom-app curl --fail --silent --show-error \
  --unix-socket /run/tickroom-obsidian.sock \
  -H 'Content-Type: application/json' --data '{"kind":"info"}' http://localhost/
```

只读主库和可写子目录均已挂载时，上面的命令返回 `{"canBrowse":true,"canWrite":true}`。主库本身应为只读。检查未登录请求返回 401，家庭成员返回 403。需要停用时，移除 Web 服务的相应环境变量或覆盖配置，重载配置并重启应用，再停用套接字和文件服务。原有文件保留。
