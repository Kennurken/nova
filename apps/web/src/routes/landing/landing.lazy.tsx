import { createLazyRoute } from "@tanstack/react-router";
import { Landing } from "./Landing";

export const Route = createLazyRoute("/welcome")({ component: Landing });
