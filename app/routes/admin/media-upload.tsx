import type { Route } from "./+types/media-upload";
import { requireStaff } from "~/lib/admin.server";
import { getDictionary } from "~/lib/i18n";
import { createMedia } from "~/lib/media.server";
import { requireLocale } from "~/lib/route.server";

/** Images added inside the rich text editor: uploaded to the media library, URLs returned as JSON. */
export async function action({ request, params }: Route.ActionArgs) {
  const t = getDictionary(requireLocale(params));
  const user = await requireStaff(request);
  const files = (await request.formData()).getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return Response.json({ success: false, message: t.admin.media.noFiles, data: [] }, { status: 400 });
  const data: { url: string }[] = [];
  for (const file of files.slice(0, 10)) {
    const result = await createMedia(file, user.id);
    if (!result.ok) {
      const message = result.error === "storage" ? t.admin.media.storageError : result.error === "size" ? t.admin.media.tooBig : t.admin.media.badType;
      return Response.json({ success: false, message, data }, { status: 400 });
    }
    data.push({ url: result.media.url });
  }
  return Response.json({ success: true, message: null, data });
}
