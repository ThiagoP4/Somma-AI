/**
 * Somma AI — Google Drive OAuth 2.0 + Sync de Banco SQLite (.sqlite)
 * Usa Google Identity Services (GIS) e Google Drive API v3 (escopo drive.file).
 * - Cria automaticamente a pasta visível "Somma AI" no Meu Drive do usuário
 *   e salva `somma-vault.sqlite` dentro dela, para total transparência visual!
 * - Modo Casal: aceita um `folderId` de pasta compartilhada com 1 arquivo `.sqlite` por pessoa.
 */

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPES = 'https://www.googleapis.com/auth/drive.file';
const DEFAULT_FOLDER_NAME = 'Somma AI';
const DEFAULT_VAULT_FILENAME = 'somma-vault.sqlite';

let gisLoadPromise: Promise<void> | null = null;

const loadGoogleIdentityScript = (): Promise<void> => {
    if (typeof window === 'undefined') {
        return Promise.reject(new Error('Google Drive OAuth só está disponível no navegador.'));
    }
    if ((window as any).google?.accounts?.oauth2) {
        return Promise.resolve();
    }
    if (!gisLoadPromise) {
        gisLoadPromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = GIS_SCRIPT_URL;
            script.async = true;
            script.defer = true;
            script.onload = () => resolve();
            script.onerror = () => reject(new Error('Não foi possível carregar o Google Identity Services.'));
            document.head.appendChild(script);
        });
    }
    return gisLoadPromise;
};

export interface DriveAuthSession {
    accessToken: string;
    expiresAt: number;
}

export const requestGoogleDriveToken = async (clientId: string): Promise<DriveAuthSession> => {
    if (!clientId) {
        throw new Error('VITE_GOOGLE_DRIVE_CLIENT_ID não configurado no .env.');
    }
    await loadGoogleIdentityScript();
    const oauth2 = (window as any).google?.accounts?.oauth2;
    if (!oauth2) {
        throw new Error('SDK OAuth2 do Google indisponível.');
    }

    return await new Promise((resolve, reject) => {
        const tokenClient = oauth2.initTokenClient({
            client_id: clientId,
            scope: DRIVE_SCOPES,
            callback: (resp: any) => {
                if (resp?.error) {
                    reject(new Error(resp.error_description || resp.error || 'Autorização Google cancelada.'));
                    return;
                }
                const expiresInSec = Number(resp?.expires_in || 3500);
                resolve({
                    accessToken: String(resp.access_token),
                    expiresAt: Date.now() + Math.max(60, expiresInSec - 60) * 1000
                });
            },
            error_callback: (err: any) => {
                reject(new Error(err?.message || 'Popup do Google foi fechado ou bloqueado pelo navegador.'));
            }
        });
        tokenClient.requestAccessToken({ prompt: 'select_account consent' });
    });
};

/**
 * Localiza ou cria a pasta visível "Somma AI" na raiz do Meu Drive do usuário.
 */
export const ensureSommaDriveFolder = async (
    accessToken: string,
    customFolderId?: string
): Promise<{ folderId: string; folderUrl: string; folderName: string }> => {
    const trimmedCustom = (customFolderId || '').trim();
    if (trimmedCustom) {
        return {
            folderId: trimmedCustom,
            folderUrl: `https://drive.google.com/drive/folders/${trimmedCustom}`,
            folderName: 'Pasta Compartilhada'
        };
    }

    const q = encodeURIComponent(
        `name = '${DEFAULT_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    );
    const searchRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?spaces=drive&q=${q}&fields=files(id,name)&pageSize=1`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!searchRes.ok) {
        throw new Error(`Erro ao acessar o Google Drive (HTTP ${searchRes.status}).`);
    }
    const searchJson = await searchRes.json();
    const found = searchJson?.files?.[0];
    if (found?.id) {
        return {
            folderId: String(found.id),
            folderUrl: `https://drive.google.com/drive/folders/${found.id}`,
            folderName: String(found.name || DEFAULT_FOLDER_NAME)
        };
    }

    // Cria a pasta "Somma AI" no Meu Drive
    const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            name: DEFAULT_FOLDER_NAME,
            mimeType: 'application/vnd.google-apps.folder'
        })
    });
    if (!createRes.ok) {
        throw new Error(`Não foi possível criar a pasta "Somma AI" no Google Drive (HTTP ${createRes.status}).`);
    }
    const created = await createRes.json();
    return {
        folderId: String(created.id),
        folderUrl: `https://drive.google.com/drive/folders/${created.id}`,
        folderName: String(created.name || DEFAULT_FOLDER_NAME)
    };
};

const findVaultFileInFolder = async (
    accessToken: string,
    filename: string,
    folderId: string
): Promise<{ id: string; modifiedTime?: string } | null> => {
    const q = encodeURIComponent(
        `name = '${filename.replace(/'/g, '')}' and '${folderId.replace(/'/g, '')}' in parents and trashed = false`
    );
    const url = `https://www.googleapis.com/drive/v3/files?spaces=drive&q=${q}&fields=files(id,name,modifiedTime)&pageSize=1`;

    const res = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!res.ok) {
        throw new Error(`Erro ao consultar arquivos no Google Drive (HTTP ${res.status}).`);
    }
    const json = await res.json();
    const first = json?.files?.[0];
    return first?.id ? { id: first.id, modifiedTime: first.modifiedTime } : null;
};

export const uploadSqliteToGoogleDrive = async (
    accessToken: string,
    sqliteBytes: Uint8Array,
    options?: { filename?: string; folderId?: string }
): Promise<{ fileId: string; filename: string; sizeKb: number; folderId: string; folderUrl: string; folderName: string }> => {
    const filename = options?.filename || DEFAULT_VAULT_FILENAME;
    const folder = await ensureSommaDriveFolder(accessToken, options?.folderId);
    const existing = await findVaultFileInFolder(accessToken, filename, folder.folderId);

    const metadata: Record<string, any> = {
        name: filename,
        mimeType: 'application/vnd.sqlite3'
    };
    if (!existing) {
        metadata.parents = [folder.folderId];
    }

    const boundary = `somma_sqlite_boundary_${Date.now()}`;
    const encoder = new TextEncoder();
    const metaPart = encoder.encode(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\nContent-Type: application/vnd.sqlite3\r\n\r\n`
    );
    const endPart = encoder.encode(`\r\n--${boundary}--`);

    const body = new Uint8Array(metaPart.byteLength + sqliteBytes.byteLength + endPart.byteLength);
    body.set(metaPart, 0);
    body.set(sqliteBytes, metaPart.byteLength);
    body.set(endPart, metaPart.byteLength + sqliteBytes.byteLength);

    const uploadUrl = existing
        ? `https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=multipart`
        : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

    const res = await fetch(uploadUrl, {
        method: existing ? 'PATCH' : 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body
    });

    if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Falha ao enviar SQLite para o Google Drive (HTTP ${res.status}): ${errText.slice(0, 140)}`);
    }

    const uploaded = await res.json();
    return {
        fileId: String(uploaded.id),
        filename,
        sizeKb: Math.max(1, Math.round(sqliteBytes.byteLength / 1024)),
        folderId: folder.folderId,
        folderUrl: folder.folderUrl,
        folderName: folder.folderName
    };
};

export const downloadSqliteFromGoogleDrive = async (
    accessToken: string,
    options?: { filename?: string; folderId?: string }
): Promise<{ bytes: Uint8Array; modifiedTime?: string; folderId: string; folderUrl: string; folderName: string } | null> => {
    const filename = options?.filename || DEFAULT_VAULT_FILENAME;
    const folder = await ensureSommaDriveFolder(accessToken, options?.folderId);
    const existing = await findVaultFileInFolder(accessToken, filename, folder.folderId);
    if (!existing) return null;

    const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${existing.id}?alt=media`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) {
        throw new Error(`Falha ao baixar SQLite do Google Drive (HTTP ${res.status}).`);
    }

    const buf = await res.arrayBuffer();
    return {
        bytes: new Uint8Array(buf),
        modifiedTime: existing.modifiedTime,
        folderId: folder.folderId,
        folderUrl: folder.folderUrl,
        folderName: folder.folderName
    };
};
