import { randomBytes } from "node:crypto";
import { CreateBucketCommand, DeleteObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/**
 * S3-compatible object storage, configured entirely from env:
 *
 * S3_PROVIDER           aws_s3 | cloudflare_r2 | digitalocean | supabase | backblaze | minio | custom
 * S3_ENDPOINT           API endpoint (leave empty for AWS S3)
 * S3_REGION             e.g. ap-southeast-1 (R2: auto)
 * S3_BUCKET             bucket name
 * S3_ACCESS_KEY_ID      access key
 * S3_SECRET_ACCESS_KEY  secret key
 * S3_PUBLIC_URL         optional public base URL (CDN or custom domain); overrides the provider default
 * S3_FOLDER             optional key prefix, e.g. "media"
 * S3_PUBLIC_ACL         "true" to upload with the public-read ACL (only for buckets that use ACLs)
 */
type Provider = "aws_s3" | "cloudflare_r2" | "digitalocean" | "supabase" | "backblaze" | "minio" | "custom";

type Config = {
  provider: Provider;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl: string;
  folder: string;
  publicAcl: boolean;
};

function readConfig(): Config | null {
  const env = process.env;
  const bucket = env.S3_BUCKET?.trim();
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    provider: (env.S3_PROVIDER?.trim() || "aws_s3") as Provider,
    endpoint: (env.S3_ENDPOINT?.trim() || "").replace(/\/$/, ""),
    region: env.S3_REGION?.trim() || "us-east-1",
    bucket,
    accessKeyId,
    secretAccessKey,
    publicUrl: (env.S3_PUBLIC_URL?.trim() || "").replace(/\/$/, ""),
    folder: (env.S3_FOLDER?.trim() || "").replace(/^\/+|\/+$/g, ""),
    publicAcl: env.S3_PUBLIC_ACL === "true",
  };
}

let cached: { config: Config; client: S3Client } | null | undefined;

function storage() {
  if (cached !== undefined) return cached;
  const config = readConfig();
  if (!config) return (cached = null);
  const client = new S3Client({
    region: config.region,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    ...(config.endpoint ? { endpoint: config.endpoint, forcePathStyle: true } : {}),
  });
  return (cached = { config, client });
}

export function storageConfigured() {
  return storage() !== null;
}

/** Public URL of an object, following each provider's convention. */
function publicUrl(c: Config, key: string) {
  if (c.publicUrl) return `${c.publicUrl}/${key}`;
  switch (c.provider) {
    case "aws_s3":
      return `https://${c.bucket}.s3.${c.region}.amazonaws.com/${key}`;
    case "digitalocean":
      return `https://${c.bucket}.${c.region}.digitaloceanspaces.com/${key}`;
    case "supabase":
      return `${c.endpoint.replace(/\/storage\/v1\/s3$/, "")}/storage/v1/object/public/${c.bucket}/${key}`;
    case "backblaze":
      return `${c.endpoint}/file/${c.bucket}/${key}`;
    default:
      return `${c.endpoint}/${c.bucket}/${key}`;
  }
}

let bucketChecked = false;

/** Development stores (SeaweedFS/MinIO) start empty, so create the bucket on first use. */
async function ensureBucket(s: NonNullable<ReturnType<typeof storage>>) {
  if (bucketChecked || process.env.NODE_ENV === "production") return;
  bucketChecked = true;
  try {
    await s.client.send(new HeadBucketCommand({ Bucket: s.config.bucket }));
  } catch {
    await s.client.send(new CreateBucketCommand({ Bucket: s.config.bucket })).catch(() => undefined);
  }
}

export class StorageError extends Error {}

/** Upload bytes and return the object key and its public URL. */
export async function putObject(body: Buffer, fileName: string, contentType: string): Promise<{ key: string; url: string }> {
  const s = storage();
  if (!s) throw new StorageError("S3 is not configured");
  await ensureBucket(s);
  const ext = fileName.includes(".") ? fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  const base = fileName.replace(/\.[^.]*$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "file";
  const name = `${base}-${randomBytes(6).toString("hex")}${ext ? `.${ext}` : ""}`;
  const now = new Date();
  const datePath = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
  const key = [s.config.folder, datePath, name].filter(Boolean).join("/");
  try {
    await s.client.send(
      new PutObjectCommand({
        Bucket: s.config.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
        ...(s.config.publicAcl ? { ACL: "public-read" as const } : {}),
      }),
    );
  } catch (error) {
    console.error("S3 upload failed:", error);
    throw new StorageError("Upload failed");
  }
  return { key, url: publicUrl(s.config, key) };
}

/** Delete an object. Missing objects are not an error. */
export async function deleteObject(key: string) {
  const s = storage();
  if (!s) throw new StorageError("S3 is not configured");
  try {
    await s.client.send(new DeleteObjectCommand({ Bucket: s.config.bucket, Key: key }));
  } catch (error) {
    console.error("S3 delete failed:", error);
    throw new StorageError("Delete failed");
  }
}
