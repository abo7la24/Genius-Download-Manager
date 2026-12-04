// The test browser talks to whatever listens on the bridge port. If that is the installed GDM,
// the tests add their downloads to the user's own list and folder: so do not start at all.
import net from 'node:net'

export default () => new Promise((resolve, reject) => {
  const s = net.connect(17689, '127.0.0.1')
  s.on('connect', () => { s.destroy(); reject(new Error('Close Genius Download Manager first: it holds port 17689, and the tests would reach it.')) })
  s.on('error', () => resolve())
})
