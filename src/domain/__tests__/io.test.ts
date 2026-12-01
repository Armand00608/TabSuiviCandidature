import { describe, expect, it } from 'vitest';
import { parseDelimited, toDelimited } from '@/lib/csv';
import { parseLooseDate } from '@/lib/dates';
import { createTracker } from '../templates';
import { fillEmptyFields, guessColumns, rowsToApplications } from '../tableIO';
import { createApplication } from '../application';
import { STAGE_CONTACTS, STAGE_LINKEDIN_CONTACTS } from '@/data/contacts';
import { splitLinks } from '@/lib/links';
import { normalizeAppData } from '@/storage/schema';
import { buildSeedData } from '@/data/seed';

const tracker = createTracker('stage');

describe('csv', () => {
  it('gère guillemets, séparateurs et retours à la ligne', () => {
    const rows = [['a;b', 'x "y"', 'l1\nl2'], ['', 'z', '']];
    expect(parseDelimited(toDelimited(rows, ';'), ';')).toEqual(rows);
  });

  it('détecte la tabulation d’un copier-coller de tableur', () => {
    expect(parseDelimited('A\tB\n1\t2')).toEqual([['A', 'B'], ['1', '2']]);
  });
});

describe('dates souples', () => {
  it.each([
    ['15/02/2026', '2026-02-15'],
    ['5/2/26', '2026-02-05'],
    ['2026-02-15', '2026-02-15'],
    ['31/02/2026', null],
    ['bientôt', null],
  ])('%s -> %s', (input, expected) => expect(parseLooseDate(input)).toBe(expected));
});

describe('import de tableau', () => {
  const headers = ['Entreprise', 'Ville', 'Type', "Poste / angle d'approche", 'Contact', 'Email / LinkedIn du contact', "Date d'envoi", 'Relance (J+7)', 'Statut', 'Prochaine action', 'Lien', 'Notes'];

  it('reconnaît les en-têtes du tableau d’origine', () => {
    const cols = guessColumns(headers, tracker);
    expect(cols.map((c) => (c.kind === 'core' ? c.field : c.kind))).toEqual([
      'company', 'city', 'type', 'position', 'contactName', 'contactInfo', 'sentAt', 'followUp', 'status', 'nextAction', 'link', 'notes',
    ]);
  });

  it('convertit les lignes et signale les problèmes', () => {
    const cols = guessColumns(headers, tracker);
    const rows = [
      ['Enedis', 'Chambéry', 'Offre', 'Dev', '', '', '10/01/2026', '17/01/2026', 'Envoyée', '', '', ''],
      ['', 'ligne vide sans entreprise'],
      ['X', '', '', '', '', '', 'demain', '', 'Bizarre', '', '', ''],
    ];
    const parsed = rowsToApplications(rows, cols, tracker, '2026-01-12');
    expect(parsed).toHaveLength(2);
    expect(parsed[0].input).toMatchObject({ company: 'Enedis', sentAt: '2026-01-10', statusId: 'envoyee' });
    expect(parsed[0].input.followUps).toBeUndefined(); // relance future = date prévue, ignorée
    expect(parsed[1].warnings).toHaveLength(2);
  });
});

describe('schéma', () => {
  it('les données de démarrage sont valides et stables', () => {
    const seed = buildSeedData();
    expect(seed.applications).toHaveLength(18);
    expect(seed.applications.filter((a) => a.type !== 'Spontanée').map((a) => a.company)).toEqual(['CEA']);
    expect(normalizeAppData(JSON.parse(JSON.stringify(seed)))).toEqual(seed);
  });

  it('écarte les candidatures orphelines et répare les statuts inconnus', () => {
    const seed = buildSeedData();
    const raw = JSON.parse(JSON.stringify(seed));
    raw.applications[0].trackerId = 'inexistant';
    raw.applications[1].statusId = 'nope';
    const data = normalizeAppData(raw);
    expect(data.applications).toHaveLength(17);
    expect(data.applications[0].statusId).toBe('a_contacter');
  });

  it('refuse un contenu invalide', () => {
    expect(() => normalizeAppData('hello')).toThrow();
    expect(() => normalizeAppData({})).toThrow();
  });
});

describe('compléter une candidature existante', () => {
  const clock = { today: '2026-11-17', now: '2026-11-17T10:00:00.000Z' };
  const app = createApplication(tracker, { company: 'Zama', city: 'Paris', notes: 'Exigeant' }, clock);

  it('remplit seulement les champs vides', () => {
    const patch = fillEmptyFields(app, { company: 'Zama', city: 'Lyon', contactName: 'Pascal Paillier', notes: 'Autre' });
    expect(patch).toEqual({ contactName: 'Pascal Paillier' });
  });

  it('ne renvoie rien quand tout est déjà renseigné', () => {
    expect(fillEmptyFields(app, { company: 'Zama', city: 'Lyon' })).toBeNull();
  });
});

describe('contacts des données de départ', () => {
  it('chaque piste d’origine du suivi Stage a un contact', () => {
    const { applications } = buildSeedData({ today: '2026-11-17', now: '2026-11-17T10:00:00.000Z' });
    const origine = applications.filter((a) => a.company in STAGE_CONTACTS);
    expect(origine).toHaveLength(15);
    expect(origine.filter((a) => !a.contactName || !a.contactInfo).map((a) => a.company)).toEqual([]);
  });
});

describe('migration v1 -> v2 : contacts du stage', () => {
  const v1 = () => {
    const data = buildSeedData({ today: '2026-11-17', now: '2026-11-17T10:00:00.000Z' });
    const apps = data.applications.map((a) => ({ ...a, contactName: '', contactInfo: '' }));
    const wiremind = apps.find((a) => a.company === 'Wiremind')!;
    wiremind.nextAction = 'Trouver lead data';
    const zama = apps.find((a) => a.company === 'Zama')!;
    zama.contactName = 'Déjà renseigné';
    const patrowl = apps.find((a) => a.company === 'Patrowl')!;
    patrowl.nextAction = 'Action réécrite à la main';
    return JSON.parse(JSON.stringify({ ...data, schemaVersion: 1, applications: apps }));
  };

  it('ajoute les contacts sans écraser ce qui est renseigné', () => {
    const { applications, schemaVersion } = normalizeAppData(v1());
    const get = (c: string) => applications.find((a) => a.company === c)!;
    expect(schemaVersion).toBe(5);
    expect(applications.filter((a) => a.company in STAGE_CONTACTS).every((a) => a.contactInfo.includes('https://www.linkedin.com/'))).toBe(true);
    expect(get('Zama').contactInfo).toMatch(/^pascal\.paillier@zama\.ai /);
    expect(get('Wiremind').contactName).toContain('Constant Roques');
    expect(get('Wiremind').nextAction).toBe('Écrire à Constant Roques');
    expect(get('Zama').contactName).toBe('Déjà renseigné');
    expect(get('Patrowl').nextAction).toBe('Action réécrite à la main');
    expect(get('Wiremind').history.at(-1)?.message).toMatch(/Contact trouvé/);
  });

  it('ne repasse pas sur des données déjà migrées', () => {
    const once = normalizeAppData(v1());
    const z = once.applications.find((a) => a.company === 'Zama')!;
    z.contactInfo = '';
    expect(normalizeAppData(JSON.parse(JSON.stringify(once))).applications.find((a) => a.company === 'Zama')!.contactInfo).toBe('');
  });
});

describe('migration v2 -> v3 : emails probables', () => {
  const v2 = () => {
    const data = buildSeedData({ today: '2026-11-17', now: '2026-11-17T10:00:00.000Z' });
    const apps = data.applications.map((a) => ({ ...a, contactInfo: STAGE_LINKEDIN_CONTACTS[a.company]?.contactInfo ?? a.contactInfo }));
    apps.find((a) => a.company === 'Astran')!.contactInfo = 'saisi@main.fr';
    return JSON.parse(JSON.stringify({ ...data, schemaVersion: 2, applications: apps }));
  };

  it('ajoute l’email devant le lien LinkedIn non modifié', () => {
    const { applications } = normalizeAppData(v2());
    const get = (c: string) => applications.find((a) => a.company === c)!;
    expect(get('Zama').contactInfo).toMatch(/^pascal\.paillier@zama\.ai \(à vérifier\) https:\/\/www\.linkedin\.com\//);
    expect(get('Astran').contactInfo).toBe('saisi@main.fr');
    expect(get('Didomi').contactInfo).toBe(STAGE_LINKEDIN_CONTACTS.Didomi.contactInfo);
  });

  it('découpe les coordonnées en liens cliquables', () => {
    expect(splitLinks('a.b@zama.ai (à vérifier) https://www.linkedin.com/x')).toEqual([
      { text: 'a.b@zama.ai', href: 'mailto:a.b@zama.ai' },
      { text: '(à vérifier)', href: null },
      { text: 'https://www.linkedin.com/x', href: 'https://www.linkedin.com/x' },
    ]);
  });
});

describe('migration v3 -> v4 : retrait des offres', () => {
  const v3 = () => {
    const data = buildSeedData({ today: '2026-11-17', now: '2026-11-17T10:00:00.000Z' });
    const tracker = data.trackers[0];
    const clock = { today: '2026-11-17', now: '2026-11-17T10:00:00.000Z' };
    const apps = [
      ...data.applications,
      createApplication(tracker, { company: 'Enedis', type: 'Offre', position: 'Dev' }, clock),
      createApplication(tracker, { company: 'CEA', type: 'Offre', position: 'Données' }, clock),
      createApplication(tracker, { company: 'Autre SA', type: 'Offre', position: 'Ajoutée à la main' }, clock),
    ];
    return JSON.parse(JSON.stringify({ ...data, schemaVersion: 3, applications: apps }));
  };

  it('retire les offres du tableau d’origine et garde le reste', () => {
    const { applications, schemaVersion } = normalizeAppData(v3());
    const companies = applications.map((a) => a.company);
    expect(schemaVersion).toBe(5);
    expect(companies).not.toContain('Enedis');
    expect(companies).toContain('Autre SA');
    // L'offre CEA d'origine est retirée en v4, puis la candidature envoyée est ajoutée en v5.
    expect(applications.filter((a) => a.company === 'CEA').map((a) => a.position)).toEqual([
      'Stage BUT Traitements des données, réf. 2026-42070',
    ]);
  });
});

describe('migration v4 -> v5 : candidatures du 1er décembre 2026', () => {
  const nouvelles = ['Viapazon', 'CEA', 'HAROPA PORT'];
  const v4 = () => {
    const data = buildSeedData({ today: '2026-11-17', now: '2026-11-17T10:00:00.000Z' });
    const apps = data.applications
      .filter((a) => !nouvelles.includes(a.company))
      .map((a) => ({ ...a, statusId: 'a_contacter', sentAt: null, link: a.company === 'Soget' ? '' : a.link }));
    apps.find((a) => a.company === 'Data Concept')!.statusId = 'entretien';
    return JSON.parse(JSON.stringify({ ...data, schemaVersion: 4, applications: apps }));
  };

  it('passe les pistes à faire en envoyée et ajoute les nouvelles', () => {
    const { applications, schemaVersion } = normalizeAppData(v4());
    const get = (c: string) => applications.find((a) => a.company === c)!;
    expect(schemaVersion).toBe(5);
    expect(get('Soget')).toMatchObject({ statusId: 'envoyee', sentAt: '2026-12-01', link: 'https://www.soget.fr/soget-recrute/' });
    expect(get('Soget').notes).toMatch(/formulaire de recrutement/);
    expect(get('Data Concept').statusId).toBe('entretien');
    expect(get('Viapazon')).toMatchObject({ statusId: 'envoyee', sentAt: '2026-12-01', contactInfo: 'ccolaris@viapazon.com' });
    expect(get('CEA')).toMatchObject({ statusId: 'envoyee', type: 'Offre' });
    expect(get('HAROPA PORT')).toMatchObject({ statusId: 'abandonnee', sentAt: null });
  });

  it('ne duplique rien si les données sont relues', () => {
    const once = normalizeAppData(v4());
    const twice = normalizeAppData(JSON.parse(JSON.stringify(once)));
    expect(twice.applications).toHaveLength(once.applications.length);
    expect(twice.applications.filter((a) => a.company === 'Viapazon')).toHaveLength(1);
  });
});
