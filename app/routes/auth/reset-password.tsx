import { data, Form, Link, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/reset-password";
import { AuthLayout } from "~/components/layout/AuthLayout";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { hashPassword } from "~/lib/auth.server";
import { db } from "~/lib/db.server";
import { getDictionary, localizePath } from "~/lib/i18n";
import { queueEmail, sendPasswordChangedEmail } from "~/lib/mail.server";
import { metaT, pageMeta } from "~/lib/meta";
import { findResetToken } from "~/lib/password-reset.server";
import { requireLocale } from "~/lib/route.server";
import { getSession, sessionStorage } from "~/lib/session.server";
import { useLocalePath, useT } from "~/lib/use-app";
import { password } from "~/lib/validation";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  const token = new URL(request.url).searchParams.get("token") ?? "";
  return { locale, token, valid: Boolean(await findResetToken(token)) };
}

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const form = await request.formData();
  const row = await findResetToken(String(form.get("token") ?? ""));
  if (!row) return data({ error: "invalid" as const }, { status: 400 });
  const parsed = password.safeParse(String(form.get("password") ?? ""));
  if (!parsed.success) return data({ error: "passwordMin" as const }, { status: 400 });
  const passwordHash = await hashPassword(parsed.data);
  // The token is claimed first, so two requests with the same link can't both use it.
  const used = await db.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
    if (!claimed.count) return false;
    // Every session signed in with the old password ends.
    await tx.user.update({ where: { id: row.userId }, data: { passwordHash, sessionVersion: { increment: 1 } } });
    return true;
  });
  if (!used) return data({ error: "invalid" as const }, { status: 400 });
  queueEmail(() => sendPasswordChangedEmail(row.userId));
  const session = await getSession(request);
  session.flash("toast", { kind: "success", message: getDictionary(locale).auth.resetDone });
  throw redirect(localizePath("/login", locale), { headers: { "Set-Cookie": await sessionStorage.commitSession(session) } });
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).auth.resetTitle);

export default function ResetPassword({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const lp = useLocalePath();
  const busy = useNavigation().state === "submitting";
  const invalid = !loaderData.valid || actionData?.error === "invalid";
  return (
    <AuthLayout title={t.auth.resetTitle} body={t.auth.resetBody}>
      {invalid ? (
        <div className="flex flex-col gap-md">
          <p role="alert" className="rounded-md bg-error-soft p-md text-body-sm text-error">
            {t.auth.resetInvalid}
          </p>
          <Link to={lp("/forgot-password")} className="text-body-sm text-primary underline underline-offset-4">
            {t.auth.forgotSubmit}
          </Link>
        </div>
      ) : (
        <Form method="post" className="flex flex-col gap-md" noValidate>
          <input type="hidden" name="token" value={loaderData.token} />
          <Input
            label={t.auth.newPassword}
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            error={actionData?.error === "passwordMin" ? t.errors.passwordMin : undefined}
          />
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? t.common.loading : t.auth.resetSubmit}
          </Button>
        </Form>
      )}
    </AuthLayout>
  );
}
