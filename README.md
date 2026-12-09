# Tianle Fang — Academic Homepage

Personal academic homepage for Tianle Fang, a computer vision Ph.D. student at Jilin University.

## Local development

Install Node.js 24 and pnpm 11, then run:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Run `pnpm admin` to open the local content editor at `http://127.0.0.1:5174/`. Website content is stored in `src/data/site-content.json`. The editor runs locally.

## GitHub Pages

Select **GitHub Actions** as the source in the repository's **Settings → Pages**. The **Deploy academic homepage** workflow builds and publishes `dist/` on website changes to the default branch. It can also run manually from the Actions tab. Run `pnpm build` to verify the production build locally.

## Visitor activity

GoatCounter counts homepage visits. The Cloudflare Worker aggregates the last 30 UTC days, including today, and refreshes the data every ten minutes. See [Worker setup](cloudflare/visitor-activity/README.md).

Set the repository's `VISITOR_ACTIVITY_URL` Actions variable to the HTTPS Worker endpoint. The Pages build verifies its data and CORS before using it. Keep `GOATCOUNTER_SITE` and the read-only `GOATCOUNTER_API_TOKEN` Actions secret configured so Pages can continue publishing a daily same-origin fallback snapshot.
