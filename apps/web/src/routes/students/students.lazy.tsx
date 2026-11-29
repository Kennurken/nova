import { createLazyRoute } from "@tanstack/react-router";
import { Students } from "./Students";

export const Route = createLazyRoute("/app/students")({ component: Students });
