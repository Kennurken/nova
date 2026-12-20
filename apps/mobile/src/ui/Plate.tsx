/**
 * A room number as the plate on its door, the sign of Nova on the site as well. The large
 * one hangs on a hinge: it swings in from the left edge like the door it belongs to, and
 * swings again when the room changes.
 */
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withDelay } from "react-native-reanimated";
import { usePrefs } from "../lib/prefs";
import { toHinge } from "./motion";
import { family, Text } from "./Text";

export function Plate({ room, size = "sm" }: { room: string | null; size?: "sm" | "lg" }) {
  const { color, t } = usePrefs();
  const large = size === "lg";
  return (
    <View
      accessible
      accessibilityLabel={room ? `${t("mobile.room")} ${room}` : t("mobile.noRoom")}
      style={[
        styles.plate,
        { backgroundColor: color.plate },
        large ? styles.large : styles.small,
        large && { borderColor: "rgba(255,255,255,0.18)", borderWidth: 1 },
      ]}
    >
      <Text
        maxFontSizeMultiplier={1.2}
        tabular
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[large ? styles.largeNumber : styles.smallNumber, { color: color.onPlate }]}
      >
        {room ?? "–"}
      </Text>
      {large ? (
        <Text variant="label" tone="plateSub" maxFontSizeMultiplier={1.2}>
          {t("mobile.room")}
        </Text>
      ) : null}
    </View>
  );
}

export function SwingingPlate({ room }: { room: string | null }) {
  const angle = useSharedValue(-88);
  useEffect(() => {
    angle.value = -88;
    angle.value = withDelay(260, toHinge(0));
  }, [angle, room]);
  const swing = useAnimatedStyle(() => ({
    opacity: angle.value < -86 ? 0 : 1,
    transform: [{ perspective: 700 }, { rotateY: `${angle.value}deg` }],
  }));
  return (
    <Animated.View style={[styles.hinge, swing]}>
      <Plate room={room} size="lg" />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  hinge: { transformOrigin: "left" },
  plate: { alignItems: "center", justifyContent: "center" },
  small: { minWidth: 58, height: 44, borderRadius: 7, paddingHorizontal: 8 },
  large: { width: 124, height: 112, borderRadius: 12, paddingHorizontal: 10 },
  smallNumber: { fontFamily: family.heavy, fontSize: 21, lineHeight: 27 },
  largeNumber: { fontFamily: family.heavy, fontSize: 50, lineHeight: 58, letterSpacing: -1 },
});
