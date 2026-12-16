/**
 * Plain-text email through Resend's HTTP API (PRD tech stack). Sends nothing, and says so, when
 * RESEND_API_KEY or EMAIL_FROM is not set, so the app runs without email in development.
 */
export type EmailResult = { sent: true; id: string } | { sent: false; reason: string };

export async function sendEmail(input: { to: string[]; subject: string; text: string }): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return { sent: false, reason: "Email is not set up (RESEND_API_KEY and EMAIL_FROM)." };
  if (input.to.length === 0) return { sent: false, reason: "No one to send to." };
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: input.to, subject: input.subject, text: input.text }),
  });
  if (!response.ok) return { sent: false, reason: `Resend answered ${response.status}.` };
  const body = (await response.json()) as { id?: string };
  return { sent: true, id: body.id ?? "" };
}
