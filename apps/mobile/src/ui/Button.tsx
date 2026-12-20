import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { usePrefs } from "../lib/prefs";
import { Press } from "./Press";
import { Text } from "./Text";

export function Button({
  label,
  onPress,
  kind = "primary",
  disabled = false,
  icon,
}: {
  label: string;
  onPress(): void;
  kind?: "primary" | "quiet";
  disabled?: boolean;
  icon?: ReactNode;
}) {
  const { color } = usePrefs();
  const primary = kind === "primary";
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={[
        styles.button,
        primary && { backgroundColor: disabled && !icon ? color.muted : color.signal },
      ]}
    >
      {icon}
      <Text variant="strong" tone={primary ? (disabled && !icon ? "sub" : "onSignal") : "signal"}>
        {label}
      </Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    paddingHorizontal: 18,
    borderRadius: 8,
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    justifyContent: "center",
  },
});
