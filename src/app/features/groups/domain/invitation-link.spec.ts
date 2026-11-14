import { anIssuedInvitation } from '../testing/groups-http';
import { invitationLink, tokenFromFragment } from './invitation-link';

const TOKEN = anIssuedInvitation().token;

describe('invitationLink (lien à partager)', () => {
  it.each([
    ['https://recetteflix.example', `https://recetteflix.example/invitation#${TOKEN}`],
    ['http://localhost:4200', `http://localhost:4200/invitation#${TOKEN}`],
  ])('place le jeton dans le fragment de /invitation pour l’origine %s', (origin, link) => {
    expect(invitationLink(origin, TOKEN)).toBe(link);
  });

  it('ne met le jeton ni dans le chemin ni dans la chaîne de requête', () => {
    const url = new URL(invitationLink('https://recetteflix.example', TOKEN));

    expect([url.pathname, url.search, url.hash]).toEqual(['/invitation', '', `#${TOKEN}`]);
  });
});

describe('tokenFromFragment (jeton lu dans le fragment de /invitation)', () => {
  it('rend le jeton d’un fragment bien formé', () => {
    expect(tokenFromFragment(TOKEN)).toBe(TOKEN);
  });

  it.each([
    ['aucun fragment', null],
    ['un fragment vide', ''],
    ['42 caractères', TOKEN.slice(1)],
    ['44 caractères', `${TOKEN}A`],
    ['un caractère base64 non sûr pour une URL', `+${TOKEN.slice(1)}`],
    ['des espaces autour du jeton', ` ${TOKEN} `],
  ])('ne rend aucun jeton pour %s', (_case, fragment) => {
    expect(tokenFromFragment(fragment)).toBeNull();
  });
});
