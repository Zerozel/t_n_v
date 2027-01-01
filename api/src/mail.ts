// Works with any email service that accepts {from,to,subject,text} with a bearer key (Resend does).
export async function sendMail(to: string, subject: string, text: string) {
  const { MAIL_API_URL: url, MAIL_API_KEY: key, MAIL_FROM: from } = process.env;
  if (!url || !key || !from) {
    if (process.env.NODE_ENV !== 'development') throw new Error('email provider not configured');
    console.log(`[mail] ${to}: ${subject}: ${text}`); return;
  }
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, subject, text }) });
  if (!res.ok) throw new Error(`email failed: ${res.status}`);
}
