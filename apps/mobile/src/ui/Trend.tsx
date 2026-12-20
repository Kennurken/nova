/** The weekly average as one line that draws itself from the first week to the last. */
import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, { useAnimatedProps, useSharedValue, withDelay } from "react-native-reanimated";
import Svg, { Circle, Line, Path, Text as SvgText } from "react-native-svg";
import type { WeekPoint } from "../lib/grades";
import { usePrefs } from "../lib/prefs";
import { ease } from "./motion";
import { family } from "./Text";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const HEIGHT = 132;
const TOP = 10;
const BOTTOM = 24;
const LEFT = 28;
const RIGHT = 8;

export function Trend({ points, label }: { points: readonly WeekPoint[]; label: string }) {
  const { color } = usePrefs();
  const [width, setWidth] = useState(0);
  const drawn = useSharedValue(0);
  const ready = width > 0 && points.length > 1;
  useEffect(() => {
    if (!ready) return;
    drawn.value = 0;
    drawn.value = withDelay(180, ease(1, 1300));
  }, [drawn, ready, points]);

  const averages = points.map((p) => p.average);
  const low = Math.max(0, Math.floor((Math.min(...averages) - 4) / 10) * 10);
  const high = Math.min(100, Math.ceil((Math.max(...averages) + 4) / 10) * 10);
  const first = points[0]?.week ?? 0;
  const lastPoint = points[points.length - 1];
  const span = (lastPoint?.week ?? 1) - first || 1;
  const x = (week: number) => LEFT + ((week - first) / span) * (width - LEFT - RIGHT);
  const y = (value: number) =>
    TOP + (1 - (value - low) / (high - low || 1)) * (HEIGHT - TOP - BOTTOM);

  const places = points.map((p) => ({ x: x(p.week), y: y(p.average) }));
  const length = places.reduce((sum, p, i) => {
    const before = places[i - 1];
    return before ? sum + Math.hypot(p.x - before.x, p.y - before.y) : sum;
  }, 0);
  const d = places.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("");
  const end = places[places.length - 1];

  const line = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - drawn.value) }));
  const dot = useAnimatedProps(() => ({ r: 5 * Math.max(0, (drawn.value - 0.85) / 0.15) }));
  const word = { fontSize: 12, fontFamily: family.regular, fill: color.sub };

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: HEIGHT }}
    >
      {ready && end && lastPoint ? (
        <Svg width={width} height={HEIGHT}>
          {[low, high].map((value) => (
            <Line
              key={value}
              x1={LEFT}
              x2={width - RIGHT}
              y1={y(value)}
              y2={y(value)}
              stroke={color.line}
            />
          ))}
          {[low, high].map((value) => (
            <SvgText key={value} x={0} y={y(value) + 4} {...word}>
              {value}
            </SvgText>
          ))}
          {[first, lastPoint.week].map((week, i) => (
            <SvgText
              key={week}
              x={x(week)}
              y={HEIGHT - 4}
              textAnchor={i ? "end" : "start"}
              {...word}
            >
              {week}
            </SvgText>
          ))}
          <AnimatedPath
            d={d}
            fill="none"
            stroke={color.signal}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            strokeDasharray={[length, length]}
            animatedProps={line}
          />
          <AnimatedCircle cx={end.x} cy={end.y} fill={color.signal} animatedProps={dot} />
        </Svg>
      ) : null}
    </View>
  );
}
