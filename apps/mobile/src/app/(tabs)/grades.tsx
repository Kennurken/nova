import type { GradeOut } from "@nova/api-client";
import * as Haptics from "expo-haptics";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import {
  LOW_SCORE,
  mean,
  subjectRecords,
  weeklyAverages,
  type SubjectRecord,
} from "../../lib/grades";
import { usePrefs } from "../../lib/prefs";
import { useStudy } from "../../lib/study";
import { dayMonth } from "../../lib/time";
import { HistorySheet } from "../../ui/HistorySheet";
import { Press } from "../../ui/Press";
import { Screen } from "../../ui/Screen";
import { Message, Skeleton } from "../../ui/States";
import { family, Text } from "../../ui/Text";
import { Trend } from "../../ui/Trend";
import { toSnap } from "../../ui/motion";

/** One decimal; Kazakh and Russian write it with a comma. */
function useDecimal() {
  const { locale } = usePrefs();
  return (value: number) => value.toFixed(1).replace(".", locale === "en" ? "." : ",");
}

/** Counts up from zero the first time, and from the old number to the new one later. */
function useCount(target: number): number {
  const still = useReducedMotion();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (still) return;
    let frame = 0;
    let from: number | null = null;
    const start = performance.now();
    const step = () => {
      const share = Math.min(1, (performance.now() - start) / 1100);
      setShown((value) => {
        from ??= value;
        return share === 1 ? target : from + (target - from) * (1 - (1 - share) ** 4);
      });
      if (share < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [still, target]);
  return still ? target : shown;
}

function Average({ value }: { value: number }) {
  const { t } = usePrefs();
  const decimal = useDecimal();
  const shown = useCount(value);
  return (
    <View accessible accessibilityLabel={`${t("mobile.average")}: ${decimal(value)}`}>
      <Text tabular maxFontSizeMultiplier={1.2} style={styles.average}>
        {decimal(shown)}
      </Text>
      <Text tone="sub">{t("mobile.average")}</Text>
    </View>
  );
}

type OpenGrade = (grade: GradeOut, title: string) => void;

function Chip({ grade, subject, onOpen }: { grade: GradeOut; subject: string; onOpen: OpenGrade }) {
  const { t, color } = usePrefs();
  const low = grade.points < LOW_SCORE;
  const caption =
    grade.kind === "class" && grade.held_on
      ? dayMonth(grade.held_on)
      : t(`gradeKind.${grade.kind}`);
  return (
    <Press
      accessibilityLabel={t("grades.mine.gradeLabel", { what: caption, points: grade.points })}
      onPress={() => onOpen(grade, `${subject}, ${caption}`)}
      depth={0.92}
      style={[styles.chip, { borderColor: low ? color.busy : color.line }]}
    >
      <Text variant="strong" tabular tone={low ? "busy" : "ink"}>
        {grade.points}
      </Text>
      <Text variant="label" tone="sub" tabular maxFontSizeMultiplier={1.2}>
        {caption}
      </Text>
    </Press>
  );
}

function Subject({
  record,
  open,
  onToggle,
  onOpen,
}: {
  record: SubjectRecord;
  open: boolean;
  onToggle(): void;
  onOpen: OpenGrade;
}) {
  const { t, color } = usePrefs();
  const decimal = useDecimal();
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.value = toSnap(open ? 1 : 0);
  }, [open, turn]);
  const arrow = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 180}deg` }] }));
  const grades = [...record.milestones, ...record.classes];
  const low = record.average !== null && record.average < LOW_SCORE;
  return (
    <Animated.View
      layout={LinearTransition.springify().damping(26).stiffness(260)}
      style={[styles.subject, { borderBottomColor: color.line }]}
    >
      <Press
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        depth={0.985}
        style={styles.subjectHead}
      >
        <Text variant="strong" style={styles.subjectName}>
          {record.name}
        </Text>
        <Text variant="heading" tabular tone={low ? "busy" : "ink"}>
          {record.average === null ? "–" : decimal(record.average)}
        </Text>
        <Animated.View style={arrow}>
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Path
              d="M5 9l7 7 7-7"
              stroke={color.sub}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </Svg>
        </Animated.View>
      </Press>
      {open ? (
        <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(120)}>
          {grades.length > 0 ? (
            <View style={styles.chips}>
              {grades.map((grade) => (
                <Chip key={grade.id} grade={grade} subject={record.name} onOpen={onOpen} />
              ))}
            </View>
          ) : (
            <Text variant="small" tone="sub" style={styles.none}>
              {t("grades.mine.noGrades")}
            </Text>
          )}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

export default function Grades() {
  const { t } = usePrefs();
  const { data } = useStudy();
  const [openId, setOpenId] = useState<string | null>(null);
  const [history, setHistory] = useState<{ grade: GradeOut; title: string } | null>(null);

  const term = data?.term;
  const records = useMemo(
    () => (data ? subjectRecords(data.grades, data.lessons, data.subjects) : []),
    [data],
  );
  const weeks = useMemo(
    () => (data && term ? weeklyAverages(data.grades, term) : []),
    [data, term],
  );
  const average = data ? mean(data.grades.map((g) => g.points)) : null;

  return (
    <>
      <Screen
        title={t("mobile.tab.grades")}
        lede={term?.name}
        skeleton={
          <>
            <Skeleton height={96} width="50%" />
            <Skeleton height={132} />
            <Skeleton height={56} />
            <Skeleton height={56} />
          </>
        }
      >
        {average !== null ? <Average value={average} /> : null}
        {weeks.length > 1 ? (
          <View style={styles.trend}>
            <Text variant="strong">{t("grades.mine.trendTitle")}</Text>
            <Trend points={weeks} label={t("grades.mine.trendTitle")} />
          </View>
        ) : null}
        {records.length > 0 ? (
          <View>
            <Text variant="heading" accessibilityRole="header">
              {t("grades.mine.subjects")}
            </Text>
            {records.map((record) => (
              <Subject
                key={record.id}
                record={record}
                open={record.id === openId}
                onToggle={() => {
                  void Haptics.selectionAsync();
                  setOpenId((id) => (id === record.id ? null : record.id));
                }}
                onOpen={(grade, title) => setHistory({ grade, title })}
              />
            ))}
          </View>
        ) : (
          <Message title={t("grades.mine.emptyTitle")} text={t("grades.mine.emptyText")} />
        )}
      </Screen>
      {history ? <HistorySheet {...history} onClose={() => setHistory(null)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  average: { fontFamily: family.heavy, fontSize: 64, lineHeight: 70, letterSpacing: -2 },
  trend: { gap: 10 },
  subject: { borderBottomWidth: 1, overflow: "hidden" },
  subjectHead: {
    minHeight: 60,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  subjectName: { flex: 1 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingBottom: 16 },
  chip: {
    minWidth: 62,
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  none: { paddingBottom: 16 },
});
