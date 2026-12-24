import { Check, ClipboardList, Plus, Search, Star, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, type AlbumDetail, type Song, type TitleSet } from '../api/client'
import { useI18n, useT } from '../i18n'
import { fileTitle, namesOf, parseTitleList, sameNames, sortLangs, tidyNames, TITLE_LANGS, titleLangName, type SongNames } from '../lib/songTitles'
import { UNKNOWN_LANG } from '../lyrics/langs'
import { discTag } from '../packaging/liner'
import { toast } from '../store/ui'
import { Select } from './Select'
import { TitleFinder } from './TitleFinder'

/** the column of the files' own titles, which are only read */
const FILE = ''

/** The titles of an album's songs, one language at a time, and which one is shown. */
export function TitlesEditor({ album, onChanged }: { album: AlbumDetail; onChanged: (a: AlbumDetail) => void }) {
  const t = useT()
  const { locale } = useI18n()
  const [drafts, setDrafts] = useState(new Map<string, SongNames>())
  const [added, setAdded] = useState<string[]>([])
  const [finding, setFinding] = useState(false)
  const [saving, setSaving] = useState(false)
  const discs = album.discs.filter((d) => d.tracks.length)
  const songs = discs.flatMap((d) => d.tracks)
  const names = (s: Song) => drafts.get(s.id) ?? namesOf(s)
  const langs = sortLangs([UNKNOWN_LANG, ...added, ...songs.flatMap((s) => Object.keys(names(s).titles))])
  const [picked, setPicked] = useState(() => {
    const first = songs.find((s) => s.titleLang)?.titleLang
    return first ?? UNKNOWN_LANG
  })
  // the picked column may have gone with the titles in it
  const lang = picked === FILE || langs.includes(picked) ? picked : UNKNOWN_LANG
  // on a phone the columns do not all fit
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = tabs.current
    const on = row?.querySelector<HTMLElement>('[aria-selected=true]')
    if (row && on) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2
  }, [lang])
  const name = (l: string) => (l === FILE ? t('packaging.editor.titles.file') : titleLangName(l, locale))
  const has = (s: Song, l: string) => l === FILE || l in tidyNames(names(s), fileTitle(s)).titles

  const edits = songs.flatMap((s) => {
    const n = tidyNames(names(s), fileTitle(s))
    return sameNames(n, tidyNames(namesOf(s), fileTitle(s))) ? [] : [[s.id, n] as const]
  })
  const change = (f: (n: SongNames, s: Song) => SongNames, only: Song[] = songs) =>
    setDrafts((prev) => {
      const next = new Map(prev)
      for (const s of only) next.set(s.id, f(prev.get(s.id) ?? namesOf(s), s))
      return next
    })
  const write = (n: SongNames, title: string): SongNames => ({
    // a custom name is there to be shown
    main: lang === UNKNOWN_LANG && !n.main ? lang : n.main,
    titles: { ...n.titles, [lang]: title },
  })
  const rename = (from: string, to: string) => {
    change((n) => {
      if (!(from in n.titles)) return n
      const { [from]: title, ...rest } = n.titles
      return { main: n.main === from ? to : n.main, titles: { ...rest, [to]: title } }
    })
    setAdded((l) => [...l.filter((x) => x !== from), to])
    setPicked(to)
  }
  const drop = () => {
    change((n) => {
      const { [lang]: _, ...titles } = n.titles
      return { main: n.main === lang ? '' : n.main, titles }
    })
    setAdded((l) => l.filter((x) => x !== lang))
    setPicked(UNKNOWN_LANG)
  }
  const paste = (text: string, from: number) => {
    const titles = parseTitleList(text)
    const to = songs.slice(from, from + titles.length)
    change((n, s) => write(n, titles[to.indexOf(s)]), to)
  }
  const fill = (sets: TitleSet[]) => {
    change((n, s) => {
      const titles = { ...n.titles }
      for (const set of sets) if (set.titles[s.id]) titles[set.lang] = set.titles[s.id]
      return { ...n, titles }
    })
    setPicked(sets[0].lang)
    setFinding(false)
    toast(t('packaging.editor.titles.filled'), 'info')
  }
  const reset = () => {
    setDrafts(new Map())
    setAdded([])
  }
  const save = async () => {
    if (saving || !edits.length) return
    setSaving(true)
    try {
      onChanged(await api.saveSongTitles(album.id, Object.fromEntries(edits)))
      reset()
      toast(t('common.actions.saved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const free = TITLE_LANGS.filter((l) => !langs.includes(l)).map((value) => ({ value, label: titleLangName(value, locale) }))
  const filled = songs.filter((s) => has(s, lang))
  const allShown = filled.length > 0 && filled.every((s) => tidyNames(names(s), fileTitle(s)).main === lang)
  return (
    <form noValidate
      className="ed-acc-list"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <p className="muted ed-hint">{t('packaging.editor.titles.hint')}</p>
      <div className="ed-langs">
        <div ref={tabs} className="ed-lang-tabs" role="tablist" aria-label={t('packaging.editor.titles.languages')}>
          {[FILE, ...langs].map((l) => {
            const count = songs.filter((s) => has(s, l)).length
            const shown = songs.some((s) => tidyNames(names(s), fileTitle(s)).main === l)
            return (
              <button key={l} type="button" role="tab" aria-selected={l === lang} className={l === lang ? 'on' : ''} onClick={() => setPicked(l)}>
                {shown && <Star size={12} fill="currentColor" aria-hidden />}
                {name(l)}
                {l !== FILE && count > 0 && count < songs.length && (
                  <small>
                    {count}/{songs.length}
                  </small>
                )}
              </button>
            )
          })}
        </div>
        <Select
          className="btn ghost sm ed-lang-add"
          aria-label={t('packaging.editor.titles.add')}
          value={''}
          disabled={saving || !free.length}
          display={
            <>
              <Plus size={14} /> {t('packaging.editor.titles.add')}
            </>
          }
          bare
          options={free}
          onChange={(l) => {
            setAdded([...added, l])
            setPicked(l)
          }}
        />
        <button type="button" className="btn ghost sm" disabled={saving} onClick={() => setFinding(true)}>
          <Search size={14} /> {t('packaging.editor.titles.find')}
        </button>
      </div>
      <div className="ed-row ed-lang-bar">
        <button
          type="button"
          className="btn sm"
          disabled={saving || !filled.length || allShown}
          onClick={() => change((n) => ({ ...n, main: lang }), filled)}
        >
          <Star size={14} fill={allShown ? 'currentColor' : 'none'} /> {t('packaging.editor.titles.showAll', { lang: name(lang) })}
        </button>
        {lang !== FILE && (
          <>
            <Select
              className="btn ghost sm"
              aria-label={t('packaging.editor.titles.relabel')}
              title={t('packaging.editor.titles.relabel')}
              value={lang}
              disabled={saving}
              options={[{ value: lang, label: name(lang) }, ...free]}
              onChange={(l) => rename(lang, l)}
            />
            {(filled.length > 0 || added.includes(lang)) && (
              <button type="button" className="icon-btn sm" disabled={saving} title={t('packaging.editor.titles.drop')} aria-label={t('packaging.editor.titles.drop')} onClick={drop}>
                <Trash2 size={15} />
              </button>
            )}
          </>
        )}
      </div>
      {lang !== FILE && (
        <p className="faint ed-hint ed-paste">
          <ClipboardList size={13} /> {t('packaging.editor.titles.paste')}
        </p>
      )}
      {discs.map((disc) => (
        <div key={disc.no} className="ed-acc-list">
          {discs.length > 1 && (
            <strong className="ed-mini">
              {discTag(album, disc)} {disc.title}
            </strong>
          )}
          {disc.tracks.map((song, index) => {
            const file = fileTitle(song)
            const n = names(song)
            const tidy = tidyNames(n, file)
            const number = song.track || index + 1
            const value = lang === FILE ? file : (n.titles[lang] ?? (lang === UNKNOWN_LANG ? file : ''))
            const shown = tidy.main ? tidy.titles[tidy.main] : file
            const main = tidy.main === lang
            const use = t('packaging.editor.titles.show')
            return (
              <div key={song.id} className="ed-title-row">
                <span className="ed-acc-no">{number}</span>
                <input
                  className="input"
                  aria-label={`${discTag(album, disc)} · ${number} · ${file}`}
                  value={value}
                  placeholder={file}
                  maxLength={512}
                  readOnly={lang === FILE}
                  disabled={saving}
                  onChange={(e) => change((x) => write(x, e.target.value), [song])}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData('text/plain')
                    if (lang === FILE || parseTitleList(text).length < 2) return
                    e.preventDefault()
                    paste(text, songs.indexOf(song))
                  }}
                />
                <button
                  type="button"
                  className={'icon-btn sm' + (main ? ' on' : '')}
                  aria-pressed={main}
                  disabled={saving || !has(song, lang)}
                  title={use}
                  aria-label={use}
                  onClick={() => change((x) => ({ ...x, main: main ? '' : lang }), [song])}
                >
                  <Star size={15} fill={main ? 'currentColor' : 'none'} />
                </button>
                {!main && shown !== value.trim() && <small className="muted">{t('packaging.editor.titles.shown', { title: shown })}</small>}
                {main && lang !== FILE && value.trim() !== file && <small className="muted">{t('packaging.editor.titles.inFile', { title: file })}</small>}
              </div>
            )
          })}
        </div>
      ))}
      <div className="ed-row">
        <span className="spacer" />
        {(!!edits.length || !!added.length) && (
          <button type="button" className="btn ghost" disabled={saving} onClick={reset}>
            {t('common.actions.cancel')}
          </button>
        )}
        <button className="btn primary" disabled={!edits.length || saving}>
          {saving ? <span className="spinner" /> : <Check size={16} />} {t('packaging.editor.titles.save')}
        </button>
      </div>
      {finding && <TitleFinder album={album} onFill={fill} onClose={() => setFinding(false)} />}
    </form>
  )
}
