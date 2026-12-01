/**
 * Candidatures du 1er décembre 2026 (migration v5) : quatre envoyées, une
 * abandonnée. Les pistes déjà suivies passent au nouveau statut ; les autres
 * sont ajoutées au suivi « Stage 2027 ».
 */
import type { NewApplicationInput } from '@/domain/application';

export interface StageUpdate {
  company: string;
  /** Autres orthographes du nom déjà utilisées dans le suivi. */
  aliases?: string[];
  /** Champs appliqués à une piste existante, ou utilisés pour la créer. */
  input: NewApplicationInput;
  /** Ligne ajoutée aux notes et à l'historique. */
  note: string;
}

export const SENT_DATE = '2026-12-01';

export const STAGE_UPDATES_V5: StageUpdate[] = [
  {
    company: 'Soget',
    input: { statusId: 'envoyee', sentAt: SENT_DATE, link: 'https://www.soget.fr/soget-recrute/' },
    note: 'Candidature envoyée le 01/12/2026 par le formulaire de recrutement Soget.',
  },
  {
    company: 'Data Concept',
    aliases: ['Data-Concept'],
    input: { statusId: 'envoyee', sentAt: SENT_DATE },
    note: 'Candidature envoyée le 01/12/2026 par email à data-concept@winspot.com, adresse de contact générale.',
  },
  {
    company: 'Viapazon',
    input: {
      city: 'Le Havre',
      type: 'Spontanée',
      position: 'Développeur backend',
      contactName: 'Corentin Colaris, fondateur et directeur général',
      contactInfo: 'ccolaris@viapazon.com',
      statusId: 'envoyee',
      sentAt: SENT_DATE,
    },
    note: 'Candidature envoyée le 01/12/2026 par email.',
  },
  {
    company: 'CEA',
    input: {
      city: 'Le Bourget-du-Lac',
      type: 'Offre',
      position: 'Stage BUT Traitements des données, réf. 2026-42070',
      link: 'https://www.emploi.cea.fr/job/job-stage-but-traitements-des-donnees-h-f_42070.aspx',
      statusId: 'envoyee',
      sentAt: SENT_DATE,
    },
    note: "Candidature envoyée le 01/12/2026 sur le site emploi du CEA. L'offre annonce 2 à 3 mois : la convention demande 14 semaines minimum.",
  },
  {
    company: 'HAROPA PORT',
    input: {
      city: 'Le Havre',
      type: 'Spontanée',
      position: 'Data Engineer',
      link: 'https://sirh-career.haropaport.com/fr',
      statusId: 'abandonnee',
    },
    note: "Pas de candidature : les seuls postes SI publiés relèvent de l'informatique industrielle et de l'électronique, hors profil.",
  },
];
