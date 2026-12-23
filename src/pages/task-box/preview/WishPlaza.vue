<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import AppSheet from '@/components/AppSheet.vue'
import BoxSummary from './BoxSummary.vue'
import { published, type Campaign, type Wish } from './samples'
const props = defineProps<{
  campaign: Campaign
  wishes: Wish[]
  pair: boolean
  opened: boolean
  own?: Wish
  mixed: boolean
}>()
const emit = defineEmits<{ pick: [index: number]; compose: []; hint: [text: string]; home: [] }>()
const query = ref('')
const search = ref('')
const latest = ref(true)
const limited = ref(!props.mixed)
const campus = ref('全部校区')
const turn = ref(0)
const tab = ref(0)
const options = ref(false)
const choices = ['全部校区', '五山', '大学城', '国际校区', '不限']
const results = computed(() => {
  const list = props.wishes
  if (props.pair) return [list[2], list[0]]
  if (tab.value === 2) return props.own ? [props.own] : []
  if (tab.value === 1) return []
  const pool = [list[0], list[3], list[1], list[2], list[4]].filter(
    (w) =>
      (!limited.value || !w.ordinary) &&
      (campus.value === choices[0] || campus.value === w.campus) &&
      (w.title + w.text).includes(search.value),
  )
  if (!latest.value) pool.sort((a, b) => b.likes - a.likes)
  const start = pool.length ? turn.value % pool.length : 0
  return pool.slice(start).concat(pool.slice(0, start))
})
function toggle(isLimited: boolean) {
  limited.value = isLimited
  turn.value = 0
}
function find() {
  search.value = query.value.trim()
  turn.value = 0
}
function reset() {
  campus.value = choices[0]
  query.value = ''
  find()
  toggle(false)
  tab.value = 0
}
function sort() {
  latest.value = !latest.value
  turn.value = 0
}
function choose(n: string) {
  campus.value = n
  options.value = false
  turn.value = 0
}
function next() {
  if (results.value.length < 2) return emit('hint', '暂时没有更多心愿了')
  turn.value++
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
</script>
<template>
  <template v-if="!pair">
    <view class="hero">
      <image class="pavilion" mode="aspectFill" src="/static/illustrations/pavilion.png" />
      <view class="fade" />
      <view class="lead">让每一份期待有回响</view>
      <view class="intro">投一枚心愿，也做一次别人的锦鲤。</view>
    </view>
    <view class="tabs">
      <button
        v-for="(t, i) in ['心愿广场', '还愿墙', '我的心愿']"
        :key="t"
        class="tab"
        :class="{ chosen: tab === i }"
        @click="tab = i"
      >
        {{ t }}
      </button>
    </view>
    <template v-if="!tab">
      <view class="search">
        <view class="input"
          ><AppIcon name="search" :size="26" /><input
            v-model="query"
            type="text"
            class="query-box"
            placeholder="搜索标题或正文"
            placeholder-style="color:#b8c0c7"
            confirm-type="search"
            @confirm="find"
        /></view>
        <button class="chip" @click="find">搜索</button>
        <button class="chip sort" @click="sort">
          {{ latest ? '最新' : '最热' }}<view class="triangle" />
        </button>
      </view>
      <view class="filters">
        <button class="chip" :class="{ active: !limited }" @click="toggle(false)">全部</button>
        <button class="chip" :class="{ active: limited }" @click="toggle(true)">
          {{ campaign.category }}
        </button>
      </view>
      <button class="campus" @click="options = true">{{ campus }} <view class="triangle" /></button>
      <AppSheet v-if="options" title="选择校区" @close="options = false">
        <button
          v-for="n in choices"
          :key="n"
          class="option"
          :class="{ current: campus === n }"
          @click="choose(n)"
        >
          {{ n }}
        </button>
      </AppSheet>
    </template>
  </template>
  <view v-if="!results.length" class="no-match">
    {{ tab === 1 ? '还没有公开的还愿故事' : tab === 2 ? '你还没有发起心愿' : '没有找到相关心愿' }}
    <button class="option current" @click="reset">{{ tab ? '回到心愿广场' : '清除筛选' }}</button>
  </view>
  <view
    v-for="w in results"
    :key="w.title + w.author"
    class="wish"
    role="button"
    @click="emit('pick', wishes.indexOf(w))"
  >
    <view class="top">
      <view class="avatar"
        ><image class="art" mode="aspectFill" src="/static/illustrations/pond.jpg"
      /></view>
      <view class="author"
        ><view>{{ w.author }}</view
        ><view class="by">匿名华工人</view></view
      >
      <text class="tag" :class="{ ordinary: w.ordinary }">{{
        w.ordinary ? '找搭子' : campaign.category
      }}</text>
    </view>
    <view class="wish-title">{{ w.title }}</view>
    <view class="desc">{{ w.text }}</view>
    <view v-if="!w.ordinary" class="mini"
      ><BoxSummary :campaign="campaign" :cards="published(w)" compact :opened="opened"
    /></view>
    <view class="stats">
      <view class="stat"><AppIcon name="pin" :size="21" />{{ w.campus }}</view>
      <view class="stat"
        ><AppIcon name="clock" :size="21" />{{
          w.ordinary ? '长期有效' : '截止 ' + campaign.date
        }}</view
      >
      <view v-if="!w.ordinary" class="stat"
        ><view class="doc" />任务卡 {{ published(w).length }}</view
      >
      <view v-else class="stat"><AppIcon name="heart" :size="21" />点赞 {{ w.likes }}</view>
      <view class="stat"><AppIcon name="eye" :size="21" />{{ w.views }}</view>
    </view>
  </view>
  <view v-if="!pair && !tab" class="floats">
    <button class="another" @click="next"><text class="rotate">⟳</text> 换一批</button>
    <button class="compose" @click="emit('compose')">＋ 发起心愿</button>
  </view>
  <view v-if="pair" class="bottom"
    ><button class="option current" @click="emit('home')">回到首页</button></view
  >
</template>
<style scoped lang="scss">
@use './paper' as p;
.hero {
  position: relative;
  height: 145rpx;
  padding: 5rpx 0 0;
}
.pavilion,
.fade {
  position: absolute;
  right: -16rpx;
  top: 0;
  width: 236rpx;
  height: 135rpx;
  opacity: 0.64;
}
.fade {
  opacity: 1;
  background:
    linear-gradient(90deg, #fefdf9, transparent 56%),
    linear-gradient(0deg, #fefdf9 7%, transparent 32%);
}
.lead,
.intro {
  position: relative;
}
.lead {
  font-size: 40rpx;
  line-height: 56rpx;
  font-weight: 750;
}
.intro {
  font-size: 23rpx;
  line-height: 38rpx;
  color: #8c969e;
  margin-top: 5rpx;
}
.tabs {
  display: flex;
  margin: 0 -31rpx 24rpx;
  padding: 0 27rpx;
  height: 81rpx;
  border-bottom: 2rpx solid #eee9e1;
}
.tab,
.chip,
.campus,
.option,
.another,
.compose {
  @include p.action;
}
.tab {
  flex: 1;
  font-size: 27rpx;
  color: #828e97;
  position: relative;
}
.chosen {
  color: #222a32;
  font-weight: 700;
}
.chosen::before {
  content: '';
  position: absolute;
  bottom: -2rpx;
  width: 52rpx;
  height: 5rpx;
  border-radius: 6rpx;
  background: #d65f47;
}
.search,
.filters,
.top,
.stats,
.stat,
.input {
  display: flex;
  align-items: center;
}
.search {
  gap: 16rpx;
}
.input,
.chip,
.campus {
  height: 72rpx;
  border: 2rpx solid #ece2d6;
  background: #fff;
  border-radius: 20rpx;
  font-size: 24rpx;
  padding: 0 23rpx;
  gap: 13rpx;
  color: #606e78;
}
.input {
  flex: 1;
  min-width: 0;
}

.query-box {
  flex: 1;
  min-width: 0;
  font: inherit;
  height: 60rpx;
  color: #344454;
}
.sort {
  padding: 0 19rpx;
}
.triangle {
  border-top: 8rpx solid;
  border-left: 5rpx solid transparent;
  border-right: 5rpx solid transparent;
}
.filters {
  margin: 18rpx 0 30rpx;
  gap: 14rpx;
}
.filters .chip {
  height: 63rpx;
  border-radius: 18rpx;
}
.active {
  color: white;
  background: #ad4a37;
  border-color: #ad4a37;
  font-weight: 700;
}
.campus {
  justify-content: flex-start;
  width: 100%;
  height: 78rpx;
  font-size: 25rpx;
  color: #505b64;
  margin-bottom: 26rpx;
}
.campus .triangle {
  color: #b8c0c7;
}
.wish {
  @include p.surface;
  padding: 28rpx 30rpx 27rpx;
  margin-bottom: 24rpx;
}
.top {
  gap: 18rpx;
  min-height: 81rpx;
}
.avatar {
  height: 68rpx;
  width: 68rpx;
  border-radius: 50%;
  position: relative;
  overflow: hidden;
}
.art {
  position: absolute;
  right: -6%;
  top: 0;
  width: 218%;
  height: 102%;
  opacity: 0.68;
  filter: saturate(0.57);
}
.author {
  flex: 1;
  font-weight: 700;
  font-size: 28rpx;
  line-height: 38rpx;
}
.by,
.stats {
  font-weight: 400;
  color: #a5afb8;
  font-size: 21rpx;
  line-height: 32rpx;
}
.by {
  margin-top: 8rpx;
}
.tag {
  font-size: 20rpx;
  color: #ce5037;
  padding: 6rpx 16rpx;
  border-radius: 16rpx;
  background: #fbf0ea;
}
.ordinary {
  background: #edf5f2;
  color: #41846f;
}
.wish-title {
  font-size: 32rpx;
  font-weight: 750;
  line-height: 46rpx;
  margin: 22rpx 0 9rpx;
  word-break: break-all;
}
.desc {
  font-size: 25rpx;
  line-height: 40rpx;
  color: #707a82;
  display: -webkit-box;
  overflow: hidden;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow-wrap: anywhere;
}
.mini {
  margin-top: 21rpx;
}
.stats {
  margin-top: 22rpx;
  border-top: 2rpx solid #f2ede7;
  padding-top: 18rpx;
  gap: 25rpx;
  flex-wrap: wrap;
}
.stat {
  gap: 7rpx;
}
.doc {
  width: 17rpx;
  height: 17rpx;
  border: 2rpx solid;
  border-radius: 3rpx;
  position: relative;
}
.doc::before,
.doc::after {
  content: '';
  position: absolute;
  top: 3rpx;
  left: 2rpx;
  width: 9rpx;
  border-top: 1.5rpx solid;
}
.doc::after {
  top: 7rpx;
  width: 6rpx;
}
.floats {
  position: fixed;
  bottom: calc(22rpx + env(safe-area-inset-bottom));
  right: 31rpx;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 18rpx;
  z-index: 1;
}
.another,
.compose {
  border-radius: 50rpx;
  box-shadow: 0 9rpx 28rpx #55311b20;
}
.another {
  height: 65rpx;
  font-size: 23rpx;
  gap: 9rpx;
  padding: 0 26rpx;
  color: #64717a;
  background: #fff;
  border: 2rpx solid #eee5da;
}
.rotate {
  font-size: 31rpx;
}
.compose {
  height: 79rpx;
  font-weight: 700;
  font-size: 26rpx;
  background: #d16349;
  color: #fff;
  padding: 0 33rpx;
}
.option {
  min-height: 88rpx;
  width: 100%;
  font-size: 28rpx;
}
.current {
  color: #b34a31;
  font-weight: 650;
}
.no-match,
.bottom {
  text-align: center;
  color: #968374;
  margin-top: 38rpx;
}
</style>
