/**
 * The letter N gathered from dots, as on the site's first page. The dots fly in from the
 * sides once; a press scatters them and they find their places again.
 */
import { useEffect } from "react";
import { Pressable, StyleSheet } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { ease } from "./motion";

const ROWS = ["##....##", "###...##", "####..##", "##.##.##", "##..####", "##...###", "##....##"];
const STEP = 13;
const DOT = 9;

const DOTS = ROWS.flatMap((row, y) =>
  [...row].flatMap((cell, x) => {
    if (cell !== "#") return [];
    // Fixed scatter from the dot's place: the same picture each time, no jump on re-render.
    const turn = (x * 37 + y * 71) % 360;
    const reach = 90 + ((x * 53 + y * 29) % 120);
    return [
      {
        x,
        y,
        dx: Math.cos((turn * Math.PI) / 180) * reach,
        dy: Math.sin((turn * Math.PI) / 180) * reach,
      },
    ];
  }),
);
const WIDTH = 8 * STEP;
const HEIGHT = ROWS.length * STEP;

function Dot({
  dot,
  index,
  apart,
  from,
  color,
}: {
  dot: (typeof DOTS)[number];
  index: number;
  apart: SharedValue<number>;
  /** Where it starts: 1 is scattered, 0 is in place. */
  from: number;
  color: string;
}) {
  const own = useSharedValue(from);
  useEffect(() => {
    own.value = withDelay(index * 14, withSpring(0, { damping: 15, stiffness: 90 }));
  }, [index, own]);
  const style = useAnimatedStyle(() => {
    const away = own.value + apart.value;
    return {
      opacity: 1 - Math.min(0.85, Math.abs(away) * 0.85),
      transform: [{ translateX: dot.dx * away }, { translateY: dot.dy * away }],
    };
  });
  return (
    <Animated.View
      style={[styles.dot, { left: dot.x * STEP, top: dot.y * STEP, backgroundColor: color }, style]}
    />
  );
}

export function DotMark({ color, label }: { color: string; label: string }) {
  const still = useReducedMotion();
  const apart = useSharedValue(0);
  return (
    <Pressable
      accessibilityRole="image"
      accessibilityLabel={label}
      onPress={() => {
        if (still) return;
        apart.value = withSequence(ease(0.5, 260), withSpring(0, { damping: 13, stiffness: 80 }));
      }}
      style={styles.box}
    >
      {DOTS.map((dot, index) => (
        <Dot
          key={`${dot.x}.${dot.y}`}
          dot={dot}
          index={index}
          apart={apart}
          from={still ? 0 : 1}
          color={color}
        />
      ))}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { width: WIDTH, height: HEIGHT },
  dot: { position: "absolute", width: DOT, height: DOT, borderRadius: DOT / 2 },
});
