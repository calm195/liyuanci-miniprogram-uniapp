/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_APP_TITLE?: string
  readonly VITE_API_BASE_URL?: string
  readonly VITE_WEIXIN_PREVIEW_API_BASE_URL?: string
  readonly VITE_MEDIA_DIRECT_UPLOAD?: string
  readonly VITE_USE_MOCK?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent
  export default component
}
