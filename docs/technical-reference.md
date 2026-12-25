# Liner 技术参考

> 部署、配置、接口和开发细节，由早期的项目 README 整理而来，个别说明可能落后于实现，以代码为准。产品介绍见 [README](../README.zh-CN.md)，功能说明见[功能详解](features.md)。

自部署的流媒体音乐平台：音乐库来自 **Navidrome**（Subsonic API），Liner 自己保存唱片的「实体感」数据——封面 / 背面 / 侧脊 / 碟面 / OBI 图片、歌词本（liner notes）、歌词（含翻译、罗马音、时间偏移）以及元数据覆盖，以及自己的用户与设置。

整合了三个前作：

| 来源 | 在 Liner 中 |
| --- | --- |
| cd-cabinet-website（CD 动画） | 3D 珠宝盒：封面从网格飞入盒盖 → 倾斜 → 开盖，点碟片播放并带惯性旋转；CD 架视图；歌词本翻页阅读器 |
| lumina-lyrics（歌词展示） | 歌词解析器（LRC / 增强 LRC / TTML / YRC / SRT / VTT）、高精度音频时钟、Apple Music 风格逐字歌词、WebGL 封面流体背景 |
| get-lyrics-website（歌词获取） | 用 Go 重写的 LRCLIB + 网易云（人工翻译 / 罗马音）搜索与排序，服务端保存，支持整张专辑自动匹配 |

## 架构

```
浏览器 (React + Vite)  ──/api──▶  Liner (Gin + GORM)  ──Subsonic──▶  Navidrome
                                       │                          (音乐文件、标签、播放统计)
                                       ▼
                         SQLite / PostgreSQL / MySQL  +  数据目录
                   (元数据覆盖、歌词本、歌词、用户、设置)   (图片文件)
```

- **播放**：`/api/stream/:id` 代理 Navidrome 的 `stream`，转发 `Range`，可拖动进度；浏览器不能解码的格式（如 Chrome / Firefox 中的 ALAC `.m4a`）自动改用 `?format=flac` 无损转码，Liner 等 Navidrome 转码缓存就绪后再返回，因此首次播放也能拖动（需要 Navidrome 的转码缓存处于开启状态，默认开启）；封面经 `/api/cover/:id` 代理。
- **歌词优先级**：Liner 保存的歌词 → Navidrome 内嵌 / 同名 .lrc 歌词（OpenSubsonic `getLyricsBySongId`）→ 无。
- **账号与后端分离**：用户登录的是 Liner，Liner 再用一个 Navidrome 账号访问音乐库。浏览器只拿到 Liner 的 HttpOnly cookie，永远看不到 Navidrome 凭据。详见下面的「用户与设置」。

## 快速开始（Docker）

```bash
curl -O https://raw.githubusercontent.com/aimerneige/liner/master/docker-compose.yml
mkdir music && cp -r /path/to/albums music/
docker compose up -d
```

1. 打开 http://localhost:4533 创建 Navidrome 管理员并等待扫描完成；
2. 打开 http://localhost:8080，创建 Liner 管理员账号（第一个打开页面的人可以创建，请在部署后立即完成；也可以用 `LINER_ADMIN_USER` / `LINER_ADMIN_PASSWORD` 预先指定）；
3. 按提示在「设置 → Navidrome」中连接 Navidrome：compose 部署时地址为 `http://navidrome:4533`，账号用第 1 步创建的。

容器以 root 启动，只用来修正 `/data`（`./liner-data`）的所有者，随后降权为普通用户运行。默认 uid/gid 为 1000；想让数据目录属于宿主机上的其他用户，在 compose 里设置 `PUID` / `PGID`（用 `id` 查看）。

镜像由 `.github/workflows/docker.yml` 构建、试运行并发布到 `ghcr.io/aimerneige/liner`，支持 amd64 和 arm64：

| 标签 | 内容 |
| --- | --- |
| `edge` | 最新发布的版本，包括测试版；在 Actions 页面手动运行也会更新它。compose 默认用这个 |
| `latest` | 最新的正式版 |
| `1.2.3` | 固定版本 |

更新用 `docker compose pull && docker compose up -d`；在仓库里用 `docker compose up -d --build` 则从源码构建。

切换数据库只需改环境变量（见 `docker-compose.yml` 中的注释）：

```bash
LINER_DB_DRIVER=postgres LINER_DB_DSN="host=... user=... password=... dbname=liner sslmode=disable"
LINER_DB_DRIVER=mysql    LINER_DB_DSN="user:pass@tcp(host:3306)/liner"
```

表结构由 GORM 自动迁移。SQLite 使用纯 Go 驱动（无需 CGO），开启 WAL。

### 让 Liner 访问音乐文件夹

标签编辑、导入音乐、写回，以及选用音乐文件夹里的扫描图，都需要 Liner 能访问音乐文件夹。桌面版选好文件夹就能用，不需要这一步。

想用标签编辑器时，把音乐文件夹也以可写方式交给 Liner（Navidrome 仍然只读），并让 `PUID` / `PGID` 与音乐文件的所有者一致（rootless Docker 下用 `0`）：

```yaml
  liner:
    environment:
      LINER_MUSIC_DIR: /music
    volumes:
      - ./music:/music
```

只想在「纸品管理」里选用音乐文件夹中的扫描图时，同样设置 `LINER_MUSIC_DIR`，但可以只读挂载（`./music:/music:ro`），这时标签编辑器无法写入。

标签编辑器从「设置 → 音乐文件」进入；管理员在专辑的编辑页「音乐文件」点「打开标签编辑器」，可以直接打开这张专辑所在的文件夹（按 Navidrome 报告的文件路径末尾匹配，两边的挂载路径不同也能找到）。Liner 靠 Navidrome 报告的文件路径找到专辑的文件，所以要让 Navidrome 为 Liner 的播放器打开「报告真实路径」（Report Real Path）。在「设置 → Navidrome」保存连接时 Liner 会自动打开；用 `LINER_NAVIDROME_USER` / `LINER_NAVIDROME_PASSWORD` 连接时在启动时打开。旧版本保存的连接没有打开这一项：重新输入一次密码并保存，或在 Navidrome 网页的「播放器」页面手动打开。「设置 → 音乐文件」会显示路径能否对应上。编辑历史保存在数据目录的 `tag-history/` 中，备份时一并保留即可撤销以前的修改。

导入 Liner 导出的专辑时，`liner.json` 和 `Scans/` 一起复制进音乐文件夹。库同步在 Navidrome 的歌曲里按真实路径找到这些文件后，把资料写到新的 ID 上，所以同样需要「报告真实路径」。没有找到时会在以后每次同步时再试，30 天后放弃。旧版本导出的包没有原图和裁切参数，恢复的是裁切后的图片。

原因与排查见[报告真实路径](#报告真实路径)。

### 图片与备份

图片以文件形式保存在数据目录（Docker 中是 `/data`，即 `./liner-data`），数据库只记录它们的信息：

| 路径 | 内容 | 备份 |
| --- | --- | --- |
| `liner.db` | SQLite 数据库（用 PostgreSQL / MySQL 时没有） | 需要 |
| `assets/` | 上传和获取的原图，以内容的 SHA-256 命名，相同的图片只存一份 | 需要 |
| `scans/` | 旧版本存档的 Cover Art Archive 扫描图。升级后自动移到 `assets/`，成为所关联专辑的原图；没有专辑关联的发行版本留在这里，关联后再移 | 需要 |
| `cache/` | 图片的 WebP 压缩副本和外站图片缓存 | 不需要，可随时删除 |
| `webfonts/` | 管理员下载的中日韩歌词字体 | 不需要，可重新下载 |

包装和歌词本的扫描图以原图保存，在专辑的「纸品管理」页（`/album/:id/prints`）统一上传、查看和删除。在编辑页各处上传的扫描图、从发行版本下载的扫描图也都存在这里。扫描图已经在音乐文件夹里时，可以点「从音乐文件夹选择」直接选用，见「功能」中的「包装扫描图」。专辑封面是数字图片，单独管理，不在其中：上传的封面连同原文件一起保存，更换或移除封面时一并删除。把原图用到某个部位时，数据库只记录用的是哪张原图、旋转角度和裁切范围，不另存裁切后的图片，因此可以随时从原图重新裁切。正在使用的原图不能删除。

界面和 3D 包装只显示据此生成的 WebP 副本（长边 128 到 2048 像素，质量 85；歌词本放大镜和把 3D 包装放大到 1.2 倍以上时用最大 4096 像素的一档），只有在「纸品管理」里点开才加载原图。导出和写回时直接从原图按裁切范围生成 JPEG（嵌入音频文件的封面最大 2048 像素）。例外有两种：旧版本上传的图片只有裁切结果，没有原图，照常使用；OBI 或外壳单独替换其中一面时，新的展开图由多张图拼成，单独存一份。单张原图最多 1 亿像素，JPEG 按 EXIF 方向转正后裁切。原图不会被改动。副本在上传后和启动时由后台逐张生成，每处理一张就停顿同样长的时间，避免占满服务器；还没生成的在第一次访问时生成。删除 `cache/` 后重启会重新生成。

备份时先停止 Liner，再复制数据库、`assets/` 和 `scans/`。不停机时先用 `sqlite3 liner.db ".backup 备份.db"` 导出数据库，再复制 `assets/` 和 `scans/`；不要直接复制运行中的 `liner.db`，最近的修改可能还在 `liner.db-wal` 里。

数据库里有 API 密钥和 Navidrome 的登录令牌。Liner 每次启动都会把 `liner.db`（及 `-wal`、`-shm`）的权限设为只有所有者可读写（`0600`），所以要用 `PUID` 对应的用户或 root 来备份。自己导出的备份文件不受此保护，请自行限制权限（`chmod 600`）。

旧版本把图片存在数据库里。升级后第一次启动会自动把它们移到 `assets/`，逐张校验后才从数据库删除，并缩小 SQLite 文件。升级前请备份数据库：迁移后不能直接换回旧版本。

### 字体

「正在播放 → 设置 → 字体」中除了「跟随风格」，还有三类字体：

- **内置字体**：22 款免费开源字体（思源黑体、思源宋体、霞鹜文楷、站酷系列、马善政、志莽行书、Zen / Shippori / Kaisei、Klee One、DotGothic16、Playfair Display、Space Grotesk 等，均为 SIL OFL）。西文字体随 Liner 附带；中日韩字体共约 160 MB，不在镜像和安装包里，由管理员[下载到服务器](#下载中日韩字体)。浏览器只向 Liner 请求字体，并且只加载用到的字。
- **服务器字体**：管理员把字体文件（TTF / OTF / WOFF / WOFF2，可放子文件夹）放进服务器的字体文件夹，适合只能在内部使用、不能公开分发的商业字体。Docker 中是 `/fonts`，即 compose 里的 `./fonts`；不用 Docker 时默认是数据目录下的 `fonts/`，可用 `LINER_FONT_DIR` 指定。字体文件只提供给已登录的 Liner 用户。字体名、字重和斜体从文件中读取（WOFF2 按文件名判断），同一家族的多个文件合为一项。放入或删除文件后，重新打开设置即可看到，无需重启。每个字重在第一次用到时才下载，之后保存在浏览器里（IndexedDB），刷新或重开都不再下载；文件更换后自动重新下载。
- **本机字体**：用户在「添加字体文件…」中选择自己电脑上的字体文件，只保存在当前浏览器，不会上传到服务器，换浏览器或设备需重新添加。

字体选择也只保存在当前浏览器。所选字体缺少的字形（例如西文字体中的汉字）由当前风格的推荐字体补上。

#### 下载中日韩字体

管理员在「设置 → 歌词 → 歌词字体」下载全部或其中几款；播放页的字体列表里，当前要用的字体还没下载时也会给出下载按钮。每款 1–15 MB，下载一次后所有用户都能使用。没有下载的字体用系统字体代替，歌词照常显示。

- Liner 服务端依次尝试 jsDelivr、unpkg 和 npmmirror，取固定版本的文件并核对 SHA-256，不符就丢弃。只在管理员点击后访问这些站点。
- 文件保存在数据目录的 `webfonts/`，可以随时删除后重新下载，因此桌面版的备份不包含它们。
- 服务器访问不了这些镜像时，用 `LINER_FONT_MIRROR` 指定自己的镜像；也可以在另一台 Liner 上下载好，再把 `webfonts/` 里的文件夹原样复制过来。
- 字体清单是 `server/internal/webfonts/catalog.json`，由 `scripts/font-catalog.py` 生成；增加或更新字体时修改脚本里的列表再运行。

## 桌面版

`desktop/` 是 Electron 外壳，界面与网页版是同一份 `web/`。打开后依次启动：

```
Electron ──▶ liner-desktop（Go，127.0.0.1 随机端口）──▶ Navidrome（127.0.0.1，只给 Liner 用）──▶ ffmpeg
```

- **没有账号**：`server/cmd/liner-desktop` 建立唯一的管理员，并把会话交给 Electron 窗口；登录、用户和 Navidrome 设置的接口都不注册。本机其他程序没有会话，访问接口得到 401。
- **固定端口**：第一次随机选取，之后沿用，因为浏览器按地址保存主题、语言和播放队列。端口被占用时换一个新的。
- **一起结束**：`liner-desktop` 在标准输入关闭时退出，并带走 Navidrome，所以 Electron 崩溃也不会留下后台进程。
- **修改正在播放的文件**：Windows 不允许替换打开着的文件。桌面版写标签、撤销和写回之前先中断来自音乐文件的响应（`internal/api/filegate.go`），播放器随后自动续上；仍被其他程序占用时报 `fileInUse`。
- **没有封面的专辑**：Navidrome 会先看数据目录的 `resources/`，启动前在那里放一张 Liner 自己的占位图，替换印有 navidrome 字样的那张。
- **标签编辑器**：选好文件夹就能用，写入前仍要逐条确认，可以撤销。
- **标准输出和标准输入是与 Electron 对话的通道**：每行一个 JSON。`liner-desktop` 先报告地址和会话，之后需要访问外网时询问 `{"proxyFor": "https://…"}`，Electron 按系统代理设置（含 PAC）回答；所以在线搜索与浏览器走同一条路。`HTTP_PROXY` 等环境变量优先。
- **音乐文件夹不见了**（移动硬盘拔出、网络断开）：Navidrome 仍会列出专辑。界面在 `GET /api/desktop/music-folder` 报告缺失时提示，文件夹回来后自动重新启动服务。
- **桌面歌词**是单独的透明窗口，页面为 `web/desktop-lyrics.html`，通过 BroadcastChannel 接收主窗口的歌词和进度。锁定后鼠标穿透，只能从设置页或托盘解锁。Wayland 不允许程序决定窗口的位置和层级，在那里能否置顶取决于桌面环境。
- **备份与还原**：`GET /api/backup` 在运行中生成 zip，数据库用 `VACUUM INTO` 取得一致的快照，不含 `cache/` 和 `webfonts/`。还原由 Electron 停下服务后运行 `liner-desktop -data <文件夹> -restore <zip>`：先完整解压并检查数据库，再整体替换；原来的数据留在 `data.before-restore`，只保留最近一次。
- **使用其他电脑上的 Liner 服务器**：窗口直接打开那台服务器的网页，本机的服务不启动。它在单独的浏览器分区中运行，只能使用 `linerClient`（托盘、桌面歌词、返回本机），碰不到本机文件；`linerDesktop` 只提供给本机的页面。
- **新版本**：每天向 GitHub 查询一次 Releases，只提示，不下载也不安装；可在「设置 → 关于」关闭。

| 系统 | 数据位置 |
| --- | --- |
| Windows | `%APPDATA%\Liner` |
| macOS | `~/Library/Application Support/Liner` |
| Linux | `~/.config/Liner` |

其中 `data/liner` 是 Liner 的数据，需要备份（「设置 → 客户端 → 备份」一次存成一个文件）；`data/navidrome` 可由音乐文件重建，但播放次数等只在这里；`logs/liner.log` 是日志；`desktop.json` 记录音乐文件夹、端口、窗口位置和应用程序的设置。「设置 → 关于」显示版本号，并能打开 `data` 和 `logs`。

### 构建与发布

```bash
just desktop                          # 从源码运行
just desktop-package                  # 为当前系统打包到 desktop/release
just desktop-package --linux deb      # 只打其中一种
just desktop-smoke                    # 像新用户一样操作一遍；可附上打包好的程序路径
```

Navidrome 和 ffmpeg 的版本、地址与 SHA-256 写在 `desktop/vendor.json`，打包时下载并核对。它们都以 GPL-3.0 发布，许可证和源代码地址随安装包附带（`THIRD-PARTY.md`）。

Windows ARM64 版的界面和 Liner 服务端是原生程序；Navidrome 和 ffmpeg 没有发布这个架构的版本，所以附带 x64 版，由 Windows 11 自带的 x64 模拟运行。Windows 10 的 ARM 版不能运行 x64 程序，因此不支持。

`.github/workflows/desktop.yml` 在各系统自己的机器上打包，并对打包结果运行 `desktop/test/smoke.mjs`。推送 `v1.2.3` 形式的标签会以它为版本号，生成一个**草稿** Release，检查后在 GitHub 上手动发布；也可以在 Actions 页面手动运行，只产生安装包。

安装包没有用证书签名。macOS 版带有不需要证书的 ad-hoc 签名，否则 Apple 芯片拒绝运行；它不能免去首次打开时的提醒。

## 用户与设置

### 用户

Liner 有自己的账号系统，与 Navidrome 账号无关。密码至少 8 个字符，以 bcrypt 哈希保存。

| | 管理员 | 只读 |
| --- | --- | --- |
| 浏览、播放、看歌词与歌词本 | ✓ | ✓ |
| 修改自己的头像和密码 | ✓ | ✓ |
| 收藏；编辑元数据、图片、歌词、歌词本、唱片柜顺序 | ✓ | — |
| 连接 Navidrome、服务器设置、管理用户 | ✓ | — |

只读用户的界面不显示编辑入口，接口也会拒绝（403）。管理员在「设置 → 用户」中添加或删除用户、重设密码、修改权限；权限修改对已登录的用户立即生效，重设密码会让该用户重新登录，并删除他们的 API 令牌。管理员不能修改自己的权限或删除自己，因此始终至少有一位管理员。

每个人都可以在「设置 → 个人 → 登录设备」中查看自己在哪些浏览器登录，并退出其中一个或其他所有设备，立即生效；修改密码也会让其他设备退出。「最近使用」时间约有 5 分钟误差。

忘记管理员密码时，用下面的命令生成新密码。账号不存在时会新建，已存在的会成为管理员：

```bash
docker compose exec liner /app/entrypoint.sh reset-admin <用户名>
```

### Navidrome 连接

管理员在「设置 → Navidrome」填写地址、用户名和密码，验证能登录后才会保存（只存 Subsonic token，不存明文密码）。地址要能从 Liner 服务器访问到。

所有 Liner 用户共用这一个 Navidrome 账号，收藏和播放统计（包括只读用户的播放）都记在它下面。在 Navidrome 中改了这个账号的密码后，需要在这里重新连接。

#### 报告真实路径

Navidrome 默认不告诉客户端文件在哪里，只给一个按标签拼出来的相对路径（如 `艺人/专辑/01-02 - 曲名.flac`）。以下功能需要真实路径：

- 多碟专辑没有写碟号标签、只按 `CD1`、`Disc 2 标题` 这样的文件夹分碟时，从文件夹名识别碟号和碟名（有标签时以标签为准）；
- 从专辑的编辑页打开这张专辑的音乐文件夹，以及在编辑页或「设置 → 导出与整理文件名」写回音乐文件（需要 `LINER_MUSIC_DIR`）；
- 在「纸品管理」里选用专辑文件夹中的扫描图（需要 `LINER_MUSIC_DIR`，只读挂载即可）。

真实路径是 Navidrome 每个播放器（一个账号 + 一个客户端）各自的设置，只能通过要求密码的 Navidrome 原生接口修改。所以 Liner 在知道密码的时候为自己的播放器打开「报告真实路径」（Report Real Path），不影响其他客户端：

- 在这里保存连接时；
- 使用 `LINER_NAVIDROME_USER` / `LINER_NAVIDROME_PASSWORD` 且设置页没有保存别的连接时，每次启动时。设置页保存的连接优先，这时环境变量里的密码不会被用到。

Liner 只保存 token，不保存密码，事后无法自己补开。旧版本保存的连接、在 Navidrome 里被关掉或者打开失败时（日志里有 `real paths not enabled`），重新输入一次密码并保存，或在 Navidrome 网页的「播放器」页面找到客户端为 Liner 的播放器手动打开。「设置 → 音乐文件」会抽查几首歌，显示路径能否对应到音乐文件夹；对应不上时，编辑页和写回会给出 `navidromeMadeUpPaths` 错误和同样的引导。

Liner 和 Navidrome 的挂载路径不必相同：Liner 从路径末尾开始匹配，只要两边看到的是同一个音乐文件夹即可。

### 换 Navidrome 或改标签后数据如何对应

Liner 的数据按 Navidrome 的 ID 保存，而 ID 会变：专辑 ID 由标签算出，改专辑名就会变；歌曲 ID 在首次入库时随机生成，Navidrome 重新建库后全部改变。Liner 每分钟检查 Navidrome 是否扫描过，扫描过就重新记录每张专辑、每首歌和艺术家的原始标签。ID 消失时，凭这些记录找到新的 ID，把数据移过去：

- **改了标签**：歌曲 ID 不变，看专辑里的歌去了哪张专辑。逐个文件修改也可以，24 小时内改完即可。
- **换了 Navidrome**：按 MusicBrainz ID，或专辑名 + 艺术家 + 曲目对应专辑；在同一张专辑内按歌名、碟号、音轨号和时长对应歌曲；按名字对应艺术家照片。

只有唯一且明确、目标上也没有数据时才会自动关联。其余（专辑被拆开或合并、改了名字又换了服务器等）列在「设置 → 数据关联」中，由管理员从候选中选择，或搜索后手动关联。目标已有数据时，确认后会替换。自动和手动的关联都可以撤销，被替换的数据也会恢复；撤销过的不会再自动关联。没有对应项的数据一直保留，不会删除。

在「设置 → Navidrome」中连接另一台 Navidrome 时，会先显示有多少数据不受影响、能自动关联、需要确认或找不到，确认后才切换。Navidrome 正在扫描、连不上或曲库为空时不做任何判断。收藏和播放统计保存在 Navidrome 账号中，不会转移。

### 同一张专辑的多个版本

标签相同的两个版本（如 CD 和高解析度下载）在 Navidrome 里是一张专辑。在「编辑 → 音乐文件 → 版本」给每个文件夹填写版本标签后，Liner 把它们显示为单独的专辑，各有自己的封面、包装和资料。标签只保存在 Liner 的数据库（`album_editions`、`song_editions`），不修改音乐文件，Navidrome 和其他客户端里仍是一张；收藏由各版本共用。

保存前选择现有的封面和资料归哪个版本：它保留原来的专辑 ID，其他版本得到 Liner 自己的 ID。歌曲按 ID 归入版本，ID 变化时再按文件路径找回，因此建议开启 Navidrome 的「报告真实路径」；没有开启时按音频格式分组。

### 听歌档案

除了 Navidrome 的播放统计，Liner 自己也为每个账号记一份听歌档案，只有本人能看到（侧栏「听歌档案」）：

- **播放**：每首歌从开始到被换掉、播完或页面关闭算一次，记下实际听了多久（拖动进度条跳过的部分不算）、从哪里开始播放，以及当时的歌名、艺术家、专辑等。听满 30 秒（不到一分钟的歌听满一半）算一次有效播放，听到 90% 算听完。从第一首起把一张专辑的每首歌都听完、中途没有换别的专辑（停顿不超过 4 小时），算一次整专完播；单曲和不到 3 首的专辑不算。
- **唱片柜**：取出唱片、打开盒子、抽下腰封、褪下外盒、翻看歌词本（翻了几页、看了多久）和 360° 查看的次数。
- **吃灰榜**：曲库里最久没被播放的专辑，从没播放过的按入库时间算。
- **听歌小结**：一个月或一年里有效播放满 20 次，就可以让 AI 写一篇小结。数字由 Liner 算好，AI 只负责挑重点和措辞；推荐的专辑必须在曲库里。点击后，这段时间的统计、歌名、专辑名和艺术家名，以及十几张久未播放的专辑会发给所选的模型，不会自动发送。只有管理员能直接调用模型，只读用户可以复制提示词后粘贴回复。小结保存在数据库（`listening_digests`），每个时期一篇，重写会替换原来的。

记录先存在浏览器里，再发给服务器；断网或标签页被关掉时，下次打开 Liner 会补发。记录只增不删，Navidrome 的 ID 变了也会跟着关联到新的专辑和歌曲上。

### 设置的优先级

Navidrome 连接、网易云歌词、Deezer 照片和在线封面开关可以在设置页修改：环境变量 / compose 提供默认值，在设置页保存的值写入数据库并优先生效，无需重启，也可以随时恢复默认。其余配置只能用环境变量。

主题、语言、画面质量和音频延迟补偿只保存在当前浏览器。主题默认跟随系统，也可以固定为亮色或深色；「正在播放」与歌词本始终为深色。

### 从旧版本升级

旧版本使用 Navidrome 账号登录。升级后所有人会退出登录，需要按「快速开始」的第 2、3 步创建管理员并连接 Navidrome，再添加其他用户。唱片、图片、歌词等数据不受影响。`LINER_EDITORS` 已移除，不再起作用。

## 本地开发

需要 Go ≥ 1.26、Node ≥ 22 和 [just](https://just.systems)（≥ 1.38）。直接运行 `just` 可列出全部命令。

```bash
cp .env.example server/.env        # 修改 LINER_NAVIDROME_URL；可填 LINER_NAVIDROME_USER / LINER_ADMIN_USER 等跳过首次设置
just dev-server                     # API: http://127.0.0.1:8080
just dev-web                        # 前端: http://127.0.0.1:5173（/api 代理到 8080）
```

没有现成的 Navidrome 时，可以生成一个测试音乐库（带标签和封面的 WAV，歌名/时长对应真实歌曲以便测试歌词匹配）：

```bash
python3 scripts/gen-test-library.py dev/music
docker run -d --name liner-navidrome -p 127.0.0.1:4533:4533 \
  -v "$PWD/dev/music:/music:ro" -v "$PWD/dev/navidrome-data:/data" deluan/navidrome
```

测试：

```bash
just test                          # go vet + go test + tsc + vitest
just test-race                     # go test 加竞态检测，需要 C 编译器，要跑几分钟
just e2e                           # 浏览器端到端测试
just e2e settings cabinet          # 只跑其中几个

# 用指定数据库跑一遍读写（先 just build，并准备一个 Navidrome 和一个空数据库；密码至少 8 个字符）
LINER_NAVIDROME_URL=http://127.0.0.1:4533 just db-smoke sqlite /tmp/smoke.db <Navidrome 用户名> <密码>

just loadtest                      # 压力测试，适合在专用测试机上运行
```

`just e2e` 会构建 Liner，启动临时的 Navidrome 和 Liner，再在 Playwright 镜像中逐个运行 `web/e2e/` 的脚本，结束后清理容器；本机只需要 Docker，不需要浏览器。截图和日志保存在 `dev/e2e/<名称>/`。

| 脚本 | 内容 |
| --- | --- |
| `song-titles` | 批量修改歌名、多种语言的歌名与主要语言、粘贴曲目表、搜索、播放中的曲目列表、恢复原名并核对 Navidrome 原始标签；VGMdb 的回应是模拟的 |
| `editions` | 标签相同的两个文件夹：填写版本标签后分成两张专辑，改名，再合并 |
| `artist-split` | 联名艺术家：按标签拆分、在艺术家页手动拆分与恢复、链接 |
| `artist-names` | 单曲艺术家与「仅专辑艺术家」开关、合并同一艺术家的不同名字与取消合并、专辑正序 / 逆序（会多启动一个 Navidrome） |
| `album-info` | 年份与发行日期的填写、显示与排序、网络专辑标记与唱片柜筛选、从曲库封面取色生成纸品 |
| `library-links` | 换到另一台 Navidrome：预览、自动关联、手动关联与撤销（会多启动一个 Navidrome） |
| `settings` | 首次设置、连接 Navidrome、权限、头像、密码 |
| `ai-translation` | 服务器端多个模型的设置与切换、专辑歌词对话框批量翻译、从曲目行进入单曲逐行编辑（AI 直接保存、覆盖前询问、未保存时离开的提示、手动粘贴、删除语言）、播放页语言切换。使用测试内启动的模拟 LLM 和临时歌词库 |
| `shots` | 桌面和手机尺寸下各页面的截图走查 |
| `mobile` | Chromium 触摸模拟，覆盖手机导航、唱片柜滑选、播放手势、曲目列表、歌词和横竖屏切换 |
| `cabinet` | 唱片柜：取出、播放、整理；编辑器与图片裁剪 |
| `boxset` | 套装盒：装盒、改名、重新加载后保持、从盒中取出播放、上传和重新裁切盒面图案、整盒拖动、筛选和拆开 |
| `packaging` | 扫描图切分（背卡、歌词本、OBI、纸质外壳）、外壳上下两面的扫描图与颜色，以及外壳的开关、取下 |
| `extras` | 附赠物料：添加写真本、卡片、抽选券，裁切与直接上传，翻页、翻面、切换、删除和手机布局 |
| `originals` | 纸品管理：上传和查看原图、上传的封面不混入、裁切使用、从原图重新裁切、使用中的原图不能删除，3D 包装不加载原图 |
| `picture-copies` | 上传的图片默认以 WebP 副本显示，放大镜和放大 3D 包装时才加载原图 |
| `styles` | 正在播放的十二种视觉风格 |
| `vinyl` | 黑胶唱机按键、唱头拖动、进度定位、减少动态效果和横竖屏布局 |
| `cd` | CD 机按键、出仓、功放、频谱、VFD 点阵歌词屏和手机布局 |
| `alac` | 在 Chromium 和 Firefox 中播放与拖动进度；针对 ALAC / AAC 曲库编写，测试音乐库只有 WAV |
| `cabinet-fixture` · `sideways-fixture` · `booklet-fixture` | 唱片柜、横印正面与歌词本翻阅的细节，接口全部模拟 |
| `remote` | 设备、公开 API 的播放部分和 MCP：两个页面同时播放、指定设备控制、刷新后保留设备、在设备面板里控制 / 转移播放 / 改名、MCP 工具、浏览器禁止自动播放 |
| `import` | 导入音乐：选择文件和 zip（含旧编码文件名）、检查与放弃、两种存放方式、跳过已有文件、恢复 `liner.json`、手机布局 |
| `folder-pictures` | 从只读的音乐文件夹选择扫描图：分组列出、全选、复制为原图、已添加的不能重复选、手机布局 |
| `artists` | 艺术家照片、双碟翻页；需要访问 Deezer，因此默认不运行 |
| `covers` | 补全、挑选、移除专辑封面；需要访问 Deezer 和 iTunes，因此默认不运行 |
| `release` | 查找发行版本、导入扫描图、显示制作人员；需要访问 MusicBrainz 和 Cover Art Archive，因此默认不运行 |

也可以对已有的 Liner 单独运行某个脚本，环境变量见 `web/e2e/lib.mjs`。`ai-translation`、`album-info`、`song-titles`、`artist-split`、`artist-names`、`cabinet`、`packaging`、`picture-copies`、`covers` 和 `artists` 会修改数据（`artists` 会清除所有艺术家照片），不要对正式使用的 Liner 运行。

### 添加设置

- **新分区**：在 `web/src/pages/settings/sections.ts` 登记到所属的分组；`admin: true` 表示只对管理员显示。
- **新的服务器开关**：在 `server/internal/api/settings.go` 的 `switches` 中加一项（环境变量默认值 + 生效方式），再到所属的分区（如 `OnlineSection.tsx`、`LyricsSection.tsx`）放一个 `ServerToggle`。
- **界面文字**：写入 `web/src/i18n/locales/*/settings.ts`，见 [i18n 说明](../web/src/i18n/README.md)。

3D 珠宝盒的命名见 [术语规范](jewel-case-terminology.md)。

## 配置

标 ※ 的是默认值，可以在设置页覆盖。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `LINER_ADDR` | `:8080` | 监听地址 |
| `LINER_NAVIDROME_URL` | `http://localhost:4533` | Navidrome 地址 ※ |
| `LINER_NAVIDROME_USER` / `LINER_NAVIDROME_PASSWORD` | 空 | 连接 Navidrome 的账号 ※。设置页没有保存连接时，启动时还会用它打开「[报告真实路径](#报告真实路径)」 |
| `LINER_ADMIN_USER` / `LINER_ADMIN_PASSWORD` | 空 | 还没有任何账号时，启动时创建这个 Liner 管理员；密码至少 8 个字符 |
| `LINER_NAVIDROME_CONCURRENCY` | `4` | 同时发往 Navidrome 的请求上限（实测 2–4 吞吐最高，超过 16 会下降 4–5 倍） |
| `LINER_DB_DRIVER` | `sqlite` | `sqlite` / `postgres` / `mysql` |
| `LINER_DB_DSN` | `data/liner.db` | 对应驱动的 DSN |
| `LINER_DATA_DIR` | SQLite 文件所在目录，否则 `data` | 图片和图片缓存的目录（Docker 镜像中为 `/data`） |
| `LINER_FONT_DIR` | 数据目录下的 `fonts` | 服务器字体文件夹（Docker 镜像中为 `/fonts`），见「字体」 |
| `LINER_FONT_MIRROR` | 空 | 下载中日韩字体时优先使用的 npm 文件镜像，例如 `https://cdn.jsdelivr.net/npm`；路径格式不同的写成带 `{package}`、`{version}`、`{path}` 的完整地址 |
| `LINER_WEB_DIR` | `../web/dist` | 前端构建产物，存在时由 Liner 一并提供。镜像里的脚本和样式已预先压缩（Brotli / gzip）；自行构建时在 `web/` 执行 `npm run build` 后再执行 `npm run compress` |
| `LINER_COOKIE_SECURE` | `false` | 设为 `true` 时 cookie 只经 HTTPS 发送。反向代理传来 `X-Forwarded-Proto: https` 时会自动这样做 |
| `LINER_TRUST_PROXY` | `false` | 在反向代理后设为 `true`，否则所有人都算作同一个 IP。同一 IP 在 15 分钟内对同一个用户名输错 10 次密码，就暂时不能再登录这个账号；对所有用户名合计输错 100 次，则暂时不能登录任何账号。`true` 只信任本机和内网地址（`127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16` 及 IPv6 对应网段）的代理；代理在其他地址时，改填它的 IP 或网段，多个用逗号分隔。代理应传递原始的 `Host`（或 `X-Forwarded-Host`），否则通过 HTTP 访问时登录和修改会被当作跨站请求拒绝 |
| `LINER_SESSION_DAYS` | `30` | 登录有效天数，从登录时算起 |
| `LINER_MAX_UPLOAD_MB` | `64` | 单张图片上限（前端会先把超过 2400px 的图缩小） |
| `LINER_NETEASE` | `true` | 启用网易云歌词 / 翻译 / 罗马音 ※ |
| `LINER_AUTO_LYRICS` | `true` | 播放页显示歌词时，为正在播放、没有歌词的歌在线查找并保存（会把歌名、艺术家名和专辑名发给歌词来源） ※ |
| `LINER_LLM_URL` · `LINER_LLM_MODEL` · `LINER_LLM_KEY` | | AI 歌词翻译用的模型（兼容 OpenAI Chat Completions，或 Gemini 官方 API）※ |
| `LINER_LLM_CONCURRENCY` | `3` | 上述模型的同时请求数（1–20） |
| `LINER_ARTIST_IMAGES` | `true` | 允许管理员从 Deezer 公开接口获取艺术家照片（会把艺术家名发给 Deezer） ※ |
| `LINER_ALBUM_COVERS` | `true` | 允许管理员从 Deezer 和 iTunes 公开接口获取专辑封面（会把专辑名和艺术家名发给 Deezer 和 Apple），无需密钥 ※ |
| `LINER_MUSICBRAINZ` | `true` | 允许编辑者在 MusicBrainz 查找专辑的发行版本、从 Cover Art Archive 获取扫描图（会把专辑名、艺术家名和曲目时长发给 MusicBrainz），无需密钥 ※ |
| `LINER_FANART_API_KEY` / `LINER_FANART_CLIENT_KEY` | 空 | 前者为项目密钥，后者为个人密钥。自部署只需[申请并配置个人密钥](fanart.md)，同时开启 MusicBrainz。手动查找时把艺术家名发给 MusicBrainz，把艺术家或发行组 ID 发给 Fanart.tv ※ |
| `LINER_SCAN_ARCHIVE` | `false` | 允许批量下载 Cover Art Archive 的扫描图：一个发行版本的全部，或整个曲库（需同时开启 MusicBrainz）。逐张下载不受影响。关闭只隐藏入口，已下载的图片保留 ※ |
| `LINER_VGMDB` | `false` | 允许编辑者从 VGMdb 查找其他语言的歌名（会把那张碟片的曲目时长发给 VGMdb），无需密钥 ※ |

## 手机操作

宽度不超过 860 像素时，底部有资料库、唱片柜、搜索和设置四个入口。再点一次当前入口可回到页首。资料库顶部可以切换专辑和艺术家、打开听歌档案。专辑支持网格和列表两种浏览方式。

- **找唱片**。点封面打开专辑，点封面右下角的播放键直接听。也可以在唱片柜沿侧脊横滑预览，移到想听的唱片上松手取出。整理模式下仍可拖动侧脊调整顺序。
- **选歌播放**。点任何一首歌（包括搜索结果）都会立即改放它所在的专辑，从这首开始。播放条上的「曲目列表」可以跳到其他曲目。专辑右上角的「…」可以在唱片柜中查看，有编辑权限时还可以匹配歌词和编辑专辑。
- **控制播放**。点迷你播放条的歌名或向上滑展开播放器。左右滑动歌名或大封面切歌，向下滑动大封面收起。点迷你播放条上的音频格式查看音频链路。
- **看歌词**。点大封面进入歌词，点底部光盘图标回到封面。调色板可换视觉风格，「…」中可以调音量、切换翻译和打开设置。有编辑权限时可以在这里搜索、导入和校准歌词。

## 功能

- **专辑**：封面墙，悬停时 CD 从封套里滑出；多种排序、无限滚动、返回时恢复位置。
- **年份与发行日期**：年份是专辑首次发行的年份，用在封面墙、侧脊和生成的纸品上；发行日期是手上这一版的日期，可以只填年份或年月（`2019`、`2019-06`、`2019-06-19`，也接受 `2019.6.19`）。再版碟两者不同，专辑页会一起显示（「1990 · 2020年6月19日发行」）；年份相同时只显示日期。两项都在「专辑 → 编辑」填写，也可以从关联的 MusicBrainz 发行版本分别采用：发行日期取所选版本，年份取该专辑最早的版本。
  - 留空时用文件里的：Navidrome 的年份优先取首发日期标签（`ORIGINALDATE`），发行日期只来自 `RELEASEDATE` 标签，没有标签就不显示日期。只知道发行日期时，年份取它的年份。
  - 曲库可以按年份或发行日期排序，两者都计入 Liner 里填写的值。按年份排序时，同一年的再按发行日期；按发行日期排序时，没有日期的按年份，排在同年有具体日期的前面（逆序则在后）。都没有的总在最后。艺术家页的专辑按年份从新到旧排列。
- **网络专辑**：只在网络上发行、没有实体版的专辑可以在编辑页标记（关联的 MusicBrainz 版本全是 Digital Media 时也会提示）。封面墙、专辑页和唱片柜会显示标记，包装仍照常生成。
- **唱片柜**：侧脊颜色从封面自动取色，点一张取出查看；支持查找、按流派筛选，有网络专辑时还可以只看实体专辑或网络专辑（选择保存在浏览器中），管理员可拖动侧脊调整摆放顺序，对所有人生效。
- **套装盒**：实体是一个大盒、曲库里却是多张专辑时，可以把它们收进同一个套装盒。管理员在「整理唱片柜 → 批量移动」中选中专辑，点「装进套装盒」；再选中一个套装盒和别的专辑，就能把它们加进去。点盒子可以改名、调整盒内顺序、选择印在盒面上的封面、取出单张或整盒拆掉。
  - 盒子在柜中按盒内唱片的总厚度显示。点开后掀起盒盖，盒内唱片的侧脊并排在里面，取出一张和在柜中取出一样；放回时先回到盒里，再把盒子放回柜中。从专辑页点「在唱片柜中查看」会先打开盒子再取出那张。
  - 实体盒子有自己的图案时，可以在盒子的卡片里「上传盒面图案」：裁切框与盒子正面的比例一致，之后可以重新裁切、更换或移除，移除后改用盒内唱片的封面。原图完整保存，显示的是据此生成的压缩图。拆掉套装盒会一并删除它的图案，删除前会先询问。
  - 盒内专辑仍是各自独立的专辑：封面、标题、播放和编辑都不变，音乐文件也不改动。在柜中查找或按流派筛选时，盒内的专辑会单独列出，用盒名也能找到。
  - 名单保存在设置表里，盒子的位置就是盒内第一张的位置。专辑暂时从 Navidrome 中消失时仍保留在盒里，换了 ID 后随关联一起迁移。
- **封面**：没有封面的专辑可以在专辑页一键补全，图片来自 Deezer 和 iTunes。专辑名和艺术家都一致才会自动使用，其他情况在编辑页「挑选封面」中搜索选择。获取的封面只存在 Liner 中，不会改动音乐文件，也不会替换上传的封面，可以随时移除。
- **MusicBrainz 关联情况**：「设置 → 发行版本」列出全库专辑，可筛选未关联和已关联的，并直接查找、关联或取消关联。文件标签里已有发行版本 ID 的专辑会注明，点「关联」即可采用，不会自动关联。这一页还有两项针对整个曲库的后台任务，关掉页面也会继续：
  - **查找整个曲库**：依次在 MusicBrainz 查找每张专辑，只写入缓存，不会关联任何专辑。之后点「查找发行版本」直接使用缓存；文件标签里已有的版本和最匹配的版本连详情也会缓存，关联时不用再等。为了不给 MusicBrainz 造成压力，每个请求间隔约 10 秒，每张专辑约需 1 分钟；失败后间隔 2 分钟，连续失败 5 张停止。查过的结果保留 180 天（没有找到的保留 3 天），期间再次开始会跳过；改过专辑名、艺术家或曲目的专辑会重新查找。
  - **存档整个曲库**：下载所有已关联发行版本的扫描图，需要先在「设置 → 在线资料」开启「在服务器上存档扫描图」。
- **发行版本**：编辑页「发行版本」按曲目时长和名称在 MusicBrainz 中查找，也可以输入品番、条码或链接，由编辑者确认。Liner 只保存发行版本的 ID，内容缓存 180 天；「重新获取」跳过缓存，立即取得最新内容，失败时保留原有内容。封面、歌手图片和歌名的查找窗口也有同样的按钮。专辑名、艺术家、年份、发行日期和曲名勾选后才会采用；关联后不会自动下载图片，点「获取扫描图」才会访问 Cover Art Archive；扫描图先显示为缩略图，点击一张才下载它的原图并保存到「纸品管理」，然后选择导入到哪个部位（按类型给出推荐），再经过和上传相同的裁切；不选部位，原图也会保留。音乐文件不会改动。开启「在服务器上存档扫描图」后，编辑页可以一次下载一个发行版本的全部原图，「设置 → 发行版本」可以下载所有已关联的发行版本的，同样保存到各专辑的「纸品管理」（每个请求间隔约 20 秒，失败后间隔 2 分钟，连续失败 5 次停止；中断后重新开始会跳过已保存的文件）。下载过的扫描图不再重复下载，几张专辑关联同一发行版本时只存一份文件，Cover Art Archive 无法访问时也能列出。所有对 MusicBrainz / CAA 的请求在 User-Agent 中标明 `bot`，批量存档另带 `scan-archive`，整库查找另带 `library-scan`，便于对方单独限制。
- **艺术家**：照片可以上传，或从 Deezer 自动获取、挑选。「播放全部」逐张播放专辑，「随机」随机挑一张播放，播完自动换下一张；曲目列表只显示当前专辑。
- **专辑页**：共享布局动画把封面送进 3D 珠宝盒，盒子倾斜后自动开盖；盒盖内侧是歌词本首页；可翻到背面；多碟专辑可切换碟片；点碟片播放，正在播放时碟片带惯性旋转。
- **歌名的多种语言**：在「专辑 → 编辑 → 歌曲名」，每首歌可以存多种语言的歌名（界面支持的 15 种语言和罗马字），按语言分栏编辑，也可以粘贴整份曲目表。带星标的一种显示给所有用户，可以整张专辑一起切换，也可以逐首选择；缺这种语言的歌保持原样。只想改个名字时填「自定义名称」，清空即恢复 Navidrome 当前的歌名。原名和每种语言的歌名都能搜索。专辑页和正在播放页会在歌名下方用小字显示另一种语言，可在「设置 → 界面」选择哪一种或关闭。歌名只保存在 Liner 数据库，不写入音乐文件或 Navidrome。识别伴奏和歌曲语言时会参考所有语言的歌名，与当前显示哪一种无关。在线歌词匹配默认使用原名。
- **查找其他语言的歌名**：歌曲名编辑区的「查找其他语言的歌名」可以从 VGMdb 或 MusicBrainz 获取，选中的歌名先填入编辑框，检查后再保存。
  - VGMdb 使用它为音乐软件提供的 [CDDB 接口](https://vgmdb.net)，按碟片的曲目时长查找，有日文、罗马字和英文。它的网页不允许程序访问，Liner 不会抓取网页，也不获取图片。只有编辑者点击查找时才会查询那一张碟片；请求按它 `robots.txt` 的要求限速（每 20 秒一次，最多连续 4 次），结果缓存 180 天。默认关闭，由管理员在「设置 → 在线资料」打开。
  - MusicBrainz 取同一张专辑其他版本的曲目表，需要先关联发行版本。
  - 两边标注的语言不一定准确（例如罗马字常被标成英文），Liner 会据此猜测，导入前可以更正。
- **专辑封面**：和盒子上印刷的正面分开管理。编辑页「专辑封面」可上传（裁成正方形）、自动获取或挑选，曲库、播放器和歌曲列表都用它；上传歌词本正面不会改动专辑封面。
- **包装扫描图**：每张印刷品整张扫描上传一次（原图保存在「纸品管理」，也可以先在那里批量上传，再逐张选择用在哪里），把线对准纸边和折痕即可切成各个面：歌词本正反面 2 张（背面、正面），封底背卡正反两面各 3 张（左侧脊、背面 / 盒内、右侧脊），OBI 纸带 3 张；内页跨页切成两页。纸盒（Digipak / 纸套）改为外侧 3 张、内侧 2 张。也可以只扫描其中一面（比如单独一条侧脊、OBI 的正面折页或外壳的正面），在切分窗口里选择这张扫描图包含的部分；OBI 和纸质外壳整张保存，单独上传的一面会拼进原有的展开图，其余部分保持不变。没上传的面自动生成；没上传正面时，盒子正面印专辑封面。
  - 扫描图已经放在音乐文件夹里（如 `Scans/`）时，不用下载再上传：在「纸品管理」点「从音乐文件夹选择」，勾选后复制为原图，音乐文件夹里的文件不会改动。列出的是专辑文件夹及其子文件夹里的 JPG、PNG 和 WebP；音频单独放在 `FLAC/` 这类文件夹时，也包括与它并列的文件夹。其他专辑的文件夹不会列出。编辑者都可以使用，需要设置 `LINER_MUSIC_DIR` 并让 Navidrome 报告真实路径；只用这个功能时，音乐文件夹可以只读挂载。专辑文件直接放在音乐文件夹最外层时无法判断哪些图片属于它，不能使用。写回时放进 `Scans/` 的图片也会列出。
- **自动生成的纸品**：有六种风格，在「设置 → 界面」对照缩略图选默认值（存在浏览器中），也可在专辑的包装设置里单独指定（`packaging.artworkStyle`）。所有风格都按纸张的实际尺寸排版，曲目全部印出：字号和栏数随曲目数调整，过长的标题先缩小再折行，字形从不压扁。
  - 配色里的「封面浅色 / 深色」取自当前显示的封面，曲库自带的封面和上传、获取的封面都可以；选用时三个主色保存在 `packaging.coverSwatches`，移除上传的封面后换回曲库封面的颜色。
  - **几何图形**（`geometric`）：专辑配色、衬线标题和一个细线几何图案。所有盒型共用同一套设计；Digipak 和纸套按整张纸板排版，并避开插袋、托盘和光盘挡住的位置。
  - **网点印刷**（`halftone`）：把封面按网点、线条或同心圆加网（`packaging.artworkScreen`，缺省按专辑固定选一种），以两种专色印在纸上；盘面是直接印在金属面上的单色丝印。封面只在浏览器里采样一次，没有封面的专辑使用按专辑名生成的画面。
  - **母带记录**（`tape`）：录音棚随母带存放的音轨单。米色纸、单色表格线、打字机字体和橡皮章；盒内是一只比光盘略大的开盘带盘。
  - **年轮**（`rings`）：每首歌一圈。光盘从内向外读取，所以第一首在最里面，圈的面积与时长成正比；盘面上较宽的圈印有曲名，圆环从光盘四周一直延伸到盒盖内侧，OBI 上展开成横条。曲目时长不全时各圈相等。
  - **和纸纹样**（`washi`）：青海波、麻叶、七宝、矢絣、市松、龟甲六种传统纹样（`packaging.artworkPattern`，缺省按专辑固定选一种）配贴签和红印。以汉字、假名、谚文为主的标题竖排在立签上，其他标题用横签。
  - **光晕**（`glow`）：封面主色的柔光和简洁的文字，光从光盘背后透出、照到盒盖内侧。文字经过的颜色都调整到足够的对比度。侧脊和 OBI 只用专辑配色，所以在唱片柜上和打开后一致。
  - 代码：`web/src/packaging/` 下的 `styles.ts`（风格登记，新增风格从这里接入）、`prints.ts`（各张纸的尺寸与遮挡范围等公用部分）、`typeset.ts`（排字、曲目分栏）、`generatedCover.ts` 与 `motifs.ts`（几何）、`coverScreen.ts` 与 `halftone.ts`（网点），以及 `tape.ts`、`rings.ts`、`washi.ts`、`glow.ts`。
- **侧脊内侧**：封底背卡反面的左右侧脊折起后朝向盒内，透明托盘的盒子打开后可以看到。
- **OBI 套在反面**：编辑页的 OBI 一栏可以选「套在反面」，纸带改为从盒子右侧包过来，正面朝向封底。放在唱片柜和套装盒里时，盒子也转过来，朝外的是纸带所在的右侧。扫描图不用重新裁切。
- **纸质外壳**：少数专辑在盒子外还有一层纸壳。在编辑页打开「纸质外壳」后才会出现上传入口，唱片柜和 360° 查看中才会出现「取下外壳」。取下外壳和打开盒子是两步：外壳还套着时，点盒子或「打开」只取下外壳，再点一次才翻开盒盖；合上盒盖后外壳不会自动套回，可用「套上外壳」套回，放回唱片柜时自动套好。从唱片柜取出带外壳的专辑时停在外壳里，不自动打开。直接点播放会依次完成这两步。外壳的上面和下面可以各传一张扫描图，没有扫描图的面使用选定的颜色；不选颜色时按盒子的颜色自动决定。同时有 OBI 时，纸带套在外壳外面，随外壳一起取下。
- **横印正面**：有些歌词本正面是横着印的。盒子在任何地方都按实物方向显示上传的正面，360° 查看时可用按钮或 Q / E 键把盒子逆 / 顺时针旋转 90° 来阅读；专辑封面另行上传，不受影响。旧版本「转正」过的专辑在升级后第一次启动时自动拆开：原图成为正面，转正后的图成为专辑封面。
- **歌词本**：在专辑编辑页逐张添加图片或文字，拖动排序后选择装订方式并预览。默认骑马钉小册子支持双页翻阅和窄屏滑动。风琴折从左到右展开，折叠海报按行排列，末行不足时留白。整张扫描图可按单页上传，阅读时点击折页放大，再点一次返回全貌。
- **附赠物料**：写真本、卡片、抽选券、明信片、贴纸、海报等歌词本以外的东西，在编辑页「附赠物料」中逐件添加，每件有自己的类型、名称和形式。写真本可以翻页（页面不必是正方形），也可以按风琴折或海报展开；单张的卡片按「正面、背面」两两成对，点一下翻面，只印一面的可以关掉双面。已经裁好的图片可以关闭「上传前裁切」直接上传。有图片的物料在专辑页、唱片柜和 360° 查看中从「附赠物料」打开。图片对所有能登录的用户可见，抽选券上还没使用的序列号请先遮住。
- **正在播放**：十二种视觉风格（流光、经典 KTV、卡片、深空、银幕、巨蛋、Livehouse、月潮、黑胶、花间、棱镜、CD 机），逐字歌词、翻译、罗马音，可调字体、色彩与背景；没有歌词时显示可视化效果。
- **音乐可视化**：播放纯音乐或没有歌词的曲目时，选择「随主题」即可看到流光、卡片和 KTV 的绸光，深空和黑胶的星仪，花间的花序，以及月潮、银幕和演出主题的光海。棱镜默认保留晶核舞台，CD 机使用机身仪表。
- **频谱**：在画面下方可切换到光海或五种通用频谱。分段柱和环形会短暂保留峰值，镜像从中线向两侧展开，叠峰展示前后排列的频谱曲线，声谱图从左到右展示最近六秒的频率变化。也可关闭可视化，选择会保存在当前浏览器中。绸光、星仪和花序仅随对应主题显示。
- **演出主题**：巨蛋采用 3D 环形看台、弧形大屏、延伸舞台和随节拍摆动的荧光棒。Livehouse 以暖色灯光、鼓组、音箱和前排观众营造小场地氛围。两种主题的舞台使用 WebGL 2，关闭动画时保留静态舞台。
- **切换风格**：点击播放栏中的当前风格打开「视觉风格与快捷键」，点列表里的风格切换。右侧按键可绑定空闲数字或字母，选「不绑定」解除。快捷键保存在当前浏览器，默认只绑定 `1` 流光、`2` 经典 KTV、`3` 卡片。
- **黑胶**：在「正在播放」中选择「黑胶」。唱头随播放进度从外圈移向内圈。拖动唱头或歌词页底部的刻度尺可定位，按停止键会回到开头并收起唱臂。机身提供切歌、播放、暂停、静音和音量旋钮。歌词页支持逐字高亮、翻译和罗马音。
- **CD 机**：在「正在播放」的视觉风格列表中选择「CD 机」。用机身按键播放、切歌、快退快进、停止或出仓，拖动显示窗下方的进度条定位。转动功放旋钮或滚动鼠标滚轮调音量。单色 VFD 点阵屏同步显示歌词、翻译和罗马音，点击歌词可跳转播放。点顶部专辑盒把它转到背面，再点转回正面，按 `B` 或用底部工具栏的歌词本按钮打开专辑内页。
  - 点阵屏字体在设置的字体一栏选择：[方舟像素 12px 等宽版](https://github.com/TakWolf/ark-pixel-font)（默认）、[缝合像素 12px 等宽版](https://github.com/TakWolf/fusion-pixel-font) 或 [GNU Unifont](https://unifoundry.com/unifont/index.html)。前两款默认用 Unifont 补充缺字，关闭后缺字显示为 �。歌词、曲号和图标共享整数像素网格，字号按整点调节。字库随应用提供，进入 CD 模式时只加载所选的字库。各字体的 [SIL OFL 1.1 许可和署名](../web/public/fonts/ld80/) 随构建发布。更新字库时可用 [构建脚本](../scripts/build-vfd-font.py) 重新生成位图。
- **伴奏**：把一首歌与它的伴奏音轨关联，在 KTV 风格中切换；也可以标记伴奏和纯音乐，不再为它们查找歌词。关联时，伴奏音轨会自动标记为「伴奏」；取消或改换关联后，由关联加上的标记随之移除，手动设置的标记保留。
- **歌词编辑**：在线搜索（按歌名 / 歌手 / 专辑 / 时长打分）、先预览再保存、导入文件（自动识别 UTF-8 / GB18030 / Shift-JIS / Big5）、手动编辑、时间偏移校准、整张专辑自动匹配（只保存高可信度结果）。
- **播放器**：按专辑播放（播放一首歌即切换到它所在的专辑）、曲目列表、随机、循环、音量、拖动进度、系统媒体控制、Navidrome scrobble，刷新后恢复曲目与进度。
- **设置**：个人（头像、密码）、界面（亮色 / 深色主题，简体中文 / 日本語 / English）、播放、服务器、用户。

### 歌词管理

歌词入口都在专辑里，只有管理员看得到。只读用户看不到这些入口和 AI 功能。

- **整张专辑**：专辑页的「歌词」按钮打开「歌词与翻译」，列出这张专辑每首歌保存的歌词来源、罗马音、各语言译文（AI 译文带 ✦）和纯音乐 / 伴奏标记。默认勾选还没有所选语言任何译文或还没有歌词的歌，可以改选：已有普通译文的歌勾上后同样能 AI 翻译。之后可「匹配缺失的歌词」、「重新匹配」已保存的歌词（见下文）、「翻译成某种语言」或「AI 注罗马音」（只处理勾选的歌里还没有罗马音的）。AI 任务由所有已保存的模型分担，每个模型同时处理的歌数就是设置里它的「同时请求数」，某个模型失败的歌会换其他模型再试；也可以在「模型」下拉框里只选一个。匹配歌词每次处理两首。任务显示进度和失败原因，可以随时停止，期间不要关闭对话框。只有内嵌在文件里、Liner 未保存的歌词显示为「未保存」。
- **单首歌**：曲目行上的编辑按钮（手机在「…」菜单里）打开这首歌的编辑页 `/lyrics/:id`。播放页歌词面板的「打开编辑器」也会跳到这里。编辑页有四个标签：
  - **逐行对照**：每行原词旁是各语言译文，直接改单元格，无需处理时间戳。「添加语言」新建一列，列头可删除这种译文。AI 翻译和手动粘贴的 AI 回复填进单独的 AI 列并直接保存，不动同语言的普通译文，也不会连带保存其他未保存的修改。这种语言已有 AI 译文时，翻译完先询问是否覆盖，取消则保留原来的。手动修改仍要点「保存」。罗马音也是一列，可以手动修改，或用「AI 注音」填入，规则相同。有未保存的修改或 AI 还没有完成时，离开页面、切换标签前会提示。播放这首歌时点时间可跳到该行。
  - **对轨**：自己给歌词打时间，纯文本歌词也可以从这里开始。播放后听到一行开头按 `J`，自动跳到下一行；要提前结束一行时按 `K`。切到「逐字」后每按一次标记一个字（西文为一个词）。可以减速播放、循环当前行，再在波形时间轴上拖动色块、边缘或字的分界微调，也可以直接输入时间，或把一行、这一行及之后、所有行整体平移。文字里按回车拆行，行首按退格并入上一行。译文、罗马音、伴唱随各自的行移动。
    - 保存为 LRC，有逐字时间时为增强 LRC；TTML、YRC、SRT、VTT 保存后也转成这两种格式。原有的歌词偏移（包括你在本浏览器的个人偏移）会并入时间并归零。还没有时间的行，确认后按前后行平均分配。
    - 波形在浏览器里生成，需要下载整首歌；超过 30 分钟的音频不显示波形，其他功能不受影响。
  - **文本**：原词、各语言译文和罗马音的 LRC 文本，可导入文件。播放页歌词面板的「编辑 / 导入」与此相同，适合边听边改。
  - **在线搜索**：搜索 LRCLIB 和网易云并替换歌词。在播放页搜索可以先在舞台上预览。

手动搜索和自动匹配共用同一套歌词结果。网易云返回的普通歌词没有有效时间戳时，按纯文本显示和评分。若有可用的逐字 YRC，仍优先采用逐字版本。

「设置 → 歌词 → 歌词来源优先级」决定两者的顺序。默认按匹配度排列。选定一个来源后，它的可靠结果（75 分以上，与自动匹配的门槛相同）排在其他来源前面，没有可靠结果时仍用其他来源；带时间轴的歌词始终排在纯文本前面。更改后不会替换已保存的歌词。单曲的「在线搜索」里也可以临时改选，只影响手动搜索的排序，不改变设置；刷新页面或设置变更后恢复。

整张专辑匹配歌词时（专辑页的「歌词」对话框和编辑页）同样可以临时改选来源。「重新匹配」用来更换已保存歌词的来源，确认后才执行：选定来源时只采用该来源的可靠结果；已来自该来源、没有可靠结果，或新结果没有时间轴而原来有的，都保持不变。选「按匹配度」时换成得分最高的结果。替换会连同译文、罗马音和手动修改一起换掉。

播放页显示歌词时，如果正在播放的歌既没有保存的歌词，文件里也没有，就自动查找一次并保存可靠的结果。只处理当前这首歌，需要编辑权限；标记为伴奏或纯音乐的歌、绑定为伴奏的歌不查找。删除歌词后，在重新打开网页之前不会再次自动查找这首歌；要长期避免，请把它标记为纯音乐，或在设置中关闭「自动补充歌词」。

启用网易云后，Liner 会尝试为 LRCLIB 的同步歌词补上同一录音的人工翻译和罗马音。服务端先核对歌名、歌手、版本标记和时长，再用相同歌词行的时间差中位数校准两份时间轴。校准后只在前后 2.5 秒内匹配相似度至少为 0.55 的行。至少匹配两行且覆盖一半以上的有效原词行才采用。未匹配的行留空。保存时保留 LRCLIB 的原词和逐字时间，附上网易云歌曲 ID 和可用署名。升级不会自动修改已保存的歌词。

### 多语言译文

每首歌的译文按语言分开保存，普通译文（歌词来源提供或人工填写）和 AI 译文也彻底分开：同一种语言可以各有一份，互不覆盖。AI 译文经人工修改后仍算 AI 译文。网易云的译文记为简体中文（`zh-CN`）。仍可为同一首歌添加英文、日文等其他语言的译文。升级前保存的译文会按文字判断语言，无法判断时记为「未知语言」（标签显示为 `?`），可在编辑页改成实际语言。

播放时默认显示界面语言的译文。没有时显示同一语言的其他变体，例如繁体中文界面显示简体译文。仍没有时显示任意一份。同一语言两种译文都有时先显示普通译文，可切换到 AI 译文。可以在「正在播放 → 设置 → 译文语言」指定语言，选择保存在本机。歌曲有多份译文时，底栏翻译按钮旁会显示当前语言代码（AI 译文带 ✦），点击可切换。切换后的语言也会用于之后的歌曲。

### AI 歌词翻译

管理员在「设置 → AI 翻译」填写接口地址、模型和 API 密钥，支持兼容 OpenAI Chat Completions 的接口和 Google Gemini 官方 API，可选 OpenAI、[DeepSeek](https://api-docs.deepseek.com/zh-cn/) 或 [Gemini](https://aistudio.google.com/docs/models) 预设，也可以用环境变量 `LINER_LLM_URL`、`LINER_LLM_MODEL`、`LINER_LLM_KEY` 提供一个。「测试」会发一个很短的请求确认可用。

可以保存多个模型，各有自己的地址和密钥，选中的那个是默认模型，翻译和注音都用它。环境变量里的模型也在列表中，不能在这里编辑；第一次保存自己的模型时，默认会改为新保存的这个。有多个模型时，单曲编辑页会多出「模型」下拉框，可以临时换用其他模型，刷新页面或更改默认模型后恢复。专辑歌词对话框也有这个下拉框，默认是「全部模型」：批量任务由所有模型一起分担，不想用到某些模型时改选其中一个，刷新页面后恢复。

- Gemini 的接口地址是 `https://generativelanguage.googleapis.com/v1beta/models`，模型名另填，密钥在 Google AI Studio 创建。Liner 按地址判断格式：谷歌的域名（`/openai/` 兼容路径除外）以及以 `/models` 结尾的代理地址使用 Gemini 格式，其余使用 Chat Completions。Gemini 可能因版权或安全规则拒绝处理个别歌词，此时会明确提示，可以换用其他模型或「手动」方式。
- 密钥只保存在服务器，保存后不再返回给浏览器。同一接口地址的模型可以共用已保存的密钥，换成新地址时必须填写密钥，避免把旧密钥发到新地址。
- 所有模型请求都由 Liner 服务器发出，只发送逐行原词和目标语言（注音时只有原词），不含时间戳、罗马音或作者信息。每个模型的「同时请求数」可以在设置里改（1–20，默认 3），各模型互不占用名额；接口限制并发、返回 HTTP 429 时请调低。环境变量里的模型用 `LINER_LLM_CONCURRENCY` 设置。
- 没有配置模型时，单曲编辑页仍可用「手动」：复制提示词交给任意 AI，再把带 `[1]`、`[2]` 行号的回复粘贴回来。
- 服务器核对行号，再按原歌词恢复时间戳。批量翻译在原词已变或该语言已有 AI 译文时跳过，普通译文和其他语言不受影响。要重新翻译，请在逐行对照里操作。保存的译文由所有听众共享，播放页会显示「AI 翻译」。

### AI 罗马音

「AI 注音」用同一个模型为歌词标注罗马音：日语用平文式罗马字，韩语用文化观光部式，中文用拼音，其他语言用通行的转写方式。已经是拉丁字母的行留空，全是拉丁字母的歌词不需要注音。同样支持「手动」复制提示词和粘贴回复。

罗马音每首歌只有一份，不区分来源。整张专辑批量注音时跳过已有罗马音的歌，也不会覆盖期间改动过的歌词。单曲编辑页里可以重新注音，确认覆盖后直接保存。AI 可能读错多音汉字，建议检查一遍。

## API 摘要

除登录和首次设置外都需要登录。「权限」一栏为空表示所有用户可用。

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| POST | `/api/auth/login` · `/api/auth/logout` | 公开 | 登录 / 退出 |
| GET / DELETE | `/api/auth/me/sessions` | | 自己的登录设备 / 退出其他所有设备 |
| DELETE | `/api/auth/me/sessions/:id` | | 退出自己的一个设备 |
| GET / POST / DELETE | `/api/auth/me/tokens` · `/api/auth/me/tokens/:id` | | 自己的 API 令牌；POST（`{"name", "scopes"}`）创建并返回 `token`，只此一次 |
| GET | `/api/devices/connect` | | 页面的 WebSocket 连接：报告播放状态、接收命令，见「公开 API」；设备面板打开时也推送设备列表 |
| POST | `/api/devices/:id/player/:command` | | 控制自己的另一个设备：命令与 `/api/v1/player` 相同，另有 `rename`（`{"name"}`，留空恢复自动名称） |
| POST | `/api/devices/:id/transfer` | | `{"from": 设备 id}`：把那个设备正在播放的内容转到这个设备，从同一位置继续；这边出声后那边才暂停 |
| POST | `/api/mcp` | API 令牌 | MCP 服务，见「MCP」 |
| GET / POST | `/api/auth/setup` | 公开 | 是否需要 / 创建第一个管理员；已有账号后不能再创建 |
| GET | `/api/auth/me` | | 当前用户 |
| PUT | `/api/auth/me/password` | | 修改自己的密码 |
| PUT / DELETE | `/api/auth/me/avatar` | | 自己的头像 |
| GET | `/api/albums?type=&order=&size=&offset=` · `/api/albums/:id` | | 专辑（合并 Liner 元数据）；`order` 为 `asc` 或 `desc`，默认名称与年份正序、其余逆序；`type` 除 Navidrome 的几种外还有 `byReleaseDate`；它和不带 `fromYear` 的 `byYear` 按合并后的值排序 |
| GET | `/api/artists` · `/api/artists/:id` · `/api/search?q=` · `/api/songs/:id` | | 资料库 |
| GET | `/api/fonts` · `/api/fonts/:id` | | 服务器字体文件夹中的字体；字体文件（`id` 随文件内容变化，可永久缓存） |
| GET | `/api/webfonts` · `/api/webfonts/files/*` | | 可下载的中日韩字体、是否已下载和下载进度；已下载字体的样式表与文件 |
| POST / DELETE | `/api/webfonts` · `/api/webfonts/job` · `/api/webfonts/fonts/:id` | 管理员 | 在后台下载（`{ids}`）；停止下载；删除一款 |
| GET | `/api/stream/:id` · `/api/cover/:id?size=` · `/api/assets/:id?size=&crop=` | | 媒体（`size` 为长边像素，图片取不小于它的 128 / 256 / 512 / 1024 / 2048 一档，更大或不带 `size` 则为原图，从原图裁切的部位则为最大 4096 的副本，加 `exact=1` 得到无损的完整裁切；除原图外都是 WebP；`crop=421-512` 只取宽度上千分之 421 到 512 的一条，唱片柜用它加载 OBI 和外纸套的侧脊） |
| POST | `/api/songs/:id/scrobble` | | 记录播放 |
| GET | `/api/songs/:id/lyrics` · `/api/songs/:id/accompaniment` | | 歌词、伴奏 |
| GET | `/api/lyrics/search?title=&artist=&album=&duration=&first=` | | 在线搜索歌词；`first` 为本次优先的来源（`netease`、`lrclib`，`score` 为按匹配度），不带时按设置 |
| POST | `/api/star` | 管理员 | 收藏 |
| PUT | `/api/albums/:id/meta` · `/api/albums/:id/packaging` | 管理员 | 元数据覆盖、首发年份（`year`）、发行日期（`releaseDate`，不传则保持原样）、网络专辑标记（`digital`，不传则保持原样）、颜色、liner notes；包装 |
| PUT | `/api/artists/:id/names` | 管理员 | `{"main":"majiko","names":["まじ娘"]}`，合并同一位艺术家的不同名字；没有列出的名字取消合并，只留 `main` 即取消合并 |
| PUT | `/api/artists/:id/split` | 管理员 | `{"names":["甲","乙"]}`，把联名拆成多位艺术家，对这个署名的所有专辑和歌曲生效；空数组恢复为一位。返回拆分或恢复后的艺术家。合并过名字的、由拆分得来的艺术家返回 409 |
| GET / PUT | `/api/albums/:id/editions` | 管理员 | 按文件夹列出同一张专辑的歌曲及版本标签；`{"main":"CD","editions":[{"id":"…","label":"24bit/48kHz","songs":["歌曲ID"]}]}` 把每个版本分成单独的专辑，`main` 是留在原专辑的版本，改名时带上 `id`，空的 `editions` 合并回一张 |
| PATCH | `/api/albums/:id/song-titles` | 管理员 | `{"songs":{"歌曲ID":{"main":"ja","titles":{"ja":"…","en":"…"}}}}`，替换所提交曲目的全部歌名；`main` 是显示的语言，空字符串表示显示原名 |
| GET | `/api/albums/:id/titles/vgmdb?no=碟号` | 管理员 | VGMdb 中曲目时长相近的碟片 |
| GET | `/api/albums/:id/titles/vgmdb/:album/:disc?no=碟号` | 管理员 | 那张碟片各语言的歌名，已对应到歌曲 ID |
| PUT / DELETE | `/api/settings/fanart` | 管理员 | 保存密钥或恢复环境变量。PUT 中省略字段保留原值，两个字段都传空字符串则停用 |
| GET / POST | `/api/albums/:id/originals` | 编辑者 | 列出原图及用到它的部位；POST 上传（`file`、`name`），相同文件只存一份。删除用 `DELETE /api/assets/:id`，使用中返回 `originalInUse`。上传部位图片和内页的接口除 `file` 外也接受 `original`（原图 ID）加 `cut`（`{rotation, x, y, w, h}`：顺时针旋转角度，以及在旋转后外接矩形中的比例） |
| GET / POST | `/api/albums/:id/folder-pictures` · `/api/albums/:id/folder-pictures/thumb?path=` | 编辑者 | 列出专辑文件夹里的图片，已是原图的带 `added`；`thumb` 是缩略图；POST（`path`）把一张复制为原图。只能访问列出的图片。需要 `LINER_MUSIC_DIR` |
| GET / POST | `/api/albums/:id/release/scans` · `/api/albums/:id/release/scans/:file` | 编辑者 | GET 列出所关联发行版本的扫描图，已下载的带 `original`；POST 下载一张，保存为专辑的原图并返回，已有时直接返回 |
| GET | `/api/fanart/artists?q=` · `/api/fanart/:scope/:mbid` | 编辑者 | 搜索 MusicBrainz 艺术家、查找 Fanart.tv 图片。scope 为 artist 或 album，后者使用发行组 ID |
| GET / POST | `/api/fanart/:scope/:mbid/:kind/:image` | 编辑者 | GET 预览，POST 按图片 ID 导入原图，传 owner（本地艺术家或专辑 ID）和碟面的目标碟号 disc |
| GET | `/api/albums/:id/titles/musicbrainz` | 管理员 | 已关联发行版本的其他版本里的歌名 |
| GET | `/api/shelf` | | 唱片柜的隔断（`dividers`）和套装盒（`boxes`） |
| PUT | `/api/shelf/order` | 管理员 | 唱片柜顺序：`items` 依次为专辑和隔断，盒内专辑也按顺序相邻列出；`boxes` 为 `[{id, name, cover, albums}]`，省略则套装盒不变 |
| PUT / DELETE | `/api/shelf/boxes/:id/picture` | 管理员 | 套装盒的盒面图案：`file`（原图）与 `cut`（裁切参数）；不带 `file` 时重新裁切现有原图。`GET /api/shelf` 以 `image`、`original` 返回两者的地址 |
| POST / DELETE | `/api/albums/:id/assets` · `/api/assets/:id` | 管理员 | 专辑封面（`cover`）、盒子正面（`front`）、歌词本背面、背卡正反面与侧脊（含 `spine_inside` / `spine_right_inside`）、碟面、OBI、纸质外壳（展开图 `slipcase`，上下两面 `slipcase_top` / `slipcase_bottom`） |
| POST / PATCH / DELETE / PUT | `/api/albums/:id/booklet` · `/api/booklet/:pageId` · `/api/albums/:id/booklet/order` | 管理员 | 歌词本；附赠物料的单页也用 `/api/booklet/:pageId` 修改和删除 |
| POST / PATCH / DELETE / PUT | `/api/albums/:id/extras` · `/api/extras/:extraId` · `/api/albums/:id/extras/order` · `/api/extras/:extraId/pages` · `/api/extras/:extraId/pages/order` | 管理员 | 附赠物料及其图片 |
| POST / DELETE | `/api/artists/:id/image` · POST `/api/artists/:id/image/fetch` | 管理员 | 艺术家照片 |
| PUT / DELETE | `/api/songs/:id/lyrics` | 管理员 | 保存 / 删除歌词；`translations: [{lang, content, ai}]` 替换全部译文，每种语言（BCP 47）的普通译文和 AI 译文各至多一份 |
| POST | `/api/songs/:id/lyrics/translations/:lang/ai` | 管理员 | 为原词补写该语言的 AI 译文；原词已变或该语言已有 AI 译文时返回 409；要覆盖已有的，用 `replaces` 传入它的内容，与现存的不一致时同样返回 409；普通译文不受影响 |
| POST | `/api/songs/:id/lyrics/romaji/ai` | 管理员 | 为还没有罗马音的原词补写 AI 罗马音；原词已变或已有罗马音时返回 409；覆盖同样用 `replaces` |
| POST | `/api/lyrics/romanize` | 管理员 | `{lines}` 逐行标注罗马音；`promptOnly` 和 `reply` 与翻译相同。不保存 |
| POST | `/api/lyrics/translate` | 管理员 | `{lines, lang, languageName}` 用服务器的模型逐行翻译；`promptOnly` 只返回提示词，`reply` 解析手动粘贴的回复，`model` 指定模型。带 `background` 时立即返回 `{job}`。不保存 |
| GET | `/api/lyrics/jobs/:id` | 管理员 | 后台翻译 / 注音的结果：`{running}` 或 `{lines}`，出错时与直接请求相同；完成后保留 10 分钟 |
| GET | `/api/releases` | 管理员 | 全库专辑与各自关联的 MusicBrainz 发行版本（`releaseId`），以及文件标签里的发行版本（`taggedReleaseId`）；只读本地数据库，不访问 MusicBrainz |
| GET / POST / DELETE | `/api/settings/release-scan` | 管理员 | 整库查找发行版本的进度 / 开始 / 停止；只缓存结果，不关联 |
| GET | `/api/lyrics/library?album=` | 管理员 | 一张专辑（省略时为全库）歌曲的歌词状态（来源、格式、译文语言、标记），不含歌词正文 |
| POST | `/api/songs/:id/lyrics/auto` · `/api/albums/:id/lyrics/auto` | 管理员 | 自动匹配歌词；`first=netease`、`lrclib` 或 `score`（按匹配度）只在这一次改变优先来源；`overwrite=true` 重新匹配已保存的歌词，同时带 `first` 时只换成该来源的 |
| PUT / PATCH / DELETE | `/api/songs/:id/accompaniment` · PUT / DELETE `/api/songs/:id/vocal` | 管理员 | 关联伴奏 |
| PUT | `/api/songs/:id/kind` | 管理员 | 标记伴奏 / 纯音乐 |
| POST · PUT | `/api/import` · `/api/import/:id/file?path=` | 管理员 | 开始一次导入；上传一个文件，请求体就是文件内容。需要 `LINER_MUSIC_DIR` |
| POST · POST · GET | `/api/import/:id/plan` · `/api/import/:id/apply` · `/api/import/:id` | 管理员 | 解开 zip 并列出专辑；把选中的专辑复制进音乐文件夹（`{"tidy", "albums"}`）。超过一秒未完成时返回 `{"running": true, "done", "total"}`，用 GET 继续询问 |
| DELETE | `/api/import/:id` | 管理员 | 放弃导入并清除已上传的文件 |
| GET | `/api/backup` | 管理员 | 备份成 zip，只在桌面版提供 |
| GET | `/api/settings` | 管理员 | 服务器设置 |
| PUT / DELETE | `/api/settings/navidrome` | 管理员 | 连接 Navidrome / 恢复默认 |
| POST | `/api/settings/navidrome/preview` | 管理员 | 预览换成另一台 Navidrome 后数据能否对应，不做更改 |
| GET / POST | `/api/settings/library` · `/api/settings/library/check` | 管理员 | 待关联的数据和关联记录；立即重新读取音乐库 |
| GET | `/api/settings/library/targets?kind=&q=` | 管理员 | 搜索可关联的专辑 / 歌曲 / 艺术家（`album` / `song` / `artist`） |
| POST / DELETE | `/api/settings/library/links` · `/api/settings/library/links/:group` | 管理员 | `{"kind","from","to","replace"}` 手动关联；撤销一组关联 |
| PUT · PUT | `/api/settings/llm` · `/api/settings/llm/default` | 管理员 | 添加或修改 AI 翻译模型（带 `id` 为修改，密钥只写不读）；选择默认模型 |
| DELETE · POST | `/api/settings/llm/:id` · `/api/settings/llm/:id/test` | 管理员 | 移除模型；测试调用 |
| PUT | `/api/settings/switch/:key` | 管理员 | 开关 `netease`、`autoLyrics`、`artistImages` 等；`value: null` 恢复默认 |
| PUT | `/api/settings/lyrics-first` | 管理员 | 优先的歌词来源：`{"source": "netease"}`、`"lrclib"`，空字符串为按匹配度 |
| GET / POST / PATCH / DELETE | `/api/users` | 管理员 | 用户、权限与密码 |

### 公开 API

`/api/v1` 供脚本、自制硬件等程序使用，只在网页版提供。上面的其他接口是 Liner 网页自用的，随时可能变化；`/api/v1` 则保持兼容，只会增加字段。

先在「设置 → 个人 → API 令牌」创建令牌，然后放在请求头里：

```bash
curl -H 'Authorization: Bearer liner_…' 'http://localhost:8080/api/v1/albums?type=newest&size=10'
```

- 令牌属于创建它的用户，只显示一次；数据库只保存哈希。删除后立即失效，每人最多 50 个。
- 创建时选择权限（`scopes`）：`library` 读取曲库，`history` 查看听歌记录（目前只用于 MCP），`playback` 查看正在播放，`control` 控制播放（包含 `playback`）。权限不足时返回 403（`tokenScope`）。
- 令牌不能修改内容，也不能访问 `/api/v1` 和 `/api/mcp` 以外的接口；反过来，登录会话不能用于这两处。
- 自己修改密码不影响令牌；管理员重设密码、`reset-admin` 和删除用户会一并删除该用户的令牌。
- 令牌无效时返回 401（`invalidToken`）。错误的格式为 `{"error", "code"}`，按 `code` 判断。

`library` 权限，均为 GET：

| 路径 | 说明 |
| --- | --- |
| `/api/v1/albums?type=&order=&size=&offset=` | 专辑列表 `{albums, hasMore}`，参数与 `/api/albums` 相同，`size` 最多 500 |
| `/api/v1/albums/:id` | 专辑及其曲目（`discs[].songs`） |
| `/api/v1/albums/:id/cover?size=` | 专辑封面，优先使用在 Liner 上传的；`size` 为长边像素。格式不固定，以 `Content-Type` 为准；加 `format=jpeg` 固定返回基线 JPEG（长边不超过 `size`，默认 512，最大 2048），适合小型硬件。`playback` 权限也可以读取 |
| `/api/v1/artists` · `/api/v1/artists/:id` | 艺术家；单个艺术家带 `albums` |
| `/api/v1/songs/:id` · `/api/v1/songs/:id/lyrics` | 歌曲；歌词原文（`format` 为 `lrc` 等带时间轴的格式或 `text`）、罗马音和译文 |
| `/api/v1/search?q=` | 搜索 `{artists, albums, songs}`，各最多 20 条 |

时长以秒为单位；`coverUrl` 是相对地址，读取时同样需要令牌。

`playback` 与 `control` 权限：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/devices` | 自己账号下打开着的 Liner 页面，每个页面是一个设备 |
| GET | `/api/v1/now-playing` | 一个设备的状态：`song`、`playing`、`position`、`duration`、`volume`、`repeat`、`shuffle`，以及正在唱的一行 `lyric`（`text`、`translation`、`romaji`，没有时为 `null`） |
| GET | `/api/v1/events` | 同样的内容，以 Server-Sent Events 推送（`event: player`）：连接时发一次，之后在切歌、暂停、跳转、换行时发送；没有设备时为 `null`。两次之间可按 `position` 自行计时 |
| POST | `/api/v1/player/play` | 继续播放；带 `{"albumId"}` 播放一张专辑，带 `{"songId"}` 从这首歌开始播放它所在的专辑 |
| POST | `/api/v1/player/pause` · `toggle` · `next` · `previous` | 暂停、播放 / 暂停、下一首、上一首（播放超过 3 秒时回到开头） |
| POST | `/api/v1/player/seek` · `volume` | `{"position": 秒}`；`{"volume": 0 到 1}` |

```bash
curl -X POST -H 'Authorization: Bearer liner_…' http://localhost:8080/api/v1/player/toggle
```

- 除 `/devices` 外都可以用 `?device=<id>` 指定设备；不指定时是最近开始播放的那个，都没有播放时是最近停下的。多个设备可以同时播放。
- 设备的 `id` 在标签页关闭前不变，刷新也保留；页面关闭后设备随即消失。没有设备时返回 404（`noDevice`）。
- 命令在页面执行后才返回设备的新状态。页面没有回应时返回 504（`deviceTimeout`）；没有可播放的内容时返回 409（`nothingToPlay`）。
- 浏览器可能不允许没有点击过的页面出声，这时返回 409（`autoplayBlocked`）：在那个页面上点一下再试。

播放发生在浏览器里，页面通过 WebSocket（`/api/devices/connect`）报告状态和接收命令。使用反向代理时需要转发 WebSocket，否则看不到设备，其他功能不受影响。Caddy 默认就会转发；nginx 需要：

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
}
# 放在 http 块中
map $http_upgrade $connection_upgrade { default upgrade; '' ''; }
```

### MCP

`/api/mcp` 是一个 [MCP](https://modelcontextprotocol.io) 服务（Streamable HTTP），让 Claude Code 等 AI 智能体查找专辑、阅读歌词、查看听歌记录和控制播放，只在网页版提供。认证与公开 API 相同，使用 API 令牌。在 Claude Code 中添加：

```bash
claude mcp add --transport http liner http://localhost:8080/api/mcp --header "Authorization: Bearer liner_…"
```

其他客户端填写同样的地址，并设置 `Authorization` 请求头。客户端须能访问 Liner；从云端连接的客户端需要公网可以访问的 HTTPS 地址。

令牌有哪些权限，就提供哪些工具：

| 权限 | 工具 |
| --- | --- |
| `library` | `search_library`、`list_albums`、`get_album`、`get_artist`、`get_lyrics` |
| `history` | `listening_stats` 听歌统计，`neglected_albums` 最久没听的专辑 |
| `playback` | `list_devices`、`now_playing` |
| `control` | `play` 播放专辑或歌曲，`control_playback` 暂停、切歌、跳转、音量；包含 `playback` 的工具 |

没有修改曲库、歌词或标签的工具。曲名、简介和歌词来自音乐文件和网络，会原样交给智能体。服务不保存会话，令牌删除后立即失效。

## 目录

```
server/
  cmd/liner            入口；reset-admin 子命令
  cmd/liner-desktop    桌面版的服务端：没有登录，自带 Navidrome
  cmd/liner-bench      压力测试客户端
  internal/app         两个入口共用的启动与退出
  internal/desktop     启动并看管 Navidrome；向 Electron 询问系统代理
  internal/backup      桌面版的备份与还原
  internal/unzip       解开导入的 zip，修复旧编码的文件名
  internal/config      环境变量
  internal/store       GORM 模型、迁移与多数据库驱动；图片文件
  internal/subsonic    Navidrome / Subsonic 客户端
  internal/lyrics      LRCLIB、网易云、打分排序
  internal/artistimg   Deezer 艺术家照片
  internal/coverart    Deezer、iTunes 专辑封面
  internal/musicbrainz MusicBrainz 发行版本的匹配、制作人员，Cover Art Archive 扫描图
  internal/vgmdb       VGMdb 的 CDDB 接口：其他语言的歌名
  internal/pace        对外请求限速
  internal/api         Gin 路由：认证、用户、设置、数据关联、资料库、媒体代理、元数据、歌词本、歌词、伴奏
web/src
  api/                 API 客户端与类型
  audio/               音频格式选择与转码回退；引擎入口
  lumina/              正在播放：音频引擎、歌词解析、十二种视觉风格（移植自 lumina-lyrics）
  lyrics/              歌词加载
  packaging/           珠宝盒尺寸、贴图、OBI、生成封面
  i18n/                界面文字（简体中文 / 日本語 / English）
  store/               播放器 / UI 状态（zustand）
  components/          珠宝盒、CD、播放栏、歌词编辑、歌词本、编辑器
  pages/               专辑、唱片柜、艺术家、搜索、登录、设置
web/e2e/               端到端测试（Playwright）
desktop/               桌面版：Electron 外壳、打包配置、冒烟测试
docs/                  功能详解、技术参考、术语规范
scripts/               端到端测试、数据库冒烟测试、压力测试、测试音乐库生成
```
