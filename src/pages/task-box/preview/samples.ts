// 所有样例都留在预览页内，切换场景重建，不读账号或真实任务。
export const scenes = [
  ['home', '首页 · 未发起'],
  ['progress', '首页 · 已发起'],
  ['empty', '空盒与分享'],
  ['pair', '广场 · 空盒与有卡'],
  ['sealed', '封存列表'],
  ['owner', '愿主详情'],
  ['plaza', '心愿广场'],
  ['mixed', '广场 · 混流'],
  ['visitor', '朋友来访'],
  ['hang', '挂一张卡'],
  ['opened', '到期开盒'],
  ['long', '长文与长称呼'],
  ['loading', '进度加载中'],
  ['failed', '进度读取失败'],
] as const
export type Scene = (typeof scenes)[number][0]
// 两期均为本地样例。页面只读选中的期次，文档里的节日措辞不参与通用文案兜底。
function example(input: {
  name: string
  category: string
  topic: string
  cardName: string
  started: string
  opens: string
  now: string
  occasion?: string
  introduction: string
  greeting: string
  title: string
  text: string
  secondTitle: string
  secondText: string
  lastTitle: string
}) {
  const [date, time] = input.opens.split(' ')
  const short = (day: string) => day.split('-').slice(1).map(Number).join('.')
  const period = short(input.started) + ' - ' + short(date)
  const [month, day] = short(date).split('.')
  const dayLabel = month + ' 月 ' + day + ' 日'
  const opensAt = Date.parse(date + 'T' + time + ':00+08:00')
  return {
    ...input,
    period,
    date,
    shortDate: short(date),
    dotted: date.replace(/-/g, '.'),
    at: date.replace(/-/g, '.') + ' ' + time,
    when: input.occasion || dayLabel + ' ' + time + ' ',
    dayLabel: input.occasion ? dayLabel : dayLabel + ' ' + time + ' ',
    published: input.started + ' 08:00',
    remaining: (opensAt - Date.parse(input.now)) / 1000,
  }
}
export const campaigns = {
  regular: example({
    name: '我的任务盒',
    category: '校园生活',
    topic: '#给我一道小任务',
    cardName: '任务卡',
    started: '2026-05-11',
    opens: '2026-05-18 20:00',
    now: '2026-05-11T09:41:21+08:00',
    introduction: '邀请同学给你出一道小任务，给日常添点新鲜感。',
    greeting: '任务盒已开启',
    title: '请给平常的一周加一点新鲜感',
    text: '最近每天都在宿舍、教室和食堂之间打转。想试一件没做过的小事，最好在校园里就能完成。',
    secondTitle: '想认真吃早饭，也想少熬一点夜',
    secondText: '想从小事开始改变作息。你有什么容易坚持的好习惯吗？',
    lastTitle: '想发现校园里没去过的角落',
  }),
  newyear: example({
    name: '我的 2027 任务盒',
    category: '新年限定',
    topic: '#我的2027任务盒',
    cardName: '新年任务卡',
    started: '2026-12-21',
    opens: '2027-01-01 00:00',
    now: '2026-12-21T09:41:21+08:00',
    occasion: '元旦',
    introduction: '让陌生华工人给 2027 的你出一道小题，',
    greeting: '新年快乐',
    title: '请给 2027 的我出一道题',
    text: '我想多走出舒适区，但别让我社死、别花太多钱。元旦我会认真拆开每一张卡。',
    secondTitle: '2027 想认真吃早饭，也想少熬一点夜',
    secondText:
      '去年立的 flag 倒了一半，今年想从小事开始。可以给我出一道很小很小的题，别太贵也别太丢人。',
    lastTitle: '在新年尝试一个小小的改变',
  }),
}
export type Campaign = (typeof campaigns)[keyof typeof campaigns]

export const kinds = [
  { name: '去看点新的', color: '#ce8d56', hint: '去另一座校区，找一棵你最喜欢的树。' },
  { name: '好好照顾自己', color: '#6f9d73', hint: '给自己做一顿热乎乎的早餐。' },
  { name: '给你一点好运', color: '#cca554', hint: '把一件走运的小事记下来，留给不开心的那天。' },
  { name: '学点新东西', color: '#6e90d0', hint: '和室友学一句家乡话。' },
  { name: '试一次没试过的', color: '#8b7ac2', hint: '去参加一次从没试过的社团体验课。' },
]
export const identities = [
  ['完全匿名', '小鲤鱼aB1234'],
  ['半匿名', '小满'],
  ['悄悄话昵称', '榕树下的风'],
]
export interface Card {
  kind: number
  name: string
  text: string
  sender?: 'friend' | 'self'
  pending?: boolean
  done?: boolean
}
export interface Wish {
  title: string
  author: string
  text: string
  campus: string
  likes: number
  views: number
  list: Card[]
  ordinary?: boolean
  liked?: boolean
  saved?: boolean
}

export function samples(campaign: Campaign): Wish[] {
  const cards: Card[] = ['匿名同学', '阿柚', '匿名同学', '小胖', '匿名同学', '匿名同学'].map(
    (name, i) => ({
      name,
      kind: i % 5,
      text: kinds[i]?.hint || '找一张能看见晚霞的校园长椅。',
      done: i < 2,
    }),
  )
  const main = {
    author: 'momo',
    title: campaign.title,
    text: campaign.text,
    campus: '不限',
    likes: 8,
    views: 48,
    list: cards,
  }
  return [
    main,
    {
      ...main,
      title: campaign.secondTitle,
      author: '阿柚',
      text: campaign.secondText,
      campus: '五山',
      likes: 12,
      views: 36,
      list: cards.slice(1, 4).map((c) => ({ ...c })),
    },
    {
      ...main,
      title: '新的心愿',
      text: '这是心愿鬼鬼鬼鬼鬼鬼鬼鬼鬼鬼鬼鬼',
      views: 1,
      likes: 0,
      list: [],
    },
    {
      ...main,
      ordinary: true,
      author: '阿圆',
      title: '想找个一起练口语的搭子',
      text: '每周在湖边散两次步，聊聊各自喜欢的书。',
      campus: '大学城',
      likes: 5,
      views: 23,
      list: [],
    },
    {
      ...main,
      title: campaign.lastTitle,
      author: '橘子汽水',
      text: '希望能在南湖边遇见更多有意思的人。',
      campus: '国际校区',
      likes: 2,
      views: 17,
      list: [],
    },
  ]
}
export function published(wish: Wish) {
  return wish.list.filter((c) => !c.pending)
}
export function progress(cards: Card[], opened: boolean) {
  if (!opened) return '已挂 ' + cards.length + ' 张卡'
  return cards.length
    ? '已完成 ' + cards.filter((c) => c.done).length + ' / ' + cards.length
    : '已开盒 · 暂无任务卡'
}
