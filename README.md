# Liner

自部署的流媒体音乐平台：音乐库来自 **Navidrome**（Subsonic API），Liner 自己保存唱片的「实体感」数据——封面 / 背面 / 侧脊 / 碟面 / OBI 图片、歌词本（liner notes）、歌词（含翻译、罗马音、时间偏移）以及元数据覆盖。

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
                         SQLite / PostgreSQL / MySQL
                   (元数据覆盖、图片、歌词本、歌词、用户、设置)
```

- **登录**：Liner 有自己的账号系统，与 Navidrome 账号无关。密码以 bcrypt 哈希保存；浏览器只拿到 HttpOnly cookie，永远看不到 Navidrome 凭据。
- **Navidrome 连接**：管理员在「设置 → 服务器」中填写地址和一个 Navidrome 账号，验证通过后保存（只存 Subsonic token，不存明文密码）。所有 Liner 用户共用这个连接，收藏和播放统计也记在该账号下。
- **播放**：`/api/stream/:id` 代理 Navidrome 的 `stream`，转发 `Range`，可拖动进度；浏览器不能解码的格式（如 Chrome / Firefox 中的 ALAC `.m4a`）自动改用 `?format=flac` 无损转码，Liner 等 Navidrome 转码缓存就绪后再返回，因此首次播放也能拖动（需要 Navidrome 的转码缓存处于开启状态，默认开启）；封面经 `/api/cover/:id` 代理。
- **用户与权限**：管理员在「设置 → 用户」中添加用户、重设密码、修改权限。**管理员**可以编辑所有内容并管理设置和用户；**只读**用户只能浏览、播放和更换自己的头像，界面不显示编辑入口，接口同样拒绝。
- **设置**：环境变量 / compose 提供默认值，在「设置 → 服务器」中保存的值写入数据库并优先生效，无需重启。
- **歌词优先级**：Liner 保存的歌词 → Navidrome 内嵌 / 同名 .lrc 歌词（OpenSubsonic `getLyricsBySongId`）→ 无。

## 快速开始（Docker）

```bash
mkdir music && cp -r /path/to/albums music/
docker compose up -d --build
```

1. 打开 http://localhost:4533 创建 Navidrome 管理员并等待扫描完成；
2. 打开 http://localhost:8080，创建 Liner 管理员账号（第一个打开页面的人可以创建，请在部署后立即完成；也可以用 `LINER_ADMIN_USER` / `LINER_ADMIN_PASSWORD` 预先指定）；
3. 按提示在「设置 → 服务器」中连接 Navidrome：compose 部署时地址为 `http://navidrome:4533`，账号用第 1 步创建的。

忘记管理员密码时，下面的命令会生成新密码：

```bash
docker compose exec liner /app/entrypoint.sh reset-admin <用户名>
```

**从使用 Navidrome 账号登录的旧版本升级**：升级后所有人会退出登录，需要按上面第 2、3 步创建管理员并连接 Navidrome，再添加其他用户。唱片、歌词等数据不受影响。

容器以 root 启动，只用来修正 `/data`（`./liner-data`）的所有者，随后降权为普通用户运行。默认 uid/gid 为 1000；想让数据目录属于宿主机上的其他用户，在 compose 里设置 `PUID` / `PGID`（用 `id` 查看）。

切换数据库只需改环境变量（见 `docker-compose.yml` 中的注释）：

```bash
LINER_DB_DRIVER=postgres LINER_DB_DSN="host=... user=... password=... dbname=liner sslmode=disable"
LINER_DB_DRIVER=mysql    LINER_DB_DSN="user:pass@tcp(host:3306)/liner"
```

表结构由 GORM 自动迁移。SQLite 使用纯 Go 驱动（无需 CGO），开启 WAL。

## 本地开发

需要 Go ≥ 1.24、Node ≥ 22。

```bash
cp .env.example server/.env        # 修改 LINER_NAVIDROME_URL
make dev-server                     # API: http://127.0.0.1:8080
make dev-web                        # 前端: http://127.0.0.1:5173（/api 代理到 8080）
```

没有现成的 Navidrome 时，可以生成一个测试音乐库（带标签和封面的 WAV，歌名/时长对应真实歌曲以便测试歌词匹配）：

```bash
python3 scripts/gen-test-library.py dev/music
docker run -d --name liner-navidrome -p 127.0.0.1:4533:4533 \
  -v "$PWD/dev/music:/music:ro" -v "$PWD/dev/navidrome-data:/data" deluan/navidrome
```

测试：

```bash
make test                          # go test + tsc + vitest
# 视觉走查（截图）。宿主机缺 Chromium 依赖时可在 Playwright 镜像中运行：
docker run --rm --network host -e HOME=/tmp -e LINER_PASS=... -v "$PWD/web:/w" -w /w \
  mcr.microsoft.com/playwright:v1.64.0-noble node e2e/shots.mjs /w/shots
```

## 配置

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `LINER_ADDR` | `:8080` | 监听地址 |
| `LINER_NAVIDROME_URL` | `http://localhost:4533` | Navidrome 地址（默认值，可在设置页覆盖） |
| `LINER_NAVIDROME_USER` / `LINER_NAVIDROME_PASSWORD` | 空 | 连接 Navidrome 的账号（默认值，可在设置页覆盖） |
| `LINER_ADMIN_USER` / `LINER_ADMIN_PASSWORD` | 空 | 还没有任何账号时，启动时创建这个 Liner 管理员 |
| `LINER_NAVIDROME_CONCURRENCY` | `4` | 同时发往 Navidrome 的请求上限（实测 2–4 吞吐最高，超过 16 会下降 4–5 倍） |
| `LINER_DB_DRIVER` | `sqlite` | `sqlite` / `postgres` / `mysql` |
| `LINER_DB_DSN` | `data/liner.db` | 对应驱动的 DSN |
| `LINER_WEB_DIR` | `../web/dist` | 前端构建产物，存在时由 Liner 一并提供 |
| `LINER_COOKIE_SECURE` | `false` | HTTPS 部署时设为 `true` |
| `LINER_TRUST_PROXY` | `false` | 在反向代理后设为 `true` |
| `LINER_SESSION_DAYS` | `30` | 会话有效期 |
| `LINER_MAX_UPLOAD_MB` | `64` | 单张图片上限（前端会先把超过 2400px 的图缩小） |
| `LINER_NETEASE` | `true` | 启用网易云歌词 / 翻译 / 罗马音（默认值，可在设置页覆盖） |
| `LINER_ARTIST_IMAGES` | `true` | 允许编辑者从 Deezer 公开接口获取艺术家照片（会把艺术家名发给 Deezer）；`false` 时只能手动上传（默认值，可在设置页覆盖） |

## 功能

- **唱片架**：封面墙（悬停时 CD 从封套里滑出）与 CD 架（侧脊颜色从封面自动取色），多种排序、无限滚动、返回时恢复位置。
- **专辑页**：共享布局动画把封面送进 3D 珠宝盒，盒子倾斜后自动开盖；盒盖内侧是歌词本首页；可翻到背面；多碟专辑可切换碟片；点碟片播放，正在播放时碟片带惯性旋转。
- **横印封面**：有些封面是横着印的。在编辑页的封面图稿下把它「转正」后，唱片柜仍按实物方向显示，其他地方都用转正的封面；360° 查看时可用按钮或 Q / E 键把盒子逆 / 顺时针旋转 90°。
- **歌词本**：图片页 + 文字页，拖动排序；阅读器为双页跨页、真实 3D 翻页，窄屏单页滑动。
- **正在播放**：封面 / 旋转 CD 切换，WebGL 封面流体背景（不支持时自动降级为 CSS），逐字歌词、对唱、伴唱、翻译、罗马音、间奏呼吸点，滚轮自由浏览，点击行跳转。
- **歌词编辑**：在线搜索（按歌名 / 歌手 / 专辑 / 时长打分）、先预览再保存、导入文件（自动识别 UTF-8 / GB18030 / Shift-JIS / Big5）、手动编辑、时间偏移校准、整张专辑自动匹配（只保存高可信度结果）。
- **播放器**：队列、随机、循环、插播、音量、拖动进度、系统媒体控制、Navidrome scrobble，刷新后恢复队列与进度。

## API 摘要

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/login` · `/api/auth/logout` · GET `/api/auth/me` | 会话 |
| GET · POST | `/api/auth/setup` | 是否需要 / 创建第一个管理员 |
| PUT | `/api/auth/me/password` | 修改自己的密码 |
| PUT / DELETE | `/api/auth/me/avatar` | 自己的头像 |
| GET | `/api/settings` | 服务器设置（管理员） |
| PUT / DELETE | `/api/settings/navidrome` | 连接 Navidrome / 恢复默认（管理员） |
| PUT | `/api/settings/switch/:key` | 开关（管理员；`value: null` 恢复默认） |
| GET / POST / PATCH / DELETE | `/api/users` | 用户、权限与密码（管理员） |
| GET | `/api/albums?type=&size=&offset=` · `/api/albums/:id` | 专辑（合并 Liner 元数据） |
| GET | `/api/artists` · `/api/artists/:id` · `/api/search?q=` · `/api/songs/:id` | 资料库 |
| GET | `/api/stream/:id` · `/api/cover/:id?size=&rotate=` · `/api/assets/:id?rotate=` | 媒体（`rotate` 为顺时针 90 / 180 / 270） |
| PUT | `/api/albums/:id/meta` | 元数据覆盖、盒身颜色、liner notes |
| POST / DELETE | `/api/albums/:id/assets` · `/api/assets/:id` | 封面 / 背面 / 侧脊 / 碟面 / OBI |
| POST / PATCH / DELETE / PUT | `/api/albums/:id/booklet` · `/api/booklet/:pageId` · `/api/albums/:id/booklet/order` | 歌词本 |
| GET / PUT / DELETE | `/api/songs/:id/lyrics` | 歌词 |
| GET | `/api/lyrics/search?title=&artist=&album=&duration=` | 在线搜索 |
| POST | `/api/songs/:id/lyrics/auto` · `/api/albums/:id/lyrics/auto` | 自动匹配 |

## 目录

```
server/
  cmd/liner            入口
  internal/config      环境变量
  internal/store       GORM 模型与多数据库驱动
  internal/subsonic    Navidrome / Subsonic 客户端
  internal/lyrics      LRCLIB、网易云、打分排序
  internal/api         Gin 路由：认证、资料库、媒体代理、元数据、歌词本、歌词
web/src
  api/                 API 客户端与类型
  audio/               音频引擎（单一 rAF、插值时钟、频谱）与帧 hooks
  lyrics/              歌词解析、翻译合并
  store/               播放器 / UI 状态（zustand）
  components/          珠宝盒、CD、播放栏、正在播放、歌词视图与编辑、歌词本、编辑器
  pages/               唱片架、专辑、艺术家、搜索、登录、设置（settings/sections.ts 登记各分区）
scripts/               测试音乐库生成
```
