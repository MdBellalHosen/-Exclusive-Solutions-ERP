/**
 * Returns a same-site path to send the user to after login, or "/".
 * Blocks open redirects such as "https://evil.example" or "//evil.example".
 */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return "/";
  }
  if (value === "/login" || value.startsWith("/login/") || value.startsWith("/login?")) return "/";
  return value;
}
