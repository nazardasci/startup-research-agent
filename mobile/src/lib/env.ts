// EXPO_PUBLIC_ değerleri derleme sırasında koda gömülür ve telefonda okunabilir:
// burada sadece public değerler olur (secret / AI anahtarları ASLA). Expo bunları
// yalnızca process.env.EXPO_PUBLIC_X biçiminde (nokta ile) yazıldığında gömer.
export const env = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? "",
  supabaseKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
  apiUrl: (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, ""),
};

export const missingEnv = [
  !env.supabaseUrl && "EXPO_PUBLIC_SUPABASE_URL",
  !env.supabaseKey && "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  !env.apiUrl && "EXPO_PUBLIC_API_URL",
].filter((name): name is string => Boolean(name));
