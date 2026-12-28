import { useT } from '../../i18n'
import { Group } from './parts'
import { PrecedenceNote, ServerToggle, useServerSettings } from './serverSettings'

/** Whether the discs owned and wanted are kept track of. */
export function CollectionSection() {
  const t = useT()
  const { settings, busy, save, pending } = useServerSettings()
  if (!settings) return pending
  return (
    <>
      <Group>
        <ServerToggle name="collection" label={t('settings.server.collection')} hint={t('settings.server.collectionHint')} settings={settings} busy={busy} save={save} />
      </Group>
      <PrecedenceNote />
    </>
  )
}
