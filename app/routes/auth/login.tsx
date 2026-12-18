import { data, Form, Link, redirect, useNavigation } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/login";
import { AuthLayout } from "~/components/layout/AuthLayout";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { createUserSession, dummyHash, getUser, safeNext, verifyPassword } from "~/lib/auth.server";
import { db } from "~/lib/db.server";
import { getDictionary, interpolate, localizePath } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { clientIp, hit, isLimited, reset } from "~/lib/rate-limit.server";
import { getSession } from "~/lib/session.server";
import { useLocalePath, useT } from "~/lib/use-app";
import { bdPhone, fieldErrors } from "~/lib/validation";
import { PhoneField } from "~/components/ui/PhoneField";

const schema = z.object({ phone: bdPhone, password: z.string().min(1, "required") });

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  if (await getUser(request)) throw redirect(localizePath("/admin", locale));
  return { locale };
}

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const form = Object.fromEntries(await request.formData());
  const parsed = schema.safeParse(form);
  if (!parsed.success) {
    return data({ errors: fieldErrors(parsed.error), phone: String(form.phone ?? "") }, { status: 400 });
  }
  // 5 failed attempts per phone + IP, then a 15-minute pause; and 20 per phone an hour from any IP,
  // so many addresses (or a forged IP header) can't keep guessing one account's password.
  const limitKey = `login:${clientIp(request)}:${parsed.data.phone}`;
  const accountKey = `login-account:${parsed.data.phone}`;
  if (isLimited(limitKey, 5) || isLimited(accountKey, 20)) {
    return data({ errors: { form: "tooMany" }, phone: parsed.data.phone }, { status: 429 });
  }
  const user = await db.user.findUnique({ where: { phone: parsed.data.phone } });
  // An unknown phone still costs one hash check, so the reply time doesn't tell which phones have accounts.
  const ok = (await verifyPassword(user?.passwordHash ?? (await dummyHash()), parsed.data.password)) && Boolean(user?.isActive);
  if (!user || !ok) {
    hit(limitKey, 15 * 60 * 1000);
    hit(accountKey, 60 * 60 * 1000);
    return data({ errors: { form: "badCredentials" }, phone: parsed.data.phone }, { status: 400 });
  }
  reset(limitKey);
  const next = safeNext(new URL(request.url).searchParams.get("next"), localizePath("/admin", locale));
  const session = await getSession(request);
  session.flash("toast", { kind: "success", message: interpolate(getDictionary(locale).auth.welcome, { name: user.name }) });
  return createUserSession(request, user, next, session);
}

export const meta: Route.MetaFunction = ({ matches }) =>
  pageMeta(matches, metaT(matches).auth.loginSubmit);

export default function Login({ actionData }: Route.ComponentProps) {
  const t = useT();
  const lp = useLocalePath();
  const busy = useNavigation().state === "submitting";
  const errors: Record<string, string> = actionData?.errors ?? {};
  const err = (key?: string) => (key ? (t.errors[key as keyof typeof t.errors] ?? t.errors.invalid) : undefined);

  return (
    <AuthLayout title={t.auth.loginTitle} body={t.auth.loginBody}>
      <Form method="post" className="flex flex-col gap-md" noValidate>
        {errors.form ? (
          <p role="alert" className="rounded-md bg-error-soft p-sm text-body-sm text-error">
            {err(errors.form)}
          </p>
        ) : null}
        <PhoneField label={t.auth.phone} name="phone" defaultValue={actionData?.phone} error={err(errors.phone)} required />
        <Input label={t.auth.password} name="password" type="password" autoComplete="current-password" error={err(errors.password)} required />
        <Link to={lp("/forgot-password")} className="-mt-xs self-end text-caption text-primary underline underline-offset-4">
          {t.auth.forgot}
        </Link>
        <Button type="submit" disabled={busy} className="mt-xs w-full">
          {busy ? t.common.loading : t.auth.loginSubmit}
        </Button>
      </Form>
    </AuthLayout>
  );
}
