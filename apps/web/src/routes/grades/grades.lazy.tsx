import { createLazyRoute } from "@tanstack/react-router";
import { GradesJournal } from "./GradesJournal";

export const Route = createLazyRoute("/app/grades")({ component: GradesJournal });
