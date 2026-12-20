import type { LessonOut } from "@nova/api-client";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { usePrefs } from "../../lib/prefs";
import { useSession } from "../../lib/session";
import { useStudy } from "../../lib/study";
import {
  educationWeek,
  floorOf,
  lessonsOn,
  nextLesson,
  progressOf,
  type CampusNow,
  type NextLesson,
} from "../../lib/time";
import { countdown, givenName, shortName, weekdayLong } from "../../lib/words";
import { DayLine } from "../../ui/DayLine";
import { SwingingPlate } from "../../ui/Plate";
import { Screen } from "../../ui/Screen";
import { Message, Skeleton } from "../../ui/States";
import { family, Text } from "../../ui/Text";
import { ease } from "../../ui/motion";

function Progress({ lesson, minute }: { lesson: LessonOut; minute: number }) {
  const { gradient } = usePrefs();
  const share = useSharedValue(0);
  const target = progressOf(lesson, minute);
  useEffect(() => {
    share.value = ease(target, 1100);
  }, [share, target]);
  const style = useAnimatedStyle(() => ({ width: `${share.value * 100}%` }));
  return (
    <View style={styles.track}>
      <Animated.View style={[styles.passed, { backgroundColor: gradient.onGrad }, style]} />
    </View>
  );
}

function Hero({ next, now }: { next: NextLesson; now: CampusNow }) {
  const { t, gradient } = usePrefs();
  const { lesson } = next;
  const main = { color: gradient.onGrad };
  const second = { color: gradient.onGradSub };
  const room = lesson.room;
  return (
    <LinearGradient
      colors={[gradient.stops.ink, gradient.stops.signal]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.hero}
    >
      <View style={styles.heroTop}>
        <SwingingPlate room={room?.name ?? null} />
        <View style={styles.heroTime}>
          <Text variant="strong" style={second}>
            {t(next.current ? "homeStudent.now" : "mobile.next")}
          </Text>
          <Text
            tabular
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.2}
            style={[styles.clock, main]}
          >
            {lesson.starts_at}
          </Text>
          <Text variant="strong" style={main}>
            {countdown(next, now, t)}
          </Text>
        </View>
      </View>
      {next.current ? <Progress lesson={lesson} minute={now.minute} /> : null}
      <View style={styles.heroWhat}>
        <Text variant="heading" style={main}>
          {lesson.subject.name}
        </Text>
        <Text variant="small" style={second}>
          {t(`lessonType.${lesson.lesson_type}`)}, {shortName(lesson.teacher.full_name)}
        </Text>
        {room ? (
          <Text variant="small" style={second}>
            {t("homeStudent.place", { building: room.building_name, floor: floorOf(room.name) })}
          </Text>
        ) : null}
      </View>
    </LinearGradient>
  );
}

export default function Today() {
  const { t } = usePrefs();
  const { state } = useSession();
  const { data, now } = useStudy();
  const name = state.status === "signed-in" ? givenName(state.me.full_name) : "";
  const hour = now.minute / 60;
  const greeting =
    hour >= 5 && hour < 12
      ? "home.greetingMorning"
      : hour >= 12 && hour < 18
        ? "home.greetingDay"
        : "home.greetingEvening";

  const term = data?.term;
  const week = term ? educationWeek(term, now.date) : null;
  const next = term ? nextLesson(data.lessons, term, now) : null;
  // A free or finished day shows the next day with lessons instead of an empty list.
  const day = next?.date ?? now.date;
  const lessons = term ? lessonsOn(data.lessons, term, day) : [];
  const today = day === now.date;

  return (
    <Screen
      title={t(greeting, { name })}
      lede={
        week
          ? t("schedule.weekTitle", {
              number: week.number,
              parity: t(`schedule.parity.${week.parity}`),
            })
          : undefined
      }
      skeleton={
        <>
          <Skeleton height={250} />
          <Skeleton height={64} />
          <Skeleton height={64} />
        </>
      }
    >
      {next ? (
        <>
          <Hero next={next} now={now} />
          <View style={styles.day}>
            <Text variant="heading" accessibilityRole="header">
              {t(today ? "homeStudent.todayTitle" : weekdayLong(day))}
            </Text>
            <DayLine lessons={lessons} minute={today ? now.minute : null} />
          </View>
        </>
      ) : (
        <Message title={t("homeStudent.nextEmptyTitle")} text={t("homeStudent.nextEmptyText")} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: 18, padding: 18, gap: 18, overflow: "hidden" },
  heroTop: { flexDirection: "row", gap: 18, alignItems: "center" },
  heroTime: { flex: 1, gap: 2 },
  clock: { fontFamily: family.heavy, fontSize: 44, lineHeight: 50, letterSpacing: -1 },
  heroWhat: { gap: 2 },
  track: {
    height: 5,
    borderRadius: 3,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.24)",
  },
  passed: { height: 5, borderRadius: 3 },
  day: { gap: 16 },
});
