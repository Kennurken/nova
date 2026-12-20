/** One set of springs and durations, so everything in the app moves with the same weight. */
import { Easing, ReduceMotion, withSpring, withTiming } from "react-native-reanimated";

/** Follows a finger or a tap: quick, settles without wobble. */
export const snap = { damping: 26, stiffness: 320, mass: 0.9 } as const;
/** A heavy thing on hinges: the door plate. One small overshoot. */
export const hinge = { damping: 13, stiffness: 95, mass: 1 } as const;

export const toSnap = (value: number) => withSpring(value, snap);
export const toHinge = (value: number) => withSpring(value, hinge);

export const ease = (value: number, duration: number) =>
  withTiming(value, {
    duration,
    easing: Easing.bezier(0.22, 1, 0.36, 1),
    reduceMotion: ReduceMotion.System,
  });
