import { glyphs, whisperExcerpt } from './whisper-card.ts'
import { withShareCodeImage } from './share-poster.ts'

export type SharePaintItem = {
  kind: 'brand' | 'wish' | 'box' | 'story' | 'whisper' | 'guide'
  name: string
  title: string
  invite: string
  friendTitle?: string
  state?: string
  label?: string
  slogan?: string
  intro?: string
  items?: { name: string; text: string; icon?: string }[]
  meta?: string[]
  reward?: string
  time?: string
  topic?: string
  notice?: string
  excerpt?: string
  help?: string
  hero?: string
  cover?: string
  guide?: string
}

type Surface = {
  width: number
  height: number
  getContext: (kind: '2d') => CanvasRenderingContext2D
  createImage: () => HTMLImageElement
}

declare const wx: {
  createOffscreenCanvas: (options: { type: '2d'; width: number; height: number }) => Surface
  canvasToTempFilePath: (options: {
    canvas: Surface
    destWidth: number
    destHeight: number
    fileType: 'png'
    success: (result: { tempFilePath: string }) => void
    fail: () => void
  }) => void
}

const pond = '/static/illustrations/pond.jpg'
const ink = '#2f302b'
const dim = '#605d53'
const amber = '#ae492e'
const teal = '#24695f'
const sans = '"PingFang SC","Microsoft YaHei",sans-serif'
const song = '"Songti SC","STSong","Noto Serif CJK SC",serif'
const closing = '，。、？！：；）”」'

// 图片仅来自包内或调用方核验后的本地缓存。禁止绘图时另发请求绕开公开版本复核。
function loadImage(surface: Surface, path: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const fail = () => reject(new Error('图片读取失败，请重试。'))
    if (!path || /^https?:\/\/(?!tmp\/|usr\/)/i.test(path)) return fail()
    const image = surface.createImage()
    const timer = setTimeout(fail, 8000)
    image.onload = () => {
      clearTimeout(timer)
      if (image.width > 0 && image.height > 0) resolve(image)
      else fail()
    }
    image.onerror = () => {
      clearTimeout(timer)
      fail()
    }
    image.src = path
  })
}

function exportPng(canvas: Surface) {
  return new Promise<string>((resolve, reject) => {
    let expired = false
    const fail = () => {
      clearTimeout(timer)
      expired = true
      reject(new Error('图片生成失败，请重试。'))
    }
    const timer = setTimeout(fail, 10000)
    wx.canvasToTempFilePath({
      canvas,
      destWidth: canvas.width,
      destHeight: canvas.height,
      fileType: 'png',
      success: ({ tempFilePath }) => {
        clearTimeout(timer)
        if (expired) return removeShareImage(tempFilePath)
        if (tempFilePath) resolve(tempFilePath)
        else fail()
      },
      fail,
    })
  })
}

export function removeShareImage(path: string, displayedCover = false) {
  if (!path) return
  const remove = () => uni.getFileSystemManager?.().unlink({ filePath: path, fail: () => {} })
  // 微信原生卡片不会通知封面读取结束。已展示的封面先解除引用，延后清理，避免 onHide 中断微信读取。
  if (displayedCover) setTimeout(remove, 30000)
  else remove()
}

// 以可见字符为单位分行。标点随前字，末行过短时优先在逗号处重新划分。
export function shareLines(value: string, fits: (value: string) => boolean, limit: number) {
  const rows: string[][] = [[]]
  for (const ch of glyphs(value.trim().replace(/[\t\r\n]+/gu, ' '))) {
    const row = rows[rows.length - 1]!
    if (fits(row.join('') + ch)) row.push(ch)
    else if (rows.length === limit) {
      while (row.length && !fits(row.join('') + '…')) row.pop()
      row.push('…')
      break
    } else if (closing.includes(ch) && row.length > 1) rows.push([row.pop()!, ch])
    else rows.push([ch])
  }
  const [first, last] = rows
  if (rows.length === 2 && last.length <= 3 && !last.includes('…')) {
    const split = first.lastIndexOf('，') + 1
    if (
      split >= first.length * 0.48 &&
      split <= first.length * 0.72 &&
      fits(first.slice(split).join('') + last.join(''))
    )
      last.unshift(...first.splice(split))
    while (first.length > last.length + 1 && fits(first[first.length - 1] + last.join(''))) {
      last.unshift(first.pop()!)
    }
    if (closing.includes(last[0]) && first.length && fits(first[first.length - 1] + last.join('')))
      last.unshift(first.pop()!)
  }
  return rows.map((row) => row.join('')).filter(Boolean)
}

function painter(c: CanvasRenderingContext2D) {
  function txt(
    text: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    weight = 400,
    family = sans,
  ) {
    c.font = weight + ' ' + size + 'px ' + family
    c.fillStyle = color
    c.fillText(text, x, y)
  }
  function lines(
    value: string | undefined,
    x: number,
    y: number,
    width: number,
    size: number,
    gap: number,
    limit: number,
    color = ink,
    weight = 400,
  ) {
    if (!value || width < size) return 0
    c.font = weight + ' ' + size + 'px ' + sans
    const rows = shareLines(value, (s) => c.measureText(s).width <= width, limit)
    rows.forEach((s, i) => txt(s, x, y + gap * i, size, color, weight))
    return rows.length
  }
  function pill(label: string, x: number, y: number, bg: string, fg: string) {
    if (x > 296) return 0
    c.font = '600 13px ' + sans
    const [text] = shareLines(label, (s) => c.measureText(s).width <= 315 - x, 1)
    if (!text) return 0
    const width = c.measureText(text).width + 21
    c.fillStyle = bg
    c.beginPath()
    c.arc(x + 12, y, 12, Math.PI / 2, Math.PI * 1.5)
    c.arc(x + width - 12, y, 12, -Math.PI / 2, Math.PI / 2)
    c.fill()
    txt(text, x + 10, y, 13, fg, 600)
    return width + 7
  }
  return { txt, lines, pill }
}

function picture(
  c: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  focus = 0.5,
) {
  const scale = Math.max(w / image.width, h / image.height)
  const sw = w / scale
  const sh = h / scale
  c.drawImage(image, (image.width - sw) * focus, (image.height - sh) / 2, sw, sh, x, y, w, h)
}

function header(
  c: CanvasRenderingContext2D,
  image: HTMLImageElement,
  height: number,
  paper: string,
  shade: boolean,
) {
  picture(c, image, -12, -9, 384, height + 20, 0.73)
  const veil = c.createLinearGradient(0, height * 0.49, 0, height + 12)
  veil.addColorStop(0, paper + '00')
  veil.addColorStop(1, paper)
  c.fillStyle = veil
  c.fillRect(0, height * 0.49, 360, height * 0.51 + 15)
  if (shade) {
    const tint = c.createLinearGradient(0, 0, 245, 0)
    tint.addColorStop(0, paper)
    tint.addColorStop(1, paper + '00')
    c.fillStyle = tint
    c.fillRect(0, 0, 245, height + 12)
  }
}

type Pen = ReturnType<typeof painter>
function brandText({ txt, lines }: Pen, d: SharePaintItem, tall: boolean) {
  txt('鲤愿池', 23, 65, 40, '#792e20', 800, song)
  lines(d.slogan, 25, 113, 167, 16, 24, 2, '#774735', 650)
  if (!tall) {
    lines(d.intro, 25, 204, 309, 16, 24, 3, ink, 500)
    return
  }
  const count = lines(d.intro, 25, 192, 310, 15, 22, 3, dim)
  const items = (d.items ?? []).slice(0, 4)
  const start = 192 + 22 * count + 15
  const step = Math.min(52, (413 - start) / Math.max(1, items.length))
  items.forEach((entry, i) => {
    const y = start + i * step
    txt('0' + (i + 1), 25, y, 14, i % 2 ? teal : amber, 700, song)
    txt(entry.name, 55, y, 15, ink, 700)
    lines(entry.text, 128, y, 207, 12, 16, 2, dim)
  })
}

function wishText(
  { lines, pill }: Pen,
  d: SharePaintItem,
  tall: boolean,
  y: number,
  accent: string,
) {
  const story = d.kind === 'story'
  let x = 24
  for (const tag of d.meta ?? []) x += pill(tag, x, y, story ? '#deefe9' : '#f8e9db', accent)
  lines(d.topic, x + 2, y, 334 - x, 14, 0, 1, teal, 600)
  if (!tall) {
    lines(story ? '来看心愿的后续' : d.time || d.invite, 24, 247, 312, 16, 0, 1, accent, 650)
    return
  }
  const top = y + (x > 24 || d.topic ? 39 : 0)
  if (d.excerpt) lines(d.excerpt, 24, top, 312, 16, 25, story ? 5 : 4, dim)
  else
    lines(
      story
        ? '心愿后来怎么样了？扫码读一读愿主亲自写下的后续。'
        : '扫码读完整心愿。想帮忙的话，在详情页点「我来应愿」，写下你的想法。',
      24,
      top,
      310,
      16,
      26,
      3,
      dim,
    )
  if (!story && d.reward) lines('报答  ·  ' + d.reward, 24, 380, 312, 14, 0, 1, dim, 600)
  lines(d.time, 24, 405, 312, 15, 0, 1, accent, 650)
}

function contentText(pen: Pen, d: SharePaintItem, tall: boolean, y: number, accent: string) {
  if (d.kind === 'box') {
    pen.lines(d.time, 24, y, 312, tall ? 18 : 16, 0, 1, accent, 700)
    if (tall) pen.lines(d.help, 24, y + 46, 312, 16, 27, 4, dim)
    else pen.lines(d.invite, 24, 249, 312, 17, 0, 1, ink, 650)
  } else if (d.kind === 'whisper') {
    pen.lines(
      whisperExcerpt(d.excerpt || ''),
      24,
      y,
      312,
      tall ? 16 : 14,
      tall ? 25 : 21,
      tall ? 4 : 3,
      dim,
    )
    pen.lines(d.notice, 24, tall ? 344 : 266, 312, 13, 0, 1, '#8c5c10', 600)
    if (tall) pen.lines(d.help, 24, 375, 312, 14, 21, 2, teal, 600)
  } else if (d.kind === 'guide') {
    pen.pill(d.meta?.[0] || '校园攻略', 24, y, '#f9ede2', amber)
    pen.lines(d.help, 24, y + 46, 310, 16, 26, 3, dim)
  } else {
    wishText(pen, d, tall, y, accent)
  }
}

function footer(
  c: CanvasRenderingContext2D,
  pen: Pen,
  d: SharePaintItem,
  accent: string,
  code: HTMLImageElement,
) {
  c.strokeStyle = '#d7cbb9'
  c.setLineDash([3, 4])
  c.beginPath()
  c.moveTo(24, 428)
  c.lineTo(336, 428)
  c.stroke()
  pen.lines(d.invite, 24, 471, 212, 19, 0, 1, accent, 700)
  pen.txt('微信扫码或长按识别小程序码', 24, 502, 13, dim, 500)
  c.fillStyle = '#ffffff'
  c.fillRect(246, 439, 90, 90)
  c.drawImage(code, 246, 439, 90, 90)
}

// 封面和海报各用一张离屏画布，避免两次异步导出互相覆盖。海报必须在真码解码成功后才导出。
async function render(d: SharePaintItem, codePath?: string) {
  if (typeof wx === 'undefined' || !wx.createOffscreenCanvas)
    throw new Error('请在支持图片生成的微信版本中操作。')
  const tall = codePath !== undefined
  const canvas = wx.createOffscreenCanvas({ type: '2d', width: 1080, height: tall ? 1620 : 864 })
  const c = canvas.getContext('2d')
  c.scale(3, 3)
  c.textBaseline = 'middle'
  const pen = painter(c)
  const guide = d.kind === 'guide'
  const brand = d.kind === 'brand' || (guide && !tall && !d.guide)
  const green = d.kind === 'story' || d.kind === 'whisper'
  const accent = green ? teal : amber
  const paper = green ? '#f3f9f4' : '#fffbf4'
  const head = brand ? (tall ? 187 : 185) : tall ? 143 : 105
  c.fillStyle = paper
  c.fillRect(0, 0, 360, 540)
  if (guide && !tall && d.guide) {
    picture(c, await loadImage(canvas, d.guide), 0, 0, 360, 288)
    return exportPng(canvas)
  }
  if (d.kind === 'box') {
    const name = d.state === 'opened' ? 'share-open-box.png' : 'share-box.png'
    const art = await loadImage(canvas, '/static/illustrations/' + name)
    c.drawImage(art, 176, -3, head * 1.27, head * 1.05)
  } else {
    // 运营主图只用于品牌与攻略缺图回退，其他内容图保持与管理端预览一致。
    const source = (guide && d.guide) || ((brand || guide) && (tall ? d.hero : d.cover)) || pond
    const photo = await loadImage(canvas, source)
    header(c, photo, head, paper, source !== pond || (guide && !brand))
  }
  if (brand) brandText(pen, d, tall)
  else {
    pen.txt('鲤愿池', 23, 30, 17, accent, 800, song)
    c.fillStyle = accent
    c.beginPath()
    c.arc(25, 51, 1, Math.PI / 2, Math.PI * 1.5)
    c.arc(43, 51, 1, -Math.PI / 2, Math.PI / 2)
    c.fill()
    pen.txt(d.name, 23, head - 20, tall ? 29 : 24, accent, 800, song)
    const start = tall ? 163 : 128
    const rows = pen.lines(d.title, 23, start, 314, tall ? 24 : 22, tall ? 33 : 29, 2, ink, 750)
    const y = start + Math.max(0, rows - 1) * (tall ? 33 : 29) + (tall ? 40 : 36)
    contentText(pen, d, tall, y, accent)
  }
  if (codePath !== undefined) {
    const code = await loadImage(canvas, codePath)
    if (code.width !== code.height) throw new Error('小程序码暂不可用，请重试。')
    footer(c, pen, d, accent, code)
  }
  return exportPng(canvas)
}

export function paintShareCover(item: SharePaintItem) {
  return render(item)
}

let serial = 0
export function paintSharePoster(item: SharePaintItem, code: string) {
  return withShareCodeImage(code, 'share-poster-' + ++serial, (path) => render(item, path))
}
