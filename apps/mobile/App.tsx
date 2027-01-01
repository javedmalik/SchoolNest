import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import {
  useFonts,
  PlusJakartaSans_400Regular,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from "@expo-google-fonts/plus-jakarta-sans";
import { mobileTheme, type Appearance } from "./src/theme";
const portals = ["Teacher", "Parent", "Student", "Management"] as const;
type Portal = (typeof portals)[number];
const features: Record<Portal, readonly string[]> = {
  Teacher: ["Attendance", "Homework", "Marks"],
  Parent: ["Attendance", "Fees", "Homework"],
  Student: ["Homework", "Timetable", "Results"],
  Management: ["Overview", "Fees", "Staff"],
};
export default function App() {
  const [role, setRole] = useState<Portal>("Teacher"),
    [mode, setMode] = useState<Appearance>("system"),
    [screen, setScreen] = useState("Overview");
  const system = useColorScheme();
  const t = mobileTheme(mode, system);
  const [loaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });
  const font = loaded ? "PlusJakartaSans_400Regular" : undefined,
    bold = loaded ? "PlusJakartaSans_700Bold" : undefined;
  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.safe, { backgroundColor: t.bg }]}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.header}>
            <Text style={[styles.brand, { color: t.ink, fontFamily: bold }]}>
              School Nest
            </Text>
            <Text style={{ color: t.muted, fontFamily: font, fontSize: 12 }}>
              Mobile foundation
            </Text>
          </View>
          {!loaded && !fontError ? (
            <ActivityIndicator
              accessibilityLabel="Loading font"
              color={t.primary}
            />
          ) : null}
          <View
            style={[
              styles.panel,
              { backgroundColor: t.surface, borderColor: t.line },
            ]}
          >
            <Text style={[styles.title, { color: t.ink, fontFamily: bold }]}>
              Select preview portal
            </Text>
            <Text
              style={{ color: t.muted, fontFamily: font, fontSize: t.body }}
            >
              Synthetic interface only. This selection does not grant any
              permissions.
            </Text>
            <View style={styles.row}>
              {portals.map((p) => (
                <Pressable
                  key={p}
                  accessibilityRole="button"
                  accessibilityState={{ selected: role === p }}
                  onPress={() => {
                    setRole(p);
                    setScreen("Overview");
                  }}
                  style={[
                    styles.option,
                    {
                      borderColor: role === p ? t.primary : t.line,
                      backgroundColor: role === p ? t.primary : t.surface,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: role === p ? "#fff" : t.ink,
                      fontFamily: font,
                      fontSize: t.body,
                    }}
                  >
                    {p}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={[styles.banner, { backgroundColor: "#131022" }]}>
            <Text style={[styles.title, { color: "#fff", fontFamily: bold }]}>
              {role} portal
            </Text>
            <Text
              style={{ color: "#d0d5e8", fontFamily: font, fontSize: t.body }}
            >
              Not connected to the API
            </Text>
          </View>
          <View style={styles.row}>
            {features[role].map((f) => (
              <Pressable
                key={f}
                accessibilityRole="button"
                accessibilityState={{ selected: screen === f }}
                onPress={() => setScreen(f)}
                style={[
                  styles.tile,
                  {
                    backgroundColor: t.surface,
                    borderColor: screen === f ? t.primary : t.line,
                  },
                ]}
              >
                <Text
                  style={{ color: t.ink, fontFamily: bold, fontSize: t.body }}
                >
                  {f}
                </Text>
              </Pressable>
            ))}
          </View>
          <View
            style={[
              styles.panel,
              { backgroundColor: t.surface, borderColor: t.line },
            ]}
          >
            <Text style={[styles.title, { color: t.ink, fontFamily: bold }]}>
              {screen}
            </Text>
            <Text
              style={{ color: t.muted, fontFamily: font, fontSize: t.body }}
            >
              This is a UI foundation. Authentication, real records and offline
              attendance synchronization are separate acceptance gates.
            </Text>
          </View>
          <View
            style={[
              styles.panel,
              { backgroundColor: t.surface, borderColor: t.line },
            ]}
          >
            <Text style={[styles.title, { color: t.ink, fontFamily: bold }]}>
              Appearance
            </Text>
            <View style={styles.row}>
              {(["system", "light", "dark"] as const).map((m) => (
                <Pressable
                  key={m}
                  accessibilityRole="button"
                  accessibilityState={{ selected: mode === m }}
                  onPress={() => setMode(m)}
                  style={[
                    styles.option,
                    {
                      borderColor: mode === m ? t.primary : t.line,
                      backgroundColor: mode === m ? t.primary : t.surface,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: mode === m ? "#fff" : t.ink,
                      fontFamily: font,
                      fontSize: t.body,
                    }}
                  >
                    {m}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, gap: 14 },
  header: { gap: 3 },
  brand: { fontSize: 23 },
  title: { fontSize: 17 },
  panel: { padding: 16, borderWidth: 1, borderRadius: 8, gap: 10 },
  banner: { padding: 18, borderRadius: 8, gap: 6 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: { borderWidth: 1, padding: 12, minHeight: 48, borderRadius: 6 },
  tile: {
    flexGrow: 1,
    minWidth: 95,
    minHeight: 74,
    justifyContent: "center",
    borderWidth: 1,
    padding: 12,
    borderRadius: 8,
  },
});
