// Writes css/tokens.css from src/index.ts. A test fails when the file is stale.
import { writeFileSync } from "node:fs";
import { URL } from "node:url";
import { formatStylesheet } from "./format.mjs";

writeFileSync(new URL("../css/tokens.css", import.meta.url), await formatStylesheet());
