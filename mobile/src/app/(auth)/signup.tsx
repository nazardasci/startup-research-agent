import { useRef, useState } from "react";
import { StyleSheet, View, type TextInputInstance } from "react-native";
import { router } from "expo-router";
import { mapSignUpError, signUpSchema } from "@sra/shared";
import AuthScreen, { firstErrors } from "@/components/AuthScreen";
import { Body, Button, Field, Notice } from "@/components/ui";
import { env } from "@/lib/env";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { space } from "@/lib/theme";

export default function Signup() {
  const { t, locale } = useI18n();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [checkEmail, setCheckEmail] = useState<string | null>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  async function submit() {
    setError(null);
    const parsed = signUpSchema.safeParse({ name, email, password });
    if (!parsed.success) {
      setFieldErrors(firstErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setPending(true);
    try {
      const { data, error: authError } = await supabase.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          // Onay bağlantısı web uygulamasının giriş sayfasına döner (telefonun tarayıcısında açılır)
          emailRedirectTo: `${env.apiUrl}/${locale}/login`,
          // Veritabanındaki trigger bunları profiles tablosuna yazar (web ile aynı)
          data: { name: parsed.data.name, locale },
        },
      });
      // Kayıt kapalıysa (davetsiz) veritabanı reddeder: "signupClosed" (davet linki web'de açılır)
      if (authError) setError(mapSignUpError(authError));
      // E-posta onayı kapalıysa oturum hemen açılır
      else if (data.session) router.replace("/reports");
      else setCheckEmail(parsed.data.email);
    } catch {
      setError("unknown");
    } finally {
      setPending(false);
    }
  }

  const fieldError = (field: string) => (fieldErrors[field] ? t(`Auth.errors.${fieldErrors[field]}`) : undefined);

  if (checkEmail) {
    return (
      <AuthScreen title={t("Auth.signup.checkEmailTitle")} description={t("Auth.signup.checkEmail", { email: checkEmail })}>
        <View style={styles.form}>
          <Body muted>{t("Mobile.auth.afterConfirm")}</Body>
          <Button label={t("Auth.signup.loginLink")} onPress={() => router.replace("/login")} />
        </View>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen title={t("Auth.signup.title")} description={t("Auth.signup.description")}>
      <View style={styles.form}>
        {error && <Notice tone="error">{t(`Auth.errors.${error}`)}</Notice>}
        <Field
          label={t("Auth.fields.name")}
          placeholder={t("Auth.fields.namePlaceholder")}
          value={name}
          onChangeText={setName}
          error={fieldError("name")}
          autoComplete="name"
          textContentType="name"
          returnKeyType="next"
          onSubmitEditing={() => emailRef.current?.focus()}
        />
        <Field
          ref={emailRef}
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
          hint={t("Auth.fields.passwordHint")}
          value={password}
          onChangeText={setPassword}
          error={fieldError("password")}
          secure
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Button label={pending ? t("Auth.signup.pending") : t("Auth.signup.submit")} onPress={submit} loading={pending} />
      </View>
      <View style={styles.switch}>
        <Body muted>{t("Auth.signup.haveAccount")}</Body>
        <Button variant="ghost" label={t("Auth.signup.loginLink")} onPress={() => router.replace("/login")} />
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  form: { gap: space.lg },
  switch: { flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap" },
});
