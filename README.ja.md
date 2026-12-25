# Liner

[English](README.md) | [简体中文](README.zh-CN.md) | **日本語**

**デジタルの音楽に、CD を手に取る感覚を。**

Liner は、ライブラリのアルバムを 1 枚ずつ、手に取れる CD として再現します。ラックから抜き出し、ケースを開け、ブックレットをめくり、ディスクをかけて、一語ずつ光る歌詞を追いながら聴けます。

インストールしてすぐ使える[デスクトップ版](#デスクトップ版)のほか、[Navidrome](https://www.navidrome.org/) と組み合わせて[自分のサーバーに設置](#docker-で設置する)すれば、ブラウザやスマートフォンからも聴けます。

<p align="center">
  <img src="docs/images/jewel-case.jpg" alt="開いた 3D のジュエルケース。左にブックレット、右にディスク、その横に曲目と再生ボタン" width="860">
</p>

## Liner が目指すもの

ストリーミングで音楽は身近になりましたが、CD は小さなサムネイルになってしまいました。裏面の曲目、背の文字、帯、ブックレット。CD を買う理由だったものが、デジタルのライブラリには残っていません。

- **CD は画像ではなく、モノです。** 表、裏、背、盤面があり、開けたり裏返したりできます。
- **歌詞は文章ではなく、ステージです。** 訳やローマ字とともに、一語ずつ光ります。
- **ライブラリはあなたのものです。** 音楽ファイルは元の場所から動きません。管理者が変更内容を確認して承認したときだけ、Liner はファイルを書き換えます。

## 主な機能

- **CD ラックと 3D ケース**：木製ラックに背を並べて表示します。複数枚組、ボックスセット、帯、デジパック、スリーブに対応し、360° 眺められます。
- **手持ちの CD をスキャンして再現**：スキャン画像からブックレット、バックインレイ、盤面、帯を切り出せます。Cover Art Archive からの取り込みも可能です。画像がない部分は自動でデザインします。
- **歌詞のステージ**：クラシック KTV から 3D のドームライブまで 12 種類のスタイル。インストゥルメンタルではビジュアライザーを表示します。
- **レコードプレーヤーと CD プレーヤー**：針を動かして再生位置を変え、本体のボタンで曲を送り、つまみで音量を調整できます。
- **歌詞の編集**：LRCLIB と NetEase Cloud Music から検索し、手動でタイミングを合わせ、好みの AI モデルで翻訳やローマ字付けができます。
- **ライブラリの整理**：表のように入力でき、取り消しもできるタグエディター、文字化けの修復、ドラッグ＆ドロップでの取り込み、アルバムのエクスポート。
- **リスニング記録**：実際に聴いた時間、通して聴いたアルバム、しばらく聴いていないアルバムがわかります。
- **家族で使える**：管理者と閲覧のみのアカウントを分けられます。スマートフォン専用の画面があり、15 の表示言語に対応しています。
- **複数の端末で再生**（サーバー版のみ）：開いている Liner のページ間で再生を操作したり引き継いだりできます。API と MCP でスクリプトや AI エージェントもつなげます。

各機能の詳しい説明は[機能ガイド](docs/features.md)（中国語）にあります。

<p align="center">
  <img src="docs/images/now-playing.jpg" alt="「フロー」スタイルの再生画面。左にジャケット、右に一語ずつ光る日本語の歌詞とローマ字、中国語訳" width="860">
</p>
<p align="center">
  <img src="docs/images/cd-player.jpg" alt="「CD プレーヤー」スタイル。CD プレーヤー、アンプ、スペクトラムアナライザーと、歌詞を映すドットマトリクス表示" width="860">
</p>
<p align="center">
  <img src="docs/images/mobile-lyrics.jpg" alt="スマートフォンの歌詞画面と、下部の再生コントロール" width="300">
</p>

## デスクトップ版

1 台のパソコンで聴くなら、デスクトップ版がいちばん手軽です。アカウントもサーバーも要りません。

1. [Releases](https://github.com/aimerneige/liner/releases) から、お使いのシステム用のインストーラーをダウンロードします。

   | システム | ファイル |
   | --- | --- |
   | Windows 10 / 11 | `Liner-…-Windows-x64.exe` |
   | Windows 11（ARM） | `Liner-…-Windows-arm64.exe` |
   | macOS 13 以降（Apple シリコン） | `Liner-…-macOS-arm64.dmg` |
   | macOS 13 以降（Intel） | `Liner-…-macOS-x64.dmg` |
   | Debian、Ubuntu など | `Liner-…-Linux-amd64.deb`（ARM：`arm64.deb`） |
   | Fedora、openSUSE など | `Liner-…-Linux-x86_64.rpm`（ARM：`aarch64.rpm`） |

2. インストールして Liner を開きます。
3. 音楽フォルダを選びます。あとから追加したアルバムも自動で表示されます。

インストーラーには**まだコード署名がない**ため、初回起動時に警告が出ます。必ず上のページからダウンロードしてください。

- **Windows**：「詳細情報」をクリックし、「実行」を選びます。
- **macOS**：「完了」をクリックし、「システム設定 → プライバシーとセキュリティ」の下部で「このまま開く」を選びます。

デスクトップ版には、ほかのウィンドウの上に表示できるデスクトップ歌詞、トレイからの操作、音声出力先の選択、バックアップと復元もあります。Liner サーバーへの接続もできます。

## Docker で設置する

イメージは x86-64 と ARM64 に対応しています。

```bash
mkdir liner && cd liner
curl -O https://raw.githubusercontent.com/aimerneige/liner/master/docker-compose.yml
mkdir music && cp -r /path/to/albums music/
docker compose up -d
```

1. http://localhost:4533 を開き、Navidrome の管理者を作成して、スキャンが終わるのを待ちます。
2. http://localhost:8080 を開き、Liner の管理者を作成します。最初にページを開いた人が作成できるため、設置後すぐに済ませてください。
3. 「設定 → Navidrome」で `http://navidrome:4533` に接続します。アカウントは手順 1 で作成したものを使います。

更新するには `docker compose pull && docker compose up -d` を実行します。

タグの編集、音楽の取り込み、ファイルへの書き込みには音楽フォルダへの書き込み権限が必要なため、初期状態ではオフです。使うには、`docker-compose.yml` の `LINER_MUSIC_DIR` と `./music:/music` のコメントを外し、`PUID` / `PGID` を音楽ファイルの所有者に合わせます。

バックアップ、データベース、リバースプロキシ、全設定項目は[技術リファレンス](docs/technical-reference.md)（中国語）にあります。

## ドキュメント

以下はいずれも中国語です。

- [機能ガイド](docs/features.md)
- [技術リファレンス](docs/technical-reference.md)：設置、設定、API と MCP、開発とテスト
- [Fanart.tv のキーの取得と設定](docs/fanart.md)
- [ジュエルケースの用語](docs/jewel-case-terminology.md)
- [表示言語の翻訳について](web/src/i18n/README.md)

不具合の報告やご提案は [Issues](https://github.com/aimerneige/liner/issues) へお寄せください。デスクトップ版の場合は、「設定 → Liner について」にあるバージョン番号とログを添えてください。

## ライセンス

[GNU Affero General Public License v3.0](LICENSE)。改変した Liner をネットワークサービスとして提供する場合は、利用者に改変後のソースコードを提供する必要があります。
