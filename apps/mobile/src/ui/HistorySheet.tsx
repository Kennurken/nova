/** Who set the grade and who changed it: every entry of the journal, in order. */
import type { GradeHistory, GradeOut } from "@nova/api-client";
import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { usePrefs } from "../lib/prefs";
import { api } from "../lib/session";
import { campusNow, dayMonth } from "../lib/time";
import { Button } from "./Button";
import { LoadFailed, Skeleton } from "./States";
import { family, Text } from "./Text";
import { ease, snap, toSnap } from "./motion";

const clock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

export function HistorySheet({
  grade,
  title,
  onClose,
}: {
  grade: GradeOut;
  title: string;
  onClose(): void;
}) {
  const { t, color } = usePrefs();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [history, setHistory] = useState<GradeHistory | null>(null);
  const [failed, setFailed] = useState(false);
  const down = useSharedValue(height);

  const load = useCallback(() => {
    setFailed(false);
    api.grades.history(grade.id).then(setHistory, () => setFailed(true));
  }, [grade.id]);
  useEffect(load, [load]);
  useEffect(() => {
    down.value = toSnap(0);
  }, [down]);

  const close = useCallback(() => {
    down.value = ease(height, 240);
    setTimeout(onClose, 200);
  }, [down, height, onClose]);

  const drag = Gesture.Pan()
    .onChange((event) => {
      down.value = Math.max(0, down.value + event.changeY);
    })
    .onEnd((event) => {
      if (down.value > 110 || event.velocityY > 700) scheduleOnRN(close);
      else down.value = withSpring(0, snap);
    });
  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: down.value }] }));
  const shade = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - down.value / 420) }));

  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.shade, shade]}>
          <Pressable
            accessibilityLabel={t("mobile.close")}
            style={StyleSheet.absoluteFill}
            onPress={close}
          />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            { backgroundColor: color.surface, maxHeight: height * 0.8 },
            { paddingBottom: insets.bottom + 12 },
            sheet,
          ]}
        >
          <GestureDetector gesture={drag}>
            <View style={styles.grip}>
              <View style={[styles.handle, { backgroundColor: color.lineStrong }]} />
              <View style={styles.head}>
                <View style={styles.titles}>
                  <Text variant="heading" accessibilityRole="header">
                    {t("mobile.history")}
                  </Text>
                  <Text variant="small" tone="sub">
                    {title}
                  </Text>
                </View>
                <Text tabular style={styles.points}>
                  {grade.points}
                </Text>
              </View>
            </View>
          </GestureDetector>
          <ScrollView style={styles.list} contentContainerStyle={styles.events}>
            {failed ? <LoadFailed onRetry={load} /> : null}
            {!failed && !history ? <Skeleton height={56} /> : null}
            {history?.events.map((event) => {
              const when = campusNow(new Date(event.occurred_at));
              return (
                <View key={event.seq} style={[styles.event, { borderLeftColor: color.signal }]}>
                  <Text variant="strong">
                    {event.old_points === null
                      ? t("mobile.historySet", { points: event.new_points })
                      : t("mobile.historyChanged", {
                          previous: event.old_points,
                          points: event.new_points,
                        })}
                  </Text>
                  <Text variant="small" tone="sub">
                    {event.actor_name ?? t(`role.${event.actor_role}`)}, {dayMonth(when.date)},{" "}
                    {clock(when.minute)}
                  </Text>
                  {event.reason ? (
                    <Text variant="small">
                      {t("grades.history.reason", { reason: event.reason })}
                    </Text>
                  ) : null}
                </View>
              );
            })}
            {history ? (
              <Text variant="small" tone={history.intact ? "freeText" : "busy"}>
                {t(history.intact ? "grades.history.intact" : "grades.history.broken")}
              </Text>
            ) : null}
          </ScrollView>
          <Button kind="quiet" label={t("mobile.close")} onPress={close} />
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  shade: { backgroundColor: "rgba(6,12,18,0.55)" },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  grip: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14, gap: 12 },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  titles: { flex: 1, gap: 2 },
  points: { fontFamily: family.heavy, fontSize: 36, lineHeight: 42 },
  list: { flexGrow: 0 },
  events: { paddingHorizontal: 20, paddingBottom: 12, gap: 16 },
  event: { borderLeftWidth: 2, paddingLeft: 14, gap: 2 },
});
