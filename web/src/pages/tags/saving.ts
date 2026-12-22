import { ApiError, tagsApi, type TagSaveResult } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { serverErrorMessage, t } from '../../i18n'
import { toast } from '../../store/ui'
import { useDrafts } from './drafts'

/** Tells how a write went: written files, failures, history. */
export function reportSave(r: TagSaveResult, done: string, action?: { label: string; run: () => void }) {
  if (r.files.length) toast(done, 'success', action)
  if (r.historyError) toast(t('tags.save.historyFailed', { error: r.historyError }), 'error')
  if (r.errors.length) {
    const e = r.errors[0]
    toast(t('tags.save.failed', { count: r.errors.length, error: `${e.path.split('/').pop()}: ${serverErrorMessage(e.code) ?? e.error}` }), 'error')
  }
}

/** Writes every edit into its file; the message that says so can take it back. */
export async function writeEdits(): Promise<boolean> {
  try {
    const r = await useDrafts.getState().save()
    const count = r.files.length
    reportSave(
      r,
      r.scan ? t('tags.save.doneScan', { count }) : t('tags.save.done', { count }),
      r.histories.length && !r.historyError ? { label: t('common.actions.undo'), run: () => void undoWrites(r.histories) } : undefined,
    )
    return !r.errors.length
  } catch (e) {
    toast((e as Error).message, 'error')
    return false
  }
}

/** Puts files back to how they were before these writes; asks first where they changed again since. */
export async function undoWrites(ids: string[]): Promise<boolean> {
  try {
    const all: TagSaveResult = { files: [], errors: [] }
    for (const id of ids) {
      let r: TagSaveResult
      try {
        r = await tagsApi.undo(id)
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'undoConflict') throw e
        if (!(await confirmDialog(t('tags.history.conflict'), { danger: true, confirmLabel: t('tags.history.undo') }))) return false
        r = await tagsApi.undo(id, true)
      }
      all.files.push(...r.files)
      all.errors.push(...r.errors)
      all.historyError ??= r.historyError
    }
    useDrafts.getState().read(all.files)
    reportSave(all, t('tags.history.undone', { count: all.files.length }))
    return true
  } catch (e) {
    toast((e as Error).message, 'error')
    return false
  }
}
