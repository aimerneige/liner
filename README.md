# Liner

**English** | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

**Bring back the feel of holding a record.**

Liner turns every album in your digital library into a CD you can handle: pull it off the shelf, open the jewel case, leaf through the booklet, put the disc in, and follow the lyrics word by word.

Use it as a [desktop app](#desktop-app) that works as soon as it is installed, or [host it yourself](#self-hosting-with-docker) on top of [Navidrome](https://www.navidrome.org/) and listen from any browser or phone.

<p align="center">
  <img src="docs/images/jewel-case.jpg" alt="An open 3D jewel case: the booklet on the left, the disc on the right, next to the track list and play button" width="860">
</p>

## Why Liner

Streaming put all music within reach, and shrank the record to a thumbnail. The track list on the back, the lettering on the spine, the OBI strip and the booklet are why many people buy CDs, and a digital library has none of them.

- **A record is an object**, not a picture. It has a front, a back, a spine and a disc, and you can open it and turn it around.
- **Lyrics are a performance**, not a block of text. They light up word by word, with translations and romanization.
- **Your library stays yours.** Music files stay where they are. Liner changes them only when an administrator reviews an edit and confirms it.

## Features

- **CD cabinet and 3D cases**: spines on wooden shelves, multi-disc albums, box sets, OBI strips, Digipaks and slipcases, all viewable from any angle.
- **Your own scans**: crop booklets, back inserts, discs and OBI strips from your scans, or import them from the Cover Art Archive. Parts without a scan are designed automatically.
- **Lyrics on stage**: twelve visual styles, from Classic KTV to a 3D dome concert, plus visualizers for instrumentals.
- **Turntable and CD player**: drag the stylus to seek, press the buttons on the machine, turn the volume knob.
- **Lyrics tools**: search LRCLIB and NetEase Cloud Music, time lyrics by hand, and translate or romanize them with an AI model of your choice.
- **Library care**: a spreadsheet-like tag editor with undo, garbled text repair, drag-and-drop import, and album export.
- **Your shelf on record**: when you bought a disc, for how much and where it is kept, plus a list of records you want.
- **Away from home**: download albums to your phone to play offline (self-hosted only), and stream at a lower bit rate on mobile data.
- **Listening history**: what you really listened to, which albums you played from start to finish, and which are gathering dust.
- **For the household**: separate administrator and read-only accounts, a proper phone layout, and 15 interface languages.
- **Several devices** (self-hosted only): control or move playback between open Liner pages, or connect scripts and AI agents through the API and MCP.

Each feature is described in full in the [feature guide](docs/features.md) (Chinese).

<p align="center">
  <img src="docs/images/now-playing.jpg" alt="Now Playing in the Flow style: the cover on the left, Japanese lyrics lit word by word on the right, with romaji and a Chinese translation" width="860">
</p>
<p align="center">
  <img src="docs/images/cd-player.jpg" alt="The CD Player style: a CD player, amplifier and spectrum analyzer, with lyrics on a dot-matrix display" width="860">
</p>
<p align="center">
  <img src="docs/images/mobile-lyrics.jpg" alt="Lyrics on a phone, with playback controls at the bottom" width="300">
</p>

## Desktop app

The easiest choice if you listen on one computer. No account or server needed.

1. Download the installer for your system from [Releases](https://github.com/aimerneige/liner/releases):

   | System | File |
   | --- | --- |
   | Windows 10 / 11 | `Liner-…-Windows-x64.exe` |
   | Windows 11 on ARM | `Liner-…-Windows-arm64.exe` |
   | macOS 13 or later, Apple silicon | `Liner-…-macOS-arm64.dmg` |
   | macOS 13 or later, Intel | `Liner-…-macOS-x64.dmg` |
   | Debian, Ubuntu | `Liner-…-Linux-amd64.deb` (ARM: `arm64.deb`) |
   | Fedora, openSUSE | `Liner-…-Linux-x86_64.rpm` (ARM: `aarch64.rpm`) |

2. Install and open Liner.
3. Choose your music folder. Albums you add to it later appear by themselves.

The installers are **not code-signed yet**, so your system warns you the first time. Download them only from the page above.

- **Windows**: click "More info", then "Run anyway".
- **macOS**: click "Done", then "Open Anyway" at the bottom of System Settings → Privacy & Security.

The desktop app also has floating desktop lyrics, tray controls, audio output selection, and backup and restore. It can connect to a Liner server too.

## Self-hosting with Docker

Images are available for x86-64 and ARM64.

```bash
mkdir liner && cd liner
curl -O https://raw.githubusercontent.com/aimerneige/liner/master/docker-compose.yml
mkdir music && cp -r /path/to/albums music/
docker compose up -d
```

1. Open http://localhost:4533, create the Navidrome administrator and wait for the scan to finish.
2. Open http://localhost:8080 and create the Liner administrator. Do this right away: whoever opens the page first can create it.
3. In Settings → Navidrome, connect to `http://navidrome:4533` with the account from step 1.

To update, run `docker compose pull && docker compose up -d`.

Editing tags, importing music and writing back to files are off by default, because Liner needs write access to your music folder. To turn them on, uncomment `LINER_MUSIC_DIR` and the `./music:/music` volume in `docker-compose.yml`, and set `PUID` / `PGID` to the owner of the music files.

Backups, databases, reverse proxies and every setting are covered in the [technical reference](docs/technical-reference.md) (Chinese).

## Documentation

These documents are in Chinese.

- [Feature guide](docs/features.md)
- [Technical reference](docs/technical-reference.md): deployment, configuration, API and MCP, development and testing
- [Setting up a Fanart.tv key](docs/fanart.md)
- [Jewel case terminology](docs/jewel-case-terminology.md)
- [Interface translations](web/src/i18n/README.md)

Found a bug or have an idea? Open an [issue](https://github.com/aimerneige/liner/issues). For the desktop app, include the version and logs from Settings → About.

## License

[GNU Affero General Public License v3.0](LICENSE). If you run a modified Liner as a network service, you must offer its users the modified source code.
