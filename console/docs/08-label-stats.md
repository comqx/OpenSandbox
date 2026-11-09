# 标签统计

沙箱侧栏下的固定页面。按一个标签键把历史创建数量拆成多条系列，用柱状图看每个时间桶，用折线看同一组数据的趋势。每个租户看自己的历史；管理员默认看全部租户，可以收窄到一个租户。

不做可保存的自定义看板。标签是查询条件，布局不按租户持久化。占用时长、CPU·秒、内存·Gi·秒留在用量分摊，本页只计创建数。

## 入口

- 路由 `/history/label-stats`，菜单名「标签统计」，放在「沙箱」下面，排在「资源推荐」之后。
- 租户和管理员都能打开。管理员多一个租户筛选，默认全部租户。

## 筛选

- 时间区间沿用概览的用量区间，包含最近 7 天、最近 15 天和历史累计。`to` 是 UTC 右开边界。
- 时间维度是 `day` 或 `month`。区间在 62 天以内时默认按天；超过 120 天只能按月，和创建趋势相同。
- 标签键来自该区间内出现过的 metadata 键。选中后每个值一条系列。
- 标签值可选。页面先取回该键的全部值，再在浏览器里精确过滤，避免选中一个值后下拉丢掉其他值。
- 接口同时接受 `labelValue`，按存储值精确匹配（区分大小写），前后空白算作值的一部分；整段只有空白时视为未传。只返回这一条系列。

## 计数

创建时间是 `COALESCE(lifecycle_created_at, first_recorded_at)`，落入对应的 UTC 天或 UTC 月。
`metadata` 为空对象或缺失时，回退到 `create_request.metadata`。
没有所选键，或该键的值去掉空白后为空的行，不计入，也不进合计。
区间外的行不参与键列表。

值按创建数从高到低排列。超过 50 个时保留前 50 个，其余并入「其他」，响应 `truncated: true`。若前 50 里已经有名为「其他」的值，尾部计入这一条。
图上超过 8 条系列时，再保留前 7 条，其余并入「其他」。下拉里仍能点开被图合并的值，单独看这一条。服务端已经裁掉的尾部值不在下拉中。

## 接口

`GET /api/history/label-stats`

| 参数 | 说明 |
|------|------|
| `from`、`to` | 必填，UTC，`to` 不含 |
| `bucket` | `day` 或 `month`，默认 `day` |
| `tenant` | 仅管理员；省略表示全部租户。租户会话忽略该参数，固定为自己的租户 |
| `labelKey` | 可选，最长 128。省略时只返回 `keys` |
| `labelValue` | 可选，最长 200；必须和 `labelKey` 一起出现 |

`labelValue` 有值但没有 `labelKey`、键或值超长、按天超过 120 天、`from` 不早于 `to`，返回 400。历史库未启用返回 503。

```json
{
  "enabled": true,
  "bucket": "day",
  "labelKey": "team",
  "keys": ["env", "team"],
  "truncated": false,
  "points": ["2026-11-01", "2026-11-02"],
  "series": [{ "label": "platform", "counts": [2, 0] }],
  "totals": [2, 0]
}
```

`series[].counts` 与 `points` 对齐。没有 `labelKey` 时 `points`、`series`、`totals` 为空数组，`keys` 仍返回。

## 页面

两张图共用同一次查询结果。

- 第一张是柱状图。按天时标题为「按天统计」，按月时为「按月统计」。
- 第二张是折线图，标题为「创建趋势」。
- 系列多于一条时加一条「合计」。图例关掉某条系列后，合计跟着变。

该区间没有任何标签键时，说明没有带标签的沙箱。选了键但计数全是 0 时，说明这些沙箱都没有这个键。

## 实现落点

- 聚合在 BFF：`console/bff/app/history/store.py` 的 `label_stats`，路由在 `console/bff/app/routes/history.py`。
- 聚合在 Python 里完成，和创建趋势共用分桶。标签键不拼进 SQL。
- 页面是 `console/web/src/pages/LabelStatsPage.tsx`。柱状和折线复用 `CreatedTrendChart` 的 `variant`。
- 契约说明写在 `console/docs/07-sandbox-history.md`。
