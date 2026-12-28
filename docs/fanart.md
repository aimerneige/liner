# 在 Liner 中申请和使用 Fanart.tv 密钥

想给唱片补透明碟面、封面，或给艺术家加头像、Logo 和背景图？**自己部署 Liner，只需一把免费的个人密钥（Personal API Key）**。使用 MusicBrainz、Cover Art Archive 和 Discogs 发行页链接无需这把密钥。

## 1. 在 Fanart.tv 申请个人密钥

1. 打开 [Fanart.tv 密钥申请页](https://fanart.tv/get-an-api-key/)，找到 **Personal API keys**。
2. 已有 Fanart.tv 账号就点 **Login**。首次使用点 **Register**，按网站提示注册并登录。这里用的是 Fanart.tv 账号，和 Liner 账号分开。
3. 登录后回到[申请页](https://fanart.tv/get-an-api-key/)，在 **Personal API keys** 下生成密钥。已有密钥可以直接复制。只复制密钥本身。
4. 如果页面要求提供应用名称或项目信息，回到 **Personal API keys** 区域。**Project API keys** 是给开发应用的人申请的。

## 2. 在 Liner 保存

1. 用 Liner 管理员账号打开 **设置 → 在线资料**，确认 **MusicBrainz** 已开启。
2. 找到 **Fanart.tv**，把刚复制的密钥粘贴到 **Personal API Key**，首次配置时将 **Project API Key** 留空。
3. 点 **保存**，立即生效。输入框会清空并提示已保存，密钥不会回显。

![Liner 服务器设置中的 Fanart.tv 申请入口、个人密钥和项目密钥输入框](images/fanart-settings.png)

同一台 Liner 上的编辑者共用这组凭据。通过设置页保存的密钥会写入服务器数据库，请妥善保管备份。不要把密钥贴进截图、问题报告或代码仓库。

## 3. 验证并挑选图片

保存只会更新配置。要确认 Fanart.tv 接受了密钥，可以在一张专辑上试查，查图不会自动替换已有图片。

1. 打开 **专辑 → 编辑 → 发行版本**。如果还没有关联，点 **查找发行版本**，按品番、条码或曲目选定 MusicBrainz 版本。
2. 点 **Fanart.tv · 碟面 / 专辑封面**。在候选窗口点右上角的 **重新获取**，跳过 Liner 的搜索缓存。能看到候选缩略图，就说明这次查询和图片预览都已成功。只想验证时可以直接关闭窗口。
3. 要导入时，点缩略图查看预览。不同版本可能共用图片，也可能有自制图。核对图案和目标碟号，再点 **导入** 或 **替换已有图片**。

也可以打开 **艺术家页 → Fanart.tv**，根据地区和说明选对 MusicBrainz 艺术家，再选择头像、Logo 或背景图。手动搜索会把艺术家名发送给 MusicBrainz，把艺术家或发行组 ID 发送给 Fanart.tv。

## 4. 查找整个曲库（可选）

管理员可以在 **设置 → 后台任务 → 在 Fanart.tv 查找整个曲库** 一次查完所有已关联发行版本的专辑。任务在后台慢慢进行，可以关闭网页，只保存查找结果，不下载图片。完成后到 **设置 → 发行版本**，用列表上方的 **Fanart.tv** 筛选出有图的专辑，点专辑名进入编辑页挑选。

## 常见问题

| 遇到的情况 | 处理方法 |
| --- | --- |
| 找不到 Fanart.tv 按钮 | 确认账号有编辑权限、管理员已保存密钥且 MusicBrainz 已开启。刷新页面。专辑还需先关联发行版本。 |
| 提示 Fanart.tv 不接受密钥 | 回到申请页复制完整的个人密钥，确认填在 Personal API Key。若原先填错了栏，先点「清除」再重新填写并保存。 |
| 显示「没有找到可用的图片」 | 该发行组或艺术家可能没有收录对应图种。换一张专辑试查。按[官方 API 说明](https://api.fanart.tv/)，免费个人密钥查看新图有两天延迟，之后可点「重新获取」。 |
| 提示 `Fanart.tv rate limit reached` | 等待服务端限流结束后再试。Liner 会遵守 Fanart.tv 返回的等待时间。 |
| 想更换或停用密钥 | 输入新密钥并保存，留空的字段保留原值。「清除」会停用两把密钥，「恢复默认」会改用环境变量。已经导入的图片会保留。 |

## 可选的 Docker Compose 配置

已经在设置页保存密钥的用户可以跳过本节。使用仓库自带的 Compose 配置时，在 `docker-compose.yml` 同目录的 `.env` 里填写个人密钥。注意个人密钥对应的是 **CLIENT_KEY**。

```dotenv
LINER_FANART_CLIENT_KEY=替换为你的个人密钥
```

在同一目录执行 `docker compose up -d liner` 让环境变量生效。如果之前在设置页保存或清除过密钥，再到 **设置 → 在线资料 → Fanart.tv** 点 **恢复默认**，让 Liner 读取环境变量。

开发者已有项目密钥时可以用 `LINER_FANART_API_KEY` 配置。两把密钥同时提供时，[Fanart.tv 以个人密钥确定访问等级](https://api.fanart.tv/)。
