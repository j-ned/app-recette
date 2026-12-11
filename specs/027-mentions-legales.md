# 027 — Mentions légales

## Description

### Contexte

La spec 026 a publié les CGU et la politique de confidentialité, sans l'identité de l'éditeur ni
l'hébergeur. La loi pour la confiance dans l'économie numérique (art. 6 III) demande leur affichage.
RecetteFlix tourne sur un serveur personnel de l'éditeur (Dokploy, `srv-home`), derrière un tunnel
Cloudflare ; les photos et les sauvegardes chiffrées sont stockées sur Cloudflare R2 (UE).

### Décisions (2026-12-11)

- Éditeur et directeur de la publication : Julien Nédellec, particulier.
- Contact : `contact@nedellec-julien.fr`. Ni adresse postale ni téléphone publiés : à savoir, la
  LCEN demande l'adresse et le téléphone de l'hébergeur, qui est ici l'éditeur lui-même (risque
  résiduel signalé, décision de l'éditeur).
- Hébergement : serveur personnel de l'éditeur ; Cloudflare cité comme intermédiaire (acheminement,
  stockage R2).

### Critères d'acceptation

1. `/mentions-legales` affiche « Mentions légales » (onglet « Mentions légales | RecetteFlix »),
   publique, focus sur le titre à l'arrivée.
2. La page nomme l'éditeur et le directeur de la publication (Julien Nédellec), l'adresse de contact
   en lien `mailto:`, l'hébergement et Cloudflare, et renvoie aux CGU et à la politique de
   confidentialité.
3. Le pied de page mène aux mentions légales, connecté ou non.
4. Les CGU et la politique de confidentialité renvoient aux mentions légales là où elles présentent
   l'éditeur.

### Hors périmètre

- Adresse postale et téléphone ; enregistrement de l'acceptation des CGU.

## Plan technique

- `features/legal/legal-links.ts` : `LEGAL_NOTICE_PATH` et nom de l'éditeur.
- `features/legal/ui/legal-notice-page.ts` : page statique sur `LegalPageLayout`, route lazy
  `mentions-legales`.
- `site-footer.ts` : troisième lien de la colonne « Informations ».
- `terms-page.ts`, `privacy-page.ts` : lien vers les mentions légales.

### Risques & retour arrière

- Texte rédigé sans juriste ; adresse et téléphone absents (voir décisions).
- Retour arrière : revert du commit ; aucune migration ni changement d'API.

### Tranches

1. Page, liens (critères 1 à 4).

## Verify

- RED : 8 tests en échec avant le code (route inconnue, liens absents).
- GREEN : `pnpm check:quick` → exit 0 (3 353 tests front, 2 701 serveur hors Postgres, build,
  bundle serveur `/api/health` 200).
- Navigateur (front local) sur `/mentions-legales` : titre d'onglet attendu, focus sur le titre, six
  sections, liens `mailto:`, CGU et confidentialité ; pied de page avec les trois liens ; aucun
  débordement horizontal.
