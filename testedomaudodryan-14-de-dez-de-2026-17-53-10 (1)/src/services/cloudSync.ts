import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type {
  CreatePiecePayload,
  HeroBannerSlide,
  Piece,
  PieceVersion,
  PublicFormConfig,
  PublicRequestRecord,
  TeamMember,
  WorkspaceSettings,
} from '../types';
import { compressDataUrlToLimit } from '../utils/image';
import { sanitizeExternalUrl } from '../utils/workflow';
import {
  DEFAULT_APPEARANCE_SETTINGS,
  sanitizeAppearance,
} from '../utils/appearance';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  testFirestoreConnection,
} from './firebaseClient';

export const DEFAULT_WORKSPACE_ID = 'default';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'dryandantas7@gmail.com';

export interface MemberCredentialBackup {
  passwordHash?: string;
  mustChangePassword?: boolean;
  recoveryCodeHash?: string;
  recoveryCodeExpiresAt?: string;
}

export interface CloudWorkspaceSnapshot {
  nextNumber: number;
  settings: WorkspaceSettings;
  pieces: Piece[];
  credentials: Record<string, MemberCredentialBackup>;
}

const createdAtCache = new Map<string, unknown>();
let workspaceSyncQueue: Promise<void> = Promise.resolve();

function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || 'item').slice(0, 120);
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      // Preserve Firestore Timestamp / FieldValue sentinel instances untouched
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function ensureValidHexColor(color: string | undefined, fallback: string): string {
  if (color && /^#[0-9a-fA-F]{3,8}$/.test(color.trim())) {
    return color.trim();
  }
  return fallback;
}

function finiteIntInRange(
  val: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function sanitizePlainObject(val: unknown): Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return {};
  return val as Record<string, unknown>;
}

function sanitizeStringArray(val: unknown, maxItems: number): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === 'string')
    .slice(0, maxItems);
}

function sanitizeMapArray<T>(val: unknown, maxItems: number): T[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter(
      (item): item is T =>
        Boolean(item) && typeof item === 'object' && !Array.isArray(item)
    )
    .slice(0, maxItems);
}

function isFirestoreTimestamp(val: unknown): boolean {
  return Boolean(
    val &&
      typeof val === 'object' &&
      typeof (val as { toMillis?: unknown }).toMillis === 'function'
  );
}

function isPermissionDeniedError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  return (
    code.includes('permission-denied') ||
    msg.includes('permission') ||
    msg.includes('insufficient')
  );
}

function isServerTimestampSentinel(val: unknown): boolean {
  return Boolean(
    val &&
      typeof val === 'object' &&
      '_methodName' in (val as Record<string, unknown>) &&
      String((val as { _methodName?: unknown })._methodName || '').includes('serverTimestamp')
  );
}

function diagnoseWorkspacePayload(
  docPath: string,
  payload: Record<string, unknown>
): string {
  if (docPath !== `workspaces/${DEFAULT_WORKSPACE_ID}`) return '';
  const failed: string[] = [];
  const reqKeys = [
    'id', 'ownerEmail', 'adminEmails', 'teamEmails', 'nextNumber', 'configRevision',
    'companyName', 'brandWordmark', 'panelTitle', 'internalSectorName', 'designTeamName',
    'agencyName', 'agencyShortName', 'brandPrimaryColor', 'brandAccentColor',
    'members', 'serviceSlas', 'clientDepartments', 'channels',
    'cloudCreatedAt', 'cloudUpdatedAt',
  ];
  const allowedKeys = new Set([
    'id', 'ownerEmail', 'adminEmails', 'teamEmails', 'nextNumber', 'configRevision',
    'settingsUpdatedAt', 'companyName', 'brandWordmark', 'panelTitle', 'websiteUrl',
    'internalSectorName', 'designTeamName', 'agencyName', 'agencyShortName',
    'brandPrimaryColor', 'brandAccentColor', 'heroBannerIntervalSec', 'warningDaysThreshold',
    'formTitle', 'formDescription', 'formBannerTitle', 'formBannerMessage',
    'allowUrgentRequests', 'agencyAccessEnabled', 'members', 'serviceSlas',
    'clientDepartments', 'channels', 'statusLabels', 'defaultExternalApproverIds',
    'corporateEmailDomains', 'gmailAutomation', 'appearance', 'heroBannerMeta',
    'cloudCreatedAt', 'cloudUpdatedAt',
  ]);
  const missingReq = reqKeys.filter((k) => !(k in payload));
  if (missingReq.length > 0) failed.push(`missingReq:${missingReq.join('+')}`);
  const extraKeys = Object.keys(payload).filter((k) => !allowedKeys.has(k));
  if (extraKeys.length > 0) failed.push(`extraKeys:${extraKeys.join('+')}`);

  const isHex = (v: unknown) =>
    typeof v === 'string' && v.length >= 4 && v.length <= 20 && /^#[0-9a-fA-F]{3,8}$/.test(v);
  const isStrList = (v: unknown, max: number) =>
    Array.isArray(v) && v.length <= max && (v.length === 0 || typeof v[0] === 'string');
  const isMapList = (v: unknown, max: number) =>
    Array.isArray(v) &&
    v.length <= max &&
    (v.length === 0 || (Boolean(v[0]) && typeof v[0] === 'object' && !Array.isArray(v[0])));

  if (payload.id !== DEFAULT_WORKSPACE_ID) failed.push('id');
  if (typeof payload.ownerEmail !== 'string' || payload.ownerEmail.length < 3 || payload.ownerEmail.length > 160) failed.push('ownerEmail');
  if (!isStrList(payload.adminEmails, 10)) failed.push('adminEmails');
  if (!isStrList(payload.teamEmails, 50)) failed.push('teamEmails');
  if (typeof payload.nextNumber !== 'number' || payload.nextNumber < 1) failed.push('nextNumber');
  if (typeof payload.configRevision !== 'number' || payload.configRevision < 0) failed.push('configRevision');
  if ('settingsUpdatedAt' in payload && (typeof payload.settingsUpdatedAt !== 'string' || payload.settingsUpdatedAt.length > 64)) failed.push('settingsUpdatedAt');
  if (typeof payload.companyName !== 'string' || payload.companyName.length < 1 || payload.companyName.length > 140) failed.push('companyName');
  if (typeof payload.brandWordmark !== 'string' || payload.brandWordmark.length < 1 || payload.brandWordmark.length > 80) failed.push('brandWordmark');
  if (typeof payload.panelTitle !== 'string' || payload.panelTitle.length < 1 || payload.panelTitle.length > 180) failed.push('panelTitle');
  if ('websiteUrl' in payload && (typeof payload.websiteUrl !== 'string' || payload.websiteUrl.length > 500)) failed.push('websiteUrl');
  if (typeof payload.internalSectorName !== 'string' || payload.internalSectorName.length < 1 || payload.internalSectorName.length > 100) failed.push('internalSectorName');
  if (typeof payload.designTeamName !== 'string' || payload.designTeamName.length < 1 || payload.designTeamName.length > 100) failed.push('designTeamName');
  if (typeof payload.agencyName !== 'string' || payload.agencyName.length < 1 || payload.agencyName.length > 120) failed.push('agencyName');
  if (typeof payload.agencyShortName !== 'string' || payload.agencyShortName.length < 1 || payload.agencyShortName.length > 80) failed.push('agencyShortName');
  if (!isHex(payload.brandPrimaryColor)) failed.push('brandPrimaryColor');
  if (!isHex(payload.brandAccentColor)) failed.push('brandAccentColor');
  if ('heroBannerIntervalSec' in payload && (typeof payload.heroBannerIntervalSec !== 'number' || payload.heroBannerIntervalSec < 3 || payload.heroBannerIntervalSec > 60)) failed.push('heroBannerIntervalSec');
  if ('warningDaysThreshold' in payload && (typeof payload.warningDaysThreshold !== 'number' || payload.warningDaysThreshold < 0 || payload.warningDaysThreshold > 60)) failed.push('warningDaysThreshold');
  if ('formTitle' in payload && (typeof payload.formTitle !== 'string' || payload.formTitle.length < 1 || payload.formTitle.length > 200)) failed.push('formTitle');
  if ('formDescription' in payload && (typeof payload.formDescription !== 'string' || payload.formDescription.length > 1500)) failed.push('formDescription');
  if ('formBannerTitle' in payload && (typeof payload.formBannerTitle !== 'string' || payload.formBannerTitle.length > 200)) failed.push('formBannerTitle');
  if ('formBannerMessage' in payload && (typeof payload.formBannerMessage !== 'string' || payload.formBannerMessage.length > 2000)) failed.push('formBannerMessage');
  if ('allowUrgentRequests' in payload && typeof payload.allowUrgentRequests !== 'boolean') failed.push('allowUrgentRequests');
  if ('agencyAccessEnabled' in payload && typeof payload.agencyAccessEnabled !== 'boolean') failed.push('agencyAccessEnabled');
  if (!isMapList(payload.members, 50)) failed.push('members');
  if (!isMapList(payload.serviceSlas, 40)) failed.push('serviceSlas');
  if (!isStrList(payload.clientDepartments, 60)) failed.push('clientDepartments');
  if (!isStrList(payload.channels, 60)) failed.push('channels');
  if ('statusLabels' in payload && (!payload.statusLabels || typeof payload.statusLabels !== 'object' || Array.isArray(payload.statusLabels))) failed.push('statusLabels');
  if ('defaultExternalApproverIds' in payload && !isStrList(payload.defaultExternalApproverIds, 20)) failed.push('defaultExternalApproverIds');
  if ('corporateEmailDomains' in payload && !isStrList(payload.corporateEmailDomains, 30)) failed.push('corporateEmailDomains');
  if ('gmailAutomation' in payload && (!payload.gmailAutomation || typeof payload.gmailAutomation !== 'object' || Array.isArray(payload.gmailAutomation))) failed.push('gmailAutomation');
  if ('heroBannerMeta' in payload && !isMapList(payload.heroBannerMeta, 15)) failed.push('heroBannerMeta');

  const app = payload.appearance as Record<string, unknown> | undefined;
  if (app !== undefined) {
    if (!app || typeof app !== 'object' || Array.isArray(app)) {
      failed.push('appearance');
    } else {
      const appReq = [
        'appBackgroundColor', 'sidebarBackgroundColor', 'sidebarTextColor',
        'headerBackgroundColor', 'cardBackgroundColor', 'cardBorderColor',
        'titleTextColor', 'bodyTextColor', 'mutedTextColor',
        'displayFont', 'bodyFont',
      ];
      const appAllowed = new Set(['presetId', ...appReq]);
      if (appReq.some((k) => !(k in app))) failed.push('appearance.hasAll');
      if (Object.keys(app).some((k) => !appAllowed.has(k))) failed.push('appearance.hasOnly');
      for (const ck of appReq.slice(0, 9)) {
        if (!isHex(app[ck])) failed.push(`appearance.${ck}`);
      }
      if (typeof app.displayFont !== 'string' || app.displayFont.length < 1 || app.displayFont.length > 80) failed.push('appearance.displayFont');
      if (typeof app.bodyFont !== 'string' || app.bodyFont.length < 1 || app.bodyFont.length > 80) failed.push('appearance.bodyFont');
    }
  }

  const ownerEqAuth =
    typeof payload.ownerEmail === 'string' &&
    typeof auth.currentUser?.email === 'string' &&
    payload.ownerEmail === auth.currentUser.email;
  const createdOk =
    isServerTimestampSentinel(payload.cloudCreatedAt) ||
    isFirestoreTimestamp(payload.cloudCreatedAt);
  const updatedOk = isServerTimestampSentinel(payload.cloudUpdatedAt);

  return `, failed=[${failed.join(',') || 'none'}], ownerEqAuth=${ownerEqAuth}, createdOk=${createdOk}, updatedOk=${updatedOk}`;
}

function buildUpdateDocPayload(
  nextFields: Record<string, unknown>,
  existingData: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...nextFields };
  if (isFirestoreTimestamp(existingData.cloudCreatedAt)) {
    // Preserve server timestamp directly without re-serializing over the wire
    delete out.cloudCreatedAt;
  } else {
    out.cloudCreatedAt = serverTimestamp();
  }
  out.cloudUpdatedAt = serverTimestamp();

  // Remove any obsolete or optional fields omitted in the new snapshot so hasOnly passes cleanly
  for (const oldKey of Object.keys(existingData)) {
    if (oldKey === 'cloudCreatedAt' || oldKey === 'cloudUpdatedAt') continue;
    if (!(oldKey in out)) {
      out[oldKey] = deleteField();
    }
  }
  return out;
}

async function upsertDocWithTimestamps(
  docPath: string,
  buildPayload: (
    cloudCreatedAt: unknown,
    serverExistingData?: Record<string, unknown>
  ) => Record<string, unknown>
): Promise<void> {
  const ref = doc(db, docPath);
  let existingSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
  try {
    existingSnap = await getDoc(ref);
  } catch {
    existingSnap = null;
  }

  if (existingSnap?.exists()) {
    const existingData = existingSnap.data() as Record<string, unknown>;
    if (isFirestoreTimestamp(existingData.cloudCreatedAt)) {
      createdAtCache.set(docPath, existingData.cloudCreatedAt);
    }
    const nextFields = stripUndefined(
      buildPayload(
        isFirestoreTimestamp(existingData.cloudCreatedAt)
          ? existingData.cloudCreatedAt
          : serverTimestamp(),
        existingData
      )
    );
    const updatePayload = buildUpdateDocPayload(nextFields, existingData);
    try {
      await updateDoc(ref, updatePayload);
      return;
    } catch (error) {
      if (isPermissionDeniedError(error)) {
        try {
          const freshSnap = await getDocFromServer(ref);
          if (freshSnap.exists()) {
            const freshData = freshSnap.data() as Record<string, unknown>;
            if (isFirestoreTimestamp(freshData.cloudCreatedAt)) {
              createdAtCache.set(docPath, freshData.cloudCreatedAt);
            }
            const freshNext = stripUndefined(
              buildPayload(
                isFirestoreTimestamp(freshData.cloudCreatedAt)
                  ? freshData.cloudCreatedAt
                  : serverTimestamp(),
                freshData
              )
            );
            await updateDoc(ref, buildUpdateDocPayload(freshNext, freshData));
            return;
          }
        } catch (retryErr) {
          const baseMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          const diag = diagnoseWorkspacePayload(docPath, { ...existingData, ...updatePayload });
          handleFirestoreError(
            new Error(`${baseMsg} [mode=update-retry, keys=${Object.keys(nextFields).length}${diag}]`),
            OperationType.WRITE,
            docPath
          );
        }
      }
      const baseMsg = error instanceof Error ? error.message : String(error);
      const diag = diagnoseWorkspacePayload(docPath, { ...existingData, ...updatePayload });
      handleFirestoreError(
        new Error(`${baseMsg} [mode=update, keys=${Object.keys(nextFields).length}${diag}]`),
        OperationType.WRITE,
        docPath
      );
    }
  }

  createdAtCache.delete(docPath);
  const cleanedCreateFields = stripUndefined(buildPayload(undefined));
  const createPayload: Record<string, unknown> = {
    ...cleanedCreateFields,
    cloudCreatedAt: serverTimestamp(),
    cloudUpdatedAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, createPayload);
    if (!createdAtCache.has(docPath)) {
      const fresh = await getDoc(ref).catch(() => null);
      const freshCreatedAt = fresh?.exists() ? fresh.data()?.cloudCreatedAt : undefined;
      if (isFirestoreTimestamp(freshCreatedAt)) {
        createdAtCache.set(docPath, freshCreatedAt);
      }
    }
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      try {
        const serverSnap = await getDocFromServer(ref);
        if (serverSnap.exists()) {
          const serverData = serverSnap.data() as Record<string, unknown>;
          if (isFirestoreTimestamp(serverData.cloudCreatedAt)) {
            createdAtCache.set(docPath, serverData.cloudCreatedAt);
          }
          const retryNext = stripUndefined(
            buildPayload(
              isFirestoreTimestamp(serverData.cloudCreatedAt)
                ? serverData.cloudCreatedAt
                : serverTimestamp(),
              serverData
            )
          );
          await updateDoc(ref, buildUpdateDocPayload(retryNext, serverData));
          return;
        }
      } catch (retryErr) {
        const baseMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
        const diag = diagnoseWorkspacePayload(docPath, createPayload);
        handleFirestoreError(
          new Error(`${baseMsg} [mode=create-to-update-retry, keys=${Object.keys(createPayload).length}${diag}]`),
          OperationType.WRITE,
          docPath
        );
      }
    }
    const baseMsg = error instanceof Error ? error.message : String(error);
    const diag = diagnoseWorkspacePayload(docPath, createPayload);
    handleFirestoreError(
      new Error(`${baseMsg} [mode=create, keys=${Object.keys(createPayload).length}${diag}]`),
      OperationType.WRITE,
      docPath
    );
  }
}

export async function fetchCloudPublicFormConfig(): Promise<PublicFormConfig | null> {
  await testFirestoreConnection();
  const path = 'publicConfig/form';
  try {
    const snap = await getDoc(doc(db, 'publicConfig', 'form'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      companyName: String(data.companyName || ''),
      brandWordmark: String(data.brandWordmark || ''),
      internalSectorName: String(data.internalSectorName || ''),
      designTeamName: String(data.designTeamName || ''),
      websiteUrl: typeof data.websiteUrl === 'string' ? data.websiteUrl : undefined,
      brandPrimaryColor: String(data.brandPrimaryColor || '#008c50'),
      brandAccentColor: String(data.brandAccentColor || '#95fd3f'),
      logoDataUrl: typeof data.logoDataUrl === 'string' ? data.logoDataUrl : undefined,
      formTitle: String(data.formTitle || ''),
      formDescription: String(data.formDescription || ''),
      formBannerImageUrl:
        typeof data.formBannerImageUrl === 'string' ? data.formBannerImageUrl : undefined,
      formBannerTitle:
        typeof data.formBannerTitle === 'string' ? data.formBannerTitle : undefined,
      formBannerMessage:
        typeof data.formBannerMessage === 'string' ? data.formBannerMessage : undefined,
      serviceSlas: (data.serviceSlas as PublicFormConfig['serviceSlas']) || [],
      clientDepartments: (data.clientDepartments as string[]) || [],
      channels: (data.channels as string[]) || [],
      allowUrgentRequests: data.allowUrgentRequests !== false,
      corporateEmailDomains: (data.corporateEmailDomains as string[]) || [],
      defaultExternalApproverIds: (data.defaultExternalApproverIds as string[]) || [],
      approvers: (data.approvers as PublicFormConfig['approvers']) || [],
      appearance: sanitizeAppearance(
        data.appearance as WorkspaceSettings['appearance'],
        DEFAULT_APPEARANCE_SETTINGS
      ),
    };
  } catch (error) {
    // Public config might not exist yet before first admin cloud sync
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      return null;
    }
    return null;
  }
}

export async function loadCloudWorkspaceSnapshot(params: {
  includePrivateVault: boolean;
}): Promise<CloudWorkspaceSnapshot | null> {
  await testFirestoreConnection();

  const workspacePath = `workspaces/${DEFAULT_WORKSPACE_ID}`;
  let wsSnap;
  try {
    wsSnap = await getDoc(doc(db, 'workspaces', DEFAULT_WORKSPACE_ID));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, workspacePath);
  }

  if (!wsSnap.exists()) {
    return null;
  }

  const wsData = wsSnap.data() as Record<string, unknown>;
  if (isFirestoreTimestamp(wsData.cloudCreatedAt)) {
    createdAtCache.set(workspacePath, wsData.cloudCreatedAt);
  }
  // If an unmigrated legacy nested workspace document exists without top-level members, treat cloud settings as uninitialized until admin re-syncs
  if (!Array.isArray(wsData.members)) {
    return null;
  }

  // Load workspace assets (logo, formBanner, heroBanners, member avatars)
  const assetsPath = `workspaces/${DEFAULT_WORKSPACE_ID}/assets`;
  let assetsSnap;
  try {
    assetsSnap = await getDocs(collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'assets'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, assetsPath);
  }

  let logoDataUrl: string | undefined;
  let formBannerImageUrl: string | undefined;
  const heroAssets = new Map<string, { dataUrl: string; title?: string; sortOrder: number }>();
  const avatarAssets = new Map<string, string>();

  assetsSnap.forEach((docSnap) => {
    const a = docSnap.data() as Record<string, unknown>;
    if (a.cloudCreatedAt) {
      createdAtCache.set(`${assetsPath}/${docSnap.id}`, a.cloudCreatedAt);
    }
    const kind = String(a.kind || '');
    const dataUrl = typeof a.dataUrl === 'string' ? a.dataUrl : '';
    if (!dataUrl) return;
    if (kind === 'logo') {
      logoDataUrl = dataUrl;
    } else if (kind === 'form_banner') {
      formBannerImageUrl = dataUrl;
    } else if (kind === 'hero_banner') {
      const refId = String(a.refId || docSnap.id);
      heroAssets.set(refId, {
        dataUrl,
        title: typeof a.title === 'string' ? a.title : undefined,
        sortOrder: Number(a.sortOrder ?? 0),
      });
    } else if (kind === 'avatar') {
      const refId = String(a.refId || docSnap.id.replace(/^avatar_/, ''));
      avatarAssets.set(refId, dataUrl);
    }
  });

  const heroMeta = Array.isArray(wsData.heroBannerMeta)
    ? (wsData.heroBannerMeta as Array<{ id: string; title?: string }>)
    : [];
  const heroBanners: HeroBannerSlide[] = [];
  if (heroMeta.length > 0) {
    for (const meta of heroMeta) {
      const found = heroAssets.get(meta.id);
      if (found) {
        heroBanners.push({
          id: meta.id,
          title: meta.title || found.title,
          imageDataUrl: found.dataUrl,
        });
      }
    }
  } else if (heroAssets.size > 0) {
    const ordered = Array.from(heroAssets.entries()).sort(
      (a, b) => a[1].sortOrder - b[1].sortOrder
    );
    for (const [id, info] of ordered) {
      heroBanners.push({ id, title: info.title, imageDataUrl: info.dataUrl });
    }
  }

  const rawMembers = Array.isArray(wsData.members)
    ? (wsData.members as TeamMember[])
    : [];
  const members: TeamMember[] = rawMembers.map((m) => ({
    ...m,
    avatarUrl: avatarAssets.get(m.id) ?? m.avatarUrl,
  }));

  const settings: WorkspaceSettings = {
    companyName: String(wsData.companyName || 'Minha Empresa'),
    brandWordmark: String(wsData.brandWordmark || 'Comunicação'),
    panelTitle: String(wsData.panelTitle || 'Painel de Aprovação'),
    websiteUrl: typeof wsData.websiteUrl === 'string' ? wsData.websiteUrl : undefined,
    internalSectorName: String(wsData.internalSectorName || 'Marketing'),
    designTeamName: String(wsData.designTeamName || 'Design'),
    agencyName: String(wsData.agencyName || 'Agência Parceira'),
    agencyShortName: String(wsData.agencyShortName || 'Agência'),
    brandPrimaryColor: String(wsData.brandPrimaryColor || '#EA1D2C'),
    brandAccentColor: String(wsData.brandAccentColor || '#FFB800'),
    logoDataUrl,
    heroBanners: heroBanners.length > 0 ? heroBanners : undefined,
    heroBannerIntervalSec: Number(wsData.heroBannerIntervalSec ?? 6),
    members,
    serviceSlas: (wsData.serviceSlas as WorkspaceSettings['serviceSlas']) || [],
    warningDaysThreshold: Number(wsData.warningDaysThreshold ?? 2),
    clientDepartments: (wsData.clientDepartments as string[]) || [],
    channels: (wsData.channels as string[]) || [],
    statusLabels: (wsData.statusLabels as WorkspaceSettings['statusLabels']) || {},
    formTitle: String(wsData.formTitle || ''),
    formDescription: String(wsData.formDescription || ''),
    formBannerImageUrl,
    formBannerTitle:
      typeof wsData.formBannerTitle === 'string' ? wsData.formBannerTitle : undefined,
    formBannerMessage:
      typeof wsData.formBannerMessage === 'string' ? wsData.formBannerMessage : undefined,
    defaultExternalApproverIds: (wsData.defaultExternalApproverIds as string[]) || [],
    allowUrgentRequests: wsData.allowUrgentRequests !== false,
    agencyAccessEnabled: wsData.agencyAccessEnabled !== false,
    corporateEmailDomains: (wsData.corporateEmailDomains as string[]) || [],
    gmailAutomation: wsData.gmailAutomation as WorkspaceSettings['gmailAutomation'],
    appearance: sanitizeAppearance(
      wsData.appearance as WorkspaceSettings['appearance'],
      DEFAULT_APPEARANCE_SETTINGS
    ),
    settingsUpdatedAt:
      typeof wsData.settingsUpdatedAt === 'string' ? wsData.settingsUpdatedAt : undefined,
    configRevision: Number(wsData.configRevision ?? 0),
  };

  // Load pieceAssets (version preview images)
  const pieceAssetsPath = `workspaces/${DEFAULT_WORKSPACE_ID}/pieceAssets`;
  let pieceAssetsSnap;
  try {
    pieceAssetsSnap = await getDocs(
      collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieceAssets')
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, pieceAssetsPath);
  }

  const pieceImageMap = new Map<string, string>();
  pieceAssetsSnap.forEach((docSnap) => {
    const pa = docSnap.data() as Record<string, unknown>;
    if (pa.cloudCreatedAt) {
      createdAtCache.set(`${pieceAssetsPath}/${docSnap.id}`, pa.cloudCreatedAt);
    }
    const pieceId = String(pa.pieceId || '');
    const version = Number(pa.version || 0);
    const dataUrl = typeof pa.dataUrl === 'string' ? pa.dataUrl : '';
    if (pieceId && version && dataUrl) {
      pieceImageMap.set(`${pieceId}:v${version}`, dataUrl);
    }
  });

  // Load pieces
  const piecesPath = `workspaces/${DEFAULT_WORKSPACE_ID}/pieces`;
  let piecesSnap;
  try {
    piecesSnap = await getDocs(collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieces'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, piecesPath);
  }

  const pieces: Piece[] = [];
  piecesSnap.forEach((docSnap) => {
    const raw = docSnap.data() as Record<string, unknown>;
    if (raw.cloudCreatedAt) {
      createdAtCache.set(`${piecesPath}/${docSnap.id}`, raw.cloudCreatedAt);
    }
    const rawVersions = Array.isArray(raw.versions) ? (raw.versions as PieceVersion[]) : [];
    const hydratedVersions: PieceVersion[] = rawVersions.map((v) => ({
      ...v,
      previewImage:
        pieceImageMap.get(`${String(raw.id)}:v${v.version}`) ?? v.previewImage,
    }));

    pieces.push({
      id: String(raw.id),
      number: Number(raw.number),
      protocol: String(raw.protocol),
      title: String(raw.title),
      format: String(raw.format),
      channel: String(raw.channel),
      dimensions: typeof raw.dimensions === 'string' ? raw.dimensions : undefined,
      origin: (raw.origin as Piece['origin']) || 'marketing',
      requesterId: String(raw.requesterId),
      requesterName: String(raw.requesterName),
      requesterEmail:
        typeof raw.requesterEmail === 'string' ? raw.requesterEmail : undefined,
      clientDepartment:
        typeof raw.clientDepartment === 'string' ? raw.clientDepartment : undefined,
      assignedDesignId:
        typeof raw.assignedDesignId === 'string' ? raw.assignedDesignId : undefined,
      assignedDesignName:
        typeof raw.assignedDesignName === 'string' ? raw.assignedDesignName : undefined,
      assignmentReason:
        typeof raw.assignmentReason === 'string' ? raw.assignmentReason : undefined,
      isUrgent: Boolean(raw.isUrgent),
      urgencyReason:
        typeof raw.urgencyReason === 'string' ? raw.urgencyReason : undefined,
      status: raw.status as Piece['status'],
      currentVersion: Number(raw.currentVersion || 1),
      dueDate: String(raw.dueDate),
      createdAt: String(raw.createdAt),
      updatedAt: String(raw.updatedAt),
      briefing: String(raw.briefing),
      copyText: typeof raw.copyText === 'string' ? raw.copyText : undefined,
      approvalChain: (raw.approvalChain as Piece['approvalChain']) || [],
      currentApproverIndex: Number(raw.currentApproverIndex || 0),
      requiresAgencyApproval: Boolean(raw.requiresAgencyApproval),
      agencyStatus: raw.agencyStatus as Piece['agencyStatus'],
      versions: hydratedVersions,
      history: (raw.history as Piece['history']) || [],
      emailLogs: (raw.emailLogs as Piece['emailLogs']) || undefined,
      designSyncedAt: String(raw.designSyncedAt || raw.updatedAt),
      externalRequestId:
        typeof raw.externalRequestId === 'string' ? raw.externalRequestId : undefined,
    });
  });

  pieces.sort((a, b) => b.number - a.number);

  // Load credentials vault if admin
  let credentials: Record<string, MemberCredentialBackup> = {};
  if (params.includePrivateVault) {
    const vaultPath = `workspaces/${DEFAULT_WORKSPACE_ID}/private/credentials`;
    try {
      const vaultSnap = await getDoc(
        doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'private', 'credentials')
      );
      if (vaultSnap.exists()) {
        const vd = vaultSnap.data() as Record<string, unknown>;
        if (vd.cloudCreatedAt) {
          createdAtCache.set(vaultPath, vd.cloudCreatedAt);
        }
        if (vd.credentials && typeof vd.credentials === 'object') {
          credentials = vd.credentials as Record<string, MemberCredentialBackup>;
        }
      }
    } catch {
      // Non-admin callers skip private vault safely
    }
  }

  return {
    nextNumber: Number(wsData.nextNumber || 1),
    settings,
    pieces,
    credentials,
  };
}

async function prepareAssetDataUrl(
  raw: string,
  maxWidth: number,
  maxHeight: number,
  maxChars: number
): Promise<string> {
  if (!raw.startsWith('data:image/')) {
    return raw.slice(0, maxChars);
  }
  if (raw.length <= maxChars) {
    return raw;
  }
  return compressDataUrlToLimit(raw, {
    maxWidth,
    maxHeight,
    quality: 0.8,
    maxChars,
  });
}

export function saveCloudWorkspaceSnapshot(params: {
  actorEmail: string;
  isAdmin: boolean;
  snapshot: CloudWorkspaceSnapshot;
  syncSettingsAndAssets: boolean;
  syncPieces: boolean;
}): Promise<void> {
  const run = workspaceSyncQueue.then(() => executeSaveCloudWorkspaceSnapshot(params));
  workspaceSyncQueue = run.catch(() => {});
  return run;
}

async function executeSaveCloudWorkspaceSnapshot(params: {
  actorEmail: string;
  isAdmin: boolean;
  snapshot: CloudWorkspaceSnapshot;
  syncSettingsAndAssets: boolean;
  syncPieces: boolean;
}): Promise<void> {
  await testFirestoreConnection();

  const exactAuthEmail = auth.currentUser?.email?.trim() || '';
  const cleanActor = (exactAuthEmail || params.actorEmail).trim().toLowerCase();
  const { settings, pieces, nextNumber, credentials } = params.snapshot;

  const existingWorkspaceRef = doc(db, 'workspaces', DEFAULT_WORKSPACE_ID);
  let ownerEmail = exactAuthEmail || cleanActor || BOOTSTRAPPED_ADMIN_EMAIL;
  try {
    const existingWs = await getDocFromServer(existingWorkspaceRef);
    const existingData = existingWs.exists() ? existingWs.data() : undefined;
    const existingOwner = existingData?.ownerEmail;
    if (typeof existingOwner === 'string' && existingOwner.trim().length >= 3) {
      ownerEmail = existingOwner;
      if (isFirestoreTimestamp(existingData?.cloudCreatedAt)) {
        createdAtCache.set(
          `workspaces/${DEFAULT_WORKSPACE_ID}`,
          existingData?.cloudCreatedAt
        );
      }
    } else if ((exactAuthEmail || cleanActor).length >= 3) {
      ownerEmail = exactAuthEmail || cleanActor;
    }
  } catch {
    if ((exactAuthEmail || cleanActor).length >= 3) {
      ownerEmail = exactAuthEmail || cleanActor;
    }
  }

  const adminEmailSet = new Set<string>([ownerEmail, BOOTSTRAPPED_ADMIN_EMAIL]);
  const teamEmailSet = new Set<string>([ownerEmail, BOOTSTRAPPED_ADMIN_EMAIL]);
  for (const m of settings.members) {
    const ge = m.googleEmail?.trim().toLowerCase();
    if (ge) {
      teamEmailSet.add(ge);
      if (m.isAdmin) adminEmailSet.add(ge);
    }
  }
  const adminEmails = Array.from(adminEmailSet).slice(0, 10);
  const teamEmails = Array.from(teamEmailSet).slice(0, 50);

  if (params.syncSettingsAndAssets && params.isAdmin) {
    const cleanMembers = settings.members.slice(0, 50).map((m) => ({
      id: m.id,
      name: m.name,
      shortName: m.shortName,
      role: m.role,
      roleLabel: m.roleLabel,
      sector: m.sector,
      avatarInitial: m.avatarInitial,
      accentColor: ensureValidHexColor(m.accentColor, '#4F46E5'),
      isAdmin: Boolean(m.isAdmin),
      username: m.username,
      googleEmail: m.googleEmail?.trim().toLowerCase() || undefined,
      loginEnabled: m.loginEnabled !== false,
      hasPassword: Boolean(m.hasPassword),
      mustChangePassword: Boolean(m.mustChangePassword),
      hasRecoveryCode: Boolean(m.hasRecoveryCode),
    }));

    const heroBannerMeta = (settings.heroBanners || []).slice(0, 12).map((b) => ({
      id: sanitizeFirestoreId(b.id),
      title: b.title?.trim() || undefined,
    }));

    const rawSafeWebsite = sanitizeExternalUrl(settings.websiteUrl);
    const safeWebsite = rawSafeWebsite ? rawSafeWebsite.slice(0, 500) : undefined;
    const safeSettingsUpdatedAt = (
      typeof settings.settingsUpdatedAt === 'string' && settings.settingsUpdatedAt.trim()
        ? settings.settingsUpdatedAt.trim()
        : new Date().toISOString()
    ).slice(0, 64);

    await upsertDocWithTimestamps(
      `workspaces/${DEFAULT_WORKSPACE_ID}`,
      (_createdAt, serverExisting) => {
        const effectiveOwner =
          typeof serverExisting?.ownerEmail === 'string' &&
          serverExisting.ownerEmail.trim().length >= 3
            ? serverExisting.ownerEmail
            : ownerEmail;
        if (effectiveOwner !== ownerEmail) {
          ownerEmail = effectiveOwner;
        }
        return {
          id: DEFAULT_WORKSPACE_ID,
          ownerEmail: effectiveOwner,
          adminEmails,
          teamEmails,
          nextNumber: finiteIntInRange(nextNumber, 1, 1, 1_000_000_000),
          configRevision: finiteIntInRange(settings.configRevision, 0, 0, 1_000_000_000),
          settingsUpdatedAt: safeSettingsUpdatedAt,
          companyName: (settings.companyName?.trim() || 'Minha Empresa').slice(0, 140),
          brandWordmark: (settings.brandWordmark?.trim() || 'Comunicação').slice(0, 80),
          panelTitle: (settings.panelTitle?.trim() || 'Painel de Aprovação').slice(0, 180),
          websiteUrl: safeWebsite,
          internalSectorName: (settings.internalSectorName?.trim() || 'Marketing').slice(0, 100),
          designTeamName: (settings.designTeamName?.trim() || 'Design').slice(0, 100),
          agencyName: (settings.agencyName?.trim() || 'Agência Parceira').slice(0, 120),
          agencyShortName: (settings.agencyShortName?.trim() || 'Agência').slice(0, 80),
          brandPrimaryColor: ensureValidHexColor(settings.brandPrimaryColor, '#008c50'),
          brandAccentColor: ensureValidHexColor(settings.brandAccentColor, '#95fd3f'),
          heroBannerIntervalSec: finiteIntInRange(settings.heroBannerIntervalSec ?? 6, 6, 3, 60),
          warningDaysThreshold: finiteIntInRange(settings.warningDaysThreshold ?? 2, 2, 0, 60),
          formTitle: (settings.formTitle?.trim() || 'Solicitação de Peça').slice(0, 200),
          formDescription: (typeof settings.formDescription === 'string' ? settings.formDescription : '').slice(0, 1500),
          formBannerTitle: settings.formBannerTitle?.trim().slice(0, 200) || undefined,
          formBannerMessage: settings.formBannerMessage?.trim().slice(0, 2000) || undefined,
          allowUrgentRequests: settings.allowUrgentRequests !== false,
          agencyAccessEnabled: settings.agencyAccessEnabled !== false,
          members: cleanMembers,
          serviceSlas: sanitizeMapArray(settings.serviceSlas, 40),
          clientDepartments: sanitizeStringArray(settings.clientDepartments, 60),
          channels: sanitizeStringArray(settings.channels, 60),
          statusLabels: sanitizePlainObject(settings.statusLabels),
          defaultExternalApproverIds: sanitizeStringArray(settings.defaultExternalApproverIds, 20),
          corporateEmailDomains: sanitizeStringArray(settings.corporateEmailDomains, 30),
          gmailAutomation: sanitizePlainObject(settings.gmailAutomation),
          appearance: sanitizeAppearance(settings.appearance, DEFAULT_APPEARANCE_SETTINGS),
          heroBannerMeta,
        };
      }
    );

    // Sync Private Credentials Vault
    await upsertDocWithTimestamps(
      `workspaces/${DEFAULT_WORKSPACE_ID}/private/credentials`,
      (_createdAt, serverExisting) => ({
        id: 'credentials',
        workspaceOwnerEmail:
          typeof serverExisting?.workspaceOwnerEmail === 'string' &&
          serverExisting.workspaceOwnerEmail.trim().length >= 3
            ? serverExisting.workspaceOwnerEmail
            : ownerEmail,
        credentials: sanitizePlainObject(credentials),
      })
    );

    // Sync Assets (logo, form_banner, hero_banners, avatars) & prune removed ones
    const desiredAssets = new Map<
      string,
      {
        id: string;
        kind: 'logo' | 'form_banner' | 'hero_banner' | 'avatar';
        refId?: string;
        title?: string;
        sortOrder?: number;
        dataUrl: string;
      }
    >();

    let compactLogoForPublic: string | undefined;
    if (settings.logoDataUrl?.trim()) {
      const preparedLogo = await prepareAssetDataUrl(
        settings.logoDataUrl.trim(),
        600,
        300,
        240_000
      );
      compactLogoForPublic = preparedLogo;
      desiredAssets.set('logo', {
        id: 'logo',
        kind: 'logo',
        dataUrl: preparedLogo,
      });
    }

    let compactFormBannerForPublic: string | undefined;
    if (settings.formBannerImageUrl?.trim()) {
      const preparedBanner = await prepareAssetDataUrl(
        settings.formBannerImageUrl.trim(),
        1400,
        750,
        580_000
      );
      compactFormBannerForPublic = preparedBanner;
      desiredAssets.set('form_banner', {
        id: 'form_banner',
        kind: 'form_banner',
        dataUrl: preparedBanner,
      });
    }

    for (let i = 0; i < (settings.heroBanners || []).slice(0, 12).length; i++) {
      const slide = settings.heroBanners![i];
      if (!slide.imageDataUrl?.trim()) continue;
      const cleanSlideId = sanitizeFirestoreId(slide.id);
      const assetId = sanitizeFirestoreId(`hero_${cleanSlideId}`);
      const preparedHero = await prepareAssetDataUrl(
        slide.imageDataUrl.trim(),
        1600,
        900,
        650_000
      );
      desiredAssets.set(assetId, {
        id: assetId,
        kind: 'hero_banner',
        refId: cleanSlideId,
        title: slide.title?.trim().slice(0, 200) || undefined,
        sortOrder: i,
        dataUrl: preparedHero,
      });
    }

    for (const m of settings.members.slice(0, 50)) {
      if (!m.avatarUrl?.trim()) continue;
      const cleanMemberId = sanitizeFirestoreId(m.id);
      const assetId = sanitizeFirestoreId(`avatar_${cleanMemberId}`);
      const preparedAvatar = await prepareAssetDataUrl(
        m.avatarUrl.trim(),
        400,
        400,
        220_000
      );
      desiredAssets.set(assetId, {
        id: assetId,
        kind: 'avatar',
        refId: m.id,
        dataUrl: preparedAvatar,
      });
    }

    const existingAssetsSnap = await getDocs(
      collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'assets')
    ).catch(() => null);
    if (existingAssetsSnap) {
      for (const existingDoc of existingAssetsSnap.docs) {
        if (!desiredAssets.has(existingDoc.id)) {
          await deleteDoc(
            doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'assets', existingDoc.id)
          ).catch(() => {});
          createdAtCache.delete(
            `workspaces/${DEFAULT_WORKSPACE_ID}/assets/${existingDoc.id}`
          );
        }
      }
    }

    for (const [assetId, asset] of desiredAssets.entries()) {
      await upsertDocWithTimestamps(
        `workspaces/${DEFAULT_WORKSPACE_ID}/assets/${assetId}`,
        (_createdAt, serverExisting) => ({
          ...asset,
          workspaceOwnerEmail:
            typeof serverExisting?.workspaceOwnerEmail === 'string' &&
            serverExisting.workspaceOwnerEmail.trim().length >= 3
              ? serverExisting.workspaceOwnerEmail
              : ownerEmail,
          allowedEmails: teamEmails,
        })
      );
    }

    // Sync non-PII Public Form Config (/publicConfig/form)
    const publicApprovers = settings.members
      .filter((m) => m.role === 'aprovador')
      .slice(0, 30)
      .map((m) => ({
        id: m.id,
        shortName: m.shortName,
        role: m.role,
        avatarInitial: m.avatarInitial,
        accentColor: ensureValidHexColor(m.accentColor, '#059669'),
      }));

    await upsertDocWithTimestamps('publicConfig/form', (_createdAt, serverExisting) => ({
      id: 'form',
      ownerEmail:
        typeof serverExisting?.ownerEmail === 'string' &&
        serverExisting.ownerEmail.trim().length >= 3
          ? serverExisting.ownerEmail
          : ownerEmail,
      companyName: (settings.companyName?.trim() || 'Minha Empresa').slice(0, 140),
      brandWordmark: (settings.brandWordmark?.trim() || 'Comunicação').slice(0, 80),
      internalSectorName: (settings.internalSectorName?.trim() || 'Marketing').slice(0, 100),
      designTeamName: (settings.designTeamName?.trim() || 'Design').slice(0, 100),
      websiteUrl: safeWebsite,
      brandPrimaryColor: ensureValidHexColor(settings.brandPrimaryColor, '#008c50'),
      brandAccentColor: ensureValidHexColor(settings.brandAccentColor, '#95fd3f'),
      logoDataUrl: compactLogoForPublic,
      formTitle: (settings.formTitle?.trim() || 'Solicitação de Peça').slice(0, 200),
      formDescription: (typeof settings.formDescription === 'string' ? settings.formDescription : '').slice(0, 1500),
      formBannerImageUrl: compactFormBannerForPublic,
      formBannerTitle: settings.formBannerTitle?.trim().slice(0, 200) || undefined,
      formBannerMessage: settings.formBannerMessage?.trim().slice(0, 2000) || undefined,
      serviceSlas: sanitizeMapArray(settings.serviceSlas, 40),
      clientDepartments: sanitizeStringArray(settings.clientDepartments, 60),
      channels: sanitizeStringArray(settings.channels, 60),
      allowUrgentRequests: settings.allowUrgentRequests !== false,
      corporateEmailDomains: sanitizeStringArray(settings.corporateEmailDomains, 30),
      defaultExternalApproverIds: sanitizeStringArray(settings.defaultExternalApproverIds, 20),
      approvers: publicApprovers,
      appearance: sanitizeAppearance(settings.appearance, DEFAULT_APPEARANCE_SETTINGS),
    }));
  }

  if (params.syncPieces) {
    const desiredPieceIds = new Set<string>();
    const desiredPieceAssetIds = new Set<string>();

    for (const piece of pieces) {
      const cleanPieceId = sanitizeFirestoreId(piece.id);
      desiredPieceIds.add(cleanPieceId);

      const compactVersions: PieceVersion[] = [];
      for (const v of (piece.versions || []).slice(-30)) {
        const preview = v.previewImage?.trim();
        if (preview && preview.startsWith('data:image/')) {
          const assetId = sanitizeFirestoreId(`${cleanPieceId}_v${v.version}`);
          desiredPieceAssetIds.add(assetId);
          const preparedPreview = await prepareAssetDataUrl(
            preview,
            1400,
            1400,
            650_000
          );
          await upsertDocWithTimestamps(
            `workspaces/${DEFAULT_WORKSPACE_ID}/pieceAssets/${assetId}`,
            (_createdAt, serverExisting) => ({
              id: assetId,
              pieceId: cleanPieceId,
              version: v.version,
              dataUrl: preparedPreview,
              workspaceOwnerEmail:
                typeof serverExisting?.workspaceOwnerEmail === 'string' &&
                serverExisting.workspaceOwnerEmail.trim().length >= 3
                  ? serverExisting.workspaceOwnerEmail
                  : ownerEmail,
              allowedEmails: teamEmails,
            })
          );
          compactVersions.push({
            ...v,
            previewImage: undefined,
          });
        } else {
          compactVersions.push(v);
        }
      }

      await upsertDocWithTimestamps(
        `workspaces/${DEFAULT_WORKSPACE_ID}/pieces/${cleanPieceId}`,
        (_createdAt, serverExisting) => ({
          id: cleanPieceId,
          number: finiteIntInRange(piece.number, 1, 1, 1_000_000_000),
          protocol: piece.protocol.slice(0, 64),
          title: (piece.title?.trim() || 'Solicitação').slice(0, 300),
          format: (piece.format?.trim() || 'Outro').slice(0, 120),
          channel: (piece.channel?.trim() || 'Outro').slice(0, 120),
          dimensions: piece.dimensions?.trim().slice(0, 120) || undefined,
          origin: piece.origin,
          requesterId: piece.requesterId.slice(0, 128),
          requesterName: (piece.requesterName?.trim() || 'Solicitante').slice(0, 140),
          requesterEmail: piece.requesterEmail?.trim().slice(0, 160) || undefined,
          clientDepartment: piece.clientDepartment?.trim().slice(0, 140) || undefined,
          assignedDesignId: piece.assignedDesignId?.trim().slice(0, 128) || undefined,
          assignedDesignName: piece.assignedDesignName?.trim().slice(0, 140) || undefined,
          assignmentReason: piece.assignmentReason?.trim().slice(0, 500) || undefined,
          isUrgent: Boolean(piece.isUrgent),
          urgencyReason: piece.urgencyReason?.trim().slice(0, 500) || undefined,
          status: piece.status,
          currentVersion: finiteIntInRange(piece.currentVersion || 1, 1, 1, 10_000),
          dueDate: piece.dueDate,
          createdAt: piece.createdAt,
          updatedAt: piece.updatedAt,
          briefing: (piece.briefing?.trim() || '-').slice(0, 8000),
          copyText: piece.copyText?.trim().slice(0, 8000) || undefined,
          approvalChain: sanitizeMapArray(piece.approvalChain, 20),
          currentApproverIndex: finiteIntInRange(piece.currentApproverIndex || 0, 0, 0, 100),
          requiresAgencyApproval: Boolean(piece.requiresAgencyApproval),
          agencyStatus: piece.agencyStatus || undefined,
          versions: compactVersions,
          history: sanitizeMapArray(piece.history?.slice(-250), 250),
          emailLogs: piece.emailLogs ? sanitizeMapArray(piece.emailLogs.slice(-20), 20) : undefined,
          designSyncedAt: piece.designSyncedAt || piece.updatedAt,
          externalRequestId: piece.externalRequestId?.trim().slice(0, 128) || undefined,
          workspaceOwnerEmail:
            typeof serverExisting?.workspaceOwnerEmail === 'string' &&
            serverExisting.workspaceOwnerEmail.trim().length >= 3
              ? serverExisting.workspaceOwnerEmail
              : ownerEmail,
          allowedEmails: teamEmails,
        })
      );
    }

    if (params.isAdmin) {
      const existingPiecesSnap = await getDocs(
        collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieces')
      ).catch(() => null);
      if (existingPiecesSnap) {
        for (const pDoc of existingPiecesSnap.docs) {
          if (!desiredPieceIds.has(pDoc.id)) {
            await deleteDoc(
              doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieces', pDoc.id)
            ).catch(() => {});
            createdAtCache.delete(
              `workspaces/${DEFAULT_WORKSPACE_ID}/pieces/${pDoc.id}`
            );
          }
        }
      }

      const existingPieceAssetsSnap = await getDocs(
        collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieceAssets')
      ).catch(() => null);
      if (existingPieceAssetsSnap) {
        for (const paDoc of existingPieceAssetsSnap.docs) {
          if (!desiredPieceAssetIds.has(paDoc.id)) {
            await deleteDoc(
              doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieceAssets', paDoc.id)
            ).catch(() => {});
            createdAtCache.delete(
              `workspaces/${DEFAULT_WORKSPACE_ID}/pieceAssets/${paDoc.id}`
            );
          }
        }
      }
    }
  }
}

function mapDocToPublicRequest(
  id: string,
  raw: Record<string, unknown>
): PublicRequestRecord {
  return {
    id: String(raw.id || id),
    workspaceId: 'default',
    status: raw.status === 'imported' ? 'imported' : 'pending',
    protocol: typeof raw.protocol === 'string' ? raw.protocol : undefined,
    title: String(raw.title || ''),
    format: String(raw.format || ''),
    channel: String(raw.channel || ''),
    dimensions: typeof raw.dimensions === 'string' ? raw.dimensions : undefined,
    requesterCustomName: String(raw.requesterCustomName || ''),
    requesterEmail: String(raw.requesterEmail || ''),
    clientDepartment:
      typeof raw.clientDepartment === 'string' ? raw.clientDepartment : undefined,
    isUrgent: Boolean(raw.isUrgent),
    urgencyReason:
      typeof raw.urgencyReason === 'string' ? raw.urgencyReason : undefined,
    dueDate: String(raw.dueDate || ''),
    briefing: String(raw.briefing || ''),
    copyText: typeof raw.copyText === 'string' ? raw.copyText : undefined,
    fileUrl: typeof raw.fileUrl === 'string' ? raw.fileUrl : undefined,
    previewImage:
      typeof raw.previewImage === 'string' ? raw.previewImage : undefined,
    submittedAt: String(raw.submittedAt || new Date().toISOString()),
    importedPieceId:
      typeof raw.importedPieceId === 'string' ? raw.importedPieceId : undefined,
    importedAt: typeof raw.importedAt === 'string' ? raw.importedAt : undefined,
  };
}

export async function submitPublicRequestToCloud(params: {
  id: string;
  payload: CreatePiecePayload;
  protocol?: string;
}): Promise<void> {
  await testFirestoreConnection();
  const cleanId = sanitizeFirestoreId(params.id);
  const docPath = `publicRequests/${cleanId}`;

  let preparedPreview: string | undefined;
  const rawPreview = params.payload.previewImage?.trim();
  if (rawPreview && rawPreview.startsWith('data:image/')) {
    preparedPreview = await prepareAssetDataUrl(rawPreview, 1400, 1400, 600_000);
  }

  const safeFileUrl = params.payload.fileUrl
    ? sanitizeExternalUrl(params.payload.fileUrl)?.slice(0, 500) || undefined
    : undefined;

  const docPayload = {
    ...stripUndefined({
      id: cleanId,
      workspaceId: 'default',
      status: 'pending',
      protocol: params.protocol?.trim().slice(0, 64) || undefined,
      title: params.payload.title.trim().slice(0, 160),
      format: params.payload.format.trim().slice(0, 120),
      channel: params.payload.channel.trim().slice(0, 120),
      dimensions: params.payload.dimensions?.trim().slice(0, 120) || undefined,
      requesterCustomName: (params.payload.requesterCustomName?.trim() || 'Cliente Interno').slice(
        0,
        120
      ),
      requesterEmail: (params.payload.requesterEmail?.trim().toLowerCase() || '').slice(
        0,
        160
      ),
      clientDepartment: params.payload.clientDepartment?.trim().slice(0, 120) || undefined,
      isUrgent: Boolean(params.payload.isUrgent),
      urgencyReason: params.payload.isUrgent
        ? params.payload.urgencyReason?.trim().slice(0, 400) || undefined
        : undefined,
      dueDate: params.payload.dueDate.trim().slice(0, 32),
      briefing: params.payload.briefing.trim().slice(0, 6000),
      copyText: params.payload.copyText?.trim().slice(0, 4000) || undefined,
      fileUrl: safeFileUrl,
      previewImage: preparedPreview,
      submittedAt: new Date().toISOString(),
    }),
    cloudCreatedAt: serverTimestamp(),
    cloudUpdatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'publicRequests', cleanId), docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function fetchPendingPublicRequests(): Promise<PublicRequestRecord[]> {
  await testFirestoreConnection();
  const path = 'publicRequests';
  try {
    const q = query(
      collection(db, path),
      where('workspaceId', '==', 'default'),
      where('status', '==', 'pending'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      mapDocToPublicRequest(d.id, d.data() as Record<string, unknown>)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribePendingPublicRequests(
  onItems: (items: PublicRequestRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'publicRequests';
  const q = query(
    collection(db, path),
    where('workspaceId', '==', 'default'),
    where('status', '==', 'pending'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) =>
        mapDocToPublicRequest(d.id, d.data() as Record<string, unknown>)
      );
      onItems(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) onError(wrapped);
      }
    }
  );
}

export async function markPublicRequestImported(
  requestId: string,
  importedPieceId: string
): Promise<void> {
  const cleanId = sanitizeFirestoreId(requestId);
  const path = `publicRequests/${cleanId}`;
  try {
    await updateDoc(doc(db, 'publicRequests', cleanId), {
      status: 'imported',
      importedPieceId: sanitizeFirestoreId(importedPieceId),
      importedAt: new Date().toISOString(),
      cloudUpdatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
