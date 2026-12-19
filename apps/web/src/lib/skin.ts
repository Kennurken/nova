/**
 * The shop theme a student wears (DF7), as `data-skin` on `<html>`: the whole site takes
 * its colours (`skins` in `@nova/ui-tokens`). Somebody else's theme never goes here, it
 * colours only their profile.
 */
import { SKINS, type Skin } from "@nova/ui-tokens";
import { useEffect } from "react";
import { shopApi } from "./authStore";
import { withViewTransition } from "./motion";

/** `theme.forest` -> `forest`; null for nothing worn or a theme this build does not know. */
export function skinOf(itemId: string | null | undefined): Skin | null {
  return SKINS.find((skin) => itemId === `theme.${skin}`) ?? null;
}

// Counts the choices made by hand, so a slow first answer never undoes a newer one.
let choices = 0;

function setSkin(skin: Skin | null): void {
  const root = document.documentElement;
  if (skin) root.dataset.skin = skin;
  else delete root.dataset.skin;
}

/** Puts a theme on or takes it off (`null`) at once, with a cross-fade. */
export function wearTheme(itemId: string | null): void {
  choices += 1;
  const skin = skinOf(itemId);
  if ((document.documentElement.dataset.skin ?? null) === skin) return;
  void withViewTransition(() => setSkin(skin));
}

/** Wears the signed-in student's own theme while they are in the cabinet. */
export function useOwnSkin(studentId: string | undefined): void {
  useEffect(() => {
    if (!studentId) return;
    let gone = false;
    const before = choices;
    shopApi.my().then(
      (shop) => {
        if (!gone && choices === before) setSkin(skinOf(shop.equipped.theme));
      },
      // Decoration only: without an answer the site keeps its usual colours.
      () => undefined,
    );
    return () => {
      gone = true;
      setSkin(null);
    };
  }, [studentId]);
}
