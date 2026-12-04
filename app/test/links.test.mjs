import { describe, it, expect } from 'vitest'
import { isVideoPage, linksIn } from '../src/links.ts'

describe('links in pasted text', () => {
  it('finds each http link once, without the punctuation around it', () => {
    expect(linksIn('see http://a.test/x.zip, and (https://b.test/y?q=1).\nhttp://a.test/x.zip ftp://no.test/z')).toEqual(['http://a.test/x.zip', 'https://b.test/y?q=1'])
    expect(linksIn('nothing here')).toEqual([])
    expect(linksIn(Array.from({ length: 300 }, (_, i) => `http://a.test/${i}`).join(' '))).toHaveLength(200)
  })
})

describe('pages that show a video', () => {
  it('are told apart from files and ordinary pages', () => {
    for (const u of ['https://www.youtube.com/watch?v=aB', 'HTTPS://YouTu.be/aB-c', 'https://youtube.com/shorts/x', 'https://vimeo.com/123', 'https://x.com/a/status/9', 'https://www.instagram.com/reel/x/']) expect(isVideoPage(u), u).toBe(true)
    for (const u of ['https://www.youtube.com/', 'https://example.com/watch?v=a', 'https://notyoutube.com/watch?v=a', 'https://vimeo.com/file.zip', 'https://youtu.be', 'nonsense']) expect(isVideoPage(u), u).toBe(false)
  })
})
