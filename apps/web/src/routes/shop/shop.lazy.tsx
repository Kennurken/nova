import { createLazyRoute } from "@tanstack/react-router";
import { Shop } from "./Shop";

export const Route = createLazyRoute("/app/shop")({ component: Shop });
