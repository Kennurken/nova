import { Tabs } from "expo-router";
import { ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePrefs } from "../../lib/prefs";
import { useSession } from "../../lib/session";
import { StudyProvider } from "../../lib/study";
import { Button } from "../../ui/Button";
import { TabBar } from "../../ui/TabBar";
import { Text } from "../../ui/Text";

/** Staff sign in with the same accounts; until M9 there is nothing here for them. */
function NotForRole() {
  const { t, color } = usePrefs();
  const { signOut } = useSession();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ backgroundColor: color.paper }}
      contentContainerStyle={[styles.notice, { paddingTop: insets.top + 48 }]}
    >
      <Text variant="title">{t("mobile.role.title")}</Text>
      <Text tone="sub">{t("mobile.role.text")}</Text>
      <Button label={t("action.signOut")} onPress={() => void signOut()} />
    </ScrollView>
  );
}

export default function TabsLayout() {
  const { state } = useSession();
  const { color } = usePrefs();
  if (state.status !== "signed-in") return null;
  if (state.me.role !== "student" && state.me.role !== "group_leader") return <NotForRole />;
  return (
    <StudyProvider>
      <Tabs
        tabBar={(props) => <TabBar {...props} />}
        screenOptions={{
          headerShown: false,
          animation: "shift",
          sceneStyle: { backgroundColor: color.paper },
        }}
      >
        <Tabs.Screen name="index" />
        <Tabs.Screen name="schedule" />
        <Tabs.Screen name="grades" />
        <Tabs.Screen name="more" />
      </Tabs>
    </StudyProvider>
  );
}

const styles = StyleSheet.create({ notice: { padding: 24, gap: 16 } });
