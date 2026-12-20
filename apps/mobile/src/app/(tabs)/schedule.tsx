import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { usePrefs } from "../../lib/prefs";
import { useStudy } from "../../lib/study";
import { addDays, dayMonth, educationWeek, isoWeekday, lessonsOn, weekStart } from "../../lib/time";
import { weekdayLong, weekdayShort } from "../../lib/words";
import { DayLine } from "../../ui/DayLine";
import { Press } from "../../ui/Press";
import { LoadFailed, Skeleton } from "../../ui/States";
import { family, Text } from "../../ui/Text";

const PAGE = 20;
const DAYS = [0, 1, 2, 3, 4, 5, 6];

function Arrow({ back, label, onPress }: { back?: boolean; label: string; onPress(): void }) {
  const { color } = usePrefs();
  return (
    <Press accessibilityLabel={label} onPress={onPress} depth={0.88} style={styles.arrow}>
      <Svg width={22} height={22} viewBox="0 0 24 24">
        <Path
          d={back ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"}
          stroke={color.ink}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </Svg>
    </Press>
  );
}

/** One day of the strip. Its number changes colour as the marker passes under it. */
function DayTab({
  date,
  index,
  at,
  open,
  today,
  busy,
  onPress,
}: {
  date: string;
  index: number;
  at: SharedValue<number>;
  open: boolean;
  today: boolean;
  busy: boolean;
  onPress(): void;
}) {
  const { t, color } = usePrefs();
  const under = color.onSignal;
  const away = today ? color.signal : color.ink;
  const number = useAnimatedStyle(() => ({
    color: interpolateColor(Math.min(1, Math.abs(at.value - index)), [0, 1], [under, away]),
  }));
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: open }}
      accessibilityLabel={`${t(weekdayLong(date))}, ${dayMonth(date)}`}
      onPress={onPress}
      style={styles.day}
    >
      <Text variant="label" tone={today ? "signal" : "sub"} maxFontSizeMultiplier={1.2}>
        {t(weekdayShort(date))}
      </Text>
      <View style={styles.number}>
        <Animated.Text maxFontSizeMultiplier={1.2} style={[styles.numberText, number]}>
          {Number(date.slice(8))}
        </Animated.Text>
      </View>
      <View style={[styles.dot, { backgroundColor: busy ? color.lineStrong : "transparent" }]} />
    </Pressable>
  );
}

export default function Schedule() {
  const { t, color } = usePrefs();
  const { data, failed, refresh, now } = useStudy();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const still = useReducedMotion();
  const thisWeek = weekStart(now.date);
  const todayIndex = isoWeekday(now.date) - 1;
  const [monday, setMonday] = useState(thisWeek);
  const [index, setIndex] = useState(todayIndex);
  const pager = useAnimatedRef<Animated.ScrollView>();
  const at = useSharedValue(todayIndex);
  const settled = useRef(todayIndex);

  const term = data?.term;
  const week = term
    ? (educationWeek(term, monday) ?? educationWeek(term, addDays(monday, 6)))
    : null;
  const days = useMemo(
    () =>
      DAYS.map((i) => {
        const date = addDays(monday, i);
        return { date, lessons: term ? lessonsOn(data?.lessons ?? [], term, date) : [] };
      }),
    [data?.lessons, monday, term],
  );

  const onIndex = useCallback((next: number) => {
    if (settled.current === next) return;
    settled.current = next;
    setIndex(next);
    void Haptics.selectionAsync();
  }, []);

  // The finger drives the marker directly: it is always where the page is.
  const onScroll = useAnimatedScrollHandler((event) => {
    const before = Math.round(at.value);
    at.value = event.contentOffset.x / width;
    const after = Math.round(at.value);
    if (after !== before) scheduleOnRN(onIndex, after);
  });
  const go = (next: number, animated = !still) =>
    pager.current?.scrollTo({ x: next * width, animated });

  // The pager appears with the data, and a resized window keeps the open day in place.
  const loaded = data !== null;
  useEffect(() => {
    if (loaded) pager.current?.scrollTo({ x: settled.current * width, animated: false });
  }, [loaded, pager, width]);

  const cell = (width - PAGE * 2) / 7;
  const marker = useAnimatedStyle(() => ({
    transform: [{ translateX: at.value * cell + (cell - 40) / 2 }],
  }));

  function turn(weeks: number) {
    const next = addDays(monday, weeks * 7);
    setMonday(next);
    if (next === thisWeek) go(todayIndex);
  }

  return (
    <View style={{ flex: 1, backgroundColor: color.paper, paddingTop: insets.top + 20 }}>
      <View style={styles.head}>
        <View style={styles.titles}>
          <Text variant="title" accessibilityRole="header">
            {t("schedule.title")}
          </Text>
          <Text tone="sub" accessibilityLiveRegion="polite">
            {!data
              ? " "
              : week
                ? t("schedule.weekTitle", {
                    number: week.number,
                    parity: t(`schedule.parity.${week.parity}`),
                  })
                : t("schedule.outsideTerm")}
          </Text>
        </View>
        <Arrow back label={t("schedule.prevWeek")} onPress={() => turn(-1)} />
        <Arrow label={t("schedule.nextWeek")} onPress={() => turn(1)} />
      </View>

      <View
        accessibilityRole="tablist"
        accessibilityLabel={t("schedule.days")}
        style={styles.strip}
      >
        <Animated.View style={[styles.marker, { backgroundColor: color.signal }, marker]} />
        {days.map((day, i) => (
          <DayTab
            key={i}
            date={day.date}
            index={i}
            at={at}
            open={i === index}
            today={day.date === now.date}
            busy={day.lessons.length > 0}
            onPress={() => go(i)}
          />
        ))}
      </View>

      {data ? (
        <Animated.ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={onScroll}
          style={{ flex: 1 }}
        >
          {days.map((day, i) => (
            <ScrollView
              key={i}
              style={{ width }}
              contentContainerStyle={styles.page}
              // Pages aside are out of sight: keep them out of the screen reader too.
              accessibilityElementsHidden={i !== index}
              importantForAccessibility={i === index ? "auto" : "no-hide-descendants"}
            >
              <Text variant="heading" accessibilityRole="header">
                {t("mobile.dayOn", { day: t(weekdayLong(day.date)), date: dayMonth(day.date) })}
              </Text>
              {day.lessons.length > 0 ? (
                <DayLine lessons={day.lessons} minute={day.date === now.date ? now.minute : null} />
              ) : (
                <Text tone="sub">{t("schedule.noClasses")}</Text>
              )}
            </ScrollView>
          ))}
        </Animated.ScrollView>
      ) : (
        <View style={styles.page}>
          {failed ? (
            <LoadFailed onRetry={() => void refresh()} />
          ) : (
            [0, 1, 2].map((i) => <Skeleton key={i} height={72} />)
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", paddingLeft: PAGE, paddingRight: 8 },
  titles: { flex: 1, gap: 4 },
  arrow: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  strip: { flexDirection: "row", marginHorizontal: PAGE, marginTop: 16 },
  day: { flex: 1, alignItems: "center", minHeight: 76 },
  number: { height: 40, marginTop: 4, alignItems: "center", justifyContent: "center" },
  numberText: { fontFamily: family.bold, fontSize: 18, fontVariant: ["tabular-nums"] },
  marker: { position: "absolute", top: 21, left: 0, width: 40, height: 40, borderRadius: 10 },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 4 },
  page: { paddingHorizontal: PAGE, paddingTop: 12, paddingBottom: 32, gap: 18 },
});
