import { LOCALES } from "@nova/i18n";
import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { THEME_PREFERENCES, usePrefs } from "../lib/prefs";
import { toSnap } from "./motion";
import { Text } from "./Text";

/** A row of choices with one marker that slides to the chosen one. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(value: T): void;
}) {
  const { color } = usePrefs();
  const [width, setWidth] = useState(0);
  const index = options.findIndex((o) => o.value === value);
  const at = useSharedValue(index);
  useEffect(() => {
    at.value = toSnap(index);
  }, [at, index]);
  const cell = width / options.length;
  const marker = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * cell }] }));
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width - 6)}
      style={[styles.track, { backgroundColor: color.muted }]}
    >
      <Animated.View
        style={[styles.marker, { width: cell, backgroundColor: color.surface }, marker]}
      />
      {options.map((option) => (
        <Pressable
          key={option.value}
          accessibilityRole="radio"
          accessibilityState={{ checked: option.value === value }}
          onPress={() => {
            void Haptics.selectionAsync();
            onChange(option.value);
          }}
          style={styles.option}
        >
          <Text
            variant="label"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            maxFontSizeMultiplier={1.3}
            tone={option.value === value ? "ink" : "sub"}
          >
            {option.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function LanguageSwitch() {
  const { t, locale, setLocale } = usePrefs();
  return (
    <Segmented
      label={t("language.label")}
      options={LOCALES.map((value) => ({ value, label: t(`language.${value}`) }))}
      value={locale}
      onChange={setLocale}
    />
  );
}

export function ThemeSwitch() {
  const { t, preference, setPreference } = usePrefs();
  return (
    <Segmented
      label={t("theme.label")}
      options={THEME_PREFERENCES.map((value) => ({ value, label: t(`theme.${value}`) }))}
      value={preference}
      onChange={setPreference}
    />
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", borderRadius: 10, padding: 3 },
  marker: { position: "absolute", left: 3, top: 3, bottom: 3, borderRadius: 8 },
  option: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
});
