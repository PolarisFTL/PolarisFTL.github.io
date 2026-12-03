import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { profile } from "./src/data/content.ts";

const title = `${profile.name} | ${profile.field} Researcher`;
const description = `${profile.name} is a Ph.D. student at ${profile.affiliation} researching multimodal object detection, adverse-weather vision, and reliable visual perception.`;
const shareImagePath = profile.portrait.src === "images/profile/icon.webp"
  ? "images/profile/icon-social.jpg"
  : profile.portrait.src;
const socialImage = new URL(shareImagePath, profile.siteUrl).href;
const escapedTitle = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    {
      name: "homepage-metadata",
      transformIndexHtml() {
        const openGraph = {
          type: "website",
          title,
          description,
          url: profile.siteUrl,
          image: socialImage,
          "image:alt": profile.portrait.alt,
          "image:width": String(profile.portrait.width),
          "image:height": String(profile.portrait.height),
        };

        return [
          { tag: "title", children: escapedTitle },
          { tag: "meta", attrs: { name: "description", content: description } },
          { tag: "link", attrs: { rel: "canonical", href: profile.siteUrl } },
          ...Object.entries(openGraph).map(([key, content]) => ({
            tag: "meta",
            attrs: { property: `og:${key}`, content },
          })),
        ].map((tag) => ({ ...tag, injectTo: "head" as const }));
      },
    },
  ],
});
