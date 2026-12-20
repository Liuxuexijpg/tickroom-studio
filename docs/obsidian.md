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

## 阅读服务器主库

进入「知识库 → Obsidian → 服务器主库」，按文件名或目录查找。点开一篇才会请求其正文。支持列表、引用、表格、代码块、常用的 `[[笔记名]]` 和指向 Markdown 文件的链接。可切换源码查看元数据和原始格式。重名链接请使用明确的相对路径。

- 页面只读。Markdown 文件按 UTF-8 读取，单篇上限 1 MiB，长文使用源码显示。目录最多列出 5,000 篇，跳过隐藏项、符号链接和多重硬链接。
- 显示正文时不执行嵌入的 HTML，不自动加载图片、附件或嵌入笔记。仅浏览的正文不写入工作区、离线缓存或 AI 上下文。「我的感悟」不会随润色和提炼请求发送。
- 单击仓库名旁的设置图标可调整本设备的库名。请先在设备上用 Obsidian 打开对应仓库，确保 [Obsidian URI](https://obsidian.md/help/uri) 可用。修改本机库名只影响打开链接，不会更换服务器目录。
- 绑定学习课题时也可以选服务器主库。绑定会记住库名和笔记路径。家庭成员使用独立账号，无法访问机主的主库。文件同步工具自身的共享权限独立生效。

## 部署选项

默认关闭。在仓库外配置下列选项，重启个人云服务后生效。只有首个机主账号能调用文件接口。机主登录会话也因此获得主库的阅读权限，请仅在可信设备上登录并及时退出不用的会话。

| 变量                       | 作用                                                                     |
| -------------------------- | ------------------------------------------------------------------------ |
| `TICKROOM_OBSIDIAN_ROOT`   | 服务器主库的绝对路径，建议使用只读挂载。仅需写随手记时可以省略           |
| `TICKROOM_OBSIDIAN_DIR`    | 预先建立的专用可写目录，指向主库内的 `刻间/随手记`。只读实例可以省略     |
| `TICKROOM_OBSIDIAN_VAULT`  | Obsidian 打开链接使用的默认库名，可在每台设备上单独设置                  |
| `TICKROOM_OBSIDIAN_SOCKET` | 改由独立的 Unix 套接字处理文件。设置后应用忽略自身的根目录与输出目录变量 |

只挂载实际需要的目录。不要把笔记库放进静态资源目录、Git 工作区或 Docker 构建上下文。不要把整座仓库改成所有用户可读。机主已经授权私有云浏览主库的情况下，也应保持应用进程对主库的只读权限。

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
