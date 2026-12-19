# Liner 的 Fanart.tv 与 Discogs 数据源评估

2026-12-20 调研。建议保留 MusicBrainz 发行版本和 Cover Art Archive（CAA）扫描图作为主来源，优先试验 Fanart.tv 碟面候选。Discogs 先提供具体版本的外链，暂缓直接导入。

## 现有来源缺什么

从 [测试曲库](../scripts/gen-test-library.py) 选取四个作品的五个实体版本。按下表链接中的发行 ID 查询 MusicBrainz 的 `release-groups` 和 `url-rels`，再查 CAA 的 `/release/{id}`。表中图片数来自 CAA，Discogs 一栏仅统计 MusicBrainz 具体发行版本上的链接。缺少链接时，Discogs 仍可能收录该版本。

| 作品与品番 | CAA 图片 | 含 Medium 标签 | Discogs 发行链接 |
| --- | ---: | --- | --- |
| [fripSide · only my railgun · GNCA-0151](https://musicbrainz.org/release/4a7922e0-b976-4d75-98a9-bb16585e7b8e/cover-art) | 10 | 有，CD + DVD 需区分 | 无 |
| [YOASOBI · THE BOOK · XSCL-50/51](https://musicbrainz.org/release/d04e089c-c90a-41b5-ba70-f86b340b05b4/cover-art) | 153 | 有 | 无 |
| [周杰倫 · 范特西 · 台湾版 111A02-11](https://musicbrainz.org/release/a112b020-59c7-3317-be2a-71b3b9b936d6/cover-art) | 1 | 无，仅正面 | 无 |
| [米津玄師 · STRAY SHEEP · SECL-2598](https://musicbrainz.org/release/b5562525-a1a4-4eb3-94fd-4bf205c2449f/cover-art) | 2 | 无，仅正面和腰封 | [15728633](https://www.discogs.com/release/15728633) |
| [米津玄師 · STRAY SHEEP · SECL-2590/2591](https://musicbrainz.org/release/47b913af-471a-4c7a-8c06-4eb0a2fc9c2e/cover-art) | 1 | 无，仅正面 | 无 |

两版 STRAY SHEEP 共用[发行组](https://musicbrainz.org/release-group/7bf1777c-48b4-491d-aaea-1405c8dd8845)。用该组 ID 请求 Fanart.tv v3.2 专辑接口、用 15728633 请求 Discogs 发行详情，以及调用 Discogs 搜索，匿名均返回 HTTP 401。未使用账户密钥，无法判断两个平台能补上多少缺图。样本只用于验证匹配路径。

## Fanart.tv 适合补碟面

[音乐图种](https://fanart.tv/music-fanart/)包括封面、碟面、艺术家头像、背景和标志。对 Liner 来说，新增价值最大的是[碟面](https://wiki.fanart.tv/ImageTypes/Music/cdart/)，规范要求 1000 × 1000 PNG、外圈和中心透明、文字朝上，适合旋转展示。允许自制图，且没有专门的背卡、侧脊、腰封和歌词本图种。

- [MusicBrainz 客户端](../server/internal/musicbrainz/musicbrainz.go)已解析 `mbRelease.ReleaseGroup.ID`，转换为 `Release` 时需保留它。按 [API 文档](https://api.fanart.tv/)请求 `GET /v3.2/music/albums/{release_group_id}`，从 `albums[]` 选出同组的 `cdart`。勿传具体发行 ID。
- 仅在编辑者主动查找时展示缩略图，标明“同发行组，版本待核对”。显示碟号，允许选择目标碟，确认后再取原图。保留上传图和已有扫描图，避免把 DVD 或其他版本的碟面自动套到 CD 上。
- 服务端通过请求头发送项目密钥，可支持个人密钥。新图默认延迟分别为 7 天和 2 天。遇到 429 按 Retry-After 退避。记录图片 ID、来源、版权方和可用的来源链接。[站点条款](https://fanart.tv/terms-and-conditions/)保留原权利人的版权，版权未知时不可推定可自由分发。

## Discogs 适合核对具体版本

先复用现有 MusicBrainz 查询的 [Release → Discogs 关系](https://musicbrainz.org/relationship/4a78823c-1c53-4176-a5f3-58026c76f2bc)，仿照 VGMdb 链接，只接受 Discogs 官方域名的 HTTPS 发行页。没有链接时可用品番或条码人工检索。不要把发行组的 Master 链接当成某一版的 Release。此方案无需调用 Discogs API。

[API 条款](https://support.discogs.com/hc/en-us/articles/360009334593-API-Terms-of-Use)将曲目、日期、格式、条码、制作人员等列为 CC0，图片列为受限数据，限制向第三方转交和商业使用。即便只取元数据，API 条款还规定展示内容相对站点不得落后超过六小时，存储限于服务所需时间，须展示应用声明并在数据旁附带指向原页的署名。六小时约束的是展示时效，不能直接解释成统一的缓存期限。

Liner 的[资产和备份](technical-reference.md)会长期保存原图并向登录用户展示。直接套用这条导入路径难以满足上述要求。[图片指南](https://support.discogs.com/hc/en-us/articles/360005006874-Database-Guidelines-13-Images)也允许主图使用唱片标签等例外，不能凭图片顺序自动分配包装位置。

## 下一步如何验证

取得密钥后，优先抽取缺碟面的日版、华语和多碟发行，另选有扫描图的版本作对照。按具体发行和碟号分别记录有候选、人工核对可用、错版和无法判断的数量。两个 STRAY SHEEP 版本只查一次发行组，分别核对。以缺图中实际可补的碟数衡量收益，单列鉴权或网络失败。
