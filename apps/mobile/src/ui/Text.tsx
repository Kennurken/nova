import type { ColorToken } from "@nova/ui-tokens";
import { Text as NativeText, type TextProps } from "react-native";
import { usePrefs } from "../lib/prefs";

/** Golos Text has one file per weight: the weight is chosen by family, never by `fontWeight`. */
export const family = {
  regular: "GolosText_400Regular",
  medium: "GolosText_500Medium",
  semibold: "GolosText_600SemiBold",
  bold: "GolosText_700Bold",
  heavy: "GolosText_800ExtraBold",
} as const;

const variants = {
  title: { fontFamily: family.bold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
  heading: { fontFamily: family.bold, fontSize: 19, lineHeight: 25, letterSpacing: -0.2 },
  strong: { fontFamily: family.semibold, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: family.regular, fontSize: 16, lineHeight: 23 },
  small: { fontFamily: family.regular, fontSize: 14, lineHeight: 19 },
  label: { fontFamily: family.medium, fontSize: 13, lineHeight: 17 },
} as const;

export interface AppTextProps extends TextProps {
  variant?: keyof typeof variants;
  tone?: ColorToken;
  /** Digits of one width, for times and points that stand in columns or change in place. */
  tabular?: boolean;
}

export function Text({
  variant = "body",
  tone = "ink",
  tabular = false,
  style,
  ...rest
}: AppTextProps) {
  const { color } = usePrefs();
  return (
    <NativeText
      maxFontSizeMultiplier={1.6}
      {...rest}
      style={[
        variants[variant],
        { color: color[tone] },
        tabular && { fontVariant: ["tabular-nums"] },
        style,
      ]}
    />
  );
}
