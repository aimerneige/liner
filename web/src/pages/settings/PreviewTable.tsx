import type { LinkPreview } from '../../api/client'
import { useT } from '../../i18n'

const KINDS = ['albums', 'songs', 'artists'] as const
const FATES = ['same', 'linked', 'review', 'missing'] as const

/** What another Navidrome would mean for Liner's data, or why that is unknown. */
export function PreviewTable({ preview }: { preview: LinkPreview | string }) {
  const t = useT()
  if (typeof preview === 'string') {
    return (
      <div className="set-preview" role="status">
        {preview}
      </div>
    )
  }
  return (
    <div className="set-preview" role="status">
      <table>
        <caption>{t('settings.library.preview.title')}</caption>
        <thead>
          <tr>
            <td />
            {FATES.map((f) => (
              <th key={f} scope="col">
                {t(`settings.library.preview.${f}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {KINDS.map((k) => (
            <tr key={k}>
              <th scope="row">{t(`settings.library.preview.${k}`)}</th>
              {FATES.map((f) => (
                <td key={f} className={preview[k][f] ? f : 'none'}>
                  {preview[k][f]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <small>{t('settings.library.preview.note')}</small>
    </div>
  )
}
