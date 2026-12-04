import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
const { Queue, due } = createRequire(import.meta.url)('../main/queue.cjs')

// the manager's behaviour the queue relies on, without any network
function fake(...statuses) {
  const m = new EventEmitter()
  const downloads = Object.fromEntries(statuses.map((status, i) => [`d${i}`, { id: `d${i}`, status, created_at: String(i) }]))
  m.store = { data: { downloads } }
  m.get = (id) => downloads[id]
  m.touch = () => m.emit('change')
  m.set = (id, status) => { downloads[id].status = status; m.emit('change') }
  m.resume = (id) => { if (['paused', 'failed'].includes(downloads[id].status)) m.set(id, 'queued') }
  m.pause = (id) => { if (['queued', 'downloading'].includes(downloads[id].status)) m.set(id, 'paused') }
  const q = new Queue(m)
  const seen = { finished: 0 }
  q.on('finished', () => seen.finished++)
  return { m, q, downloads, seen }
}

describe('the queue', () => {
  it('keeps a download for later, starts them together and reports the end once', () => {
    const { m, q, downloads, seen } = fake('downloading', 'paused')
    q.add('d0')
    q.add('d1')
    expect(downloads.d0.status).toBe('paused')
    q.start()
    expect([downloads.d0.status, downloads.d1.status]).toEqual(['queued', 'queued'])
    m.set('d0', 'completed')
    expect(seen.finished).toBe(0)
    m.set('d1', 'failed')
    m.emit('change')
    expect(seen.finished).toBe(1)
  })
  it('stopping, or pausing by hand, is not finishing', () => {
    for (const how of [(x) => x.q.stop(), (x) => x.m.pause('d1')]) {
      const x = fake('paused', 'paused')
      x.q.add('d0'); x.q.add('d1'); x.q.start()
      x.m.set('d0', 'completed')
      how(x)
      expect(x.downloads.d1.status).toBe('paused')
      expect(x.seen.finished).toBe(0)
    }
  })
  it('waits for downloads outside the queue before saying it is finished', () => {
    const { m, q, seen } = fake('paused', 'downloading')
    q.add('d0'); q.start()
    m.set('d0', 'completed')
    expect(seen.finished).toBe(0)
    m.set('d1', 'completed')
    expect(seen.finished).toBe(1)
  })
})

describe('the clock', () => {
  const days = [0, 1, 2, 3, 4, 5, 6]
  const at = (d, h, m, s = 0) => new Date(2026, 11, d, h, m, s)
  it('fires once when the time passes, also over midnight', () => {
    expect(due(at(3, 1, 59, 50), at(3, 2, 0, 10), '02:00', days)).toBe(true)
    expect(due(at(3, 2, 0, 10), at(3, 2, 0, 30), '02:00', days)).toBe(false)
    expect(due(at(3, 23, 58, 50), at(4, 0, 0, 10), '23:59', days)).toBe(true)
  })
  it('skips other weekdays and times missed long ago', () => {
    expect(due(at(3, 1, 59), at(3, 2, 1), '02:00', [at(4, 0, 0).getDay()])).toBe(false)
    expect(due(at(3, 1, 0), at(3, 6, 0), '02:00', days)).toBe(false)
  })
})
