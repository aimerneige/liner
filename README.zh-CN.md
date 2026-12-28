# Liner

[English](README.md) | **简体中文** | [日本語](README.ja.md)

**给数字音乐找回唱片的手感。**

Liner 把音乐库里的每张专辑还原成一张可以拿在手里的 CD：从唱片柜里抽出来，打开珠宝盒，翻翻歌词本，放进碟片，跟着逐字滚动的歌词一起听。

你可以使用装好就能听的[桌面版](#桌面版)，也可以接上 [Navidrome](https://www.navidrome.org/) [部署在自己的服务器上](#用-docker-部署)，在浏览器和手机上听。

<p align="center">
  <img src="docs/images/jewel-case.jpg" alt="打开的 3D 珠宝盒：左侧是歌词本封面，右侧是碟片，旁边是曲目与播放按钮" width="860">
</p>

## 为什么是 Liner

流媒体让音乐触手可及，却也把唱片变成了一张小小的缩略图。封底的曲目表、侧脊上的字、OBI 腰封和歌词本，是很多人买 CD 的理由，在数字音乐库里却全都消失了。

- **唱片是一个物件**，不是一张图。它有正面、背面、侧脊和碟面，可以打开，也可以翻转。
- **歌词是一场演出**，不是一段文本。它逐字亮起，带翻译和罗马音。
- **音乐库还是你的**。音乐文件留在原处，只有管理员检查并确认修改后，Liner 才会改动它们。

## 功能

- **唱片柜与 3D 珠宝盒**：侧脊排在木质唱片柜里，支持多碟专辑、套装盒、OBI 腰封、Digipak 和纸套，可以 360° 查看。
- **扫描你的实体唱片**：从扫描图切出歌词本、背卡、碟面和 OBI，也可以从 Cover Art Archive 导入。没有扫描图的部分会自动生成。
- **会演出的歌词**：十二种视觉风格，从经典 KTV 到 3D 巨蛋演唱会。纯音乐会换成音乐可视化。
- **黑胶唱机与 CD 机**：拖动唱头定位，按机身按键切歌，转动旋钮调音量。
- **歌词工具**：从 LRCLIB 和网易云搜索歌词，手动对轨，用你选的 AI 模型翻译或标注罗马音。
- **整理音乐库**：像表格一样编辑标签并可撤销，修复乱码，拖入文件夹或 zip 导入，导出整张专辑。
- **记录手里的唱片**：购入日期、价格和存放位置，以及一份想要的唱片清单。
- **随时能听**：把专辑下载到手机离线播放，用流量时降低码率（仅服务器版提供离线下载）。
- **听歌档案**：真正听了多久，哪些专辑从头到尾听完过，哪些唱片在吃灰。
- **一家人一起用**：管理员和只读账号分开，有专门的手机界面，支持 15 种界面语言。
- **多设备播放**（仅服务器版）：在打开的 Liner 页面之间控制或转移播放，也可以通过 API 和 MCP 接入脚本与 AI 智能体。

每项功能的完整说明见[功能详解](docs/features.md)。

<p align="center">
  <img src="docs/images/now-playing.jpg" alt="「流光」风格的正在播放：左侧封面，右侧逐字高亮的日文歌词，附罗马音和中文翻译" width="860">
</p>
<p align="center">
  <img src="docs/images/cd-player.jpg" alt="「CD 机」风格：一组拟物 CD 机、功放和频谱仪，右侧是同步显示歌词的点阵屏" width="860">
</p>
<p align="center">
  <img src="docs/images/mobile-lyrics.jpg" alt="手机上的歌词页面：逐字高亮的歌词与底部播放控制" width="300">
</p>

## 桌面版

只在一台电脑上听，用桌面版最省事，不需要账号和服务器。

1. 到 [Releases](https://github.com/aimerneige/liner/releases) 下载对应系统的安装包：

   | 系统 | 文件 |
   | --- | --- |
   | Windows 10 / 11 | `Liner-…-Windows-x64.exe` |
   | Windows 11，ARM 芯片 | `Liner-…-Windows-arm64.exe` |
   | macOS 13 及以后，Apple 芯片 | `Liner-…-macOS-arm64.dmg` |
   | macOS 13 及以后，Intel 芯片 | `Liner-…-macOS-x64.dmg` |
   | Debian、Ubuntu 等 | `Liner-…-Linux-amd64.deb`（ARM：`arm64.deb`） |
   | Fedora、openSUSE 等 | `Liner-…-Linux-x86_64.rpm`（ARM：`aarch64.rpm`） |

2. 安装并打开 Liner。
3. 选择存放音乐的文件夹。以后加进去的专辑会自动出现。

安装包目前**没有代码签名**，第一次打开时系统会提醒。请只从上面的页面下载。

- **Windows**：点「更多信息」，再点「仍要运行」。
- **macOS**：先点「完成」，再到「系统设置 → 隐私与安全性」底部点「仍要打开」。

桌面版还有悬浮的桌面歌词、托盘控制、音频输出设备选择、备份与还原，也可以连接 Liner 服务器。

## 用 Docker 部署

镜像支持 x86-64 和 ARM64。

```bash
mkdir liner && cd liner
curl -O https://raw.githubusercontent.com/aimerneige/liner/master/docker-compose.yml
mkdir music && cp -r /path/to/albums music/
docker compose up -d
```

1. 打开 http://localhost:4533，创建 Navidrome 管理员并等待扫描完成。
2. 打开 http://localhost:8080，创建 Liner 管理员。第一个打开页面的人就能创建，请在部署后立即完成。
3. 在「设置 → Navidrome」中连接 `http://navidrome:4533`，账号用第 1 步创建的。

更新时执行 `docker compose pull && docker compose up -d`。

编辑标签、导入音乐和写回文件需要 Liner 能写入音乐文件夹，默认关闭。要启用，请在 `docker-compose.yml` 中取消 `LINER_MUSIC_DIR` 和 `./music:/music` 挂载的注释，并把 `PUID` / `PGID` 设为音乐文件的所有者。详见[让 Liner 访问音乐文件夹](docs/technical-reference.md#让-liner-访问音乐文件夹)。

备份、数据库、反向代理和全部配置项见[技术参考](docs/technical-reference.md)。

## 文档

- [功能详解](docs/features.md)
- [技术参考](docs/technical-reference.md)：部署、配置、API 与 MCP、开发和测试
- [申请和使用 Fanart.tv 密钥](docs/fanart.md)
- [珠宝盒术语规范](docs/jewel-case-terminology.md)
- [界面多语言说明](web/src/i18n/README.md)

遇到问题或有想法，请到 [Issues](https://github.com/aimerneige/liner/issues) 反馈。桌面版请附上「设置 → 关于」里的版本号和日志。

## 许可证

[GNU Affero General Public License v3.0](LICENSE)。把修改过的 Liner 部署成网络服务时，需要向使用者提供修改后的源代码。
