import rawContent from "./site-content.json" with { type: "json" };
import { validateSiteContent } from "./validate.ts";

export const siteContent = validateSiteContent(rawContent);
export const { profile, publications, news, education, awards, services } = siteContent;
