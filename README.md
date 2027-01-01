<div align="center">

<img src="web/public/favicon.svg" alt="" width="72">

# Liner

**Bring back the feel of holding a record.**

[Download](https://github.com/aimerneige/liner/releases) · [Self-host](#self-host-with-docker) · [Feature guide](docs/features.md) · [Report an issue](https://github.com/aimerneige/liner/issues)

**English** | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

<img src="docs/images/jewel-case.jpg" alt="An open 3D jewel case: the booklet on the left, the disc on the right, next to the track list and play button" width="860">

</div>

Liner is a music player that turns the albums in your library into CDs you can handle. Pull one off the shelf, open the case, leaf through the booklet and put the disc in.

Install it on Windows, macOS or Linux, or run it on your own server and listen from any browser or phone.

## Features

### Your albums, as real CDs

Browse the spines in a wooden cabinet, then take an album out and turn it around. Box sets, multi-disc cases, Digipaks, slipcases and OBI strips all open the way they do in your hands. Use your own scans or get them from the Cover Art Archive; Liner designs whatever is missing. An AI image model of your choice can turn a blurry scan into a clean picture, always marked as AI.

<p align="center">
  <img src="docs/images/cabinet.jpg" alt="The CD cabinet: two wooden shelves of spines in every colour, with a box set among them" width="760">
</p>

### Lyrics worth watching

Lyrics light up word by word, with translations and romanization, in thirteen styles from classic KTV to a 3D dome concert. Search for them online, time them by hand, or translate them with an AI model of your choice.

<p align="center">
  <img src="docs/images/now-playing.jpg" alt="Now Playing in the Flow style: the cover on the left, Japanese lyrics lit word by word on the right, with romaji and an English translation" width="860">
</p>

### Players you can touch

Drag the stylus on the turntable to seek, press the buttons and turn the volume knob on the CD player, or hold a key on the cassette deck to wind the tape.

<p align="center">
  <img src="docs/images/cd-player.jpg" alt="The CD Player style: a CD player, amplifier and spectrum analyzer, with lyrics on a dot-matrix display" width="860">
</p>

### And the rest

- **Tidy up**: edit tags in a spreadsheet-like table with undo, and import albums by drag and drop.
- **Keep track**: see what you really listened to, and record when and where you bought each disc.
- **Take it with you**: a proper phone layout, with albums downloaded for offline listening.\*
- **Share it at home**: separate accounts for the family, and playback that moves between devices.\*

Available in 15 languages. \* Server version only.

<p align="center">
  <img src="docs/images/mobile-lyrics.jpg" alt="Lyrics on a phone, with playback controls at the bottom" width="280">
</p>

## Get started

### Desktop app

[Download Liner](https://github.com/aimerneige/liner/releases), open it and choose your music folder. No account or server needed.

| System | Installer |
| --- | --- |
| Windows 10 / 11 | `Windows-x64.exe`, or `Windows-arm64.exe` for Windows 11 on ARM |
| macOS 13 or later | `macOS-arm64.dmg` for Apple silicon, `macOS-x64.dmg` for Intel |
| Linux | `.deb` for Debian and Ubuntu, `.rpm` for Fedora and openSUSE |

The installers are not code-signed yet, so your system warns you the first time:

- **Windows**: click "More info", then "Run anyway".
- **macOS**: click "Done", then "Open Anyway" at the bottom of System Settings → Privacy & Security.

### Self-host with Docker

The server version uses [Navidrome](https://www.navidrome.org/) to read your library. The compose file sets up both, on x86-64 or ARM64.

```bash
mkdir liner && cd liner
curl -O https://raw.githubusercontent.com/aimerneige/liner/master/docker-compose.yml
mkdir music && cp -r /path/to/albums music/
docker compose up -d
```

1. Open http://localhost:4533, create the Navidrome administrator and wait for the scan to finish.
2. Open http://localhost:8080 and create the Liner administrator. Do this right away: whoever opens the page first can create it.
3. In Settings → Navidrome, connect to `http://navidrome:4533` with the account from step 1.

Editing tags and importing music need [write access to your music folder](docs/technical-reference.md#让-liner-访问音乐文件夹), which is off by default.

To update, run `docker compose pull && docker compose up -d`.

## Documentation

- [Feature guide](docs/features.md) (Chinese): every feature in detail
- [Technical reference](docs/technical-reference.md) (Chinese): configuration, backups, API and MCP, development

## License

[AGPL-3.0](LICENSE). If you run a modified Liner as a network service, you must offer its users the modified source code.

Pictures show music under CC0 and CC BY, and in the public domain: [credits](docs/images/CREDITS.md).
