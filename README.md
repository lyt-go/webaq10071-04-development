# 加载时序图

登记页面加载时序剖面，记录首次加载至交互就绪的完整资源序列。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 加载序列 | `timeline` | 加载序列 | 页面路径、起始时刻、就绪时刻 |
| DNS解析 | `dns` | DNS解析 | 解析域名、解析耗时、返回地址 |
| TCP连接 | `tcp` | TCP连接 | 目标地址、握手耗时、复用标记 |
| TLS握手 | `ssl` | TLS握手 | 证书域名、协议版本、握手耗时 |
| 首字节时间 | `ttfb` | 首字节时间 | 请求URL、TTFB毫秒、服务响应 |
| 首次绘制 | `fcp` | 首次绘制 | 绘制元素、绘制时刻、屏幕占比 |
| 最大绘制 | `lcp` | 最大绘制 | 元素标签、呈现时刻、加载来源 |
| 首次输入 | `fid` | 首次输入 | 事件类型、输入延迟、处理耗时 |
| 交互就绪 | `tti` | 交互就绪 | 就绪时刻、长任务数、阻塞因素 |
| 慢资源 | `slow` | 慢资源 | 资源路径、加载耗时、阻塞影响 |
| 加载优先级 | `priority` | 加载优先级 | 资源路径、请求优先级、获取次序 |
| 阻塞清单 | `block` | 阻塞清单 | 阻塞资源、阻塞类型、阻塞时长 |
| 渲染阶段 | `render` | 渲染阶段 | 阶段名称、开始时刻、结束时刻 |
| 内存回收 | `gc` | 内存回收 | 回收类型、回收时刻、释放体积 |
| 事件处理 | `event` | 事件处理 | 事件类型、捕获时间、处理耗时 |
| 聚合分析 | `summary` | 聚合分析 | 页面路径、采样次数、中位耗时 |
| 阈值监控 | `threshold` | 阈值监控 | 指标名称、预设阈值、达标判定 |
| 导出报告 | `export` | 导出报告 | 报告格式、覆盖日期、生成时刻 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `load-timeline:entries` 这一项，或调用 `resetModule(模块)`。

## 阈值监控：同一页面两次访问的双阈值验收

`threshold` 模块在通用清单之外新增了「双访问阈值验收」能力，覆盖发布人核对与值班人领取复核：

- **阈值工作台**（`/threshold` 页面内 `双访问阈值验收` 面板，组件
  `src/components/threshold/ThresholdDualPanel.vue`）：一组验收对应同一页面的两次浏览器访问，
  每轮有独立上限与**实际首字节（TTFB）**实测；默认场景两次上限分别为 **500 毫秒**（慢的一轮，
  实测 683ms → 未达标）与 **300 毫秒**（快的一轮，实测 214ms → 通过）。
- **实际时序核对**（`src/components/threshold/TimingSequence.vue`）：按组内相对时刻绘制两次请求的
  发起 / 首字节到达时间与 TTFB 色条；结果未返回的一轮显示等待轨道与「待返回」，不允许提前下结论。
- **正式领取入口**（独立路由 `/threshold-claim`，侧栏「发布审核领取」，视图
  `src/views/ThresholdClaimView.vue`）：值班人在此领取整组并查看逐轮回执——回执明确
  「快访问能否办理」，但只有两轮本轮证据齐备并正式出具整组意见后整组才获准；快轮单轮通过不会让整组获准。
- **停止 / 取消语义**：停止本轮可「仅出具快访问意见」（意见只适用于该次访问）或保持整组未出具；
  准备领取时可「取消整组」。取消后已出具结果与已完成访问的时序仍保留可复查，在原入口
  （`/threshold-claim`）点「在原入口继续领取」只会复述保留结果，尚未出具意见的报告不能继续领取。
- **轮次隔离**：每组记录 `previousCode` 指向上一轮；缺少本轮证据时一律显示「证据未齐 / 待返回」，
  不会被上一轮的通过结论替代。
- 领域规则在 `src/domain/threshold-visit.ts`，动作与状态机在
  `src/api/threshold-visit-service.ts`，数据与种子在 `src/data/threshold-visit-*.ts`，
  持久化键为 `load-timeline:threshold-visit:v1`；重置「阈值监控」模块或侧栏「重置全部数据」会恢复内置场景。
