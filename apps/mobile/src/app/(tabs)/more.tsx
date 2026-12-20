import { StyleSheet, View } from "react-native";
import { usePrefs } from "../../lib/prefs";
import { useSession } from "../../lib/session";
import { useStudy } from "../../lib/study";
import { Button } from "../../ui/Button";
import { Screen } from "../../ui/Screen";
import { LanguageSwitch, ThemeSwitch } from "../../ui/Segmented";
import { Text } from "../../ui/Text";

export default function More() {
  const { t, color } = usePrefs();
  const { state, signOut } = useSession();
  const { data } = useStudy();
  if (state.status !== "signed-in") return null;
  const { me } = state;
  const group = data?.lessons[0]?.group.code;
  return (
    <Screen title={t("mobile.tab.more")}>
      <View style={styles.person}>
        <Text variant="heading">{me.full_name ?? me.login}</Text>
        <Text tone="sub">{[t(`role.${me.role}`), group].filter(Boolean).join(", ")}</Text>
        {me.university ? <Text tone="sub">{me.university.name}</Text> : null}
      </View>
      <View style={styles.setting}>
        <Text variant="strong">{t("language.label")}</Text>
        <LanguageSwitch />
      </View>
      <View style={styles.setting}>
        <Text variant="strong">{t("theme.label")}</Text>
        <ThemeSwitch />
      </View>
      <View style={[styles.out, { borderTopColor: color.line }]}>
        <Button kind="quiet" label={t("action.signOut")} onPress={() => void signOut()} />
        <Text variant="small" tone="sub" style={styles.hint}>
          {t("mobile.signOutHint")}
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  person: { gap: 2 },
  setting: { gap: 10 },
  out: { borderTopWidth: 1, paddingTop: 12 },
  hint: { textAlign: "center" },
});
