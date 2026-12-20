import type { ReactNode } from "react";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { toSnap } from "./motion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Anything that can be pressed: gives a little under the finger and springs back. */
export function Press({
  children,
  style,
  depth = 0.97,
  ...rest
}: Omit<PressableProps, "style" | "children"> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  depth?: number;
}) {
  const scale = useSharedValue(1);
  const pressed = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...rest}
      onPressIn={(event) => {
        scale.value = toSnap(depth);
        rest.onPressIn?.(event);
      }}
      onPressOut={(event) => {
        scale.value = toSnap(1);
        rest.onPressOut?.(event);
      }}
      style={[style, pressed]}
    >
      {children}
    </AnimatedPressable>
  );
}
