#!/usr/bin/env python3
"""The music folder and the scans for the README's pictures (docs/images/CREDITS.md).

    python3 scripts/readme-library.py /tmp/readme     # needs ffmpeg and internet
    MUSIC=/tmp/readme/music ART=/tmp/readme/art scripts/e2e.sh readme

Names, track lists, lengths and covers come from archive.org, all of music
under CC0 or CC BY; no recording is downloaded, the files are silent. The two
songs with lyrics are in the public domain and played by plain synthesis, with
prints from the Metropolitan Museum as covers.
"""
import concurrent.futures
import json
import math
import pathlib
import re
import struct
import subprocess
import sys
import urllib.parse
import urllib.request
import wave

# artist, album, archive.org item, year if the item does not say
ALBUMS = [
    ('Chris Zabriskie', 'Reappear', 'ChrisZabriskieReappear', None),
    ('Chris Zabriskie', 'Stunt Island', 'pandacd-104-stunt-island', None),
    ('Josh Woodward', 'Addressed to the Stars', 'pandacd-706-addressed-to-the-stars', None),
    ('Kimiko Ishizaka', 'The Art of the Fugue', 'pandacd-715-js-bach-the-art-of-the-fugue-kunst-der-fuge-bwv-1080', None),
    ('Kimiko Ishizaka', 'The Open Goldberg Variations', 'The_Open_Goldberg_Variations-11823', 2012),
    ('Komiku', 'A Tale Is Never Forgotten', 'komiku-a-tale-is-never-forgotten', 2020),
    ('Komiku', 'Animal Summer Music Camp', 'komiku-animal-summer-music-camp', 2020),
    ('Komiku', 'Incredible Kart Game', 'komiku-incredible-kart-game', None),
    ('Komiku', "It's Time for Adventure!", 'Komikuitstimeforadventure', 2016),
    ('Komiku', "It's Time for Adventure! Vol. 2", 'Komiku-ItsTimeForAdventureVol2', 2016),
    ('Komiku', "It's Time for Adventure! Vol. 3", 'Komiku01ChildhoodScene', 2017),
    ('Komiku', "It's Time for Adventure! Vol. 4", 'Komiku-Its_Time_For_Adventure_Vol4', 2017),
    ('Komiku', 'Little Cat in the Big Wide Space', 'komiku-little-cat-in-the-big-wide-space-03-the-space-is-deep', None),
    ('Komiku', 'Tale On The Late', 'Komiku-TaleOnTheLate', None),
    ('Komiku', 'The Adventure Goes On, Vol. 1', 'komiku-the-adventure-goes-on-vol.-1', 2020),
    ('Komiku', 'The Adventure Goes On, Vol. 2', 'komiku-the-adventure-goes-on-vol.-2', 2020),
    ('Komiku', 'The Binge Watchers', 'Komiku-the_binge_watchers', None),
    ('Komiku', 'Ultra Person Vol 1', 'Komiku-ultra_person_vol1', None),
    ('Komiku', 'Ultra Person Vol 4', 'Komiku-ultra_person_vol4', None),
    ('Loyalty Freak Music', 'CHILL FOR REAL !', 'loyalty-freak-music-chill-for-real', None),
    ('Loyalty Freak Music', 'GAME JAM VOL 1 !!!', 'LoyaltyFreakMusic-GAMEJAMVOL1', None),
    ('Loyalty Freak Music', 'HOLIDAY SEASON SONGS !!', 'loyalty-freak-music-holiday-season-songs', None),
    ('Loyalty Freak Music', 'HYPER METAL', 'LoyaltyFreakMusicHYPERMETAL2017122060804395', None),
    ('Loyalty Freak Music', 'INSTRUMENTAL R&B BEATS TO SING OR RAP ON', 'LoyaltyFreakMusic-INSTRUMENTALRBBEATSTOSINGORRAPON', None),
    ('Loyalty Freak Music', 'LOFI AMBIENT SONGS !', 'loyalty-freak-music-lofi-ambient-songs', None),
    ('Loyalty Freak Music', 'MELODIES WITH A BEAT', 'LoyaltyFreakMusicMELODIESWITHABEAT2018030251947223', None),
    ('Loyalty Freak Music', 'MINIMAL AMBIENT BOUNCE', 'MINIMALAMBIENTBOUNCE', None),
    ('Loyalty Freak Music', 'POSITIVE ATTITUDE !', 'LoyaltyFreakMusicPOSITIVEATTITUDE20170920175908839', None),
    ('Loyalty Freak Music', 'ROBOT DANCE !', 'ROBOTDANCE', None),
    ('Loyalty Freak Music', 'ROLLER DISCO DANCE DANCE', 'LoyaltyFreakMusic-ROLLERDISCODANCEDANCE', None),
    ('Loyalty Freak Music', 'TO CHILL AND STAY AWAKE', 'LoyaltyFreakMusicTOCHILLANDSTAYAWAKE20170923132621469', 2017),
    ('Loyalty Freak Music', 'Witchy, Batty, Spooky, Halloween In September !!', 'LoyaltyFreakMusic-WitchyBattySpookyHalloweenInSeptember', None),
    ('Loyalty Freak Music', 'YOU HEARD IT SOMEWHERE!', 'loyalty-freak-music-you-heard-it-somewhere', None),
    ('Monplaisir', '50th Bandcamp Album, Enjoy The Silence', 'Monplaisir-50thBandcampAlbumEnjoyTheSilence', None),
    ('Monplaisir', 'B R B R K R K R', 'Monplaisir-BRBRKRKR', None),
    ('Monplaisir', 'Back Of Feedlack', 'Monplaisir-BackOfFeedlack', None),
    ('Monplaisir', 'Baisers de Sonora', 'Monplaisirsonora', None),
    ('Monplaisir', 'Between The Trigger And The Release', 'monplaisir-betweenthetriggerandtherelease', None),
    ('Monplaisir', 'Bonjour From Paris, Nantes And Montreal', 'MonplaisirBonjourFromParisNantesAndMontreal', None),
    ('Monplaisir', 'Cheap Imitation', 'Monplaisir-Cheap_Imitation', None),
    ('Monplaisir', 'Draft', 'Monplaisir-draft', None),
    ('Monplaisir', 'Exploding Head Syndrome', 'Monplaisir-ExplodingHeadSyndrome', None),
    ('Monplaisir', 'Fifty Seconds Of Rain', 'Monplaisir-FiftySecondsOfRain', None),
    ('Monplaisir', 'Free To Use', 'Monplaisir-FreeToUse', None),
    ('Monplaisir', 'G.O.O.D.', 'Monplaisir-G.O.O.D.', None),
    ('Monplaisir', 'Heat Of The Summer', 'Monplaisir-HeatOfTheSummer', None),
    ('Monplaisir', 'Lack Of Feedback', 'MonplaisirLackOfFeedback', None),
    ('Monplaisir', 'On ne court plus', 'MonplaisirOnNeCourtPlus', None),
    ('Monplaisir', 'PIGEONS ARE THE BEST', 'Monplaisir_-_PIGEONS_ARE_THE_BEST', None),
    ('Monplaisir', 'Power Animal', 'Monplaisir-Power_Animal', None),
    ('Monplaisir', 'Rosée', 'Monplaisir-Rose', None),
    ('Monplaisir', 'Surtout Ne Pas Se Perdre Vol2 (2011-2018)', 'Monplaisir-SurtoutNePasSePerdre_Vol2_2011-2018', None),
    ('Monplaisir', 'Vide', 'monplaisirvidemp3', None),
    ('Monplaisir', 'we meet again', 'Monplaisir-we-meet-again', None),
    ('Rolemusic', 'Straw Fields', 'enrmp262_rolemusic_-_straw_fields', None),
    ('Rolemusic', 'The Black Dot', 'TheBlackDot', None),
    ('Soft and Furious', 'Dancing in the closet', 'SoftAndFurious-DancingInTheCloset', None),
    ('Soft and Furious', 'Diving In The Self', 'soft-and-furious-diving-in-the-self', None),
    ('Soft and Furious', 'Fluid', 'Soft_And_Furious-fluid', None),
    ('Soft and Furious', 'Half Of Me', 'soft-and-furious-half-of-me', None),
    ('Soft and Furious', 'Late Metamorphosis', 'soft-and-furious-late-metamorphosis', None),
    ('Soft and Furious', 'Shine Burst', 'Soft_and_Furious_-_Shine_Burst', None),
    ('Soft and Furious', 'The Merfolk I Should Turn To Be', 'SoftAndFuriousTheMerfolkIShouldTurnToBe', None),
    ('Soft and Furious', 'You Know Where To Find Me', 'SoftAndFurious-YouKnowWhereToFindMe', None),
]

F = dict(B3=246.9, Cs4=277.2, D4=293.7, E4=329.6, F4=349.2, Fs4=370, G4=392, A4=440, Bb4=466.2, B4=493.9, C5=523.3, Cs5=554.4, D5=587.3)
KOJO_1 = 'Fs4 1 Fs4 1 B4 1 Cs5 1 D5 1 Cs5 1 B4 2 G4 1 G4 1 Fs4 1 E4 1 Fs4 4'
KOJO_2 = 'Fs4 1 Fs4 1 B4 1 Cs5 1 D5 1 Cs5 1 B4 2 E4 1 E4 1 D4 1 Cs4 1 B3 4'
KOJO_3 = 'E4 1 E4 1 D4 1 Cs4 1 D4 1 E4 1 Fs4 2 G4 1 G4 1 Fs4 1 E4 1 Fs4 4'
SONGS = [
    # title, composer, year, seconds a beat, bass, verse, print on Wikimedia Commons, where to cut it
    ('荒城の月', '滝廉太郎', 1901, 0.5, 123.5, [KOJO_1, KOJO_2, KOJO_3, KOJO_2],
     '江戸近郊八景之内 玉川秋月-Autumn Moon on the Tama River MET DP123264.jpg', 0.42),
    ('故郷', '岡野貞一', 1914, 2 / 3, 87.3, [
        'F4 1 F4 1 F4 1 G4 1.5 A4 .5 G4 1 A4 1 A4 1 Bb4 1 C5 3',
        'Bb4 1 C5 1 D5 1 A4 1.5 Bb4 .5 A4 1 G4 1 G4 1 E4 1 F4 3',
        'G4 1 F4 1 G4 1 C5 1.5 Bb4 .5 A4 1 D5 1 C5 1 A4 1 G4 3',
        'C5 1 Bb4 1 A4 1 Bb4 1.5 C5 .5 D5 1 A4 1 G4 1 G4 1 F4 3'],
     '近江八景 石山秋月-Autumn Moon at Ishiyama MET DP122144.jpg', 0.5),
]
CASE = ('Komiku', "It's Time for Adventure!")  # the case that is opened gets a printed disc and booklet

out = pathlib.Path(sys.argv[1])
music, art = out / 'music', out / 'art'
art.mkdir(parents=True, exist_ok=True)


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'readme-library/1.0'})
    return urllib.request.urlopen(req, timeout=40).read()


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *map(str, args)], check=True)


def picture(src, dst, vf):
    ffmpeg('-i', src, '-vf', vf, '-frames:v', '1', '-q:v', '2', dst)


def folder(artist, album):
    d = music / re.sub(r'[/\\:*?"<>|]', '_', artist) / re.sub(r'[/\\:*?"<>|]', '_', album)
    d.mkdir(parents=True, exist_ok=True)
    return d


def tags(**kw):
    return [x for k, v in kw.items() if v for x in ('-metadata', f'{k}={v}')]


def seconds(length):
    t = 0.0
    try:
        for part in str(length or 0).split(':'):
            t = t * 60 + float(part)
    except ValueError:
        return 0
    return t


def album(row):
    artist, name, item, year = row
    m = json.loads(get('https://archive.org/metadata/' + item))
    if not re.search(r'publicdomain/zero|licenses/by/', m['metadata'].get('licenseurl', '')):
        raise SystemExit(f'{item}: not CC0 or CC BY any more')
    year = year or (re.match(r'(19|20)\d\d', m['metadata'].get('date', '')) or [None])[0]
    tracks = {}
    for f in m['files']:
        if re.search(r'\.(mp3|flac|wav|ogg)$', f['name'], re.I) and seconds(f.get('length')):
            tracks.setdefault(re.sub(r'(_vbr|_64kb)?\.\w+$', '', f['name']).lower(), f)
    number = lambda f: int((re.match(r'\d+', str(f.get('track') or '')) or ['999'])[0])
    pictures = [f for f in m['files'] if f.get('source') == 'original' and '__ia' not in f['name']
                and re.search(r'\.(jpe?g|png)$', f['name'], re.I) and int(f.get('size', 0)) < 4e6]
    cover = max(pictures, key=lambda f: ('cover' in f['name'].lower(), int(f['size'])))['name']
    d = folder(artist, name)
    raw = out / (item + '.img')
    raw.write_bytes(get(f'https://archive.org/download/{item}/{urllib.parse.quote(cover)}'))
    picture(raw, d / 'cover.jpg', "crop='min(iw,ih)':'min(iw,ih)',scale=1000:1000:flags=lanczos")
    raw.unlink()
    by = re.escape(artist)
    for n, f in enumerate(sorted(tracks.values(), key=lambda f: (number(f), f['name'])), 1):
        title = (f.get('title') or re.sub(r'\.\w+$', '', f['name'])).replace('_', ' ')
        title = re.sub(rf'^({by}\s*-\s*)?(\d\d?\s*[-_. ]+\s*)?({by}\s*-\s*)?', '', title, flags=re.I).strip() or title
        ffmpeg('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', seconds(f['length']), '-compression_level', '0',
               *tags(title=title, artist=artist, album_artist=artist, album=name, track=n, date=year), d / f'{n:02d}.flac')
    return f'{artist} | {name} | {len(tracks)} tracks | {m["metadata"]["licenseurl"]}'


def commons(title, dst):
    q = dict(action='query', titles='File:' + title, prop='imageinfo', iiprop='url', iiurlwidth=1920, format='json')
    pages = json.loads(get('https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode(q)))['query']['pages']
    dst.write_bytes(get(next(iter(pages.values()))['imageinfo'][0]['thumburl']))


def song(title, composer, year, beat, bass, verse, print_, cut):
    rate, s = 44100, [0.0] * 4 * 44100
    for line in verse * 4:
        notes = line.split()
        for note, beats in zip(notes[::2], notes[1::2]):
            for i in range(int(rate * float(beats) * beat)):
                t = i / rate
                tone = sum(0.26 * math.sin(2 * math.pi * F[note] * h * t) / h**0.8 for h in range(1, 13))
                s.append(min(1, t * 80) * math.exp(-1.5 * t) * tone + 0.1 * math.sin(2 * math.pi * bass * t))
    peak = max(map(abs, s))
    wav = art / (title + '.wav')
    with wave.open(str(wav), 'wb') as w:
        w.setparams((1, 2, rate, 0, 'NONE', ''))
        w.writeframes(b''.join(struct.pack('<h', int(x / peak * 26000)) for x in s))
    d = folder(composer, title)
    ffmpeg('-i', wav, *tags(title=title, artist=composer, album_artist=composer, album=title, track=1, date=year), d / '01.flac')
    wav.unlink()
    commons(print_, art / 'print.img')
    picture(art / 'print.img', d / 'cover.jpg', f'crop=ih*.8:ih*.8:(iw-ih*.8)*{cut}:ih*.11,scale=1000:1000')
    (art / 'print.img').unlink()


with concurrent.futures.ThreadPoolExecutor(8) as pool:
    for line in pool.map(album, ALBUMS):
        print(line, flush=True)
for s in SONGS:
    song(*s)
cover = folder(*CASE) / 'cover.jpg'
commons('Tsunami by hokusai 19th century.jpg', art / 'print.img')
picture(art / 'print.img', art / 'booklet_back.jpg', 'crop=ih*.9:ih*.9:iw*.08:ih*.05,scale=1400:1400')
(art / 'print.img').unlink()
picture(cover, art / 'disc.jpg', 'null')
picture(cover, art / 'back_inside.jpg', 'crop=700:547:0:0,scale=1510:1180,gblur=sigma=30')
