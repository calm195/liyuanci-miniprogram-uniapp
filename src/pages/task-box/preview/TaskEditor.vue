<script setup lang="ts">
import { ref } from 'vue'
import { kinds, identities, type Campaign, type Card } from './samples'
import AppSheet from '@/components/AppSheet.vue'
const props = defineProps<{
  campaign: Campaign
  start: boolean
  title: string
  editing?: Card
  free: number
}>()
const emit = defineEmits<{ back: []; submit: [title: string, card: Card] }>()
const headline = ref(props.campaign.title)
const draft = ref(props.start ? props.campaign.text : (props.editing?.text ?? ''))
const kind = ref(props.editing?.kind ?? 0)
const who = ref(0)
const confirm = ref(false)
function submit() {
  confirm.value = false
  emit('submit', headline.value.trim(), {
    kind: kind.value,
    name: props.start
      ? who.value
        ? '匿名华工人'
        : 'momo'
      : (props.editing?.name ?? identities[who.value][1]),
    text: draft.value.trim(),
    pending: true,
  })
}
</script>
<template>
  <view class="editor-paper">
    <view class="banner">
      <view class="stamp"
        >✦ {{ campaign.category }} ·
        {{ start ? '发起任务盒' : editing ? '修改任务卡' : '投递任务卡' }}</view
      >
      <view class="editor-title">{{ start ? campaign.name : title }}</view>
      <view class="date">{{ campaign.at }} 统一开启</view>
    </view>
    <view class="fields">
      <template v-if="start"
        ><input v-model="headline" class="headline" placeholder="给心愿起一个标题" :maxlength="50"
      /></template>
      <template v-else>
        <view class="line"
          ><view class="label">选一类任务卡</view
          ><text>{{ editing ? '改稿不占新名额' : '还可投 ' + free + ' 张' }}</text></view
        >
        <view class="choices">
          <button
            v-for="(c, i) in kinds"
            :key="c.name"
            class="option"
            :disabled="!!editing"
            :class="{ on: i === kind }"
            :style="{ borderColor: i === kind ? c.color : '' }"
            @click="kind = i"
          >
            <view class="ticket" :style="{ backgroundColor: c.color }"><view class="tear" /></view
            >{{ c.name }}
          </button>
        </view>
      </template>
      <view class="line"
        ><view class="label">{{ start ? '想对大家说' : '任务内容' }}</view>
        <button v-if="!start && !editing" class="example" @click="draft = kinds[kind].hint">
          填入示例
        </button>
      </view>
      <textarea
        v-model="draft"
        class="writing"
        :maxlength="500"
        :placeholder="start ? '写下你的期待和边界' : kinds[kind].hint"
      />
      <view class="count">{{ draft.length }} / 500</view>
    </view>
  </view>
  <view class="editor-paper fields">
    <view class="label">{{ start ? '身份展示' : '公开署名' }}</view>
    <view v-if="editing" class="caption"
      >沿用原类别与署名「{{ editing.name }}」。重新审核期间，原卡面会暂时隐藏。</view
    >
    <view v-else class="names">
      <button
        v-for="(id, i) in start
          ? [
              ['公开署名', 'momo'],
              ['半匿名', '发布后生成'],
            ]
          : identities"
        :key="id[0]"
        class="identity"
        :class="{ selected: who === i }"
        @click="who = i"
      >
        <text>{{ id[0] }}</text
        ><text class="name">{{ id[1] }}</text>
      </button>
    </view>
  </view>
  <view class="actions">
    <button class="main secondary" @click="emit('back')">返回</button>
    <button
      class="main"
      :disabled="!draft.trim() || (start && !headline.trim())"
      @click="confirm = true"
    >
      {{ start ? '提交审核' : editing ? '重新送审' : '确认投递' }}
    </button>
  </view>
  <AppSheet
    v-if="confirm"
    :title="start ? '确认发起任务盒' : '确认公开范围'"
    @close="confirm = false"
  >
    <view v-if="start" class="caption">本期只能发起一个任务盒。发布后，大家就能给你挂卡了。</view>
    <view v-else class="caption"
      >审核通过后，读者会看到「{{ kinds[kind].name }}」和称呼「{{
        editing?.name || identities[who][1]
      }}」，不显示头像。固定称呼可跨帖辨认。开盒前，只有你能在本人记录里回看正文，授权人员可审核内容。</view
    >
    <button class="main" @click="submit">{{ start ? '确认发起' : '确认并提交' }}</button>
  </AppSheet>
</template>
<style scoped lang="scss">
@use './paper' as p;
.editor-paper {
  @include p.surface;
  overflow: hidden;
  margin-bottom: 24rpx;
}
.banner {
  @include p.cream;
  border: none;
  padding: 32rpx;
}
.stamp,
.date,
.caption,
.line,
.count {
  color: #a17b5f;
  font-size: 23rpx;
}
.editor-title {
  color: #843524;
  font-size: 33rpx;
  line-height: 1.4;
  font-weight: 700;
  margin: 16rpx 0 8rpx;
  overflow-wrap: anywhere;
}
.fields {
  padding: 30rpx;
}
.line {
  @include p.row;
}
.label,
.headline {
  font-weight: 700;
  color: #222a32;
  font-size: 28rpx;
}
.headline {
  font-size: 32rpx;
  padding: 4rpx 0 24rpx;
  height: 78rpx;
  border-bottom: 2rpx solid #eee9e1;
  margin-bottom: 26rpx;
}
.choices,
.names,
.actions {
  display: flex;
  gap: 14rpx;
}
.choices {
  flex-wrap: wrap;
  margin: 20rpx 0 32rpx;
}
.option,
.identity {
  @include p.action;
  gap: 13rpx;
  min-height: 76rpx;
  border: 2rpx solid #eee7de;
  border-radius: 18rpx;
  font-size: 24rpx;
  flex: 1;
  flex-basis: 46%;
}
.option {
  justify-content: flex-start;
  padding: 0 17rpx;
}
.option.on {
  font-weight: 700;
  background: #fdfaf5;
}
.ticket {
  width: 27rpx;
  height: 38rpx;
  transform: rotate(-6deg);
  border-radius: 6rpx;
}
.tear {
  margin: 13rpx 5rpx 0;
  border-top: 2rpx dashed #ffffffbd;
}
.identity {
  flex-direction: column;
  gap: 6rpx;
  min-height: 108rpx;
  font-weight: 650;
  flex-basis: 0;
}
.name {
  font-size: 20rpx;
  font-weight: 400;
}
.selected {
  background: #fdf3ea;
  color: #ab482e;
  border-color: #bf5b42;
}
.example {
  @include p.action;
  color: #b34a31;
  min-height: 56rpx;
}
.writing {
  margin: 15rpx 0;
  height: 166rpx;
  width: 100%;
  line-height: 1.65;
  font-size: 27rpx;
}
.count {
  text-align: right;
  color: #939da6;
}
.names {
  margin-top: 20rpx;
}
.main {
  @include p.main;
}
.secondary {
  width: 43%;
  background: #f4ece4;
  color: #97563c;
}
.caption {
  font-size: 26rpx;
  margin: 24rpx 0 36rpx;
  line-height: 1.7;
  color: #685648;
}
</style>
