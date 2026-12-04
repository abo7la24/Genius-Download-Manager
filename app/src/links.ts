// The http and https addresses in a piece of text, each once, at most 200.
export const linksIn = (text: string): string[] =>
  [...new Set((text.match(/https?:\/\/[^\s<>"'`]+/gi) ?? []).map((u) => u.replace(/[.,;:!?)\]}]+$/, '')))].slice(0, 200)

// The address of a page that shows a video, on the best known sites: downloading it as a file would only save the page.
const VIDEO_PAGES = [
  /^(www\.|m\.|music\.)?youtube\.com\/(watch\?|shorts\/|live\/)/, /^youtu\.be\/[\w-]+/,
  /^(www\.)?vimeo\.com\/\d+/, /^(www\.)?dailymotion\.com\/video\//, /^(www\.|vm\.|vt\.)?tiktok\.com\/(@[^/]+\/video\/|\w+\/?$)/,
  /^(www\.|m\.)?facebook\.com\/(watch|reel\/|share\/[rv]\/|[^/]+\/videos\/)/, /^fb\.watch\//,
  /^(www\.)?instagram\.com\/(p|reel|reels|tv)\//, /^(www\.|mobile\.)?(twitter|x)\.com\/[^/]+\/status\/\d+/,
]
export const isVideoPage = (url: string) => {
  const rest = url.trim().replace(/^https?:\/\//i, '')
  const slash = rest.indexOf('/')
  const page = rest.slice(0, slash).toLowerCase() + rest.slice(slash) // only the site name ignores capitals
  return slash > 0 && VIDEO_PAGES.some((p) => p.test(page))
}
