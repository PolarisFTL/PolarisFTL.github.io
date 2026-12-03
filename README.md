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
