/**
 * Données de démarrage : le tableau de suivi de stage existant, importé au
 * premier lancement pour ne rien ressaisir.
 */
import type { AppData } from '@/domain/types';
import type { NewApplicationInput } from '@/domain/application';
import type { Clock } from '@/domain/automation';
import { today } from '@/lib/dates';
import { createApplication } from '@/domain/application';
import { createTracker } from '@/domain/templates';
import { CURRENT_SCHEMA_VERSION } from '@/storage/schema';
import { STAGE_CONTACTS } from './contacts';
import { STAGE_UPDATES_V5 } from './sent';

const STAGE_ROWS: NewApplicationInput[] = [
  { company: 'Soget', city: 'Le Havre', type: 'Spontanée', position: 'Données portuaires critiques', nextAction: 'Écrire à Julien Prével et demander le manager data/IT', notes: "Partenaire de l'École 42 Le Havre" },
  { company: 'Groupe Sogestran', city: 'Le Havre', type: 'Spontanée', position: 'Équipe BI/Data existante', nextAction: "Proposer un stage BI/Data à Vincent Millet", notes: 'Recrute un alternant BI/Data' },
  { company: 'Data Concept', city: 'Le Havre', type: 'Spontanée', position: 'Logiciels transport et logistique', nextAction: 'Écrire à Serge Rouxel' },
  { company: 'Artelia Digital Solutions', city: 'Le Havre', type: 'Spontanée', position: 'Ingénierie numérique', nextAction: 'Écrire à Cyrille Brichant' },
  { company: 'Koesio', city: 'Le Havre', type: 'Spontanée', position: 'ESN PME et collectivités', nextAction: 'Identifier le responsable de l’agence du Havre' },
  { company: 'Scaleway (ex-Saagie)', city: 'Rouen', type: 'Spontanée', position: 'Orchestration de traitements de données', nextAction: 'Écrire à Arnaud Muller' },
  { company: 'YesWeHack', city: 'Rouen / Paris', type: 'Spontanée', position: 'Sécurité, équipe dev PHP/Symfony', nextAction: 'Vérifier jobs.yeswehack.com puis écrire à Romain Lecoeuvre', link: 'https://jobs.yeswehack.com' },
  { company: 'Sinay', city: 'Caen', type: 'Spontanée', position: 'Données maritimes, 350 To', nextAction: 'Écrire à David Lelouvier', notes: 'Partenaire Smart Port City Le Havre' },
  { company: 'Attineos', city: 'Rouen / Caen / Paris', type: 'Spontanée', position: 'ESN', nextAction: 'Écrire à Stéphane Merai, demander l’agence de Rouen', link: 'https://www.attineos.com/' },
  { company: 'Wiremind', city: 'Paris', type: 'Spontanée', position: 'Startup data', nextAction: 'Écrire à Constant Roques' },
  { company: 'Didomi', city: 'Paris', type: 'Spontanée', position: 'Données personnelles, consentement', nextAction: 'Écrire au CTO (Tiberiu)' },
  { company: 'Zama', city: 'Paris', type: 'Spontanée', position: 'Chiffrement homomorphe', nextAction: "Préparer l'argument RSA", notes: 'Exigeant techniquement' },
  { company: 'Astran', city: 'Paris', type: 'Spontanée', position: 'Protection des données cloud', nextAction: 'Écrire à Gilles Seghaier', notes: 'Exigeant techniquement' },
  { company: 'Evertrust', city: 'Paris', type: 'Spontanée', position: 'Certificats numériques / PKI', nextAction: 'Écrire à Alexandre Aufrère' },
  { company: 'Patrowl', city: 'Paris', type: 'Spontanée', position: 'Surveillance sécurité continue', nextAction: 'Écrire à Vladimir Kolla' },
];

export function buildSeedData(clock: Clock = { today: today(), now: new Date().toISOString() }): AppData {
  const tracker = createTracker('stage', { name: 'Stage 2027', description: 'Stage de fin de BUT, début mi-février, 14 à 16 semaines.' }, clock.now);
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    trackers: [tracker],
    applications: withUpdates(STAGE_ROWS).map((row) => createApplication(tracker, { ...row, ...STAGE_CONTACTS[row.company ?? ''] }, clock)),
  };
}

/** Applique les candidatures du 1er décembre 2026 aux lignes d'origine et ajoute les nouvelles pistes. */
function withUpdates(rows: NewApplicationInput[]): NewApplicationInput[] {
  const used = new Set<string>();
  const merged = rows.map((row) => {
    const update = STAGE_UPDATES_V5.find((u) => [u.company, ...(u.aliases ?? [])].includes(row.company ?? ''));
    if (!update) return row;
    used.add(update.company);
    return { ...row, ...update.input, nextAction: '', notes: [row.notes, update.note].filter(Boolean).join('\n') };
  });
  const added = STAGE_UPDATES_V5.filter((u) => !used.has(u.company)).map((u) => ({ company: u.company, ...u.input, notes: u.note }));
  return [...merged, ...added];
}
