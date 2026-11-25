import { useRef, useState } from "react";
import { StyleSheet, View, type TextInputInstance } from "react-native";
import { router } from "expo-router";
import { mapAuthError, signInSchema } from "@sra/shared";
import AuthScreen, { firstErrors } from "@/components/AuthScreen";
import { Body, Button, Field, Notice } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { space } from "@/lib/theme";

export default function Login() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);

  async function submit() {
    setError(null);
    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFieldErrors(firstErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setPending(true);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword(parsed.data);
      // Başarılıysa oturum değişir ve sekmeler açılır (_layout.tsx)
      if (authError) setError(mapAuthError(authError.code));
      else router.replace("/reports");
    } catch {
      setError("unknown");
    } finally {
      setPending(false);
    }
  }

  const fieldError = (name: string) => (fieldErrors[name] ? t(`Auth.errors.${fieldErrors[name]}`) : undefined);

  return (
    <AuthScreen title={t("Auth.login.title")} description={t("Auth.login.description")}>
      <View style={styles.form}>
        {error && <Notice tone="error">{t(`Auth.errors.${error}`)}</Notice>}
        <Field
          label={t("Auth.fields.email")}
          placeholder={t("Auth.fields.emailPlaceholder")}
          value={email}
          onChangeText={setEmail}
          error={fieldError("email")}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <Field
          ref={passwordRef}
          label={t("Auth.fields.password")}
          value={password}
          onChangeText={setPassword}
          error={fieldError("password")}
          secure
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Button label={pending ? t("Auth.login.pending") : t("Auth.login.submit")} onPress={submit} loading={pending} />
      </View>
      <View style={styles.switch}>
        <Body muted>{t("Auth.login.noAccount")}</Body>
        <Button variant="ghost" label={t("Auth.login.signupLink")} onPress={() => router.replace("/signup")} />
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  form: { gap: space.lg },
  switch: { flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap" },
});
