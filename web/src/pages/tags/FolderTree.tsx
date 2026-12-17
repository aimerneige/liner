import { ChevronRight, Folder, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { tagsApi } from '../../api/client'
import { useT } from '../../i18n'

type Node = { name: string; path: string; children?: Node[]; open?: boolean }

const load = async (path: string): Promise<Node[]> => (await tagsApi.dir(path)).dirs.map((d) => ({ name: d.name, path: d.path }))

/** The music folder's sub-folders, opened down to the current one, with a search. */
export function FolderTree({ current, onOpen }: { current: string; onOpen: (p: string) => void }) {
  const t = useT()
  const [root, setRoot] = useState<Node>({ name: '', path: '', open: true })
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ path: string; audio: number }[] | null>(null)

  // load the top and expand down to the current folder
  useEffect(() => {
    let live = true
    ;(async () => {
      const parts = current ? current.split('/') : []
      const top: Node = { name: '', path: '', open: true, children: await load('') }
      let node = top
      for (let i = 0; i < parts.length; i++) {
        const child = node.children?.find((c) => c.path === parts.slice(0, i + 1).join('/'))
        if (!child) break
        child.children = await load(child.path).catch(() => [])
        child.open = true
        node = child
      }
      if (live) setRoot((old) => merge(old, top))
    })().catch(() => {})
    return () => {
      live = false
    }
  }, [current])

  useEffect(() => {
    if (!q.trim()) {
      setHits(null)
      return
    }
    const timer = setTimeout(() => tagsApi.folders(q.trim()).then((r) => setHits(r.folders), () => setHits([])), 200)
    return () => clearTimeout(timer)
  }, [q])

  const toggle = async (n: Node) => {
    if (!n.children) n.children = await load(n.path).catch(() => [])
    n.open = !n.open
    setRoot((r) => ({ ...r }))
  }

  const render = (n: Node, depth: number) => (
    <li key={n.path}>
      <div className={'tg-tree-row' + (n.path === current ? ' on' : '')} style={{ paddingLeft: 6 + depth * 14 }}>
        <button
          className={'tg-chev' + (n.open ? ' open' : '') + (n.children && n.children.length === 0 ? ' none' : '')}
          onClick={() => void toggle(n)}
          aria-label={t('tags.expand')}
        >
          <ChevronRight size={14} />
        </button>
        <button className="tg-tree-name" onClick={() => onOpen(n.path)} title={n.name}>
          <Folder size={14} />
          <span>{n.name}</span>
        </button>
      </div>
      {n.open && n.children && n.children.length > 0 && <ul>{n.children.map((c) => render(c, depth + 1))}</ul>}
    </li>
  )

  return (
    <div className="tg-tree">
      <label className="tg-search">
        <Search size={14} />
        <input placeholder={t('tags.searchFolders')} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {hits ? (
        <ul className="tg-hits">
          {hits.length === 0 && <li className="faint tg-pad">{t('tags.noFolderHits')}</li>}
          {hits.map((h) => (
            <li key={h.path}>
              <button className={'tg-hit' + (h.path === current ? ' on' : '')} onClick={() => onOpen(h.path)} title={h.path}>
                <span>{h.path.split('/').pop()}</span>
                <small>{h.audio ? t('tags.songCount', { count: h.audio }) : h.path}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="tg-tree-root">
          <li>
            <div className={'tg-tree-row' + (current === '' ? ' on' : '')} style={{ paddingLeft: 6 }}>
              <button className="tg-tree-name" onClick={() => onOpen('')}>
                <Folder size={14} />
                <span>{t('tags.library')}</span>
              </button>
            </div>
          </li>
          {root.children?.map((c) => render(c, 0))}
        </ul>
      )}
    </div>
  )
}

/** Keep folders the user already expanded when the tree reloads. */
function merge(old: Node, next: Node): Node {
  if (!old.children || !next.children) return next.children ? next : { ...next, children: old.children }
  next.children = next.children.map((c) => {
    const o = old.children!.find((x) => x.path === c.path)
    if (!o) return c
    if (!c.children) return { ...o }
    return merge(o, c)
  })
  return next
}
