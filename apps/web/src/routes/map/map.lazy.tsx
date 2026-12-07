import { createLazyRoute } from "@tanstack/react-router";
import { CampusMap } from "./CampusMap";

export const Route = createLazyRoute("/app/map")({ component: CampusMap });
