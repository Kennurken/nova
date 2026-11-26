import { fileURLToPath, URL } from "node:url";
import * as prettier from "prettier";
import { webStylesheet } from "../src/index.ts";

/** The generated stylesheet, formatted with the repo's Prettier config. */
export async function formatStylesheet() {
  const file = fileURLToPath(new URL("../css/tokens.css", import.meta.url));
  const options = (await prettier.resolveConfig(file)) ?? {};
  return prettier.format(webStylesheet(), { ...options, filepath: file });
}
