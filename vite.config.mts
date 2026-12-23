import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { defineConfig, normalizePath } from 'vite'
import { WeappTailwindcss } from 'weapp-tailwindcss/vite'
import { weixinSharePages } from './scripts/weixin-share-pages'
import { assertWeixinReleaseApis } from './scripts/weixin-release.mts'

// DCloud 插件使用 CommonJS；显式读取 default，兼容 ESM 配置。
const require = createRequire(import.meta.url)
const uni = require('@dcloudio/vite-plugin-uni')
  .default as typeof import('@dcloudio/vite-plugin-uni').default
const projectRoot = dirname(fileURLToPath(import.meta.url))
const unicodeModules = new Set(
  [
    'src/utils/topic-characters.ts',
    'src/utils/guide-characters.ts',
    'src/utils/share-characters.ts',
  ].map((path) => normalizePath(resolve(projectRoot, path))),
)
const { transformSync } = require('@babel/core')
const unicodePropertyRegex = require('@babel/plugin-transform-unicode-property-regex')

export default defineConfig({
  plugins: [
    {
      name: 'weixin-unicode-characters',
      enforce: 'pre',
      transform(code, id) {
        if (process.env.UNI_PLATFORM !== 'mp-weixin' || !unicodeModules.has(id)) return
        return transformSync(code, {
          babelrc: false,
          configFile: false,
          sourceMaps: true,
          sourceFileName: id,
          plugins: [unicodePropertyRegex],
        })
      },
    },
    {
      name: 'weixin-release-api',
      apply: 'build',
      configResolved({ env, mode }) {
        if (process.env.UNI_PLATFORM !== 'mp-weixin') return
        if (mode === 'preview') throw new Error('请使用 npm run build:mp-weixin 构建微信发行包')
        if (env.PROD)
          assertWeixinReleaseApis(env.VITE_API_BASE_URL, env.VITE_WEIXIN_PREVIEW_API_BASE_URL)
      },
    },
    weixinSharePages(),
    uni(),
    // 小程序不能直接使用浏览器 CSS，插件负责转换选择器与尺寸单位。
    WeappTailwindcss({
      cssEntries: [resolve(projectRoot, 'src/styles/tailwind.css')],
      cssOptions: { rem2rpx: true },
    }),
  ],
  resolve: { alias: { '@': resolve(projectRoot, 'src') } },
  server: {
    // 编译链固定使用旧版 Vite，开发服务只供本机访问，禁用跨源读取。
    host: '127.0.0.1',
    cors: false,
    // H5 本地联调与管理端使用同源代理，小程序仍直连配置的 API。
    proxy: { '/api/v1': { target: 'http://127.0.0.1:18080', changeOrigin: false } },
  },
})
