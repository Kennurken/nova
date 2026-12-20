import * as Haptics from "expo-haptics";
import type { Tabs } from "expo-router";
import { useEffect, useState, type ComponentProps } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePrefs } from "../lib/prefs";
import { Icon, type IconName } from "./icons";
import { toSnap } from "./motion";
import { Text } from "./Text";

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];

const ICONS: Record<string, IconName> = {
  index: "today",
  schedule: "schedule",
  grades: "grades",
  more: "more",
};
const MARK = 28;

/** Four tabs; one bar on the top edge rides to the open one, as in the site's sidebar. */
export function TabBar({ state, emitter, navigateToTab }: TabBarProps) {
  const { t, color } = usePrefs();
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const at = useSharedValue(state.index);
  useEffect(() => {
    at.value = toSnap(state.index);
  }, [at, state.index]);
  const cell = width / state.routes.length;
  const mark = useAnimatedStyle(() => ({
    transform: [{ translateX: at.value * cell + (cell - MARK) / 2 }],
  }));
  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[
        styles.bar,
        {
          backgroundColor: color.surface,
          borderTopColor: color.line,
          paddingBottom: Math.max(insets.bottom, 6),
        },
      ]}
    >
      {width > 0 ? (
        <Animated.View style={[styles.mark, { backgroundColor: color.signal }, mark]} />
      ) : null}
      {state.routes.map((route, index) => {
        const icon = ICONS[route.name];
        if (!icon) return null;
        const open = state.index === index;
        const tone = open ? "signal" : "sub";
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: open }}
            onPress={() => {
              const event = emitter.emit({
                type: "tabPress",
                target: route.key,
                canPreventDefault: true,
              });
              if (open || event.defaultPrevented) return;
              void Haptics.selectionAsync();
              navigateToTab(route.key);
            }}
            style={styles.tab}
          >
            <Icon name={icon} color={color[tone]} />
            <Text
              variant="label"
              tone={tone}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              maxFontSizeMultiplier={1.3}
            >
              {t(`mobile.tab.${icon}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", borderTopWidth: 1 },
  mark: {
    position: "absolute",
    top: -1,
    left: 0,
    width: MARK,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  tab: { flex: 1, minHeight: 58, alignItems: "center", justifyContent: "center", gap: 2 },
});
