import { createHash } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { one, run } from "./db";

export type GeneratedPdfType = "quote" | "pi" | "invoice";

interface DriveFile { id: string; webViewLink?: string }
interface ClientFolder { name: string; drive_folder_url: string | null }
interface SavedPdf { drive_file_id: string; web_view_link: string; filename: string }
interface DriveList { files?: DriveFile[] }

export class DrivePdfStorageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DrivePdfStorageError";
  }
}

let authClient: OAuth2Client | undefined;
let uploadQueue: Promise<void> = Promise.resolve();

function auth(): OAuth2Client {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Google Drive is not configured. Set GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, and GOOGLE_DRIVE_REFRESH_TOKEN.");
  }
  if (!authClient) {
    authClient = new OAuth2Client(clientId, clientSecret);
    authClient.setCredentials({ refresh_token: refreshToken });
  }
  return authClient;
}

function inQueue<T>(task: () => Promise<T>): Promise<T> {
  const result = uploadQueue.then(task, task);
  uploadQueue = result.then(() => undefined, () => undefined);
  return result;
}

function retryable(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("response" in error) {
    const response = error.response;
    if (typeof response === "object" && response !== null && "status" in response) {
      const status = response.status;
      if (typeof status === "number") return status === 429 || status >= 500;
    }
  }
  if ("code" in error) return ["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN"].includes(String(error.code));
  return false;
}

async function request<T>(options: Parameters<OAuth2Client["request"]>[0]): Promise<T> {
  const client = auth();
  for (let attempt = 0; ; attempt++) {
    try {
      return (await client.request<T>(options)).data;
    } catch (error) {
      if (!retryable(error) || attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

async function startResumableUpload(options: Parameters<OAuth2Client["request"]>[0]): Promise<string> {
  const client = auth();
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await client.request<DriveFile>(options);
      const location = response.headers.get("location");
      if (!location) throw new Error("Google Drive did not return a resumable upload URL.");
      return location;
    } catch (error) {
      if (!retryable(error) || attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

function folderId(url: string | null): string | null {
  if (!url) return null;
  const match = /\/folders\/([A-Za-z0-9_-]+)/.exec(url);
  if (match) return match[1];
  return /^[A-Za-z0-9_-]+$/.test(url) ? url : null;
}

async function companyFolder(clientId: number): Promise<{ id: string; name: string }> {
  const client = await one<ClientFolder>("SELECT name, drive_folder_url FROM clients WHERE id=$1", [clientId]);
  if (!client) throw new Error(`Cannot store PDF: company ${clientId} was not found.`);
  const cached = folderId(client.drive_folder_url);
  if (cached) return { id: cached, name: client.name };

  const rootId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
  if (!rootId) throw new Error("GOOGLE_DRIVE_ROOT_FOLDER_ID is not configured.");
  if (!/^[A-Za-z0-9_-]+$/.test(rootId)) throw new Error("GOOGLE_DRIVE_ROOT_FOLDER_ID must be a Drive folder ID, not a URL.");
  const q = `'${rootId}' in parents and appProperties has { key='ashokaClientId' and value='${clientId}' } and trashed=false`;
  const existing = await request<DriveList>({
    url: `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&pageSize=1&fields=files(id)`,
    method: "GET",
  });
  const existingId = existing.files?.[0]?.id;
  if (existingId) {
    const url = `https://drive.google.com/drive/folders/${existingId}`;
    await run("UPDATE clients SET drive_folder_url=$1 WHERE id=$2", [url, clientId]);
    return { id: existingId, name: client.name };
  }
  const created = await request<DriveFile>({
    url: "https://www.googleapis.com/drive/v3/files?fields=id",
    method: "POST",
    data: {
      name: `${client.name} [${clientId}]`,
      mimeType: "application/vnd.google-apps.folder",
      parents: [rootId],
      appProperties: { ashokaClientId: String(clientId) },
    },
  });
  const url = `https://drive.google.com/drive/folders/${created.id}`;
  await run("UPDATE clients SET drive_folder_url=$1 WHERE id=$2", [url, clientId]);
  return { id: created.id, name: client.name };
}

async function findDriveCopy(folder: string, key: string): Promise<DriveFile | undefined> {
  const q = `'${folder}' in parents and appProperties has { key='ashokaPdfKey' and value='${key}' } and trashed=false`;
  const found = await request<DriveList>({
    url: `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&pageSize=1&fields=files(id,webViewLink)`,
    method: "GET",
  });
  return found.files?.[0];
}

async function uploadPdf(folder: string, key: string, filename: string, buffer: Buffer): Promise<DriveFile> {
  const sessionUrl = await startResumableUpload({
    url: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink",
    method: "POST",
    headers: {
      "X-Upload-Content-Type": "application/pdf",
      "X-Upload-Content-Length": String(buffer.length),
    },
    data: {
      name: filename,
      mimeType: "application/pdf",
      parents: [folder],
      appProperties: { ashokaPdfKey: key },
    },
  });
  const uploaded = await request<DriveFile>({
    url: sessionUrl,
    method: "PUT",
    headers: { "Content-Type": "application/pdf", "Content-Length": String(buffer.length) },
    data: buffer,
  });
  if (!uploaded.id) throw new Error("Google Drive completed the upload without returning a file ID.");
  return uploaded;
}

export async function storeGeneratedPdf(
  type: GeneratedPdfType,
  recordId: number,
  clientId: number,
  filename: string,
  buffer: Buffer,
): Promise<SavedPdf> {
  filename = filename.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 180);
  if (!filename.toLowerCase().endsWith(".pdf")) filename += ".pdf";
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const existing = await one<SavedPdf>(
    "SELECT drive_file_id, web_view_link, filename FROM generated_pdf_files WHERE entity_type=$1 AND entity_id=$2 AND sha256=$3",
    [type, recordId, sha256],
  );
  if (existing) return existing;

  return inQueue(async () => {
    const duplicate = await one<SavedPdf>(
      "SELECT drive_file_id, web_view_link, filename FROM generated_pdf_files WHERE entity_type=$1 AND entity_id=$2 AND sha256=$3",
      [type, recordId, sha256],
    );
    if (duplicate) return duplicate;

    let file: DriveFile;
    try {
      const folder = await companyFolder(clientId);
      const key = `${type}-${recordId}-${sha256}`;
      const priorUpload = await findDriveCopy(folder.id, key);
      file = priorUpload ?? await uploadPdf(folder.id, key, filename, buffer);
    } catch (error) {
      throw new DrivePdfStorageError("The PDF could not be stored in Google Drive. Retry the PDF action.", { cause: error });
    }
    const webViewLink = file.webViewLink ?? `https://drive.google.com/file/d/${file.id}/view`;
    await run(
      `INSERT INTO generated_pdf_files (entity_type, entity_id, client_id, sha256, drive_file_id, web_view_link, filename)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (entity_type, entity_id, sha256) DO NOTHING`,
      [type, recordId, clientId, sha256, file.id, webViewLink, filename],
    );
    const saved = await one<SavedPdf>(
      "SELECT drive_file_id, web_view_link, filename FROM generated_pdf_files WHERE entity_type=$1 AND entity_id=$2 AND sha256=$3",
      [type, recordId, sha256],
    );
    if (!saved) throw new Error("Drive upload succeeded but its database record could not be verified.");
    return saved;
  });
}

export async function readStoredPdf(type: GeneratedPdfType, recordId: number): Promise<{ buffer: Buffer; filename: string } | null> {
  const saved = await one<SavedPdf>(
    "SELECT drive_file_id, web_view_link, filename FROM generated_pdf_files WHERE entity_type=$1 AND entity_id=$2 ORDER BY created_at DESC, id DESC LIMIT 1",
    [type, recordId],
  );
  if (!saved) return null;
  const token = await auth().getAccessToken();
  const accessToken = typeof token === "string" ? token : token.token;
  if (!accessToken) throw new Error("Google Drive did not provide an access token.");
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(saved.drive_file_id)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Could not read the stored PDF from Google Drive (HTTP ${response.status}).`);
  return { buffer: Buffer.from(await response.arrayBuffer()), filename: saved.filename };
}
