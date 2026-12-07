import { createLazyRoute } from "@tanstack/react-router";
import { Schedule } from "./Schedule";

export const Route = createLazyRoute("/app/schedule")({ component: Schedule });
