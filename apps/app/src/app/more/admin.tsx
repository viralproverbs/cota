/**
 * Moderation and admin, reached by URL (/more/admin), not linked from the public screens.
 * Sign-in by magic link (Supabase Auth, moderators table), then: photos awaiting review, recent reports,
 * the Guaraní review checklist and how to adjust the model's inputs (a GitHub Actions form).
 */
import React, { useCallback, useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { GuaraniChecklist } from "@/components/admin/GuaraniChecklist";
import { PhotoCard, ReportRow } from "@/components/admin/ReportCard";
import { Card, H2, Loading, P, Screen } from "@/components/ui";
import { getSession, moderate, requestMagicLink, sessionFromUrl, signOut, type AdminSession, type ModerationAction, type Queue } from "@/lib/adminApi";
import { HAS_BACKEND } from "@/lib/env";
import { useLang } from "@/lib/lang";
import { colors, space } from "@/lib/theme";

const INPUTS_FORM = "https://github.com/viralproverbs/cota/actions/workflows/inputs.yml";

export default function AdminScreen() {
  const { t } = useLang();
  // undefined = still looking for a stored session; null = signed out (or no backend at all)
  const [session, setSession] = useState<AdminSession | null | undefined>(HAS_BACKEND ? undefined : null);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!HAS_BACKEND) return;
    let alive = true;
    (async () => {
      const fromUrl = await sessionFromUrl().catch(() => null);
      const s = fromUrl ?? (await getSession().catch(() => null));
      if (alive) setSession(s);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setQueue(await moderate("queue"));
    } catch (e) {
      setError((e as Error).message);
      if ((e as Error).message === "signed out") setSession(null);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    const id = setTimeout(() => void load(), 0); // after the render, not inside it
    return () => clearTimeout(id);
  }, [session, load]);

  const send = async () => {
    setError(null);
    try {
      await requestMagicLink(email);
      setSent(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const act = async (action: ModerationAction, reportId: string, reason?: string) => {
    setBusy(true);
    setError(null);
    try {
      await moderate(action, { reportId, reason: reason || undefined });
      await load();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const out = async () => {
    await signOut();
    setSession(null);
    setQueue(null);
  };

  return (
    <Screen title={t("adminTitle")}>
      {!HAS_BACKEND ? (
        <Card>
          <H2>{t("adminSignIn")}</H2>
          <P muted>{t("adminNoBackend")}</P>
        </Card>
      ) : session === undefined ? (
        <Loading />
      ) : !session ? (
        <Card>
          <H2>{t("adminSignIn")}</H2>
          <P muted>{t("adminSignInNote")}</P>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder={t("adminEmail")}
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            inputMode="email"
            style={styles.input}
            accessibilityLabel={t("adminEmail")}
          />
          <Pressable onPress={send} disabled={!email.includes("@") || sent} accessibilityRole="button" style={({ pressed }) => [styles.primary, (pressed || !email.includes("@") || sent) && { opacity: 0.6 }]}>
            <Text style={styles.primaryText}>{t("adminSendLink")}</Text>
          </Pressable>
          {sent ? <P>{t("adminLinkSent", { email })}</P> : null}
          {error ? <P muted>{t("adminError", { error })}</P> : null}
        </Card>
      ) : (
        <>
          <Card>
            <View style={styles.between}>
              <P muted>{t("adminSignedInAs", { email: session.email ?? "—" })}</P>
              <View style={{ flexDirection: "row", gap: space.sm }}>
                <Pressable onPress={load} disabled={busy} accessibilityRole="button" style={styles.small}>
                  <Text style={styles.smallText}>{t("adminRefresh")}</Text>
                </Pressable>
                <Pressable onPress={out} accessibilityRole="button" style={styles.small}>
                  <Text style={styles.smallText}>{t("adminSignOut")}</Text>
                </Pressable>
              </View>
            </View>
            {error ? <P muted>{t("adminError", { error })}</P> : null}
          </Card>
          <H2>{t("adminPhotosTitle")}</H2>
          {!queue ? <Loading /> : queue.photos.length === 0 ? <P muted>{t("adminNoPhotos")}</P> : null}
          {queue?.photos.map((p) => (
            <PhotoCard key={p.id} item={p} busy={busy} onAction={(a, reason) => act(a, p.id, reason)} />
          ))}
          <H2>{t("adminRecentTitle")}</H2>
          <Card style={{ gap: 0 }}>
            {queue?.recent.length === 0 ? <P muted>{t("adminNoReports")}</P> : null}
            {queue?.recent.map((r) => (
              <ReportRow key={r.id} item={r} busy={busy} onAction={(a) => act(a, r.id)} />
            ))}
          </Card>
        </>
      )}

      <Card>
        <H2>{t("adminInputsTitle")}</H2>
        <P>{t("adminInputsText")}</P>
        <Pressable onPress={() => Linking.openURL(INPUTS_FORM)} accessibilityRole="link" style={({ pressed }) => [styles.primary, pressed && { opacity: 0.7 }]}>
          <Text style={styles.primaryText}>{t("adminInputsOpen")}</Text>
        </Pressable>
      </Card>

      <GuaraniChecklist />
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, paddingHorizontal: 12, minHeight: 48, fontSize: 16, color: colors.ink, backgroundColor: "#fff" },
  primary: { minHeight: 48, borderRadius: 10, backgroundColor: colors.teal, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  primaryText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: space.sm },
  small: { minHeight: 40, paddingHorizontal: 12, justifyContent: "center", borderRadius: 8, backgroundColor: colors.chip, borderWidth: 1, borderColor: colors.line },
  smallText: { fontSize: 14, color: colors.ink, fontWeight: "600" },
});
