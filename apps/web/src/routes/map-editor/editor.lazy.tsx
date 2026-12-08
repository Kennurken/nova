import { createLazyRoute } from "@tanstack/react-router";
import { MapEditor } from "./MapEditor";

export const Route = createLazyRoute("/app/map/edit")({ component: MapEditor });
