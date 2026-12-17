import { WorkerMailer } from "worker-mailer";
import type { Mail, SmtpConfig } from "./mail-types";

/** SMTP over Cloudflare sockets (nodemailer can't run on Workers); one connection per email. */
export async function deliver(smtp: SmtpConfig, mail: Mail) {
  await WorkerMailer.send(
    {
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      startTls: !smtp.secure,
      credentials: smtp.user ? { username: smtp.user, password: smtp.pass ?? "" } : undefined,
    },
    { from: { name: mail.fromName, email: mail.fromEmail }, to: mail.to, subject: mail.subject, html: mail.html },
  );
}
