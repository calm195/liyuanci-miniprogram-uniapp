import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, mergeConfig } from 'vite'
import app from '../vite.config.mts'

// 仅供本机微信开发者工具演示，沿用首页注册和分享壳，普通构建中不导入原型。
export default defineConfig(() => {
  if (process.env.NODE_ENV !== 'development' || process.env.VITE_USE_MOCK !== 'true')
    throw new Error('任务盒预览只允许使用本地开发模式与样例数据')
  return mergeConfig(app, {
    plugins: [
      {
        name: 'task-box-preview',
        enforce: 'pre',
        load(id: string) {
          if (id !== resolve('src/pages/index/index.vue')) return
          const file = resolve('src/pages/task-box/preview/Weixin.vue')
          this.addWatchFile(file)
          return readFileSync(file, 'utf8')
        },
      },
    ],
  })
})
