import { Info } from "lucide-react";
import { data, Form, redirect } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/user-edit";
import { Check, Field, FormError, FormFooter, FormSection, PageHeader, Panel, Select } from "~/components/admin/ui";
import { PhoneField } from "~/components/ui/PhoneField";
import type { Role } from "~/generated/prisma/enums";
import { redirectToast, requireStaff } from "~/lib/admin.server";
import { getSession, sessionStorage } from "~/lib/session.server";
import { hashPassword, signIn, verifyPassword, type SessionUser } from "~/lib/auth.server";
import { db } from "~/lib/db.server";
import { formatDate } from "~/lib/format";
import { getDictionary, localizePath } from "~/lib/i18n";
import { queueEmail, sendAccessEmail, sendPasswordChangedEmail } from "~/lib/mail.server";
import { metaT, pageMeta } from "~/lib/meta";
import { formatPhone } from "~/lib/phone";
import { requireLocale } from "~/lib/route.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useT } from "~/lib/use-app";
import { bdPhone, password } from "~/lib/validation";

const ROLES: Role[] = ["STAFF", "ADMIN"];

/**
 * Admins add and edit anyone; staff edit only their own name, contact and password. Nobody
 * changes their own role or turns themselves off, so there is always an admin left.
 */
function permissions(me: SessionUser, userId: string | null) {
  const self = me.id === userId;
  const isAdmin = me.role === "ADMIN";
  return { self, canEdit: isAdmin || self, canRole: isAdmin && !self, canToggle: isAdmin && !self };
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  const me = await requireStaff(request);
  if (params.id === "new") {
    if (me.role !== "ADMIN") throw data("Forbidden", { status: 403 });
    return { locale, user: null, access: permissions(me, null) };
  }
  const user = await db.user.findUnique({ where: { id: params.id } });
  if (!user) throw data("Not Found", { status: 404 });
  return {
    locale,
    user: { id: user.id, name: user.name, phone: user.phone, email: user.email, role: user.role, locale: user.locale, isActive: user.isActive, joined: user.createdAt.toISOString() },
    access: permissions(me, user.id),
  };
}

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: bdPhone,
  email: z.union([z.literal(""), z.email()]).transform((v) => (v ? v.toLowerCase() : null)),
  locale: z.enum(["bn", "en"]),
  password: z.union([z.literal(""), password]),
  currentPassword: z.string().max(128).default(""),
  isActive: z.literal("on").optional(),
  role: z.enum(["STAFF", "ADMIN"]).optional(),
});

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const me = await requireStaff(request);
  const id = params.id === "new" ? null : params.id;
  const access = permissions(me, id);
  if (!access.canEdit || (!id && me.role !== "ADMIN")) return data({ error: t.admin.users.adminOnly }, { status: 403 });

  const parsed = schema.safeParse(Object.fromEntries(await request.formData()));
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    const error = field === "phone" ? t.errors.phone : field === "email" ? t.errors.email : field === "password" ? t.errors.passwordMin : t.errors.invalid;
    return data({ error }, { status: 400 });
  }
  const { name, phone, email, isActive, role, password: newPassword } = parsed.data;
  if (await db.user.findFirst({ where: { phone, ...(id ? { id: { not: id } } : {}) } })) return data({ error: t.errors.phoneTaken }, { status: 400 });
  if (email && (await db.user.findFirst({ where: { email, ...(id ? { id: { not: id } } : {}) } }))) return data({ error: t.errors.emailTaken }, { status: 400 });
  const list = localizePath("/admin/users", locale);

  if (!id) {
    if (!newPassword) return data({ error: t.admin.users.passwordRequired }, { status: 400 });
    const created = await db.user.create({
      data: { name, phone, email, locale: parsed.data.locale, role: role ?? "STAFF", isActive: Boolean(isActive), passwordHash: await hashPassword(newPassword) },
    });
    queueEmail(() => sendAccessEmail(created.id, created.role, true));
    return redirectToast(request, list, t.admin.crud.created);
  }

  const user = await db.user.findUnique({ where: { id } });
  if (!user) throw data("Not Found", { status: 404 });
  // Changing your own sign-in (phone, email or password) needs your current password, so a
  // session left open somewhere can't lock you out of your account.
  const changesSignIn = Boolean(newPassword) || phone !== user.phone || email !== user.email;
  if (access.self && changesSignIn && !(await verifyPassword(user.passwordHash, parsed.data.currentPassword))) {
    return data({ error: t.admin.users.currentWrong }, { status: 400 });
  }
  const nextRole = access.canRole && role ? role : user.role;
  const updated = await db.user.update({
    where: { id },
    data: {
      name,
      phone,
      email,
      locale: parsed.data.locale,
      role: nextRole,
      ...(access.canToggle ? { isActive: Boolean(isActive) } : {}),
      // A new password signs the account out everywhere else.
      ...(newPassword ? { passwordHash: await hashPassword(newPassword), sessionVersion: { increment: 1 } } : {}),
    },
  });
  if (nextRole !== user.role) queueEmail(() => sendAccessEmail(id, nextRole, false));
  if (newPassword) queueEmail(() => sendPasswordChangedEmail(id));
  // Your own new password: this browser stays signed in with a fresh cookie.
  const session = await getSession(request);
  session.flash("toast", { kind: "success", message: t.admin.saved });
  throw redirect(list, { headers: { "Set-Cookie": access.self && newPassword ? await signIn(session, updated) : await sessionStorage.commitSession(session) } });
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) =>
  pageMeta(matches, loaderData?.user?.name ?? metaT(matches).admin.users.new);

export default function UserEdit({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const { user: u, access } = loaderData;
  const readOnly = !access.canEdit;
  return (
    <div>
      <PageHeader
        title={u ? u.name : t.admin.users.new}
        description={u ? `${formatPhone(u.phone, locale)} · ${t.admin.users.joined} ${formatDate(u.joined, locale, timeZone)}` : t.admin.users.newHint}
        back={{ to: "/admin/users", label: t.admin.nav.users }}
      />
      {readOnly ? (
        <p className="mb-md flex items-start gap-xs rounded-lg border border-hairline bg-surface-card p-md text-body-sm text-ink">
          <Info className="mt-0.5 size-4 shrink-0" /> {t.admin.users.adminOnly}
        </p>
      ) : null}
      <FormError message={actionData?.error} />
      <Form method="post">
        <Panel>
          <fieldset disabled={readOnly} className="contents">
            <FormSection title={t.admin.crud.sections.basic}>
              <Field label={t.auth.name} name="name" defaultValue={u?.name} required />
              <PhoneField label={t.auth.phone} name="phone" defaultValue={u?.phone} required size="sm" disabled={readOnly} />
              <Field label={t.auth.email} name="email" type="email" defaultValue={u?.email ?? ""} />
              <Select label={t.admin.users.language} name="locale" defaultValue={u?.locale ?? locale}>
                <option value="bn">বাংলা</option>
                <option value="en">English</option>
              </Select>
            </FormSection>
            <FormSection title={t.admin.crud.sections.access} description={access.self ? t.admin.users.self : t.admin.users.activeHint}>
              <Select label={t.admin.users.role} name="role" defaultValue={u?.role ?? "STAFF"} disabled={!access.canRole} hint={t.admin.users.roleHint}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {t.admin.roles[r]}
                  </option>
                ))}
              </Select>
              <div className="flex items-end pb-xs">
                <Check label={t.admin.active} name="isActive" defaultChecked={u?.isActive ?? true} disabled={!access.canToggle} />
              </div>
            </FormSection>
            <FormSection title={t.admin.users.passwordTitle} description={u ? t.admin.users.passwordKeep : t.admin.users.passwordNew}>
              <Field label={t.auth.password} name="password" type="password" autoComplete="new-password" minLength={8} required={!u} />
              {access.self ? <Field label={t.admin.users.currentPassword} name="currentPassword" type="password" autoComplete="current-password" hint={t.admin.users.currentHint} /> : null}
            </FormSection>
          </fieldset>
        </Panel>
        {readOnly ? null : <FormFooter cancelTo="/admin/users" />}
      </Form>
    </div>
  );
}
