# 历史事件树状图 · 中国现代史（2012 至今）

把历史事件画成**纵向树状图**：中国是中央主干，其他国家各自一条**同色分支**，
**同一时间发生的事件落在同一条水平线上**，纵向按**真实时间比例**排布。
每个事件就是一个独立节点，默认只显示极简概述，**点击节点展开详情**；
可以随时**添加 / 编辑 / 删除**节点，新节点会自动落到对应的时间层与分支上。

**支持多人同时在线协同编辑**：把带房间号的链接发给同学，大家在同一个房间里实时一起改，
改动按字段合并、不会互相覆盖，还能看到谁在线、谁正在编辑哪个节点。

内容骨架取自《中国近现代史纲要》(2023年版) **第十章 中国特色社会主义进入新时代**，
并把视野放大到世界（美国 / 俄罗斯 / 欧盟 / 世界 等分支）。当前是**框架 + 教材骨架**，
后续只需往 `src/data/seed.ts` 里继续补同期世界事件即可。

技术栈：**Vite + React 18 + TypeScript + Tailwind CSS**，无重型图表库，布局自实现；
协同用 **Yjs（CRDT）+ Liveblocks（托管后端）**。

## 布局规则（核心）

| 规则 | 实现位置 |
|---|---|
| 纵向 = 时间轴，按真实时间比例，且相邻时间层有最小行高 | `src/lib/layout.ts` 的「时间 → y」段，用 `toDayNumber`（真实天数）而非排序用的复合值 |
| 同一时间点的事件 y 相同（同一条水平线） | 每个事件按 `timeKey` 归并到同一层 |
| 同一国家的事件落在同一条彩色竖轨上 | 每个国家一条轨道，颜色取 `Country.color` |
| 中国 = 主分支（中央主干，最粗） | `Country.isMain` 决定 |
| 左右由 `order` 奇偶决定（奇数在右、偶数在左） | 新增分支不会把已有分支挤到另一侧 |
| **离主干多远由「该分支第一个事件的时间」决定：越早越靠近主干** | `lib/layout.ts` 的「轨道分配」段 |
| 分支第一次出现时用平滑曲线接到父分支上；只有主干允许向上延长 | `lib/layout.ts` 的「分支曲线接入」段 + `ramps` |

## 快速开始

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc --noEmit 类型检查 + 产出 dist/
npm run preview    # 本地预览构建产物
```

打开后地址栏会自动变成 `.../#/b/<一串随机房间号>`，这就是**这个协作房间的地址**。
浏览器会记住它，下次打开应用会回到同一个房间。

## 手机端

手机打开现在默认**把主干放到屏幕中间**，节点胶囊上直接显示日期；不再只看到左边日期和右边零星节点。

- **双指捏合**：画布自己接管双指手势（不依赖浏览器缩放，微信内置浏览器也能用）；
  单指拖动仍然是原生滚动，横向看分支、纵向看时间。
- **缩放控制**：图例下方有 `− / 百分比 / ＋ / 全宽 / 居中`。
  `全宽` 把整张图缩到刚好放下宽度（用来先看全局），`100%` 回到可读大小。
  桌面端**按住画面拖动**可平移（横向滚画布、纵向滚页面），也支持 `Ctrl/⌘ + 滚轮` 缩放。
- **详情**：手机上点节点会从底部弹出详情抽屉（桌面端仍是节点旁的卡片）；
  添加/编辑/分支/口令等弹层也都改成了底部抽屉，并给系统手势条留了安全区。
- **顶栏**：手机上用短标签（`＋节点`、`＋分支`、`链接`），按钮不再被挤成竖排文字。
- **缩放**：`index.html` 明确写了 `maximum-scale=5, user-scalable=yes, viewport-fit=cover`，
  浏览器允许整页缩放；在画布上双指捏合则是缩放树本身。

## Agent 接口（`/api/agent`）

Agent API 支持两种 Cloudflare 部署方式：

- **Cloudflare Pages**：`functions/` 会自动变成 `/api/agent/*`；
- **Cloudflare Worker**：由 `worker/index.ts` 把 `/api/agent*` 交给同一套路由，
  `wrangler.jsonc` 配置静态资源和 SPA 回退。当前 `history-tree.xyz` 是这种方式。

它用 Liveblocks **secret key** 通过官方 REST 读写房间的 Yjs 文档，和浏览器多人协同完全兼容。

- 自描述：`GET /api/agent`
- OpenAPI 3.1：`GET /api/agent/openapi.json`
- 人类/LLM 可读：`GET /api/agent/llms.txt`，站点根目录也有 `/llms.txt`
- 健康检查：`GET /api/agent/health`（不需要 Token）

鉴权：`Authorization: Bearer <token>`。两种发法：

- `AGENT_API_TOKEN`：管理员 Token，能访问所有房间，也能 `GET/POST /rooms`；
- `AGENT_ROOM_TOKENS`：按房间发钥匙，JSON 形如 `{"房间号":"token"}`，只对对应房间有效，不能列出/创建房间。

房间号就是网页链接 `#/b/` 后面那串。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/rooms` | 列出房间 |
| POST | `/rooms` | 创建房间（可指定 id） |
| GET | `/rooms/{roomId}` | 摘要（数量、分支、播种状态） |
| GET | `/rooms/{roomId}/snapshot` | 完整快照；`?format=markdown` 出 Markdown |
| GET | `/rooms/{roomId}/markdown` | 按时间分组的 Markdown |
| GET | `/rooms/{roomId}/events` | 搜索：`q` / `countryId` / `tag` / `from` / `to` / `limit` / `offset` |
| POST | `/rooms/{roomId}/events` | 新增事件 |
| POST | `/rooms/{roomId}/events/batch` | 批量新增（≤50，任一条失败整批不写） |
| GET/PATCH/DELETE | `/rooms/{roomId}/events/{eventId}` | 读取 / 只改传入字段 / 软删除 |
| GET/POST | `/rooms/{roomId}/countries` | 国家分支 |
| GET/PATCH/DELETE | `/rooms/{roomId}/countries/{countryId}` | 单个分支；删除会连带其事件 |
| POST | `/rooms/{roomId}/seed` | 写入教材骨架（已有内容需 `{"force":true}`） |

几个约定：

- **事件时间**可以写字符串 `"2012-11-08"`，也可以写对象 `{start,end,precision,display}`；
  服务端用和网页端同一套 `normalizeTime` 补 `display`、校验格式。
- **`countryId` 可以填 id 或名称**（`china` / `中国` 都行）。
- **PATCH 只写传入的字段**，不会覆盖别人同时改的其他字段；`detail/links/tags` 传 `null` 表示清空。
- Agent 新增的事件 `source` 是 `"agent"`，网页端会显示紫色「Agent」徽标。
- 新增事件会记录 `createdBy`（添加人显示名）：网页端写当前昵称，Agent 默认 `"Agent"`，
  也可以在 POST 里传 `createdBy` 覆盖（最多 80 字）。详情卡/抽屉会显示「添加人 + 添加时间」；
  PATCH 不会修改添加人。旧数据没有这个字段，界面按来源显示「教材 / Agent / 未记录」。
- 删除是**软删除墓碑**，GET 默认过滤；`?includeDeleted=1` 可以看到。
- 空房间由 Agent 写入第一条内容时会把 `meta.seeded` 置为 true，网页端不会再自动灌教材骨架；
  想初始化教材骨架请显式 `POST /rooms/{roomId}/seed`。
- 写入走 Yjs **增量 update**，两个 Agent 同时从同一份文档出发也不会互相覆盖。

环境变量（在 Cloudflare Pages 后台配，不要提交到仓库）：

| 名称 | 用途 |
|---|---|
| `LIVEBLOCKS_SECRET_KEY` | Liveblocks 后台的 `sk_...`，只给 Functions 用 |
| `AGENT_API_TOKEN` | 可选的管理员 Token；能访问所有房间并列出/创建房间 |
| `AGENT_ROOM_TOKENS` | 推荐；JSON 映射房间号→token，只对对应房间有效。值可以是字符串或字符串数组 |
| `AGENT_ALLOWED_ORIGIN` | 可选，CORS 来源，默认 `*`；多个用逗号分隔 |
| `AGENT_READONLY` | 可选，设为 `1` 时只允许读（全局） |

按房间发钥匙的写法：

```text
AGENT_ROOM_TOKENS={"abc123":"token-for-abc123","def456":["old-token","new-token"]}
```

一个人只知道自己房间的 token；要停用某人，删掉或换掉那个房间的 token 即可。
同一房间配成数组时，可以先把新 token 加进去、客户端换好后再删旧 token，避免中断。
`AGENT_API_TOKEN` 和 `AGENT_ROOM_TOKENS` 可以同时配；管理员 Token 仍能访问所有房间。

> 房间 Token 只能访问 `/rooms/{roomId}/...`；`GET/POST /rooms`（列房间、建房间）
> 只认管理员 Token，或者在网页端操作。

本地调试：

```bash
cp .dev.vars.example .dev.vars   # 填上 sk_... 和至少一种 Agent Token（.dev.vars 已被 gitignore）

# Pages 方式：站点 + Functions 一起跑
npm run build
npx wrangler pages dev dist

# Worker 方式（当前 history-tree.xyz）：构建 + 带 ASSETS 的本地 Worker
npm run worker:dev

# 部署到现有 Worker（需要先 npx wrangler login）
npm run deploy

npm run test:agent               # 内存 Y.Doc 跑 API + Worker 入口路由测试，不需要网络
```

> **secret key 不是 `VITE_` 变量**，不要写进 `.env.local`；那样会被打进前端产物。
> 它只应存在于 Cloudflare 环境变量和本地的 `.dev.vars` 里。

## 多人协同

### 它是怎么工作的

树状图的排布完全由 `{ 国家, 事件 }` 这两份数据推导出来（`lib/layout.ts` 是纯函数，
同样的数据必然画出同样的图），所以协同**只需要同步这两份数据**，
布局、节点、表单那些组件一行都不用改。

数据放在一个 **Yjs 共享文档**（CRDT）里，由 **Liveblocks** 托管同步，不需要自己跑服务器。

两个关键设计：

1. **每条记录在文档里是一个「字段表」，不是一整块对象。**
   Yjs 只在它自己的类型上做合并，普通对象是原子值——整块写入会把别人刚改的字段一起覆盖。
   做成字段表之后，张三改标题、李四改正文是两次独立的字段写入，**两边都能保住**。
2. **删除只打墓碑（`deletedAt`），不真删记录。**
   多人同时操作时，A 删掉某条、B 恰好正在编辑并保存，真删会让这条「复活」。
   所以删除只做标记，读取时过滤掉。

配套地，编辑表单在提交时只回写**自己实际改过的字段**（`EventForm.tsx` 的 `changedFields`），
表单的基准值在打开那一刻冻结，所以别人改了同一个节点不会影响你的判断。

3. **房间号记在浏览器里，另有本地快照兜底。**
   地址栏没带房间号时，回到上次用过的房间而不是随机开一个新的——否则重开页面就等于进了个空房间。
   同时本地留一份数据快照，负责三件事：连接中先铺图、房间被清空时恢复内容、给新房间当种子。
   快照只在「数据确实是房间里的真实内容」时才写（首次同步完成前不写），
   免得把缓存当成事实、把房间的快照写错。

   种子数据分三种情形，**绝不能把自己的内容灌进别人的房间**：
   快照就是这个房间的 → 用它恢复；是我自己点「新建房间」开出来的 → 用它继承；
   其他情况（比如别人分享了新房间的链接给我）→ 用课本骨架。

### 配置（只需要做一次）

1. 去 [liveblocks.io](https://liveblocks.io) 注册，在后台新建一个项目。
2. 复制 **public API key**（`pk_` 开头）。
3. 在项目根目录建 `.env.local`（已在 `.gitignore` 里，不会被提交）：

   ```
   VITE_LIVEBLOCKS_PUBLIC_KEY=pk_dev_xxxxxxxx
   ```

4. 重启 `npm run dev`。
**没有配 key 也能正常用**：应用会自动退化成单机模式，数据存在浏览器 localStorage，
页面照常打开、功能照常可用，只是不联网。

### 日常使用

- **长期保存**：你的板子绑定在一个**房间**上，浏览器会记住这个房间号，
  **下次打开应用会回到同一个房间**，改动都还在。地址栏里的 `#/b/xxxx` 就是这个房间。
- **邀请别人**：点顶栏 **「复制链接」**，把地址发给同学。谁打开这个链接就在同一个房间里。
  （换电脑、换浏览器、或者清了浏览器数据之后，都要靠这个链接回到自己的板子。）
- **新建房间**：点顶栏「在线 N」→「新建房间（复制当前内容）」。
  会开一个新房间并**把当前这块板子复制过去**（原房间保留，用原链接还能回去）。
  适合给另一个班开一块同样的板子。
- **昵称**：首次进入会问一次，只存在你自己的浏览器里。想改：点顶栏「在线 N」→「改我的昵称…」。
- **看谁在**：点顶栏「在线 N」展开成员列表，能看到每个人和「正在编辑」标记。
- **清空口令**：点顶栏「在线 N」→「设置清空口令…」。设了之后，
  「恢复初始数据」和「导入 JSON 覆盖」都要先输口令。
- **备份**：顶栏「数据 → 导出 JSON」。协同时建议定期导出，这是唯一的完整备份手段。

### 数据存在哪、丢了怎么找

| 存哪 | 内容 | 说明 |
|---|---|---|
| Liveblocks 房间 | 权威数据 | 同房间所有人共享，这是真正的「长期保存」 |
| 浏览器 localStorage | 房间号 + 一份快照 | 记住「上次在哪个房间」；连接中/断网时先用快照把图铺出来；**房间万一被清空了，也靠它恢复** |

所以：**改动跟着房间走**，不跟着浏览器走。只要房间号还在（链接没丢），换台电脑打开同一个链接就能看到全部内容。

**本地快照的三条用途**（都只在必要时才起作用）：

1. **连接期间先铺图**：首次同步完成前先用快照显示内容，不会先看到一片空白。
2. **房间被清空时恢复**：如果连上后发现房间是空的、而本地正好有这个房间的快照，
   就**用快照把内容恢复回来**，而不是给你一份课本骨架。
3. **新建房间时继承**：点「新建房间」开出来的新房间，用快照当种子，继承当前内容。

反过来说，**如果链接和浏览器数据同时丢了，内容就找不回来了** —— 所以定期导出 JSON 备份很重要。

### 关于安全，几句实话

- **`pk_` 开头的 public key 放在前端是安全的**，它本来就是设计成公开的。
  **`sk_` 开头的 secret key 绝对不能放进前端代码**，那是后台用的，泄露等于把项目交出去。
- **房间号是长随机串**（地址栏 `#/b/xxxx`），因为匿名链接人人可改，短号会被人猜中闯进来。
  不要把房间号发到公开的地方。
- **清空口令只是防手滑，不是真安全。** 校验在前端做，懂技术的人绕得过去。
  别用它保护重要内容，重要内容请随时导出 JSON 备份。
- 匿名链接意味着**拿到链接的人都能改**，没有权限分级。适合班级内协作，不适合放敏感内容。

## 怎么用（功能说明）

1. **点击任意节点胶囊** → 在该节点旁展开详情卡（Markdown 正文、相关链接、标签）。
   再点一次或点卡片右上角「收起」即可折叠。
2. 顶栏 **「＋ 添加分支」** → 新建一条国家分支：填名称、选主干左侧/右侧、选颜色。
   保存后会直接打开「添加节点」表单并预选这条新分支 —— 因为**没有事件的分支不会画在图上**，
   给它加上第一个事件，分支就会带着曲线出现在树状图里。
   （还没有事件的分支会列在图例下方，方便回头补事件。）
   想删掉某条分支，点图例里它名字后面的 **✕** 即可：会二次确认，并说明会连带删掉多少个事件节点；
   主干「中国」不可删除。
3. 顶栏 **「＋ 添加节点」** → 填时间（必填）、国家（必填，决定落在哪条分支）、
   事件概述（必填）、详情（Markdown）。保存后自动落到对应时间层与分支，并展开详情。
   国家选择器里也能直接「＋ 新建国家分支」。
4. 详情卡右下角 **「编辑 / 删除」**：
   - 编辑：改时间或国家后，节点会**重新归位**到新的时间层与分支。
   - 删除：二次确认后从图中移除。
5. 顶栏 **「数据」**：导出 JSON / 导入 JSON（覆盖当前数据，带二次确认）/ 恢复初始数据。
6. 图例里点 **「收起全部详情」** 可以一次性折叠所有展开的卡片。

## 目录结构

```
src/
├─ App.tsx                     页面装配（顶栏 / 树状图 / 表单 / 确认框 / 提示条）
├─ main.tsx                    入口
├─ index.css                   Tailwind 层 + 按钮/标签/Markdown 等共享样式
├─ types.ts                    领域模型（Country / TimelineEvent / PersistedData…）
├─ store.tsx                   UI 状态（useReducer）+ 数据后端接线；对外暴露 StoreValue
├─ liveblocks.config.ts        Liveblocks 的 Presence 类型声明（昵称 / 颜色 / 正在编辑哪个节点）
├─ vite-env.d.ts              让 import.meta.env 有类型
├─ data/seed.ts                种子数据：8 个国家分支 + 21 条教材事件
├─ lib/
   ├─ collab.ts                协同层：DataBackend 接口 + 本地后端 + Yjs 后端 + 房间号/口令
   ├─ layout.ts                树状图布局引擎（时间→y、轨道分配、分支/连线几何）
   ├─ time.ts                  normalizeTime / timeKey / toSortable / toDayNumber / formatDisplay
   ├─ markdown.tsx             轻量 Markdown 渲染（输出 React 节点，不用 innerHTML）
   ├─ storage.ts               localStorage 读写、JSON 导入导出、任意 JSON 的清洗守卫
   ├─ identity.ts              昵称读写与「添加人」显示名解析（自报昵称，不是登录身份）
   ├─ useMediaQuery.ts         手机/桌面断点查询（详情抽屉、紧凑节点用）
   └─ id.ts                    无依赖 id 生成
└─ components/
   ├─ TreeDiagram.tsx          主图：SVG 画主干/分支/水平线/接入曲线；缩放/平移/居中
   ├─ TreeNode.tsx             单个事件节点（胶囊；桌面展开详情卡，手机只留胶囊）
   ├─ EventDetail.tsx          详情正文（桌面卡片与手机抽屉共用）
   ├─ MobileEventSheet.tsx     手机端事件详情底部抽屉
   ├─ TopBar.tsx               标题、＋添加分支、＋添加节点、数据菜单
   ├─ CollabBar.tsx            昵称、在线成员、「正在编辑」、复制链接、清空口令
   ├─ BranchForm.tsx           新建国家分支（名称 / 左侧还是右侧 / 颜色）
   ├─ EventForm.tsx            添加/编辑节点表单（浮层）；负责算出「改了哪些字段」
   ├─ CountrySelect.tsx        可搜索、可新建的国家选择器
   ├─ ConfirmDialog.tsx        二次确认（可选要求输入清空口令）
   └─ ui.tsx                   标签、提示条、空状态
functions/                    Agent REST 路由（Pages 自动挂载；Worker 由 worker/index.ts 转接）
├─ _lib/                      鉴权、Liveblocks REST、Yjs 读写、校验、Markdown、OpenAPI
└─ api/agent/[[path]].ts      Agent REST 路由
worker/
└─ index.ts                   Worker 入口：/api/agent 走 Functions，其余走 ASSETS
wrangler.jsonc                Worker 名称、入口、静态资源与 SPA 回退配置
public/
└─ llms.txt                   站点根目录的 Agent 说明
tools/
├─ build-standalone.mjs        把 dist/ 变成可双击的 demo-standalone.html（只用 Node 内置模块）
├─ test-agent-api.mjs          用内存 Y.Doc 模拟 Liveblocks 的 Agent API 测试
└─ test-worker-routing.mjs     Worker 入口路由测试（API vs 静态资源）
.dev.vars.example              本地 wrangler pages dev / wrangler dev 的环境变量样例（复制成 .dev.vars）
```

## 数据与规则要点

- **节点 = 事件**：没有单独的「时间点」实体，时间层由事件的 `time` 派生（`timeKey` 相同即同一层）。
- **每个事件用自己真实的日期**：不要把一个教材小节里的几个事件都写成同一天，否则它们会被压在同一条水平线上、
  看不出先后。`seed.ts` 里每条事件都标了它实际发生（或该动态最标志性）的日期。
- **纵向比例用真实天数**：`time.ts` 的 `toDayNumber()`（days_from_civil）把日期换成距 1970 的天数，
  再把「平均间隔」映射到 `comfortableGap`，所以总高约等于 `(时间层数-1) × comfortableGap`，
  不会因为某两件事相隔很久就把整张图拉成几万像素。**不要用 `toSortable` 做排布** ——
  它是 `year*10000+month*100+day` 的复合数，1 天和 1 个月在上面差 100 倍。
- **分支接入**：每条分支第一次出现时，会从父分支上以一段三次贝塞尔曲线长出来，而不是凭空出现一条平行线。
  选取规则是**由内向外找**，并且**不允许把非主干分支向上延长**：
  - 只有「当时已经存在」（轨道本来就覆盖到曲线起点）的内侧分支才能当父分支；
  - 内侧分支还没出现时继续往中间找；
  - 主干贯穿整条时间轴，是最终兜底，也**只有主干**允许向上延长。
  例如 欧盟 接到 美国（2015 时 美国 已存在，轨道本来就够长）；而 世界 接到主干（2012 时 俄罗斯 还没出现，
  若接到 俄罗斯 就得把它的轨道向上拉，所以继续往中间落到主干）。曲线两端竖直相切，和竖直轨道自然衔接；
  跨度按离主干的水平距离自适应（越靠外越舒展）。
- **加 / 删国家分支**：顶栏「＋ 添加分支」或表单里的国家选择器都能新建。
  `order` 的奇偶决定左右（奇数右、偶数左），颜色可选，缺省从调色板里轮取。
  **离主干多远按「该分支第一个事件的时间」排：越早越靠近主干**——所以给一条分支加上第一个事件时，
  它可能插到内侧、把已有分支往外挤一格，这是规则本身要求的（不是 bug）。
  删除走图例里的 **✕**：会连带删除该分支上的所有事件节点（二次确认里会写明条数），
  主干（`isMain`）在 store 里被硬性拦住，删不掉。
- **归位**：添加或编辑时不需要额外代码——节点位置完全由 `computeTreeLayout(events, countries)` 派生，
  时间或国家一变，布局（含曲线接入）自动重算。
- **时间**：`'2012-11-08' / '2012-11' / '2012' / '2012年11月8日' / '-500' / '公元前500'` 都能解析；
  排序键为 `year*10000 + month*100 + day`，负年份天然排在公元之前。
- **持久化**：
  - 协同模式：数据在 Liveblocks 托管的共享文档里，刷新不丢，同房间的人实时可见。
  - 单机模式：写入 localStorage（键 `ch10-history-tree:v3`），刷新不丢。
  - 导入的任意 JSON 都会先经过 `sanitizeData` 清洗，非法条目丢弃、缺字段补默认值。

## 单机演示版（可选）

`demo-standalone.html` 是**单文件、单机**版本：双击就能在浏览器里打开完整应用，
数据写本机 localStorage，**不联网、不协同**（用于没装 Node 或没网时演示）。

```bash
npm run build:standalone      # → demo-standalone.html
```

这条命令用 `--mode standalone` 构建，会加载 `.env.standalone` 把 Liveblocks key **置空**，
所以单文件里不含任何 key、也不会尝试联网。构建脚本还会检查产物里有没有残留 key，
有就直接报错退出，避免不小心把联网版当成单机版发出去。

（`npm run build` 产出的 `dist/` 是**联网协同版**；两者会互相覆盖 `dist/`，
所以想让 `dist/` 是协同版，最后再跑一次 `npm run build`。）

## 换章节 / 换主题 / 补数据

只需要改 `src/data/seed.ts`：

- 加事件：往 `seedEvents` 里追加 `{ id, title, countryId, detail, time }` 即可，排序与归位自动完成。
- 加国家分支：往 `seedCountries` 追加 `{ id, name, color, order }`，`order` 决定它在主干哪一侧、离主干多远。
- 种子数据**只在房间/浏览器还是空的时候写入一次**（靠共享文档里的 `meta.seeded` 标记）。
  已有数据的房间不会因为改了种子而变样；要重置请用顶栏「数据 → 恢复初始数据」。

## 已知边界

- 详情 Markdown 只支持标题、列表、加粗、斜体、行内代码、链接、引用、分隔线；**不支持图片**。
- 链接仅允许 `http/https/mailto`，其余协议按纯文本渲染，避免注入。
- 节点详情里的「添加人」是**自报昵称**，不是登录身份，也没有防篡改；它适合班级内追溯，
  不能当作严肃的审计记录。旧数据没有添加人字段的会显示「未记录」。
- 分支较多时图形会横向滚动（轨道宽度固定，不会压缩到看不清）。
- 纵向按真实时间比例，因此时间跨度大的两个节点之间会留出较大空白（这是「比例」的代价）。
- 协同是**整字段覆盖**：两个人同时改**同一个字段**（比如都改标题），后保存的会赢，
  不会有字符级合并。改**不同字段**（一个改标题、一个改正文）则两边都保住。
- 匿名链接没有权限分级，拿到链接的人都能改。
- **改动跟着房间走，不跟着浏览器走**。链接和浏览器数据同时丢失就找不回来了，请定期导出 JSON 备份。
- 本地快照只是「连接期间的占位」「房间被清空时的恢复源」「新房间的种子」，
  **不是完整备份**；真正的数据在房间（服务器）里。
- 快照是**整块覆盖**的，只保留最近一份，没有历史版本。
- **Agent API 依赖 Cloudflare Pages Functions 或 Worker 入口**：纯静态平台（GitHub Pages 等）没有；
  Pages 用 `functions/`，Worker 用 `worker/index.ts`。它还需要 `LIVEBLOCKS_SECRET_KEY`（不是 public key），
  以及至少一种 Agent Token（`AGENT_ROOM_TOKENS` 或 `AGENT_API_TOKEN`）。
- **管理员 Token 对所有房间都有写权限**，泄露等于拿到整站编辑权限；按房间发钥匙时，
  每个人只拿到自己房间的 Token，泄露只影响一个房间。两种 Token 都只放服务端，定期轮换。
  CORS 默认 `*`，真正的门是 Bearer Token；生产环境建议配 `AGENT_ALLOWED_ORIGIN`，
  并在 Cloudflare 对 `/api/agent/*` 加一条速率限制。
- 手机端双指缩放用原生触摸事件接管；桌面用按钮或 `Ctrl/⌘ + 滚轮`。
- Liveblocks 免费版徽标（`#liveblocks-badge`）被 CSS 压到普通弹层之下，避免盖住按钮；
  如果 Liveblocks 以后改了徽标 id，需要同步调整 `src/index.css`。
- 开发模式下可以在控制台用 `window.__collab` 查看共享文档和同步状态（`__collab.doc` / `__collab.provider`）。

## 开发文档

- **[DEPLOY.md](./DEPLOY.md)** —— 部署到公网的推荐方案与详细步骤（怎么配环境变量、常见坑）
- **[DEVLOG.md](./DEVLOG.md)** —— 开发过程、当前进度、待办与交接说明
- **[DEPENDENCIES.md](./DEPENDENCIES.md)** —— 依赖版本清单

常用命令：

```bash
npm run dev          # 前端本地开发（不包含 /api/agent）
npm run typecheck    # src + functions 的 TypeScript 检查
npm run build        # 生产构建
npm run test:agent   # Agent API 的内存 Liveblocks 模拟测试
```
