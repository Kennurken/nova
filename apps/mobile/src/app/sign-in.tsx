import { ApiError } from "@nova/api-client";
import type { MessageKey } from "@nova/i18n";
import * as Haptics from "expo-haptics";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePrefs } from "../lib/prefs";
import { useSession } from "../lib/session";
import { Button } from "../ui/Button";
import { DotMark } from "../ui/DotMark";
import { LanguageSwitch } from "../ui/Segmented";
import { Press } from "../ui/Press";
import { family, Text } from "../ui/Text";
import { toSnap } from "../ui/motion";

const ERRORS: Record<string, MessageKey> = {
  invalid_credentials: "signIn.error.invalidCredentials",
  too_many_attempts: "signIn.error.tooManyAttempts",
};

function messageKey(error: unknown): MessageKey {
  if (!(error instanceof ApiError)) return "error.generic";
  if (error.isNetworkError) return "state.offline";
  return ERRORS[error.code ?? ""] ?? "error.generic";
}

function Field({
  label,
  inputRef,
  children,
  ...input
}: TextInputProps & {
  label: string;
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  children?: React.ReactNode;
}) {
  const { color } = usePrefs();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text variant="label">{label}</Text>
      <View
        style={[
          styles.inputBox,
          { backgroundColor: color.surface, borderColor: focused ? color.signal : color.field },
          focused && { boxShadow: `0 0 0 3px ${color.signalRing}` },
        ]}
      >
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          maxFontSizeMultiplier={1.6}
          selectionColor={color.signal}
          {...input}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { color: color.ink }]}
        />
        {children}
      </View>
    </View>
  );
}

export default function SignIn() {
  const { t, color } = usePrefs();
  const { state, signIn, retry } = useSession();
  const insets = useSafeAreaInsets();
  const [university, setUniversity] = useState("demo");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const shift = useSharedValue(0);
  const shake = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value }] }));

  const ready = university.trim() !== "" && login.trim() !== "" && password !== "";

  function refuse(key: MessageKey) {
    setError(key);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    shift.value = withSequence(
      withTiming(-7, { duration: 50 }),
      withTiming(7, { duration: 80 }),
      toSnap(0),
    );
  }

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const status = await signIn({
        university: university.trim(),
        login: login.trim(),
        password,
        device_name: Platform.OS === "ios" ? "Nova, iPhone" : "Nova, Android",
      });
      if (status !== "ok") refuse("mobile.signIn.finishOnWeb");
    } catch (cause) {
      refuse(messageKey(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={{ flex: 1, backgroundColor: color.paper }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.page,
          { paddingTop: insets.top + 28, paddingBottom: insets.bottom + 24 },
        ]}
      >
        <DotMark color={color.signal} label={t("app.name")} />
        <View style={styles.intro}>
          <Text variant="title" accessibilityRole="header">
            {t("signIn.title")}
          </Text>
          <Text tone="sub">{t("mobile.signIn.lede")}</Text>
        </View>

        {state.status === "offline" ? (
          <View style={[styles.notice, { backgroundColor: color.signalTint }]}>
            <Text variant="small">{t("state.offline")}</Text>
            <Button kind="quiet" label={t("action.retry")} onPress={retry} />
          </View>
        ) : null}

        <Animated.View style={[styles.form, shake]}>
          <Field
            label={t("signIn.universityLabel")}
            value={university}
            onChangeText={setUniversity}
            returnKeyType="next"
          />
          <Field
            label={t("signIn.loginLabel")}
            value={login}
            onChangeText={setLogin}
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
          <Field
            label={t("signIn.passwordLabel")}
            inputRef={passwordRef}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!visible}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
          >
            <Press
              accessibilityLabel={t(
                visible ? "mobile.signIn.hidePassword" : "mobile.signIn.showPassword",
              )}
              onPress={() => setVisible((v) => !v)}
              style={styles.eye}
            >
              <Eye open={visible} color={color.sub} />
            </Press>
          </Field>
          {error ? (
            <Text accessibilityLiveRegion="polite" variant="small" tone="busy">
              {t(error)}
            </Text>
          ) : null}
          <Button
            label={t("action.signIn")}
            disabled={!ready || busy}
            onPress={() => void submit()}
            icon={busy ? <ActivityIndicator color={color.onSignal} /> : undefined}
          />
        </Animated.View>
        <LanguageSwitch />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Eye({ open, color }: { open: boolean; color: string }) {
  return (
    <View style={[styles.eyeShape, { borderColor: color }]}>
      <View style={[styles.pupil, { backgroundColor: color, opacity: open ? 1 : 0.25 }]} />
      {open ? null : <View style={[styles.strike, { backgroundColor: color }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, paddingHorizontal: 24, gap: 24 },
  intro: { gap: 6 },
  form: { gap: 16 },
  field: { gap: 6 },
  inputBox: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 8,
    minHeight: 52,
  },
  input: {
    flex: 1,
    alignSelf: "stretch",
    fontFamily: family.regular,
    fontSize: 17,
    paddingHorizontal: 14,
  },
  notice: {
    borderRadius: 8,
    paddingLeft: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  eye: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  eyeShape: {
    width: 24,
    height: 16,
    borderWidth: 2,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  pupil: { width: 6, height: 6, borderRadius: 3 },
  strike: { position: "absolute", width: 28, height: 2, transform: [{ rotate: "-35deg" }] },
});
