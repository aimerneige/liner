import { afterEach, expect, it, vi } from 'vitest'
import { ApiError, tagsApi, type TagSaveResult } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { useUI } from '../../store/ui'
import { undoWrites } from './saving'

vi.mock('../../components/ConfirmDialog', () => ({ confirmDialog: vi.fn() }))

const undone = (path: string) => ({ files: [{ path, name: path, modTime: '', tags: {} }], errors: [] }) as unknown as TagSaveResult
const kinds = () => useUI.getState().toasts.map((t) => t.kind)

afterEach(() => {
  useUI.setState({ toasts: [] })
  vi.restoreAllMocks()
})

it('undoes several writes and says so once', async () => {
  const undo = vi.spyOn(tagsApi, 'undo').mockImplementation(async (id) => undone(id))
  expect(await undoWrites(['b', 'a'])).toBe(true)
  expect(undo.mock.calls).toEqual([['b'], ['a']])
  expect(kinds()).toEqual(['success'])
})

it('asks before it overwrites files changed since', async () => {
  const undo = vi.spyOn(tagsApi, 'undo').mockImplementation(async (id, force) => {
    if (!force) throw new ApiError(409, 'changed', 'undoConflict')
    return undone(id)
  })
  vi.mocked(confirmDialog).mockResolvedValueOnce(false)
  expect(await undoWrites(['a'])).toBe(false)
  expect(undo.mock.calls).toEqual([['a']])
  vi.mocked(confirmDialog).mockResolvedValueOnce(true)
  expect(await undoWrites(['a'])).toBe(true)
  expect(undo).toHaveBeenLastCalledWith('a', true)
})

it('reports other failures without asking', async () => {
  vi.mocked(confirmDialog).mockClear()
  vi.spyOn(tagsApi, 'undo').mockRejectedValue(new ApiError(500, 'disk full'))
  expect(await undoWrites(['a'])).toBe(false)
  expect(confirmDialog).not.toHaveBeenCalled()
  expect(useUI.getState().toasts).toMatchObject([{ kind: 'error', text: 'disk full' }])
})
