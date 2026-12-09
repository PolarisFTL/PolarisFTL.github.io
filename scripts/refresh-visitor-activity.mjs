import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { fetchVisitorActivity } from "./goatcounter-snapshot.mjs";

const output = new URL("../dist/visitor-activity.json", import.meta.url);
const siteContent = new URL("../src/data/site-content.json", import.meta.url);

async function refresh() {
  const { profile } = JSON.parse(await readFile(siteContent, "utf8"));
  const snapshot = await fetchVisitorActivity({
    site: process.env.GOATCOUNTER_SITE,
    token: process.env.GOATCOUNTER_API_TOKEN,
    homepageUrl: profile?.siteUrl,
  });
  const temporary = new URL(`./.visitor-activity-${randomUUID()}.tmp`, output);
  try {
    try {
      await writeFile(temporary, `${JSON.stringify(snapshot)}\n`, { flag: "wx" });
      await rename(temporary, output);
    } finally {
      await rm(temporary, { force: true });
    }
  } catch {
    throw new Error("Could not write dist/visitor-activity.json. Run the site build first.");
  }
}

try {
  await refresh();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
