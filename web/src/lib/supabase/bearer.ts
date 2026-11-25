/** "Authorization: Bearer xyz" -> "xyz"; başlık yoksa ya da biçimi farklıysa null */
export function bearerToken(header: string | null): string | null {
  const match = header?.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}
