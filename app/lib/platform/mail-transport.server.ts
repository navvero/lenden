import nodemailer, { type Transporter } from "nodemailer";
import type { Mail, SmtpConfig } from "./mail-types";

/** SMTP with nodemailer (one pooled transport). On Cloudflare Workers the build swaps in platform/mail-transport.worker.ts. */
let transporter: Transporter | undefined;

export async function deliver(smtp: SmtpConfig, mail: Mail) {
  transporter ??= nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
  });
  await transporter.sendMail({ from: `"${mail.fromName.replace(/"/g, "")}" <${mail.fromEmail}>`, to: mail.to, subject: mail.subject, html: mail.html });
}
