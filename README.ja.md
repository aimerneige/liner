<div align="center">

<img src="web/public/favicon.svg" alt="" width="72">

# Liner

**デジタルの音楽に、CD を手に取る感覚を。**

[ダウンロード](https://github.com/aimerneige/liner/releases) · [サーバーに設置](#docker-で設置する) · [機能ガイド](docs/features.md) · [不具合の報告](https://github.com/aimerneige/liner/issues)

[English](README.md) | [简体中文](README.zh-CN.md) | **日本語**

<img src="docs/images/jewel-case.ja.jpg" alt="開いた 3D のジュエルケース。左にブックレット、右にディスク、その横に曲目と再生ボタン" width="860">

</div>

Liner は、ライブラリのアルバムを手に取れる CD として再現する音楽プレーヤーです。ラックから 1 枚抜き出し、ケースを開け、ブックレットをめくり、ディスクをかけて聴けます。

Windows、macOS、Linux にインストールして使えるほか、自分のサーバーに設置すれば、ブラウザやスマートフォンからも聴けます。

## 主な機能

### アルバムを、本物の CD のように

木製ラックに並んだ背から 1 枚を取り出し、裏返して眺められます。ボックスセット、複数枚組、デジパック、スリーブ、帯も、実物と同じように開きます。画像は手持ちの CD のスキャンのほか、Cover Art Archive からも取り込めます。足りない部分は Liner が自動でデザインします。ぼやけたスキャンは、好みの AI 画像モデルで鮮明な画像に直せます。AI による画像には必ずその表示が付きます。

<p align="center">
  <img src="docs/images/cabinet.ja.jpg" alt="CD ラック。2 段の木製の棚に色とりどりの背が並び、ボックスセットも収まっている" width="760">
</p>

### 見とれる歌詞

訳やローマ字とともに、歌詞が一語ずつ光ります。クラシック KTV から 3D のドームライブまで 13 種類のスタイル。オンラインでの検索、手動でのタイミング合わせ、好みの AI モデルによる翻訳もできます。

<p align="center">
  <img src="docs/images/now-playing.ja.jpg" alt="「フロー」スタイルの再生画面。左にジャケット、右に一語ずつ光る日本語の歌詞とローマ字、英語訳" width="860">
</p>

### 触って操作できるプレーヤー

レコードプレーヤーの針を動かして再生位置を変えたり、CD プレーヤーのボタンで曲を送り、つまみで音量を調整したり、カセットデッキのキーを長押ししてテープを早送りしたりできます。

<p align="center">
  <img src="docs/images/cd-player.ja.jpg" alt="「CD プレーヤー」スタイル。CD プレーヤー、アンプ、スペクトラムアナライザーと、歌詞を映すドットマトリクス表示" width="860">
</p>

### そのほかの機能

- **整理する**：表のように入力でき、取り消しもできるタグエディター。アルバムはドラッグ＆ドロップで取り込めます。
- **記録する**：実際に聴いた音楽を振り返り、ディスクをいつどこで買ったかを書き留められます。
- **持ち歩く**：スマートフォン専用の画面を用意。アルバムをダウンロードしてオフラインでも聴けます。\*
- **家族で使う**：アカウントを一人ずつ分けられ、再生を別の端末に引き継げます。\*

15 の表示言語に対応しています。\* サーバー版のみ。

<p align="center">
  <img src="docs/images/mobile-lyrics.ja.jpg" alt="スマートフォンの歌詞画面と、下部の再生コントロール" width="280">
</p>

## はじめかた

### デスクトップ版

[Liner をダウンロード](https://github.com/aimerneige/liner/releases)して開き、音楽フォルダを選ぶだけです。アカウントもサーバーも要りません。

| システム | インストーラー |
| --- | --- |
| Windows 10 / 11 | `Windows-x64.exe`（ARM 版 Windows 11 は `Windows-arm64.exe`） |
| macOS 13 以降 | Apple シリコンは `macOS-arm64.dmg`、Intel は `macOS-x64.dmg` |
| Linux | Debian、Ubuntu は `.deb`、Fedora、openSUSE は `.rpm` |

インストーラーにはまだコード署名がないため、初回起動時に警告が出ます。

- **Windows**：「詳細情報」をクリックし、「実行」を選びます。
- **macOS**：「完了」をクリックし、「システム設定 → プライバシーとセキュリティ」の下部で「このまま開く」を選びます。

### Docker で設置する

サーバー版は [Navidrome](https://www.navidrome.org/) を通じて音楽ライブラリを読み込みます。次の compose ファイルで両方をまとめて設置できます。x86-64 と ARM64 に対応しています。

```bash
mkdir liner && cd liner
curl -O https://raw.githubusercontent.com/aimerneige/liner/master/docker-compose.yml
mkdir music && cp -r /path/to/albums music/
docker compose up -d
```

1. http://localhost:4533 を開き、Navidrome の管理者を作成して、スキャンが終わるのを待ちます。
2. http://localhost:8080 を開き、Liner の管理者を作成します。最初にページを開いた人が作成できるため、設置後すぐに済ませてください。
3. 「設定 → Navidrome」で `http://navidrome:4533` に接続します。アカウントは手順 1 で作成したものを使います。

タグの編集と音楽の取り込みには[音楽フォルダへの書き込み権限](docs/technical-reference.md#让-liner-访问音乐文件夹)が必要なため、初期状態ではオフです。

更新するには `docker compose pull && docker compose up -d` を実行します。

## ドキュメント

- [機能ガイド](docs/features.md)（中国語）：各機能の詳しい説明
- [技術リファレンス](docs/technical-reference.md)（中国語）：設定、バックアップ、API と MCP、開発

## ライセンス

[AGPL-3.0](LICENSE)。改変した Liner をネットワークサービスとして提供する場合は、利用者に改変後のソースコードを提供する必要があります。

画面写真の音楽は、CC0 または CC BY で公開されたもの、もしくはパブリックドメインです（[クレジット](docs/images/CREDITS.md)）。
