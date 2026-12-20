/** A day as a line down the screen: lessons hang on it, and on today it fills with the clock. */
import type { LessonOut } from "@nova/api-client";
import { useEffect } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { usePrefs } from "../lib/prefs";
import { minutesOf, progressOf } from "../lib/time";
import { shortName } from "../lib/words";
import { ease } from "./motion";
import { Plate } from "./Plate";
import { Text } from "./Text";

/** The column of times grows with the phone's text size, up to this much. */
const TIME_WIDTH = 50;
const TIME_SCALE = 1.4;

function Row({
  lesson,
  minute,
  last,
}: {
  lesson: LessonOut;
  /** Minute of the day when this day is today, otherwise `null`. */
  minute: number | null;
  last: boolean;
}) {
  const { t, color } = usePrefs();
  const { fontScale } = useWindowDimensions();
  const past = minute !== null && minute >= minutesOf(lesson.ends_at);
  const current = minute !== null && !past && minute >= minutesOf(lesson.starts_at);
  const share = minute === null ? 0 : progressOf(lesson, minute);
  const filled = useSharedValue(0);
  useEffect(() => {
    filled.value = ease(share, 900);
  }, [filled, share]);
  const fill = useAnimatedStyle(() => ({ height: `${filled.value * 100}%` }));
  const left = minute === null ? 0 : minutesOf(lesson.ends_at) - minute;
  return (
    <View style={styles.row}>
      <View style={{ width: TIME_WIDTH * Math.min(TIME_SCALE, Math.max(1, fontScale)) }}>
        <Text
          variant="strong"
          tabular
          numberOfLines={1}
          maxFontSizeMultiplier={TIME_SCALE}
          tone={past ? "sub" : "ink"}
        >
          {lesson.starts_at}
        </Text>
        <Text
          variant="small"
          tabular
          numberOfLines={1}
          maxFontSizeMultiplier={TIME_SCALE}
          tone="sub"
        >
          {lesson.ends_at}
        </Text>
      </View>
      <View style={styles.rail}>
        <View style={[styles.line, { backgroundColor: color.lineStrong }, last && styles.lineEnd]}>
          <Animated.View style={[styles.fill, { backgroundColor: color.signal }, fill]} />
        </View>
        <View
          style={[
            styles.knot,
            {
              borderColor: current || past ? color.signal : color.lineStrong,
              backgroundColor: current ? color.signal : color.paper,
            },
          ]}
        />
      </View>
      <View style={styles.what}>
        <Text variant="strong" tone={past ? "sub" : "ink"}>
          {lesson.subject.name}
        </Text>
        <Text variant="small" tone="sub">
          {t(`lessonType.${lesson.lesson_type}`)}, {shortName(lesson.teacher.full_name)}
        </Text>
        {current ? (
          <Text variant="label" tone="signal">
            {t("schedule.minutesLeft", { minutes: left })}
          </Text>
        ) : null}
      </View>
      <View style={past && styles.past}>
        <Plate room={lesson.room?.name ?? null} />
      </View>
    </View>
  );
}

export function DayLine({
  lessons,
  minute,
}: {
  lessons: readonly LessonOut[];
  minute: number | null;
}) {
  return (
    <View>
      {lessons.map((lesson, i) => (
        <Row key={lesson.id} lesson={lesson} minute={minute} last={i === lessons.length - 1} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10, minHeight: 84 },
  rail: { width: 14, alignItems: "center" },
  line: { position: "absolute", top: 11, bottom: -11, width: 2 },
  lineEnd: { bottom: 18 },
  fill: { width: 2 },
  knot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, marginTop: 5 },
  what: { flex: 1, gap: 2, paddingBottom: 18 },
  past: { opacity: 0.55 },
});
