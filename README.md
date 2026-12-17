# 鲤源池微信小程序

## 1. 项目介绍

鲤源池微信小程序基于 uni-app、Vue3 和 TypeScript 开发，使用 Pinia 管理共享状态，面向微信小程序运行环境。

当前真实 API 页面覆盖微信登录与会话恢复、资料/头像、学生卡上传扫描和人工认证结果，以及心愿广场、我的心愿、独立详情和草稿/送审/上架流程。详情页提供撤下、普通回退、确认实现与异常退出；支持应愿申请、我的应愿、撤销申请、许愿人确定应愿人与公开主页，并提供聊天会话、消息审核状态及站内通知。支持提交、修改与撤回还愿故事、浏览还愿墙，以及微信好友分享和引用回流。支持昵称修改、身份标签隐藏及黑名单管理，并提供内容举报、警告阅读确认和处罚申诉与处理状态。真实认证提交与心愿写入入口已开放，操作仍须满足服务端动作授权与当前资格；悄悄话支持匿名/半匿名发布、暖评、抱抱、本人记录和通知；时光胶囊提供创建、本人列表与合规到期读取。内容发现支持搜索、时间/热度排序和周榜；资料入口提供学习平台和资料广场，可按课程、开课教师、专题或快捷分区查找资料。资料支持四类反馈、文件下载/保存/转发及外链复制，学生可按开课评价教学风格。合成模式仅供显式开发测试，真实微信、双账号及手机全链路仍需按当前制品验收。现状、缺陷与后续计划统一见 [小程序文档索引](../docs/development/miniprogram/README.md)。

## 2. 项目选项与目录结构

心愿发布支持1–90天（默认7天）、最多三图和半匿名，明确提交发布后审核通过自动上架。详情包含作者信息、作者补充和两层评论，心愿/悄悄话/资料支持收藏与浏览数；“我的”底栏显示全站未读总数。既有草稿和历史ready保留手动处理入口。

本地接口烟测可运行 `node --experimental-strip-types scripts/content-interactions-smoke.ts /path/to/fixture.json`。夹具需预先准备本地双学生会话及已公开心愿，结构为 `actors:[{id,token},…]`、`wishes:[id,…]`；脚本仅连接本机18080，不输出令牌，使用生产解析器核对真实响应。夹具、令牌和临时截图不得提交。

包分配入口位于首页活动卡片和个人中心，页面为 `src/pages/matchmaking/index.vue` 与 `detail.vue`；通知直接定位对应活动。提供活动日程、账号资料确认报名、审核原因、配对聊天、每日任务和结束统计。人格标签可手动设置，测评入口提供官网链接。原“找个搭子”入口仍进入组队心愿。报名复用平台学生认证与受控年级选项，不重复收集学生卡；对方资料和任务以服务端当前访问权限为准，任务仅记录本人查看。

技术选型为 uni-app + Vue3 + TypeScript、Pinia、SCSS 与 Tailwind CSS；使用 ESLint、Prettier、vue-tsc 和 Node 单元测试检查代码。

Tailwind CSS 4 由现有 `weapp-tailwindcss` Vite 插件适配小程序，入口 `src/styles/tailwind.css` 保持纯 CSS；公共外观通过 `@apply` 与主题语义色复用，页面使用 `AppPage` 容器继承主题变量。首页与个人设置提供亮色／暗色切换，默认亮色，选择仅保存到本机，存储读取或清理失败回退默认主题；新页面显示时同步原生导航栏与背景。新增页面需使用该容器，颜色使用语义色工具类，避免硬编码亮色。 主导航使用原生 tab 页面缓存，底栏由 `AppTabBar` 渲染；页面隐藏时保留过渡画面，交互仍按前台归属关闭；按钮和选择器事件通过 `runPageAction` 执行，按页面实例核对可见状态与栈顶归属，避免旧页面响应跳转后的事件。

| 配置项                             | 说明                                                                                     |
| ---------------------------------- | ---------------------------------------------------------------------------------------- |
| Node.js                            | 22.13.0 及以上                                                                           |
| `VITE_API_BASE_URL`                | API 地址包含 `/api/v1`，微信发行时用作正式版地址，开发另允许本机或私网 HTTP              |
| `VITE_WEIXIN_PREVIEW_API_BASE_URL` | `.env.production` 中的微信开发版与体验版 API 地址                                        |
| `VITE_USE_MOCK`                    | 默认 `false`。设为 `true` 且在开发模式时展示合成 Mock，生产构建强制关闭                  |
| 微信 AppID                         | `src/manifest.json` 的 `mp-weixin.appid` 已配置为 `wxbc34f14cf9bbdc8d`，不填写 AppSecret |

```text
.
├── src/
│   ├── api/            # API 适配
│   ├── components/     # 复用组件
│   ├── config/         # 环境配置
│   ├── composables/    # 页面生命周期、列表和编辑逻辑
│   ├── custom-tab-bar/ # 微信原生自定义tab占位及样式
│   ├── static/         # 图标、插画与分享图片
│   ├── pages/          # 小程序页面
│   ├── stores/         # Pinia 共享状态
│   ├── styles/         # 全局样式与 Tailwind 入口
│   ├── types/          # TypeScript 类型
│   ├── utils/          # 请求、会话与校验工具
│   ├── App.vue         # 应用入口与生命周期
│   ├── main.ts         # 应用初始化
│   ├── manifest.json   # 应用与平台配置
│   ├── pages.json      # 页面注册
│   └── uni.scss        # 全局 SCSS 变量
├── tests/              # 单元测试
├── .env.example        # 公开环境变量示例
├── AGENTS.md           # 项目协作约定
└── package.json        # 依赖与开发命令
```

学习平台的「我的申请」展示本人提交的教师、课程和任课关系。完成学生认证且当前允许投稿的用户可从名录或详情发起申请，审批通过后打开正式记录。任课申请可选填计分占比、课室周数和实验周数。选填的风格票在已有开课提交成功时计入，新开课在获批后计入。重提默认跳过风格票。表单仅在当前账号会话内存中保留待核实请求，可用原幂等键重试。

资料广场右下角的“+”向公开接口 `GET /api/v1/resource-submission-qr` 读取管理端当前设置的负责人二维码，游客也可查看。图片使用同一 API 域名的版本化地址。管理员更换图片后，下次打开即可查看新图。尚未上传时显示“投稿二维码暂未配置”，网络失败可重试。微信公众平台需登记 API 源站的 request 和 downloadFile 合法域名。

## 3. 项目启动方式

安装依赖并创建本地环境配置：

```bash
npm ci
cp .env.example .env.local
```

在 `.env.local` 中填写 `VITE_API_BASE_URL`，并配置微信 AppID。真实联调还需要可用的后端、微信主体与合法域名。仅查看合成页面时可设置 `VITE_USE_MOCK=true`，该模式不调用微信、不产生令牌、不发送 API 请求。

启动微信小程序开发构建：

```bash
npm run dev:mp-weixin
```

使用微信开发者工具导入 `dist/dev/mp-weixin`。

本地后端例如监听 `8080` 端口，可在 `.env.local` 中设置：

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8080/api/v1
VITE_USE_MOCK=false
```

开发环境允许 HTTP 的主机范围为 `localhost`、`127.0.0.0/8`、`[::1]`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`。公网 HTTP 会在发请求前被拒绝。修改本地环境配置后需重启开发构建。

微信开发者工具本地 HTTP 联调需在“详情 → 本地设置”勾选“不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书”。真机的回环地址指手机自身，应改填电脑的局域网 IP，并确保同网、后端监听局域网接口且防火墙放行端口；真机还需按微信调试能力配置，正式环境使用 HTTPS 合法域名。

排查微信头像和昵称时，可为真机调试构建设置 `VITE_WECHAT_PROFILE_DEBUG=true`。用有该 AppID 调试权限的手机微信扫描开发者工具「真机调试」码，并在调试器查看「微信资料」日志与头像上传、个人资料更新请求。日志仅包含能力、授权和事件结果，正式打包保持默认关闭。

执行完整检查和生产构建：

```bash
npm run check
npm run build:mp-weixin
```

微信发行产物位于 `dist/build/mp-weixin`。上线候选只上传一次，在微信公众平台设为体验版。真机验收后提交同一开发版本审核，审核通过后发布。验收期间修改代码时，重新构建并上传修改后的候选。

发行包启动时按微信运行版本选择地址。`develop` 和 `trial` 使用 `https://kurous.cn/preview/api/v1`，`release` 使用 `https://kurous.cn/api/v1`。无法识别微信版本时停止连接服务。会话按完整 API 地址分别保存。送审时须提供可用的体验 API 和审核测试数据，正式发布前核对正式 API 与候选包的兼容性。

构建按 `.env.production` 中的两个 HTTPS 地址检查发行配置，产物检查验证三种运行版本的路由、合成模式关闭、微信 AppID 和合法域名校验。若 `.env.local` 为开发联调覆盖了地址，可仅对发行命令显式设置两个公开地址：

```bash
VITE_API_BASE_URL=https://kurous.cn/api/v1 VITE_WEIXIN_PREVIEW_API_BASE_URL=https://kurous.cn/preview/api/v1 npm run build:mp-weixin
```

`npm run dev` 等同于微信小程序开发命令。`npm run build` 会先检查再构建。开发者工具、真实 API 与真机各自验收。

## 4. 开发规范与须知

- 非测试代码（含构建脚本与配置）不得出现里程碑、任务或需求编号（如 T00x、REQ-xxx）；注释仅用中文说明功能、业务规则与必要的技术原因，日志说明文字使用中文。接口字段、技术标识及协议值保留原名；编号追溯放在测试或docs当前文档中。

- 使用中文交流，关键逻辑写中文注释；完整协作要求见 [AGENTS.md](AGENTS.md)。
- 代码评审参考 [Vue 风格指南](https://vuejs.org/style-guide/)、[Vue 安全指南](https://vuejs.org/guide/best-practices/security.html) 和 [TypeScript 严格检查](https://www.typescriptlang.org/tsconfig/#strict)：组件明确数据与事件边界，外部数据在使用前校验，避免不可信内容注入；保留现有严格类型与 ESLint、Prettier 配置。
- 按 [uni-app 页面生命周期](https://uniapp.dcloud.net.cn/tutorial/page.html) 处理页面显示、隐藏与销毁；请求、计时器和监听应有清理或失效机制，异步结果须核对页面和会话归属。平台差异参考 [条件编译](https://uniapp.dcloud.net.cn/tutorial/platform.html)，并验证微信目标构建。
- 页面放在 `src/pages`，新增页面注册到 `src/pages.json`；复用组件放在 `src/components`。使用 uni-app 组件和生命周期，避免浏览器专用 DOM API。
- API 放在 `src/api`，统一使用 `src/utils/request.ts`，业务成功码为 `0`。Pinia 管理共享状态，页面不重复实现令牌持久化。会话令牌按 API 地址隔离保存在本机，启动时恢复令牌并向服务端校验本人状态；身份和权限不使用持久化缓存。401、注销或退出清除本机会话，网络故障不误删令牌。
- 微信登录与学生认证分别判断；业务入口还需服务端实时资格、`allowed_actions` 和业务状态授权。认证提交与心愿写入已开放，具体按钮以当前服务端动作授权为准。
- SCSS 全局变量放在 `src/uni.scss`，模块按需显式导入；Tailwind 入口保持纯 CSS。
- 业务源码修改后运行 `npm run check`；格式检查失败时运行 `npm run format`，再重跑完整检查。修改页面、样式、依赖或构建配置后还须运行 `npm run build:mp-weixin`。纯文档整理执行格式、链接、固定输入及差异检查。不得关闭规则、忽略源码或删除测试绕过检查。
- 保持 `@dcloudio/*` 编译相关包版本一致，不单独升级 Vite/Vue 破坏官方依赖组合。
- 当前编译链采用 [DCloud 官方 Vue3 TypeScript 稳定模板](https://github.com/dcloudio/uni-preset-vue/tree/vite-ts)的 `3.0.0-5030420261029002`，配套 Vite `5.2.8` 与 Vue `3.4.21`。升级时先核对官方模板，再同步更新编译包与锁文件，完整执行 `npm run check` 和微信构建；不要直接运行 `npm audit fix --force`，其建议可能降级 DCloud 或破坏编译器组合。
- `package.json` 的 `overrides` 固定已验证的传递依赖安全补丁，涉及 Babel、ZIP、Express、图像解码、国际化消息解析、路径/样式解析和 WebSocket；`yaml` 显式满足新版 PostCSS 配置加载器的可选 peer。每次更新依赖使用 `npm audit --registry=https://registry.npmjs.org` 复查，待官方依赖吸收补丁后再逐项移除覆盖。官方编译器固定的 Vite、esbuild、Vue 服务端渲染、旧版 Intlify 核心和微信自动化图片读取器仍有上游公告。升级 Vite 或 Vue 时须同步其编译器和渲染器。H5 开发服务器仅监听 `127.0.0.1` 并关闭 CORS，不应对外暴露。
- 禁止写入密钥、真实密码或真实用户数据；AppSecret 仅由服务端持有。新增环境变量同步 `.env.example` 与本说明。
- 源码与 docs 的本地和远程仅保留 `develop`、`main`，日常开发均使用 `develop`；仅在用户授权范围内提交，不自动 push、发布、部署或创建远程仓库。
- README 仅维护项目介绍、选项与目录、启动方式、开发规范与须知；本工程不保留阶段文档，现状、缺陷与后续计划在docs工程滚动维护。
- 任何工程变动前核对本工程与 docs 的 `develop` 分支、完整 HEAD 和工作区；并行任务协调写入范围，必要时使用 detached 工作树并在汇总后清理。docs每端仅滚动维护现状、缺陷和后续计划，引用完整源码提交；历史材料从Git快照追溯，不再新增阶段报告。契约疑问写入docs对应端缺陷文档，由后端协调；需求、审批及固定设计只读。遵循 [文档管理规范](../docs/governance/README.md)。

### 树洞契约消费

模块 API 使用 `callWhisper(operationId, input)`，配置、本人动作与黑名单消费`whispers-v1-r2` 完整增量契约，模块协商标识沿用 `whispers/1.0.0`。更新派生类型和校验目录时，在本工程运行 `python3 scripts/sync_whispers_contract.py <docs工作树>/contracts/whispers-v1-r2`；脚本校验输入指纹并调用本地 Prettier，不修改契约。契约变更先由 docs 发布新版本，再同步消费者。

共享配置及本人动作由 `useWhispersStore` 管理；编辑页用 `createWhisperScope` 保存短期草稿和结果未知请求，离页调用 `close()`，同账号换会话也会清理。公开首页同样监听会话代次，丢弃旧响应并重新加载，不能只监听账号ID。黑名单仅使用 `/me/interaction-blocks`，新接口不可用时显示失败，不回退旧账号字段；真实接入依赖后端完成 opaque 黑名单兼容迁移。

资料托管文件使用刚获取的服务端签名地址下载，不向 COS 发送业务令牌；需要在微信后台配置下载合法域名。支持文件保存、重进详情定位本地文件、文档打开与文件转发，外链资料仍可复制链接。头像支持 JPG/PNG、2 MiB 内且不超过 4 Mi 像素，宽高须大于20像素。

体验版头像上传使用微信 `uploadFile`，需要在微信公众平台的 `uploadFile` 合法域名中登记 `VITE_API_BASE_URL` 的 HTTPS 源站，例如 `https://kurous.cn`。普通 API 所用的 `request` 合法域名单独配置。使用系统随机头像保存资料时，微信会先从同一 API 源站下载素材，须将该源站也登记在 `downloadFile` 合法域名中。私有头像使用后端签发的短效 COS 地址回显，另需登记 COS 下载域名。

心愿、悄悄话和个人头像默认直传 COS，微信公众平台须登记 COS 官方桶域名为 `uploadFile` 合法域名。直传通道不可用时自动沿用原文件和幂等键经业务 API 上传。确认结果未知时保留原请求核实。学生卡从业务 API 加密上传。大图优先读取点中的 1,600 像素预览，完成后预读相邻图片，点「查看原图」才请求原图。当前页面只在内存记录微信临时路径和版本摘要，重开先复核权限、版本和临时文件，再决定是否重新下载。离页、图片来源或会话改变时清空引用。 [后端启用步骤](../liyuanci-backend-go/README.md#启用-cos-直传)

### 操作提示

操作结果与错误统一使用 `<AppNotice :message="error" kind="error" />` 或普通 `kind="info"`；提示由 `AppPage` 提供独立队列，固定悬浮于页面上方，不占正文空间。普通/成功提示4秒消失，错误6秒消失，可随时点击关闭。关闭只影响展示，不清除错误状态、未确认请求或重试参数。相同动作再次触发相同错误可重新提示，切换到后台的页面不会接收全局提示或返回重放旧提示。API等非组件代码使用 `uni.$emit('app:notice', { message, kind })`，不要调用无法手动关闭的原生 `uni.showToast`。字段说明、资格状态、审核理由及空列表仍保留在对应内容区域。

### 包分配接入

包分配依赖后端 `/api/v1/matchmaking/activities` 及详情、报名、退出、任务查看接口，部署时须先应用后端包分配数据库迁移，并提供有效会话、`/me` 的认证与年级选项。人工活动发布、报名审核与配对由管理端完成，具体字段及状态见[包分配协议](../docs/contracts/matchmaking.v2.md)。合成模式不发送包分配请求，也不生成演示配对。

报名、退出和任务查看使用 `Idempotency-Key`。网络错误、超时、限流或损坏回执发生后，`src/stores/matchmaking.ts` 在当前账号内存中按活动保留原始正文和幂等键；返回列表再进入详情仍可原样重试，不允许用修改后的正文替换待确认请求。页面隐藏即清除私人展示，退出登录、会话更换、账号切换或进程结束会清除该内存；不将问卷和联系方式持久化到本机。微信开发者工具、真机及真实微信会话验收须独立执行，单元测试与编译通过不替代这些验收。

## 操作反馈与展示字典

- 用户主动操作统一使用可手动关闭的悬浮提示，成功 3 秒、警告 5 秒、错误 6 秒、结果未知 8 秒，普通说明 4 秒；最多同时显示 3 条，相同内容合并。耗时动作超过 800 毫秒显示处理中，结束撤下进度；关闭提示不会取消操作。
- 错误、警告及结果未知说明同时保留在页面，原有重试参数与幂等键不随通知销毁。页面隐藏后清除悬浮提示，旧异步结果不回填其他页面。
- `src/features/dictionaries` 从 `GET /api/v1/dictionaries` 读取数据库展示字典，认证状态与心愿状态等展示名称由管理端维护。学习资料的四类反馈和三类教学风格按[学习平台接口](../docs/contracts/learning-platform.v2.md)固定显示。字典刷新失败保留本进程已验证快照，首次失败显示名称暂不可用，不内置重复中文映射。
- `src/utils/page-scope.ts` 集中维护页面可见性、代次、会话与主体的请求有效性判断，资料与树洞页面复用。
