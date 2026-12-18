import { data, Form, Link, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/forgot-password";
import { AuthLayout } from "~/components/layout/AuthLayout";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { getUser } from "~/lib/auth.server";
import { db } from "~/lib/db.server";
import { localizePath, type Locale } from "~/lib/i18n";
import { queueEmail, sendPasswordResetEmail } from "~/lib/mail.server";
import { metaT, pageMeta } from "~/lib/meta";
import { createResetToken } from "~/lib/password-reset.server";
import { asciiDigits } from "~/lib/phone";
import { clientIp, hit, isLimited } from "~/lib/rate-limit.server";
import { requireLocale } from "~/lib/route.server";
import { publicOrigin } from "~/lib/site.server";
import { useLocalePath, useT } from "~/lib/use-app";
import { bdPhone } from "~/lib/validation";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  if (await getUser(request)) throw redirect(localizePath("/admin", locale));
  return { locale };
}

export async function action({ request, params }: Route.ActionArgs) {
  requireLocale(params);
  const value = String((await request.formData()).get("login") ?? "").trim().slice(0, 120);
  if (!value) return data({ sent: false, error: "required" }, { status: 400 });
  // 5 requests per IP per 15 minutes, so the form can't be used to flood inboxes.
  const key = `reset:${clientIp(request)}`;
  if (isLimited(key, 5)) return data({ sent: false, error: "tooMany" }, { status: 429 });
  hit(key, 15 * 60 * 1000);

  const phone = bdPhone.safeParse(asciiDigits(value));
  const user = await db.user.findFirst({
    where: { isActive: true, ...(phone.success ? { phone: phone.data } : { email: value.toLowerCase() }) },
  });
  // One email per account every 5 minutes: a new request would also cancel the link just sent.
  // Silently skipped, so the answer still doesn't say whether the account exists.
  const accountKey = `reset-account:${user?.id}`;
  if (user?.email && !isLimited(accountKey, 1)) {
    hit(accountKey, 5 * 60 * 1000);
    const token = await createResetToken(user.id);
    const link = `${publicOrigin(request)}${localizePath("/reset-password", user.locale as Locale)}?token=${token}`;
    queueEmail(() => sendPasswordResetEmail(user.id, link));
  }
  // Same answer whether or not the account exists.
  return { sent: true, error: null };
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).auth.forgotTitle);

export default function ForgotPassword({ actionData }: Route.ComponentProps) {
  const t = useT();
  const lp = useLocalePath();
  const busy = useNavigation().state === "submitting";
  const error = actionData?.error ? (t.errors[actionData.error as keyof typeof t.errors] ?? t.errors.invalid) : undefined;
  return (
    <AuthLayout title={t.auth.forgotTitle} body={t.auth.forgotBody}>
      {actionData?.sent ? (
        <div className="flex flex-col gap-md">
          <p role="status" className="rounded-md bg-surface-card p-md text-body-sm text-ink">
            {t.auth.forgotSent}
          </p>
          <Link to={lp("/login")} className="text-body-sm text-primary underline underline-offset-4">
            {t.auth.toLogin}
          </Link>
        </div>
      ) : (
        <Form method="post" className="flex flex-col gap-md" noValidate>
          <Input label={t.auth.forgotField} name="login" autoComplete="username" required error={error} />
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? t.common.loading : t.auth.forgotSubmit}
          </Button>
          <Link to={lp("/login")} className="text-body-sm text-primary underline underline-offset-4">
            {t.auth.toLogin}
          </Link>
        </Form>
      )}
    </AuthLayout>
  );
}
