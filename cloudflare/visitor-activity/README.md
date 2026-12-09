# 访客统计 Worker

Worker 每 10 分钟从 GoatCounter 读取汇总数据。SQLite Durable Object 持久保存最近一次成功结果。首次访问无快照时会尝试初始化，失败后等待 60 秒才接受下一次初始化。公开接口返回统计数据，主页可使用同源静态快照应对接口暂时不可用。

## 安装和验证

从项目根目录执行以下命令。构建检查使用 Wrangler 本地打包，无需登录。

```sh
node --test cloudflare/visitor-activity/index.test.mjs
pnpm dlx wrangler@4.171.1 deploy --dry-run --config cloudflare/visitor-activity/wrangler.jsonc
```

## 部署和配置

1. 使用 Wrangler 登录 Cloudflare。首次在该账户启用 Workers 时，按提示设置 `workers.dev` 子域名。
2. 确认 `wrangler.jsonc` 中的 `GOATCOUNTER_SITE` 和 `HOMEPAGE_URL`。推荐使用 Worker 的 SQLite Durable Object 迁移，由 Wrangler 创建存储。
3. 部署 Worker 后，将具有 **Read statistics** 权限并限定到本站的 GoatCounter API 密钥录入 Wrangler 的交互提示。密钥创建者的 GoatCounter 时区应为 UTC。

```sh
pnpm dlx wrangler@4.171.1 login
pnpm dlx wrangler@4.171.1 deploy --config cloudflare/visitor-activity/wrangler.jsonc
pnpm dlx wrangler@4.171.1 secret put GOATCOUNTER_API_TOKEN --config cloudflare/visitor-activity/wrangler.jsonc
```

4. 用部署命令输出的 Worker 地址访问 `/visitor-activity.json`。首次得到 HTTP 503 时可在 60 秒后再试。成功响应包含最新数据截止日期 `through` 和更新时间 `updatedAt`。截止日期包含 UTC 当天的部分数据。

参考 [Cloudflare 密钥](https://developers.cloudflare.com/workers/configuration/secrets/)、[Durable Objects](https://developers.cloudflare.com/durable-objects/get-started/) 和 [定时触发器](https://developers.cloudflare.com/workers/configuration/cron-triggers/)。
