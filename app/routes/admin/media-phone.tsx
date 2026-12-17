import { data } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/media-phone";
import { requireStaff } from "~/lib/admin.server";
import { closePhoneSession, createPhoneSession, phoneUploadUrl, sessionStatus } from "~/lib/phone-upload.server";
import { requireLocale } from "~/lib/route.server";

/** Resource route for the "upload from phone" dialog: start/close a session and poll its files. */
export async function loader({ request, params }: Route.LoaderArgs) {
  requireLocale(params);
  const user = await requireStaff(request);
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const status = await sessionStatus(token, user.id);
  if (!status) return data({ open: false, expiresAt: null, media: [] }, { status: 404 });
  return status;
}

const phoneAction = z.object({ intent: z.enum(["create", "close"]), token: z.string().max(64).optional() });

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const user = await requireStaff(request);
  const parsed = phoneAction.safeParse(Object.fromEntries(await request.formData()));
  if (!parsed.success) return data({ token: null, url: null }, { status: 400 });
  if (parsed.data.intent === "close") {
    await closePhoneSession(parsed.data.token ?? "", user.id);
    return { token: null, url: null };
  }
  const token = await createPhoneSession(user.id);
  return { token, url: phoneUploadUrl(request, token, locale) };
}
