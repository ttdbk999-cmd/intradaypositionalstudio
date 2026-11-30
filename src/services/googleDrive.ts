export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  parents?: string[];
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
export const APP_BACKUP_FOLDER_NAME = 'NSE F&O Gapboard Backups';

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

async function driveFetch(url: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const resp = await fetch(url, { ...init, headers });
  if (resp.status === 401) {
    throw new DriveAuthError();
  }
  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const body = (await resp.json()) as { error?: { message?: string } };
      if (body?.error?.message) detail = body.error.message;
    } catch {
      // ignore non-json error body
    }
    throw new Error(`Google Drive API error: ${detail}`);
  }
  return resp;
}

export async function findOrCreateBackupFolder(accessToken: string): Promise<DriveFileItem> {
  const q = encodeURIComponent(
    `name='${APP_BACKUP_FOLDER_NAME.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchResp = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&fields=files(id,name,mimeType,modifiedTime,webViewLink)&pageSize=5`,
    accessToken
  );
  const data = (await searchResp.json()) as { files?: DriveFileItem[] };
  if (data.files && data.files.length > 0) {
    return data.files[0];
  }

  const createResp = await driveFetch(
    `${DRIVE_API_BASE}/files?fields=id,name,mimeType,modifiedTime,webViewLink`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: APP_BACKUP_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  return (await createResp.json()) as DriveFileItem;
}

export async function listDriveFiles(
  accessToken: string,
  opts: {
    folderId?: string;
    searchQuery?: string;
    scope: 'app_folder' | 'all_drive';
    pageSize?: number;
  }
): Promise<DriveFileItem[]> {
  const clauses: string[] = ['trashed=false'];
  if (opts.scope === 'app_folder' && opts.folderId) {
    clauses.push(`'${opts.folderId}' in parents`);
  }
  const cleanSearch = opts.searchQuery?.trim();
  if (cleanSearch) {
    const escaped = cleanSearch.replace(/'/g, "\\'");
    clauses.push(`name contains '${escaped}'`);
  }
  const q = encodeURIComponent(clauses.join(' and '));
  const fields = encodeURIComponent('files(id,name,mimeType,size,modifiedTime,webViewLink,parents)');
  const pageSize = opts.pageSize ?? 50;

  const resp = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&fields=${fields}&orderBy=modifiedTime desc&pageSize=${pageSize}`,
    accessToken
  );
  const data = (await resp.json()) as { files?: DriveFileItem[] };
  return data.files ?? [];
}

export async function uploadFileToDrive(
  accessToken: string,
  opts: {
    name: string;
    content: string;
    mimeType: string;
    folderId?: string;
    existingFileId?: string;
  }
): Promise<DriveFileItem> {
  const boundary = `fno_drive_boundary_${Date.now()}`;
  const metadata: Record<string, unknown> = {
    name: opts.name,
    mimeType: opts.mimeType,
  };
  if (!opts.existingFileId && opts.folderId) {
    metadata.parents = [opts.folderId];
  }

  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${opts.mimeType}; charset=UTF-8\r\n\r\n` +
    `${opts.content}\r\n` +
    `--${boundary}--`;

  const url = opts.existingFileId
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(opts.existingFileId)}?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`;

  const resp = await driveFetch(url, accessToken, {
    method: opts.existingFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });
  return (await resp.json()) as DriveFileItem;
}

export async function downloadDriveFileText(
  accessToken: string,
  fileId: string
): Promise<string> {
  const resp = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
  return await resp.text();
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'DELETE',
  });
}
