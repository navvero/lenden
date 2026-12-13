import { data } from "react-router";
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

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const user = await requireStaff(request);
  const form = await request.formData();
  if (form.get("intent") === "close") {
    await closePhoneSession(String(form.get("token") ?? ""), user.id);
    return { token: null, url: null };
  }
  const token = await createPhoneSession(user.id);
  return { token, url: phoneUploadUrl(request, token, locale) };
}
