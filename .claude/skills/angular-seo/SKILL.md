---
name: angular-seo
description: Doctrine et footguns SEO pour une app Angular — titres par route (`TitleStrategy`), `<head>` (meta description, canonical, Open Graph / Twitter cards) et données structurées JSON-LD **émis dans le HTML servi** (SSR/SSG), pas posés par une API browser-only qu'un crawler ne voit pas. Déclencher quand on implémente ou teste du SEO : titre/`Meta`/`Title` par page, balise canonical, OG/partage social, JSON-LD (`Article`, `Product`, `BreadcrumbList`…), un `sitemap.xml`/`robots.txt`/`llms.txt`, ou quand on touche au `<head>`/au mode de rendu. Ouvre sur une **porte de mode de rendu** (SPA / SSR / SSG-prerender, lue dans `angular.json`) car la viabilité SEO en dépend. Couvre les footguns vécus (meta posé en `afterNextRender`/`ngOnInit` client-only invisible au crawl, titre impératif qui court après le router, canonical dupliqué/absent, JSON-LD qui ne survit pas au prerender, OG lu une seule fois). Ne rejoue PAS la doctrine défensive déjà tranchée (mode de rendu comme fait structurant, interdiction de remplacer un émetteur `<head>` par une API browser-only) — `intake-auditor` / `code-reviewer` la portent ; la skill y renvoie.
---

# Angular SEO — doctrine & footguns

Référence ciblée pour le SEO d'une app **Angular 22+**. Ce skill porte la **doctrine
AAK** (où le `<head>` doit être produit, comment le câbler par route) et les
**footguns vécus** — pas le guide Google Search exhaustif ni le catalogue schema.org
(doc officielle Angular `Title`/`Meta`, WAI, schema.org).

> **Frontière — ce que ce skill ne rejoue pas** (renvoi, pas duplication) :
> - **Mode de rendu comme fait structurant** et **interdiction de remplacer un
>   émetteur `<head>`/JSON-LD par une API browser-only** (`afterNextRender`,
>   `window`, `IntersectionObserver`) → `intake-auditor` (§ I.6, § contraintes
>   runtime) et `code-reviewer` (§ burden of proof sur ce qu'on prescrit). Ce sont
>   des gardes **défensives** (audit/revue). Ici : la doctrine **d'écriture**.
> - **Structure sémantique / hiérarchie de titres `<h1…h6>`** → skill
>   `angular-accessibility` (elle sert l'a11y **et** le SEO ; on ne la duplique pas).
> - **Mécanique du rendu serveur** — hydratation, platform-safety, config du mode par
>   route (`app.routes.server.ts`, `getPrerenderParams`), DI par-requête → skill
>   `angular-ssr-ssg`. Ici : la **conséquence SEO** du mode et où poser le `<head>`.
>   Là-bas : **comment** activer/configurer SSR/SSG et hydrater sans mismatch.

---

## Porte de mode de rendu (obligatoire, avant toute recette)

Le SEO d'une SPA n'a rien à voir avec celui d'un site prérendu. **Détermine le mode
d'abord** (lu dans `angular.json` / la config serveur / le build — le profil ne le
porte pas toujours ; à défaut, `grep` l'artefact `dist/**/browser/**/*.html`) :

| Mode | Ce que le crawler reçoit | Conséquence SEO |
| --- | --- | --- |
| **SPA** (pas de SSR/prerender) | un `<head>` quasi vide + du JS | Les meta/title/JSON-LD posés **au runtime client** peuvent **ne jamais être vus** (les crawlers n'exécutent pas tous le JS, ou tardivement). Le SEO « riche » est structurellement fragile. |
| **SSR** (`@angular/ssr`, rendu par requête) | le `<head>` **rendu serveur** | Les meta/title/JSON-LD produits pendant le rendu serveur **sont** dans le HTML. C'est là qu'il faut les émettre. |
| **SSG / prerender** (routes prérendues au build) | le `<head>` **figé au build** par route | Idem, mais figé : ce qui dépend d'une donnée par-requête doit être connu **au prerender**. |

**Règle cardinale** : sur SSR/SSG, tout `<head>` pertinent SEO doit être produit
**pendant le rendu serveur** — donc via `Title`/`Meta` appelés dans un chemin qui
s'exécute côté serveur (route `title`/`TitleStrategy`, resolver, `constructor`/init
du composant rendu serveur), **jamais** dans un hook **browser-only**
(`afterNextRender`, `afterRender`, un `IntersectionObserver`, un `setTimeout`). Un
tel hook ne tourne pas au prerender → le `<head>` prérendu ne contient rien.

Si le projet est **SPA pur** et que le SEO compte : le vrai correctif est
d'**activer SSR/SSG** (remonter à `architect`), pas d'empiler des meta client-side
qui ne seront pas indexées. La skill le dit franchement.

---

## Pattern A — titre par route (`TitleStrategy`)

Le titre n'est **pas** posé impérativement dans chaque composant (course avec le
router, oublis, incohérence). Il se déclare **par route** et s'applique via une
`TitleStrategy` centralisée.

```ts
// routes
{ path: 'produits/:id', loadComponent: () => import('./product-page'),
  title: 'Produit', /* ou via resolver pour un titre dynamique */ },
```

```ts
// une stratégie centralise le suffixe de marque + le fallback
@Injectable({ providedIn: 'root' })
export class AppTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  override updateTitle(snapshot: RouterStateSnapshot): void {
    const page = this.buildTitle(snapshot);
    this.title.setTitle(page ? `${page} · MaMarque` : 'MaMarque');
  }
}
// providers: [{ provide: TitleStrategy, useClass: AppTitleStrategy }]
```

Titre **dynamique** (dépend d'une donnée) → **resolver** de route (s'exécute côté
serveur au SSR/prerender), pas un `setTitle` dans un `subscribe` client.

---

## Pattern B — `<head>` : description, canonical, Open Graph

Via le service `Meta` (`@angular/platform-browser`), appelé sur le **même chemin
serveur** que le titre (resolver, ou init du composant rendu serveur).

- **Meta description** : `meta.updateTag({ name: 'description', content })` —
  `updateTag` (pas `addTag`) pour **écraser** au lieu d'**empiler** (footgun : une
  description par navigation qui s'accumule).
- **Canonical** : un `<link rel="canonical">` par page, **absolu**, sans le bruit de
  query params non canoniques. Absent ou dupliqué = signal SEO cassé. (Le service
  `Meta` gère les `<meta>` ; pour un `<link>`, manipule la balise via le `DOCUMENT`
  injecté — en veillant à ce que ça tourne **au rendu serveur**.)
- **Open Graph / Twitter** : `og:title`, `og:description`, `og:image`, `og:url`,
  `twitter:card`. **Réactualise-les par navigation** avec `updateTag` — une valeur
  posée une seule fois au bootstrap est fausse sur toutes les autres pages.

---

## Pattern C — données structurées (JSON-LD)

Le JSON-LD (`<script type="application/ld+json">`) doit atterrir dans le **HTML
servi/prérendu**. C'est le footgun n°1 du SEO Angular.

- **Émets-le sur le chemin serveur** : construis l'objet (`Article`, `Product`,
  `BreadcrumbList`, `Organization`…) et injecte le `<script>` dans le `<head>` via
  le `DOCUMENT` injecté, **pendant le rendu serveur** (init du composant rendu
  serveur / resolver). **Jamais** dans `afterNextRender` ni un observer — invisible
  au prerender.
- **Un objet = une source de vérité** : dérive le JSON-LD de la **même** donnée que
  l'affichage (le prix affiché et le `price` du `Product` ne doivent pas diverger —
  Google pénalise le structured data qui ment sur le contenu visible).
- **Nettoie à la navigation** si tu injectes/retires impérativement, pour ne pas
  laisser le JSON-LD de la page précédente.

---

## Découvrabilité — `robots.txt`, `sitemap.xml`, `llms.txt`

Hors du code composant, mais partie du SEO. Trois fichiers racine, **trois statuts
distincts** — ne les confonds pas.

- **`robots.txt`** (supporté, standard) : servi à la racine (asset statique ou route
  serveur), autorise/bloque le crawl et **référence le sitemap** (`Sitemap: https://…/sitemap.xml`).
  Contrôle d'indexation **par page** via `<meta name="robots" content="noindex">`
  sur les pages à exclure (recherche interne, compte). `robots.txt` **n'est pas** un
  contrôle d'indexation — une page bloquée au crawl peut rester indexée ; pour
  désindexer, c'est `noindex`, pas `Disallow`.
- **`sitemap.xml`** (supporté, standard — le vrai levier des trois) : liste les
  **URL canoniques** indexables, avec `lastmod`. **Généré** (au build sur SSG, depuis
  la liste de routes ; par une route serveur sur SSR), jamais maintenu à la main
  (il divergerait). N'y mets que des URL canoniques `200` — pas de redirections, pas
  de `noindex`, pas de query params.
- **`llms.txt`** (émergent, **optionnel**, à cadrer honnêtement) : un fichier
  Markdown à `/llms.txt` qui pointe une IA vers le contenu clé du site. **Ce n'est
  pas un signal de référencement** : Google déclare explicitement ne pas le
  supporter (guide « AI features » de juin 2026 : aucun fichier machine-readable
  spécial n'est requis pour Search/AI Overviews), et aucun grand fournisseur LLM ne
  s'en sert comme signal de ranking en production. Sa valeur réelle est la
  **découvrabilité côté agents** (Claude, Perplexity, agents de code / IDE, serveurs
  MCP le récupèrent) — de l'infrastructure *agent-to-content*, pas du SEO classique.
  Adoption encore faible (~10 % des sites). **Verdict AAK** : peu coûteux à ajouter
  si le site vise l'usage par des agents/LLM, mais **ne le vends pas comme un gain
  de ranking** et ne le fais pas passer avant les fondamentaux (`<head>` serveur,
  sitemap). Le documenter, pas le sur-prioriser.

Câblage infra/profil — le nommer dans le plan.

---

## Footguns critiques

- **🔴 Meta/title/JSON-LD posé dans un hook browser-only** (`afterNextRender`,
  `afterRender`, observer, `setTimeout`) : ne tourne pas au prerender → `<head>`
  prérendu vide. Émets sur le chemin **serveur**.
- **🔴 SEO riche sur SPA pur** : meta client-side pas (ou mal) indexées. Le
  correctif est SSR/SSG, pas plus de meta.
- **🔴 JSON-LD qui ne survit pas au prerender** : vérifie sur l'artefact
  (`grep -rl 'application/ld+json' dist/**/browser/**/*.html`).
- **🟡 `addTag` au lieu de `updateTag`** : les meta s'**empilent** par navigation au
  lieu de se remplacer (descriptions/OG dupliquées).
- **🟡 Titre impératif dans les composants** : course avec le router, incohérence.
  Centralise via `TitleStrategy` + route `title`/resolver.
- **🟡 Canonical absent, dupliqué, ou relatif** : un seul, absolu, par page.
- **🟡 OG posés une seule fois** au bootstrap : faux sur les autres routes.
- **🟡 Structured data divergent du visible** : pénalité Google ; dérive de la même
  source que l'affichage.
- **🟡 `sitemap.xml` maintenu à la main / pollué** : il diverge des vraies routes,
  ou liste des URL `noindex`/redirigées/non canoniques. Génère-le, n'y mets que du
  canonique `200`, et référence-le depuis `robots.txt`.
- **🟡 `llms.txt` pris pour un signal SEO** : Google ne le supporte pas ; c'est de la
  découvrabilité **agents/LLM**, pas du ranking. À documenter, jamais à prioriser
  au-dessus du `<head>` serveur ou du sitemap.

---

## Tests & verify (cf. `qa`, skill `verify`)

- **Vérifie l'effet sur l'artefact, pas seulement le code.** Sur SSR/SSG, la seule
  preuve qui compte est le `<head>` **produit**. Assert que le titre, la meta
  description, le canonical, l'OG et le JSON-LD attendus apparaissent dans le HTML
  rendu serveur / prérendu (`grep` de l'artefact, ou test SSR qui rend la route et
  inspecte le `<head>` — miroir du contrôle `intake-auditor` sur `dist/**`).
- **Teste par route** : le titre et la meta changent bien à chaque navigation
  (`updateTag` écrase), pas d'accumulation.
- **JSON-LD** : parse le `application/ld+json` rendu et valide sa forme + sa
  cohérence avec la donnée affichée.
- **Ne te contente pas d'un test de composant en SPA jsdom** : il verdit alors que
  le `<head>` prérendu réel est vide. C'est exactement le faux positif que la porte
  de mode de rendu prévient.
- **Épingle la map SEO constante avec un golden `toEqual`** (pas un snapshot). Quand
  les titres/descriptions/`robots` par route vivent dans une **constante de données**
  (`ROUTE_SEO`, `DEFAULT_SEO`, `NOT_FOUND_SEO`), un spec dédié (`route-seo.spec.ts`)
  l'épingle contre son objet littéral attendu (`expect(ROUTE_SEO).toEqual({ … })`) —
  une édition accidentelle d'une chaîne casse le test, mise à jour manuelle et
  délibérée (cf. `qa` § golden `toEqual`). **Complément, pas substitut** : un
  `app.spec.ts` vérifie que `App` **applique** la map (câblage — la bonne entrée
  atterrit dans le `<head>` produit) **sans redupliquer les chaînes**. Ne golden-teste
  **jamais** le `<head>` rendu lui-même : là, assert les balises/attributs précis
  (titre, meta description, canonical, JSON-LD).
