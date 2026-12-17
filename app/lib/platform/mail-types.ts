export type SmtpConfig = { host: string; port: number; secure: boolean; user?: string; pass?: string };

export type Mail = { fromName: string; fromEmail: string; to: string; subject: string; html: string };
