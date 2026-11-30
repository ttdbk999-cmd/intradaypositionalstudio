import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  LogOut,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logoutGoogle,
} from '../services/googleAuth.js';
import {
  APP_BACKUP_FOLDER_NAME,
  deleteDriveFile,
  downloadDriveFileText,
  DriveAuthError,
  findOrCreateBackupFolder,
  listDriveFiles,
  uploadFileToDrive,
  type DriveFileItem,
} from '../services/googleDrive.js';
import type {
  BreakoutAlert,
  PositionalFilterConfig,
  StockAnalyticsRow,
} from '../types/market.js';
import { buildAlertsCsvText, buildGapboardCsvText } from '../utils/exportCsv.js';

export interface WatchlistBackupPayload {
  type: 'NSE_FNO_WATCHLIST_SETTINGS';
  savedAtIst: string;
  pinnedSymbols: string[];
  confirmedPositionalSymbols: string[];
  cePositionalConfig: PositionalFilterConfig;
  pePositionalConfig: PositionalFilterConfig;
}

interface GoogleDriveViewProps {
  stocks: StockAnalyticsRow[];
  alerts: BreakoutAlert[];
  pinnedSymbols: string[];
  confirmedPositionalSymbols: string[];
  cePositionalConfig: PositionalFilterConfig;
  pePositionalConfig: PositionalFilterConfig;
  onRestoreBackup: (payload: WatchlistBackupPayload) => void;
  onNotify: (msg: string) => void;
}

interface PendingConfirmAction {
  title: string;
  description: string;
  targetName: string;
  confirmLabel: string;
  destructive?: boolean;
  execute: () => Promise<void>;
}

function formatBytes(raw?: string): string {
  if (!raw) return '—';
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatIstDateTime(iso?: string): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const ist = new Date(ms + 19800 * 1000);
  const yyyy = ist.getUTCFullYear();
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const min = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} IST`;
}

function describeMime(mime: string): string {
  if (mime === 'application/vnd.google-apps.folder') return 'Folder';
  if (mime === 'text/csv' || mime.includes('spreadsheet')) return 'CSV / Sheet';
  if (mime === 'application/json') return 'JSON Archive';
  if (mime.includes('pdf')) return 'PDF';
  if (mime.includes('document')) return 'Google Doc';
  return mime.split('/').pop() ?? 'File';
}

function getIstFileStamp(): string {
  const ist = new Date(Date.now() + 19800 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}_${hh}${mm}`;
}

export const GoogleDriveView: React.FC<GoogleDriveViewProps> = ({
  stocks,
  alerts,
  pinnedSymbols,
  confirmedPositionalSymbols,
  cePositionalConfig,
  pePositionalConfig,
  onRestoreBackup,
  onNotify,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState<boolean>(true);
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [backupFolder, setBackupFolder] = useState<DriveFileItem | null>(null);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [browseScope, setBrowseScope] = useState<'app_folder' | 'all_drive'>('app_folder');
  const [fileSearch, setFileSearch] = useState<string>('');
  const [isLoadingFiles, setIsLoadingFiles] = useState<boolean>(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);
  const [isConfirmExecuting, setIsConfirmExecuting] = useState<boolean>(false);

  const handleAuthExpired = useCallback(() => {
    clearAccessToken();
    setNeedsAuth(true);
    setDriveError('Your Google Drive session expired. Please sign in with Google to continue.');
  }, []);

  const refreshDriveFiles = useCallback(
    async (overrideScope?: 'app_folder' | 'all_drive', overrideSearch?: string) => {
      const token = getAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setIsLoadingFiles(true);
      setDriveError(null);
      try {
        let folder = backupFolder;
        if (!folder) {
          folder = await findOrCreateBackupFolder(token);
          setBackupFolder(folder);
        }
        const scope = overrideScope ?? browseScope;
        const list = await listDriveFiles(token, {
          folderId: folder.id,
          searchQuery: overrideSearch ?? fileSearch,
          scope,
          pageSize: 60,
        });
        setFiles(list);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleAuthExpired();
        } else {
          setDriveError(err instanceof Error ? err.message : 'Unable to load Google Drive files.');
        }
      } finally {
        setIsLoadingFiles(false);
      }
    },
    [backupFolder, browseScope, fileSearch, handleAuthExpired]
  );

  useEffect(() => {
    const unsub = initAuth(
      (signedInUser) => {
        setUser(signedInUser);
        setNeedsAuth(false);
      },
      (signedInUser) => {
        setUser(signedInUser);
        setNeedsAuth(true);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!needsAuth && getAccessToken()) {
      void refreshDriveFiles();
    }
  }, [needsAuth, browseScope, refreshDriveFiles]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    setDriveError(null);
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setNeedsAuth(false);
      onNotify(`Connected Google Drive as ${res.user.email ?? 'Google User'}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setAuthError(msg);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logoutGoogle();
    setUser(null);
    setNeedsAuth(true);
    setBackupFolder(null);
    setFiles([]);
    onNotify('Disconnected Google Drive');
  };

  const ensureFolderAndToken = async (): Promise<{ token: string; folder: DriveFileItem }> => {
    const token = getAccessToken();
    if (!token) {
      handleAuthExpired();
      throw new DriveAuthError();
    }
    const folder = backupFolder ?? (await findOrCreateBackupFolder(token));
    if (!backupFolder) setBackupFolder(folder);
    return { token, folder };
  };

  const requestSaveCompleteAppSource = () => {
    const fileName = `nse-fno-gapboard-complete-source_${getIstFileStamp()}.json`;
    setPendingConfirm({
      title: 'Save Complete App Source to Google Drive?',
      description: `This will package all application source files (React UI, Express server, NSE engine, and config files — excluding secrets) and upload them to your Google Drive folder "${APP_BACKUP_FOLDER_NAME}".`,
      targetName: fileName,
      confirmLabel: 'Upload Source Archive',
      execute: async () => {
        const { token, folder } = await ensureFolderAndToken();
        const bundleResp = await fetch('/api/backup/project-bundle');
        if (!bundleResp.ok) {
          throw new Error('Could not collect project source files from server.');
        }
        const bundleJson = await bundleResp.json();
        await uploadFileToDrive(token, {
          name: fileName,
          content: JSON.stringify(bundleJson, null, 2),
          mimeType: 'application/json',
          folderId: folder.id,
        });
        onNotify(`Saved ${bundleJson.fileCount} source files to Google Drive`);
        await refreshDriveFiles('app_folder');
      },
    });
  };

  const requestSaveGapboardCsv = () => {
    const fileName = `NSE_GAPBOARD_${getIstFileStamp()}.csv`;
    setPendingConfirm({
      title: 'Save Live GapBoard CSV to Google Drive?',
      description: `This will upload a snapshot of ${stocks.length} F&O stocks (LTP, RVOL, OI, Delivery %, MTF RSI, Level Guy rooms, and ATM options) to "${APP_BACKUP_FOLDER_NAME}".`,
      targetName: fileName,
      confirmLabel: 'Upload GapBoard CSV',
      execute: async () => {
        const { token, folder } = await ensureFolderAndToken();
        const csvText = buildGapboardCsvText(stocks);
        await uploadFileToDrive(token, {
          name: fileName,
          content: csvText,
          mimeType: 'text/csv',
          folderId: folder.id,
        });
        onNotify(`Uploaded ${fileName} to Google Drive`);
        await refreshDriveFiles('app_folder');
      },
    });
  };

  const requestSaveAlertsCsv = () => {
    const fileName = `NSE_BREAKOUT_ALERTS_${getIstFileStamp()}.csv`;
    setPendingConfirm({
      title: 'Save Breakout & Sector Alerts CSV to Google Drive?',
      description: `This will upload ${alerts.length} breakout, early-room, late-start RVOL, and sector ignition alerts to "${APP_BACKUP_FOLDER_NAME}".`,
      targetName: fileName,
      confirmLabel: 'Upload Alerts CSV',
      execute: async () => {
        const { token, folder } = await ensureFolderAndToken();
        const csvText = buildAlertsCsvText(alerts);
        await uploadFileToDrive(token, {
          name: fileName,
          content: csvText,
          mimeType: 'text/csv',
          folderId: folder.id,
        });
        onNotify(`Uploaded ${fileName} to Google Drive`);
        await refreshDriveFiles('app_folder');
      },
    });
  };

  const requestSyncWatchlistSettings = () => {
    const fileName = 'nse-fno-watchlist-settings.json';
    const existing = files.find((f) => f.name === fileName);
    setPendingConfirm({
      title: existing
        ? 'Overwrite Watchlist & Settings in Google Drive?'
        : 'Save Watchlist & Settings to Google Drive?',
      description: existing
        ? `An existing "${fileName}" file was found in "${APP_BACKUP_FOLDER_NAME}". Confirming will overwrite it with your current ${pinnedSymbols.length} pinned watchlist stock(s), ${confirmedPositionalSymbols.length} confirmed positional symbol(s), and CE/PE RSI settings.`
        : `This will save your ${pinnedSymbols.length} pinned watchlist stock(s), ${confirmedPositionalSymbols.length} confirmed positional symbol(s), and CE/PE Positional RSI settings to "${APP_BACKUP_FOLDER_NAME}".`,
      targetName: fileName,
      confirmLabel: existing ? 'Overwrite Backup' : 'Save Watchlist Backup',
      execute: async () => {
        const { token, folder } = await ensureFolderAndToken();
        const istNow = new Date(Date.now() + 19800 * 1000)
          .toISOString()
          .replace('T', ' ')
          .slice(0, 19);
        const payload: WatchlistBackupPayload = {
          type: 'NSE_FNO_WATCHLIST_SETTINGS',
          savedAtIst: `${istNow} IST`,
          pinnedSymbols,
          confirmedPositionalSymbols,
          cePositionalConfig,
          pePositionalConfig,
        };
        await uploadFileToDrive(token, {
          name: fileName,
          content: JSON.stringify(payload, null, 2),
          mimeType: 'application/json',
          folderId: folder.id,
          existingFileId: existing?.id,
        });
        onNotify(
          existing
            ? 'Updated Watchlist & Settings in Google Drive'
            : 'Saved Watchlist & Settings to Google Drive'
        );
        await refreshDriveFiles('app_folder');
      },
    });
  };

  const requestDeleteFile = (file: DriveFileItem) => {
    setPendingConfirm({
      title: 'Delete File from Google Drive?',
      description: `Are you sure you want to permanently delete "${file.name}" from your Google Drive? This action cannot be undone.`,
      targetName: file.name,
      confirmLabel: 'Delete Permanently',
      destructive: true,
      execute: async () => {
        const token = getAccessToken();
        if (!token) {
          handleAuthExpired();
          return;
        }
        await deleteDriveFile(token, file.id);
        onNotify(`Deleted "${file.name}" from Google Drive`);
        await refreshDriveFiles();
      },
    });
  };

  const handleConfirmExecute = async () => {
    if (!pendingConfirm) return;
    setIsConfirmExecuting(true);
    setDriveError(null);
    try {
      await pendingConfirm.execute();
      setPendingConfirm(null);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setPendingConfirm(null);
        handleAuthExpired();
      } else {
        setDriveError(err instanceof Error ? err.message : 'Google Drive action failed.');
        setPendingConfirm(null);
      }
    } finally {
      setIsConfirmExecuting(false);
    }
  };

  const handleDownloadLocal = async (file: DriveFileItem) => {
    const token = getAccessToken();
    if (!token) {
      handleAuthExpired();
      return;
    }
    setBusyAction(`dl:${file.id}`);
    setDriveError(null);
    try {
      const text = await downloadDriveFileText(token, file.id);
      const blob = new Blob([text], { type: file.mimeType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify(`Downloaded "${file.name}"`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleAuthExpired();
      } else {
        setDriveError(err instanceof Error ? err.message : 'Failed to download file.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFromFile = async (file: DriveFileItem) => {
    const token = getAccessToken();
    if (!token) {
      handleAuthExpired();
      return;
    }
    setBusyAction(`restore:${file.id}`);
    setDriveError(null);
    try {
      const text = await downloadDriveFileText(token, file.id);
      const parsed = JSON.parse(text) as Partial<WatchlistBackupPayload>;
      if (parsed.type !== 'NSE_FNO_WATCHLIST_SETTINGS' || !Array.isArray(parsed.pinnedSymbols)) {
        throw new Error('Selected file is not a valid Watchlist & Settings backup.');
      }
      onRestoreBackup(parsed as WatchlistBackupPayload);
      onNotify(
        `Restored ${parsed.pinnedSymbols.length} watchlist stocks & settings from "${file.name}"`
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleAuthExpired();
      } else {
        setDriveError(err instanceof Error ? err.message : 'Failed to restore backup.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="p-4 space-y-4 max-w-[1440px]">
      {/* Header Bar */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-sky-400 shrink-0" />
            <h2 className="font-display font-semibold text-base text-slate-100">
              Google Drive Cloud Backup &amp; Archive
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Save your complete app source files, daily 212+ F&amp;O GapBoard CSVs, Breakout Alerts,
            and pinned Watchlist settings directly to your Google Drive.
          </p>
        </div>

        {!needsAuth && user ? (
          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right">
              <div className="text-xs font-medium text-slate-100 flex items-center justify-end gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>{user.displayName || user.email}</span>
              </div>
              {user.email && (
                <div className="text-[11px] font-mono-num text-slate-400">{user.email}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="px-3 py-1.5 rounded border border-slate-700 bg-[#0B1120] hover:bg-slate-800 text-xs text-slate-300 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={isLoggingIn}
            onClick={() => void handleLogin()}
            className="h-10 px-4 rounded bg-white hover:bg-slate-100 active:bg-slate-200 text-slate-900 border border-slate-300 text-sm font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              className="w-4 h-4 shrink-0"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
              <path fill="none" d="M0 0h48v48H0z" />
            </svg>
            <span>{isLoggingIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        )}
      </div>

      {authError && (
        <div className="bg-rose-950/35 border border-rose-700/60 rounded px-4 py-2.5 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{authError}</span>
        </div>
      )}

      {driveError && (
        <div className="bg-amber-950/35 border border-amber-700/60 rounded px-4 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{driveError}</span>
          </div>
          {needsAuth && (
            <button
              type="button"
              onClick={() => void handleLogin()}
              className="px-2.5 py-1 rounded bg-white text-slate-900 font-medium text-xs whitespace-nowrap cursor-pointer"
            >
              Sign in with Google
            </button>
          )}
        </div>
      )}

      {needsAuth ? (
        <div className="bg-[#0F172A] border border-slate-800 rounded p-8 text-center space-y-4">
          <div className="mx-auto w-11 h-11 rounded border border-slate-700 bg-[#0B1120] flex items-center justify-center">
            <UploadCloud className="w-5 h-5 text-sky-400" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h3 className="font-display font-semibold text-base text-slate-100">
              Connect Google Drive for Permanent Cloud Backups
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Sign in with your Google account to save your complete application source files,
              daily NSE GapBoard &amp; Breakout Alerts CSV snapshots, and Watchlist settings in a
              dedicated <span className="text-slate-200 font-medium">{APP_BACKUP_FOLDER_NAME}</span>{' '}
              folder. Every upload, overwrite, or deletion requires your explicit confirmation.
            </p>
          </div>
          <div className="flex justify-center pt-1">
            <button
              type="button"
              disabled={isLoggingIn}
              onClick={() => void handleLogin()}
              className="h-10 px-5 rounded bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 text-sm font-medium inline-flex items-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="w-4 h-4 shrink-0"
                aria-hidden="true"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
                <path fill="none" d="M0 0h48v48H0z" />
              </svg>
              <span>{isLoggingIn ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* One-Click Cloud Backup Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={requestSaveCompleteAppSource}
              className="text-left p-3.5 rounded border border-sky-700/60 bg-sky-950/20 hover:border-sky-500/80 transition-colors space-y-1.5 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sky-200 flex items-center gap-1.5">
                  <FileCode2 className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>Save Complete App Source</span>
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Archive all React UI, Express server, NSE engine &amp; config files into one JSON
                backup on Drive.
              </p>
            </button>

            <button
              type="button"
              onClick={requestSaveGapboardCsv}
              className="text-left p-3.5 rounded border border-slate-800 bg-[#0F172A] hover:border-slate-700 transition-colors space-y-1.5 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Save Live GapBoard CSV</span>
                </span>
                <span className="font-mono-num text-[11px] text-slate-400">
                  {stocks.length} rows
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Upload today&apos;s full F&amp;O GapBoard, RVOL, OI, Delivery %, RSI &amp; Level Guy
                targets.
              </p>
            </button>

            <button
              type="button"
              onClick={requestSaveAlertsCsv}
              className="text-left p-3.5 rounded border border-slate-800 bg-[#0F172A] hover:border-slate-700 transition-colors space-y-1.5 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                  <Archive className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Save Breakout Alerts CSV</span>
                </span>
                <span className="font-mono-num text-[11px] text-slate-400">
                  {alerts.length} alerts
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Archive Sector Ignition, Early Room, and Late-Start RVOL Surge alerts for review.
              </p>
            </button>

            <button
              type="button"
              onClick={requestSyncWatchlistSettings}
              className="text-left p-3.5 rounded border border-slate-800 bg-[#0F172A] hover:border-slate-700 transition-colors space-y-1.5 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                  <UploadCloud className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>Sync Watchlist &amp; Settings</span>
                </span>
                <span className="font-mono-num text-[11px] text-slate-400">
                  {pinnedSymbols.length} pinned
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Save or update your pinned watchlist symbols and CE/PE RSI settings to restore
                anytime.
              </p>
            </button>
          </div>

          {/* Drive File Browser */}
          <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setBrowseScope('app_folder')}
                    className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap cursor-pointer ${
                      browseScope === 'app_folder'
                        ? 'bg-slate-800 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Backup Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => setBrowseScope('all_drive')}
                    className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap cursor-pointer ${
                      browseScope === 'all_drive'
                        ? 'bg-slate-800 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    All My Drive
                  </button>
                </div>

                {backupFolder?.webViewLink && browseScope === 'app_folder' && (
                  <a
                    href={backupFolder.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Open Folder in Drive</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              <div className="flex items-center gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void refreshDriveFiles(browseScope, fileSearch);
                  }}
                  className="relative"
                >
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={fileSearch}
                    onChange={(e) => setFileSearch(e.target.value)}
                    placeholder="Search Drive files..."
                    className="h-8 w-52 pl-8 pr-3 rounded bg-[#0B1120] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
                  />
                </form>

                <button
                  type="button"
                  disabled={isLoadingFiles}
                  onClick={() => void refreshDriveFiles(browseScope, fileSearch)}
                  className="h-8 px-3 rounded border border-slate-800 bg-[#0B1120] hover:border-slate-700 text-xs text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#0B1120] text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 text-left font-medium">File Name</th>
                    <th className="py-2.5 px-3 text-left font-medium">Type</th>
                    <th className="py-2.5 px-3 text-right font-medium">Size</th>
                    <th className="py-2.5 px-3 text-right font-medium">Modified</th>
                    <th className="py-2.5 px-4 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {isLoadingFiles ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Loading Google Drive files...
                      </td>
                    </tr>
                  ) : files.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        {browseScope === 'app_folder'
                          ? `No backups in "${APP_BACKUP_FOLDER_NAME}" yet. Use any backup button above to archive your source files or daily scans.`
                          : 'No matching files found in your Google Drive.'}
                      </td>
                    </tr>
                  ) : (
                    files.map((file) => {
                      const isWatchlistBackup =
                        file.name.includes('watchlist-settings') && file.name.endsWith('.json');
                      const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
                      return (
                        <tr key={file.id} className="hover:bg-slate-800/35 transition-colors">
                          <td className="py-2.5 px-4 font-medium text-slate-100 max-w-md truncate">
                            {file.name}
                          </td>
                          <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                            {describeMime(file.mimeType)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num text-slate-300 whitespace-nowrap">
                            {formatBytes(file.size)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num text-slate-400 whitespace-nowrap">
                            {formatIstDateTime(file.modifiedTime)}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2">
                              {isWatchlistBackup && (
                                <button
                                  type="button"
                                  disabled={busyAction === `restore:${file.id}`}
                                  onClick={() => void handleRestoreFromFile(file)}
                                  className="px-2 py-1 rounded border border-emerald-700/60 bg-emerald-950/35 text-emerald-300 hover:bg-emerald-950/60 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Restore</span>
                                </button>
                              )}
                              {!isFolder && (
                                <button
                                  type="button"
                                  disabled={busyAction === `dl:${file.id}`}
                                  onClick={() => void handleDownloadLocal(file)}
                                  title="Download copy to your computer"
                                  className="px-2 py-1 rounded border border-slate-700 bg-[#0B1120] text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Download</span>
                                </button>
                              )}
                              {file.webViewLink && (
                                <a
                                  href={file.webViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Open in Google Drive"
                                  className="px-2 py-1 rounded border border-slate-800 bg-[#0B1120] text-sky-400 hover:text-sky-300 inline-flex items-center gap-1"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Drive</span>
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => requestDeleteFile(file)}
                                title={`Delete ${file.name} from Google Drive`}
                                className="px-2 py-1 rounded border border-slate-800 bg-[#0B1120] text-slate-400 hover:border-rose-700/60 hover:text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Mandatory Explicit Confirmation Modal for All Mutating / Destructive Drive Operations */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-confirm-title"
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded border border-slate-700 bg-[#0F172A] p-5 space-y-4">
            <div className="space-y-1.5">
              <h3
                id="drive-confirm-title"
                className={`font-display font-semibold text-base ${
                  pendingConfirm.destructive ? 'text-rose-300' : 'text-slate-100'
                }`}
              >
                {pendingConfirm.title}
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">{pendingConfirm.description}</p>
            </div>

            <div className="px-3 py-2 rounded border border-slate-800 bg-[#0B1120] text-xs font-mono-num text-slate-200 truncate">
              {pendingConfirm.targetName}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isConfirmExecuting}
                onClick={() => setPendingConfirm(null)}
                className="px-3.5 py-1.5 rounded border border-slate-700 bg-[#0B1120] text-xs font-medium text-slate-300 hover:text-white cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isConfirmExecuting}
                onClick={() => void handleConfirmExecute()}
                className={`px-3.5 py-1.5 rounded text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
                  pendingConfirm.destructive
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-sky-600 hover:bg-sky-500'
                }`}
              >
                {isConfirmExecuting ? 'Processing...' : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
