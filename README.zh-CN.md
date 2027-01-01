<div align="center">

<img src="web/public/favicon.svg" alt="" width="72">

# Liner

**给数字音乐找回唱片的手感。**

[下载](https://github.com/aimerneige/liner/releases) · [自己部署](#用-docker-部署) · [功能详解](docs/features.md) · [反馈问题](https://github.com/aimerneige/liner/issues)

[English](README.md) | **简体中文** | [日本語](README.ja.md)

<img src="docs/images/jewel-case.zh-CN.jpg" alt="打开的 3D 珠宝盒：左侧是歌词本封面，右侧是碟片，旁边是曲目与播放按钮" width="860">

</div>

Liner 是一款音乐播放器，把音乐库里的专辑还原成可以拿在手里的 CD。从唱片柜里抽出一张，打开盒子，翻翻歌词本，放进碟片，开始听。

它可以安装在 Windows、macOS 和 Linux 上，也可以部署在自己的服务器上，用浏览器和手机听。

## 功能

### 专辑，还原成真正的 CD

侧脊排在木质唱片柜里，取出一张，可以拿在手里翻转。套装盒、多碟盒、Digipak、纸套和 OBI 腰封，都按实物的方式打开。封面和内页可以用自己的扫描图，也可以从 Cover Art Archive 获取，缺少的部分由 Liner 自动设计。模糊的扫描图可以用你选的 AI 图片模型修复，结果始终标明来自 AI。

<p align="center">
  <img src="docs/images/cabinet.zh-CN.jpg" alt="唱片柜：两层木质搁板上排满各色侧脊，其中有一个套装盒" width="760">
</p>

### 值得盯着看的歌词

歌词逐字亮起，附带翻译和罗马音。十三种视觉风格，从经典 KTV 到 3D 巨蛋演唱会。可以在线搜索歌词、手动对轨，也可以用你选的 AI 模型翻译。

<p align="center">
  <img src="docs/images/now-playing.zh-CN.jpg" alt="「流光」风格的正在播放：左侧封面，右侧逐字高亮的日文歌词，附罗马音和中文翻译" width="860">
</p>

### 能上手操作的唱机

拖动黑胶唱机的唱头定位，按下 CD 机的按键切歌、转动旋钮调音量，或者按住卡座机的按键快速卷带。

<p align="center">
  <img src="docs/images/cd-player.zh-CN.jpg" alt="「CD 机」风格：一组拟物 CD 机、功放和频谱仪，右侧是同步显示歌词的点阵屏" width="860">
</p>

### 还有这些

- **整理**：像表格一样编辑标签，可以撤销；专辑拖进来就能导入。
- **记录**：看看自己真正听了什么，记下每张唱片何时、在哪里买的。
- **随身听**：专门的手机界面，专辑可以下载后离线播放。\*
- **一家人用**：每人一个账号，播放可以在设备之间转移。\*

支持 15 种界面语言。\* 仅服务器版。

<p align="center">
  <img src="docs/images/mobile-lyrics.zh-CN.jpg" alt="手机上的歌词页面：逐字高亮的歌词与底部播放控制" width="280">
</p>

## 开始使用

### 桌面版

[下载 Liner](https://github.com/aimerneige/liner/releases)，打开后选择音乐文件夹即可，不需要账号和服务器。

| 系统 | 安装包 |
| --- | --- |
| Windows 10 / 11 | `Windows-x64.exe`；ARM 芯片的 Windows 11 用 `Windows-arm64.exe` |
| macOS 13 及以后 | Apple 芯片用 `macOS-arm64.dmg`，Intel 芯片用 `macOS-x64.dmg` |
| Linux | Debian、Ubuntu 用 `.deb`，Fedora、openSUSE 用 `.rpm` |

安装包目前没有代码签名，第一次打开时系统会提醒：

- **Windows**：点「更多信息」，再点「仍要运行」。
- **macOS**：先点「完成」，再到「系统设置 → 隐私与安全性」底部点「仍要打开」。

### 用 Docker 部署

服务器版通过 [Navidrome](https://www.navidrome.org/) 读取音乐库，下面的 compose 文件会一并装好，支持 x86-64 和 ARM64。

```bash
mkdir liner && cd liner
curl -O https://raw.githubusercontent.com/aimerneige/liner/master/docker-compose.yml
mkdir music && cp -r /path/to/albums music/
docker compose up -d
```

1. 打开 http://localhost:4533，创建 Navidrome 管理员并等待扫描完成。
2. 打开 http://localhost:8080，创建 Liner 管理员。第一个打开页面的人就能创建，请在部署后立即完成。
3. 在「设置 → Navidrome」中连接 `http://navidrome:4533`，账号用第 1 步创建的。

编辑标签和导入音乐需要[让 Liner 写入音乐文件夹](docs/technical-reference.md#让-liner-访问音乐文件夹)，默认关闭。

更新时执行 `docker compose pull && docker compose up -d`。

## 文档

- [功能详解](docs/features.md)：每项功能的完整说明
- [技术参考](docs/technical-reference.md)：配置、备份、API 与 MCP、开发

## 许可证

[AGPL-3.0](LICENSE)。把修改过的 Liner 部署成网络服务时，需要向使用者提供修改后的源代码。

截图中的音乐采用 CC0、CC BY 许可或已进入公有领域，见[致谢](docs/images/CREDITS.md)。
