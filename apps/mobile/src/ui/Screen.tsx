import type { ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePrefs } from "../lib/prefs";
import { useStudy } from "../lib/study";
import { LoadFailed } from "./States";
import { Text } from "./Text";

/** A scrolling tab with pull to refresh, and one answer for loading, failure and old data. */
export function Screen({
  title,
  lede,
  skeleton,
  children,
}: {
  title: string;
  lede?: string | undefined;
  skeleton?: ReactNode;
  children: ReactNode;
}) {
  const { t, color } = usePrefs();
  const { data, failed, refreshing, refresh } = useStudy();
  const insets = useSafeAreaInsets();
  const waiting = skeleton !== undefined && !data;
  return (
    <ScrollView
      style={{ backgroundColor: color.paper }}
      contentContainerStyle={[styles.page, { paddingTop: insets.top + 20 }]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing && data !== null}
          onRefresh={() => void refresh()}
          progressViewOffset={insets.top}
          tintColor={color.signal}
          colors={[color.signal]}
          progressBackgroundColor={color.surface}
        />
      }
    >
      <View style={styles.head}>
        <Text variant="title" accessibilityRole="header">
          {title}
        </Text>
        {lede ? <Text tone="sub">{lede}</Text> : null}
      </View>
      {failed && data ? (
        <Text variant="small" tone="soonText" accessibilityLiveRegion="polite">
          {t("mobile.refreshFailed")}
        </Text>
      ) : null}
      {waiting ? failed ? <LoadFailed onRetry={() => void refresh()} /> : skeleton : children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 20, paddingBottom: 32, gap: 20 },
  head: { gap: 4 },
});
