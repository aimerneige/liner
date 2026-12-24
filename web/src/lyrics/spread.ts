/** songs one LLM works on at once, like the server's own limit (llm.PerModel) */
export const PER_MODEL = 3

/**
 * Shares the items out among the workers, at most `limit` at once each: every
 * item goes to the worker with the most room. One that `retry` allows after an
 * error goes to another worker, and is settled with the error once all of them
 * failed. After `stopped` nothing more is started.
 */
export function spread<T, W>(items: readonly T[], workers: readonly W[], limit: number, { run, settled, retry = () => false, stopped = () => false }: {
  run: (item: T, worker: W) => Promise<void>
  settled: (item: T, error?: unknown) => void
  retry?: (error: unknown) => boolean
  stopped?: () => boolean
}): Promise<void> {
  const waiting = items.map((item) => ({ item, failed: new Set<W>() }))
  const busy = new Map(workers.map((w) => [w, 0]))
  let running = 0
  return new Promise((done) => {
    const start = async (job: (typeof waiting)[number], worker: W) => {
      running++
      busy.set(worker, busy.get(worker)! + 1)
      try {
        await run(job.item, worker)
        settled(job.item)
      } catch (e) {
        job.failed.add(worker)
        if (retry(e) && !stopped() && job.failed.size < busy.size) waiting.unshift(job)
        else settled(job.item, e)
      }
      running--
      busy.set(worker, busy.get(worker)! - 1)
      next()
    }
    const next = () => {
      for (let i = 0; i < waiting.length && !stopped(); ) {
        const free = [...busy.keys()].filter((w) => busy.get(w)! < limit && !waiting[i].failed.has(w))
        if (free.length) void start(waiting.splice(i, 1)[0], free.reduce((a, b) => (busy.get(b)! < busy.get(a)! ? b : a)))
        else i++
      }
      if (!running) done()
    }
    next()
  })
}
