/**
 * Validation + migration des données persistées.
 * Toute donnée lue (localStorage, fichier importé) passe par `normalizeAppData`
 * pour garantir un état cohérent même si le fichier est ancien ou incomplet.
 */
import type { AppData, Application, AutomationSettings, StatusCategory, Tracker, Tone } from '@/domain/types';
import { createTracker } from '@/domain/templates';
import { isValidISODate } from '@/lib/dates';
import { uid } from '@/lib/id';
import { REMOVED_STAGE_OFFERS, STAGE_CONTACTS, STAGE_LINKEDIN_CONTACTS, STAGE_NEXT_ACTION_UPDATES } from '@/data/contacts';
import { STAGE_UPDATES_V5 } from '@/data/sent';

export const CURRENT_SCHEMA_VERSION = 5;

const CATEGORIES: StatusCategory[] = ['todo', 'waiting', 'active', 'positive', 'rejected', 'closed'];
const TONES: Tone[] = ['neutral', 'info', 'warning', 'success', 'danger', 'accent'];

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const date = (v: unknown) => (isValidISODate(v) ? v : null);

export class InvalidDataError extends Error {}

function normalizeTracker(raw: Raw): Tracker {
  const kind = (['stage', 'alternance', 'emploi', 'autre'] as const).find((k) => k === raw.kind) ?? 'autre';
  const base = createTracker(kind);
  const statuses = Array.isArray(raw.statuses)
    ? raw.statuses.filter(isObj).map((s) => ({
        id: str(s.id) || uid('st'),
        label: str(s.label, 'Statut'),
        category: CATEGORIES.includes(s.category as StatusCategory) ? (s.category as StatusCategory) : 'todo',
        tone: TONES.includes(s.tone as Tone) ? (s.tone as Tone) : 'neutral',
      }))
    : [];
  const settings = isObj(raw.settings) ? raw.settings : {};
  const num = (k: keyof AutomationSettings) =>
    typeof settings[k] === 'number' && Number.isFinite(settings[k]) && (settings[k] as number) >= 0
      ? (settings[k] as number)
      : (base.settings[k] as number);
  const bool = (k: keyof AutomationSettings) => (typeof settings[k] === 'boolean' ? (settings[k] as boolean) : (base.settings[k] as boolean));

  return {
    ...base,
    id: str(raw.id) || base.id,
    name: str(raw.name, base.name),
    description: str(raw.description, ''),
    color: /^#[0-9a-f]{6}$/i.test(str(raw.color)) ? str(raw.color) : base.color,
    statuses: statuses.length ? statuses : base.statuses,
    applicationTypes: Array.isArray(raw.applicationTypes) ? raw.applicationTypes.filter((t): t is string => typeof t === 'string') : base.applicationTypes,
    customFields: Array.isArray(raw.customFields)
      ? raw.customFields.filter(isObj).map((f) => ({
          id: str(f.id) || uid('cf'),
          label: str(f.label, 'Champ'),
          type: (['text', 'longtext', 'date', 'number', 'url', 'select'] as const).find((t) => t === f.type) ?? 'text',
          options: Array.isArray(f.options) ? f.options.filter((o): o is string => typeof o === 'string') : undefined,
        }))
      : base.customFields,
    settings: {
      followUpDelayDays: num('followUpDelayDays'),
      maxFollowUps: num('maxFollowUps'),
      staleAfterDays: num('staleAfterDays'),
      autoCloseStale: bool('autoCloseStale'),
      autoFillSentDate: bool('autoFillSentDate'),
      autoNextAction: bool('autoNextAction'),
    },
    archived: raw.archived === true,
    createdAt: str(raw.createdAt, base.createdAt),
    updatedAt: str(raw.updatedAt, base.updatedAt),
  };
}

function normalizeApplication(raw: Raw, trackers: Map<string, Tracker>): Application | null {
  const tracker = trackers.get(str(raw.trackerId));
  if (!tracker) return null;
  const now = new Date().toISOString();
  const statusId = tracker.statuses.some((s) => s.id === raw.statusId) ? str(raw.statusId) : tracker.statuses[0].id;
  const custom: Record<string, string> = {};
  if (isObj(raw.custom)) for (const [k, v] of Object.entries(raw.custom)) if (typeof v === 'string') custom[k] = v;
  return {
    id: str(raw.id) || uid('app'),
    trackerId: tracker.id,
    company: str(raw.company),
    city: str(raw.city),
    type: str(raw.type),
    position: str(raw.position),
    contactName: str(raw.contactName),
    contactInfo: str(raw.contactInfo),
    sentAt: date(raw.sentAt),
    followUps: Array.isArray(raw.followUps) ? raw.followUps.filter(isValidISODate).sort() : [],
    statusId,
    nextAction: str(raw.nextAction),
    nextActionIsAuto: raw.nextActionIsAuto === true,
    dueDate: date(raw.dueDate),
    link: str(raw.link),
    notes: str(raw.notes),
    custom,
    starred: raw.starred === true,
    history: Array.isArray(raw.history)
      ? raw.history.filter(isObj).map((h) => ({
          id: str(h.id) || uid('h'),
          at: str(h.at, now),
          kind: (['created', 'status', 'sent', 'followup', 'edit', 'auto'] as const).find((k) => k === h.kind) ?? 'edit',
          message: str(h.message),
        }))
      : [],
    createdAt: str(raw.createdAt, now),
    updatedAt: str(raw.updatedAt, now),
  };
}

/** Point de migration : chaque version future ajoutera une étape ici. */
function migrate(raw: Raw): Raw {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1;
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new InvalidDataError('Ces données proviennent d’une version plus récente du site.');
  }
  if (version < 2) raw = addStageContacts(raw);
  else if (version < 3) raw = addStageEmails(raw);
  if (version < 4) raw = removeStageOffers(raw);
  if (version < 5) raw = applyStageUpdatesV5(raw);
  return raw;
}

/**
 * v1 -> v2 : ajoute les contacts trouvés pour les pistes du suivi de stage
 * d'origine. Ne remplit que les champs vides et ne remplace une prochaine
 * action que si elle est restée celle du tableau d'origine.
 */
function addStageContacts(raw: Raw): Raw {
  if (!Array.isArray(raw.trackers) || !Array.isArray(raw.applications)) return raw;
  const stageTrackers = new Set(raw.trackers.filter(isObj).filter((t) => t.kind === 'stage').map((t) => t.id));
  const now = new Date().toISOString();
  const norm = (v: unknown) => str(v).trim().toLowerCase();
  const contacts = new Map(Object.entries(STAGE_CONTACTS).map(([company, lead]) => [norm(company), lead]));
  const actions = new Map(Object.entries(STAGE_NEXT_ACTION_UPDATES).map(([company, pair]) => [norm(company), pair]));

  const applications = raw.applications.map((a) => {
    if (!isObj(a) || !stageTrackers.has(a.trackerId)) return a;
    const lead = contacts.get(norm(a.company));
    if (!lead) return a;
    const next: Raw = { ...a };
    const changed: string[] = [];
    if (!str(a.contactName).trim()) {
      next.contactName = lead.contactName;
      changed.push('contact');
    }
    if (!str(a.contactInfo).trim()) {
      next.contactInfo = lead.contactInfo;
      changed.push('coordonnées');
    }
    const action = actions.get(norm(a.company));
    if (action && str(a.nextAction).trim() === action[0]) {
      next.nextAction = action[1];
      changed.push('prochaine action');
    }
    if (!changed.length) return a;
    const history = Array.isArray(a.history) ? a.history : [];
    next.history = [...history, { id: uid('h'), at: now, kind: 'auto', message: `Contact trouvé ajouté : ${changed.join(', ')}` }];
    next.updatedAt = now;
    return next;
  });
  return { ...raw, applications };
}

export function normalizeAppData(input: unknown): AppData {
  if (!isObj(input)) throw new InvalidDataError('Format de données invalide.');
  const raw = migrate(input);
  if (!Array.isArray(raw.trackers)) throw new InvalidDataError('Aucun suivi trouvé dans les données.');
  const trackers = raw.trackers.filter(isObj).map(normalizeTracker);
  const byId = new Map(trackers.map((t) => [t.id, t]));
  const applications = (Array.isArray(raw.applications) ? raw.applications : [])
    .filter(isObj)
    .map((a) => normalizeApplication(a, byId))
    .filter((a): a is Application => a !== null);
  return { schemaVersion: CURRENT_SCHEMA_VERSION, trackers, applications };
}

/**
 * v2 -> v3 : ajoute l'email probable devant le lien LinkedIn ajouté en v2,
 * uniquement si les coordonnées n'ont pas été modifiées depuis.
 */
function addStageEmails(raw: Raw): Raw {
  if (!Array.isArray(raw.trackers) || !Array.isArray(raw.applications)) return raw;
  const stageTrackers = new Set(raw.trackers.filter(isObj).filter((t) => t.kind === 'stage').map((t) => t.id));
  const now = new Date().toISOString();
  const norm = (v: unknown) => str(v).trim().toLowerCase();
  const companies = new Map(Object.keys(STAGE_CONTACTS).map((c) => [norm(c), c]));

  const applications = raw.applications.map((a) => {
    if (!isObj(a) || !stageTrackers.has(a.trackerId)) return a;
    const company = companies.get(norm(a.company));
    if (!company) return a;
    const before = STAGE_LINKEDIN_CONTACTS[company].contactInfo;
    const after = STAGE_CONTACTS[company].contactInfo;
    if (before === after || str(a.contactInfo).trim() !== before) return a;
    const history = Array.isArray(a.history) ? a.history : [];
    return {
      ...a,
      contactInfo: after,
      updatedAt: now,
      history: [...history, { id: uid('h'), at: now, kind: 'auto', message: 'Email probable ajouté au contact' }],
    };
  });
  return { ...raw, applications };
}

/**
 * v3 -> v4 : retire du suivi de stage les 8 pistes « Offre » du tableau
 * d'origine, pour ne garder que les candidatures spontanées. Une offre
 * ajoutée à la main pour une autre entreprise est conservée.
 */
function removeStageOffers(raw: Raw): Raw {
  if (!Array.isArray(raw.trackers) || !Array.isArray(raw.applications)) return raw;
  const stageTrackers = new Set(raw.trackers.filter(isObj).filter((t) => t.kind === 'stage').map((t) => t.id));
  const norm = (v: unknown) => str(v).trim().toLowerCase();
  const removed = new Set(REMOVED_STAGE_OFFERS.map(norm));
  const applications = raw.applications.filter(
    (a) => !(isObj(a) && stageTrackers.has(a.trackerId) && norm(a.type) === 'offre' && removed.has(norm(a.company))),
  );
  return { ...raw, applications };
}

/**
 * v4 -> v5 : candidatures du 1er décembre 2026. Une piste encore « à faire »
 * passe au statut indiqué ; une piste que l'utilisateur a déjà fait avancer
 * n'est pas touchée. Les entreprises absentes du suivi sont ajoutées.
 */
function applyStageUpdatesV5(raw: Raw): Raw {
  if (!Array.isArray(raw.trackers) || !Array.isArray(raw.applications)) return raw;
  const stage = raw.trackers.filter(isObj).filter((t) => t.kind === 'stage');
  if (!stage.length) return raw;
  const stageIds = new Set(stage.map((t) => t.id));
  const statusesOf = (trackerId: unknown) => {
    const t = stage.find((s) => s.id === trackerId);
    return Array.isArray(t?.statuses) ? t.statuses.filter(isObj) : [];
  };
  const now = new Date().toISOString();
  const norm = (v: unknown) => str(v).trim().toLowerCase();
  const applications = [...raw.applications];

  for (const update of STAGE_UPDATES_V5) {
    const names = new Set([update.company, ...(update.aliases ?? [])].map(norm));
    const index = applications.findIndex((a) => isObj(a) && stageIds.has(a.trackerId) && names.has(norm(a.company)));
    const { statusId, sentAt, ...fields } = update.input;

    if (index === -1) {
      const trackerId = stage[0].id;
      if (!statusesOf(trackerId).some((s) => s.id === statusId)) continue;
      applications.push({
        ...fields,
        id: uid('app'),
        trackerId,
        company: update.company,
        statusId,
        sentAt: sentAt ?? null,
        nextAction: '',
        nextActionIsAuto: true,
        notes: update.note,
        history: [
          { id: uid('h'), at: now, kind: 'created', message: 'Candidature ajoutée' },
          { id: uid('h'), at: now, kind: 'auto', message: update.note },
        ],
        createdAt: now,
        updatedAt: now,
      });
      continue;
    }

    const app = applications[index] as Raw;
    const statuses = statusesOf(app.trackerId);
    const current = statuses.find((s) => s.id === app.statusId);
    if (!statuses.some((s) => s.id === statusId) || (current && current.category !== 'todo')) continue;
    const next: Raw = { ...app, statusId, nextAction: '', nextActionIsAuto: true, updatedAt: now };
    if (sentAt && !date(app.sentAt)) next.sentAt = sentAt;
    for (const [key, value] of Object.entries(fields)) if (!str(app[key]).trim()) next[key] = value;
    const notes = str(app.notes).trim();
    next.notes = notes.includes(update.note) ? notes : [notes, update.note].filter(Boolean).join('\n');
    const history = Array.isArray(app.history) ? app.history : [];
    next.history = [...history, { id: uid('h'), at: now, kind: 'status', message: update.note }];
    applications[index] = next;
  }
  return { ...raw, applications };
}
