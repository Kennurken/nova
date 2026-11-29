import { useSyncExternalStore } from "react";
import { type AuthState, getSnapshot, subscribe } from "./authStore";

export function useAuth(): AuthState {
  return useSyncExternalStore(subscribe, getSnapshot);
}
