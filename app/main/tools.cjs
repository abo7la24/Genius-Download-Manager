// The two helper programs behind video and audio downloads: yt-dlp (reads the page, lists the qualities, fetches the streams)
// and ffmpeg (joins picture and sound, converts to MP3). For YouTube, yt-dlp also needs Deno, a program that runs
// JavaScript. None of them is shipped inside GDM, which keeps the installer small.
// They are fetched once, from their own public release pages, and checked against the published checksum before use.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { spawn } = require('child_process')
const { sha256File } = require('./updater.cjs')

const YTDLP_ASSET = 'yt-dlp.exe'
const FFMPEG_ASSET = 'ffmpeg-master-latest-win64-gpl.zip' // this publisher stopped making the lgpl build
const DENO_ASSET = 'deno-x86_64-pc-windows-msvc.zip'

const isYoutube = (url) => { try { return /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i.test(new URL(url).hostname) } catch { return false } }

class Tools {
  // base: where releases come from (tests point it at a local server). script: a stand-in for yt-dlp used by tests.
  constructor({ dir, base = 'https://github.com', script = process.env.GDM_YTDLP_SCRIPT } = {}) {
    this.dir = dir
    this.base = base
    this.script = script
    this.installing = null
    this.idleMs = 60000
  }

  ytdlpFile() { return path.join(this.dir, YTDLP_ASSET) }
  ffmpegFile() { return path.join(this.dir, 'ffmpeg.exe') }

  ytdlpCommand() {
    if (this.script) return { cmd: process.execPath, args: [this.script], env: { ELECTRON_RUN_AS_NODE: '1' } }
    return fs.existsSync(this.ytdlpFile()) ? { cmd: this.ytdlpFile(), args: [], env: {} } : null
  }

  ffmpegPath() { return fs.existsSync(this.ffmpegFile()) ? this.ffmpegFile() : null }
  denoFile() { return path.join(this.dir, 'deno.exe') }
  denoPath() { return fs.existsSync(this.denoFile()) ? this.denoFile() : null }

  // the large helpers: where each comes from, and what is taken out of its zip
  zipped(name) {
    return name === 'ffmpeg'
      ? { url: `${this.base}/yt-dlp/FFmpeg-Builds/releases/latest/download`, asset: FFMPEG_ASSET, sums: 'checksums.sha256', member: '*/bin/ffmpeg.exe', exe: this.ffmpegFile() }
      : { url: `${this.base}/denoland/deno/releases/latest/download`, asset: DENO_ASSET, sums: `${DENO_ASSET}.sha256sum`, member: 'deno.exe', exe: this.denoFile() }
  }

  // Carries on from what `dest` already holds. A connection that stays silent for idleMs is given up, keeping what arrived.
  async download(url, dest, onProgress) {
    let got = fs.existsSync(dest) ? fs.statSync(dest).size : 0
    const stop = new AbortController()
    let timer
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), this.idleMs) }
    try {
      wait()
      const res = await fetch(url, { redirect: 'follow', signal: stop.signal, headers: got ? { Range: `bytes=${got}-` } : {} })
      const range = res.headers.get('content-range') || ''
      const complete = got > 0 && res.status === 416 && range === `bytes */${got}` // all of it arrived last time
      const resumed = got > 0 && res.status === 206 && range.startsWith(`bytes ${got}-`)
      if (!complete && !resumed && res.status !== 200) {
        fs.rmSync(dest, { force: true }) // a partial file the server will not continue: start over next time
        throw new Error('refused')
      }
      const hash = crypto.createHash('sha256')
      if (resumed || complete) for await (const chunk of fs.createReadStream(dest)) hash.update(chunk)
      else got = 0
      if (complete) return hash.digest('hex')
      const length = Number(res.headers.get('content-length')) || 0
      const total = length && got + length
      const out = fs.createWriteStream(dest, { flags: resumed ? 'a' : 'w' })
      try {
        for await (const chunk of res.body) {
          wait()
          hash.update(chunk)
          got += chunk.length
          if (!out.write(chunk)) await new Promise((r) => out.once('drain', r))
          if (total && onProgress) onProgress(Math.floor((got / total) * 100))
        }
      } finally {
        await new Promise((r) => out.end(r))
      }
      return hash.digest('hex')
    } catch {
      throw new Error('Could not download the helper.')
    } finally {
      clearTimeout(timer)
    }
  }

  // The release publishes a list of "checksum  file name"; ours must match, or the file is thrown away.
  async expectedSum(sumsUrl, assetName) {
    const res = await fetch(sumsUrl, { redirect: 'follow' })
    if (!res.ok) throw new Error('Could not verify the download.')
    const text = await res.text()
    // Deno publishes what Windows' Get-FileHash prints: "Hash : ..." and "Path : ...\file"
    const hash = /^Hash\s*:\s*([0-9a-f]{64})\s*$/im.exec(text)
    if (hash && /^Path\s*:\s*(.+?)\s*$/im.exec(text)?.[1].endsWith(assetName)) return hash[1].toLowerCase()
    for (const line of text.split(/\r?\n/)) {
      const m = /^([0-9a-f]{64})\s+\*?(.+?)\s*$/i.exec(line)
      if (m && path.basename(m[2]) === assetName) return m[1].toLowerCase()
    }
    throw new Error('Could not verify the download.')
  }

  async fetchVerified(releaseUrl, assetName, sumsName, onProgress) {
    fs.mkdirSync(this.dir, { recursive: true })
    const tmp = path.join(this.dir, assetName + '.download')
    for (;;) {
      const resumed = fs.existsSync(tmp)
      const actual = await this.download(`${releaseUrl}/${assetName}`, tmp, onProgress)
      const expected = await this.expectedSum(`${releaseUrl}/${sumsName}`, assetName)
      if (actual === expected) return { file: tmp, sum: expected }
      fs.rmSync(tmp, { force: true })
      // a newer release may have come out between the two halves: fetch it once more, whole
      if (!resumed) throw new Error('The download did not match its checksum, so it was not used.')
    }
  }

  once(key, fn) { // one install at a time, however many downloads ask
    this.installing ||= {}
    return (this.installing[key] ||= fn().finally(() => { delete this.installing[key] }))
  }

  ensureYtdlp(onProgress) {
    if (this.ytdlpCommand()) return Promise.resolve()
    return this.once('ytdlp', async () => {
      const { file } = await this.fetchVerified(`${this.base}/yt-dlp/yt-dlp/releases/latest/download`, YTDLP_ASSET, 'SHA2-256SUMS', onProgress)
      fs.renameSync(file, this.ytdlpFile())
    })
  }

  ensureFfmpeg(onProgress) { return this.ffmpegPath() ? Promise.resolve() : this.installZipped('ffmpeg', onProgress) }
  ensureDeno(onProgress) { return this.denoPath() || this.script ? Promise.resolve() : this.installZipped('deno', onProgress) }

  // Fetches, checks and unpacks one program. An older copy is only replaced once the new one is ready.
  installZipped(name, onProgress) {
    return this.once(name, async () => {
      const { url, asset, sums, member, exe: target } = this.zipped(name)
      const { file: zip, sum } = await this.fetchVerified(url, asset, sums, onProgress)
      const work = path.join(this.dir, `${name}-unpack`)
      fs.rmSync(work, { recursive: true, force: true })
      fs.mkdirSync(work, { recursive: true })
      try {
        // Windows ships tar, which also reads zip files; only the one program is taken out
        await new Promise((resolve, reject) => {
          // the tar that ships with Windows (it reads zip); another tar earlier on the PATH, such as Git's, may not
          const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
          const p = spawn(fs.existsSync(tar) ? tar : 'tar', ['-xf', zip, '-C', work, member], { windowsHide: true, stdio: 'ignore' })
          p.on('error', reject)
          p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('Could not unpack the helper.'))))
        })
        const exe = path.join(work, ...(member.startsWith('*/') ? [fs.readdirSync(work)[0] || '', ...member.slice(2).split('/')] : [member]))
        if (!fs.existsSync(exe)) throw new Error('Could not unpack the helper.')
        fs.renameSync(exe, target)
        fs.writeFileSync(path.join(this.dir, `${name}.json`), JSON.stringify({ zipSha: sum })) // which build this is, so a newer one can be recognised
      } finally {
        fs.rmSync(work, { recursive: true, force: true })
        fs.rmSync(zip, { force: true })
      }
    })
  }

  run(args, timeout = 60000) {
    return new Promise((resolve) => {
      const cmd = this.ytdlpCommand()
      if (!cmd) return resolve({ code: -1, out: '' })
      const p = spawn(cmd.cmd, [...cmd.args, ...args], { env: { ...process.env, ...cmd.env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      p.stdout.setEncoding('utf8').on('data', (d) => { out += d })
      p.stderr.setEncoding('utf8').on('data', (d) => { out += d })
      const timer = setTimeout(() => p.kill(), timeout)
      p.on('error', () => { clearTimeout(timer); resolve({ code: -1, out }) })
      p.on('close', (code) => { clearTimeout(timer); resolve({ code, out }) })
    })
  }

  async version() { const r = await this.run(['--version'], 15000); return r.code === 0 ? r.out.trim().split(/\r?\n/)[0] : null }

  // Sites change often, so the helpers are kept current: compare what is installed with the checksum published for the
  // newest release, and fetch (and check) the new file only when they differ. A helper that is in use is left for next time.
  async updateHelpers({ ffmpeg = true, busy = false } = {}) {
    if (this.script) return { ytdlp: 'current', ffmpeg: 'current', deno: 'current' } // the test stand-in has nothing to update
    const out = { ytdlp: 'missing', ffmpeg: 'missing', deno: 'missing' }
    const yt = `${this.base}/yt-dlp/yt-dlp/releases/latest/download`
    if (fs.existsSync(this.ytdlpFile())) {
      if ((await sha256File(this.ytdlpFile())) === (await this.expectedSum(`${yt}/SHA2-256SUMS`, YTDLP_ASSET))) out.ytdlp = 'current'
      else if (busy) out.ytdlp = 'busy'
      else {
        const { file } = await this.fetchVerified(yt, YTDLP_ASSET, 'SHA2-256SUMS')
        try { fs.renameSync(file, this.ytdlpFile()); out.ytdlp = 'updated' } catch { fs.rmSync(file, { force: true }); out.ytdlp = 'busy' }
      }
    }
    // `ffmpeg` here means "the large ones too": the conversion helper and Deno
    for (const name of ffmpeg ? ['ffmpeg', 'deno'] : []) {
      const { url, asset, sums, exe } = this.zipped(name)
      if (!fs.existsSync(exe)) continue
      const expected = await this.expectedSum(`${url}/${sums}`, asset)
      let have = null
      try { have = JSON.parse(fs.readFileSync(path.join(this.dir, `${name}.json`), 'utf8')).zipSha } catch { /* installed before builds were recorded */ }
      if (have === expected) out[name] = 'current'
      else if (busy) out[name] = 'busy'
      else { await this.installZipped(name); out[name] = 'updated' }
    }
    return out
  }

  updateYtdlp() { return this.updateHelpers({ ffmpeg: false }) }

  async status() {
    return { ytdlp: { installed: !!this.ytdlpCommand(), version: this.ytdlpCommand() ? await this.version() : null }, ffmpeg: { installed: !!this.ffmpegPath() }, deno: { installed: !!this.denoPath() } }
  }
}

module.exports = { Tools, isYoutube, YTDLP_ASSET, FFMPEG_ASSET, DENO_ASSET }
