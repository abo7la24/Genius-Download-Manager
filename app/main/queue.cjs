// One queue of downloads kept for later: started and stopped together, by hand or by the clock.
const { EventEmitter } = require('events')

const busy = (d) => d.status === 'downloading' || d.status === 'queued'
const open = (d) => d.status !== 'completed' && d.status !== 'cancelled'

// Did the time "HH:MM" (on one of these weekdays, 0 = Sunday) pass between the last look and now?
// A time missed by more than ten minutes (the computer was asleep) is not acted on late.
function due(prev, now, hhmm, days) {
  const [h, m] = String(hhmm).split(':').map(Number)
  return [0, 1].some((back) => {
    const at = new Date(now)
    at.setDate(at.getDate() - back)
    at.setHours(h, m, 0, 0)
    return at > prev && at <= now && now - at < 600000 && days.includes(at.getDay())
  })
}

// Events: 'running' (true or false), and 'finished' when a run ends by itself with nothing else left to download.
class Queue extends EventEmitter {
  constructor(manager) {
    super()
    this.manager = manager
    this.run = null // ids of the downloads of the run in progress
    manager.on('change', () => this.check())
  }

  all() { return Object.values(this.manager.store.data.downloads) }

  add(id) {
    const d = this.manager.get(id)
    if (!open(d)) return
    d.queue = true
    if (this.run) {
      this.run.add(id)
      this.manager.resume(id)
    } else this.manager.pause(id)
    this.manager.touch(d)
  }

  remove(id) {
    const d = this.manager.get(id)
    d.queue = false
    this.run?.delete(id)
    this.manager.touch(d)
  }

  start() {
    const items = this.all().filter((d) => d.queue && open(d)).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
    if (!items.length) return
    this.run = new Set(items.map((d) => d.id))
    this.emit('running', true)
    for (const d of items) this.manager.resume(d.id)
    this.check()
  }

  stop() {
    this.end() // first, so that pausing is not taken for finishing
    // the waiting ones first: pausing a running one would start the next in line
    const items = this.all().filter((d) => d.queue && busy(d)).sort((a) => (a.status === 'queued' ? -1 : 1))
    for (const d of items) this.manager.pause(d.id)
  }

  end() {
    if (!this.run) return
    this.run = null
    this.emit('running', false)
  }

  check() {
    if (!this.run || this.all().some(busy)) return
    const mine = this.all().filter((d) => this.run.has(d.id))
    // paused by the user is not finished: only done or failed downloads, and at least one done
    const finished = mine.some((d) => d.status === 'completed') && mine.every((d) => d.status === 'completed' || d.status === 'failed')
    this.end()
    if (finished) this.emit('finished')
  }
}

module.exports = { Queue, due }
