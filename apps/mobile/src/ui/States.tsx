import { useEffect, type ReactNode } from "react";
import { StyleSheet, View, type DimensionValue } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { usePrefs } from "../lib/prefs";
import { Button } from "./Button";
import { Text } from "./Text";

export function Skeleton({ height, width = "100%" }: { height: number; width?: DimensionValue }) {
  const { color } = usePrefs();
  const still = useReducedMotion();
  const glow = useSharedValue(1);
  useEffect(() => {
    if (!still) glow.value = withRepeat(withTiming(0.45, { duration: 800 }), -1, true);
  }, [glow, still]);
  const style = useAnimatedStyle(() => ({ opacity: glow.value }));
  return (
    <Animated.View
      style={[{ height, width, borderRadius: 10, backgroundColor: color.muted }, style]}
    />
  );
}

export function Message({
  title,
  text,
  action,
}: {
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.message}>
      <Text variant="heading">{title}</Text>
      {text ? <Text tone="sub">{text}</Text> : null}
      {action}
    </View>
  );
}

export function LoadFailed({ onRetry }: { onRetry(): void }) {
  const { t } = usePrefs();
  return (
    <Message
      title={t("state.errorTitle")}
      text={t("home.blockErrorText")}
      action={<Button label={t("action.retry")} onPress={onRetry} />}
    />
  );
}

const styles = StyleSheet.create({ message: { gap: 10, paddingVertical: 24 } });
