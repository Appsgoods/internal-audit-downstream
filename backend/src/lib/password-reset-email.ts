type PasswordResetEmailConfig = {
  tenantId?: string;
  clientId?: string;
  clientSecret?: string;
  sender?: string;
  publicAppUrl?: string;
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);
}

export async function sendPasswordResetEmail(
  config: PasswordResetEmailConfig,
  recipient: string,
  name: string,
  token: string
): Promise<void> {
  const { tenantId, clientId, clientSecret, sender, publicAppUrl } = config;
  if (!tenantId || !clientId || !clientSecret || !sender || !publicAppUrl) {
    throw new Error("Microsoft Graph password-reset email configuration is incomplete");
  }

  const appUrl = new URL(publicAppUrl);
  if (appUrl.protocol !== "https:" || appUrl.username || appUrl.password) {
    throw new Error("Password-reset application URL must be a valid HTTPS URL");
  }
  const resetUrl = new URL("/reset-password", appUrl);
  resetUrl.searchParams.set("token", token);

  const tokenResponse = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        scope: "https://graph.microsoft.com/.default",
        grant_type: "client_credentials",
      }),
    }
  );
  if (!tokenResponse.ok) {
    throw new Error(`Microsoft identity token request failed (${tokenResponse.status})`);
  }
  const tokenBody = await tokenResponse.json() as { access_token?: string };
  if (!tokenBody.access_token) throw new Error("Microsoft identity response did not contain an access token");

  const safeName = escapeHtml(name);
  const safeUrl = escapeHtml(resetUrl.toString());
  const sendResponse = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenBody.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          subject: "Reset password IA-DS",
          body: {
            contentType: "HTML",
            content: `<p>Halo ${safeName},</p><p>Kami menerima permintaan untuk mengganti password akun IA-DS Anda.</p><p><a href="${safeUrl}">Atur password baru</a></p><p>Tautan berlaku selama 60 menit dan hanya dapat digunakan sekali. Jika Anda tidak meminta perubahan ini, abaikan email ini.</p>`,
          },
          toRecipients: [{ emailAddress: { address: recipient } }],
        },
        saveToSentItems: false,
      }),
    }
  );
  if (!sendResponse.ok) {
    throw new Error(`Microsoft Graph sendMail request failed (${sendResponse.status})`);
  }
}
