import { FAMILLE_MARTIN, aGroupRecipe, aRecipe } from '../testing/recipe.builder';
import { shareTargets } from './recipe-share';

const URL_TATIN = 'https://recetteflix.example/recettes/r-tatin';
const PHOTO = 'https://images.unsplash.com/photo-1?w=1600';

describe('shareTargets', () => {
  it('propose WhatsApp, Facebook, Pinterest puis l’e-mail pour une recette publique', () => {
    const recipe = aRecipe({ title: 'Tarte tatin', imageUrl: PHOTO });

    expect(shareTargets(recipe, URL_TATIN)).toEqual([
      {
        id: 'whatsapp',
        label: 'WhatsApp',
        href: 'https://wa.me/?text=Tarte%20tatin%20https%3A%2F%2Frecetteflix.example%2Frecettes%2Fr-tatin',
      },
      {
        id: 'facebook',
        label: 'Facebook',
        href: 'https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Frecetteflix.example%2Frecettes%2Fr-tatin',
      },
      {
        id: 'pinterest',
        label: 'Pinterest',
        href:
          'https://www.pinterest.com/pin/create/button/?url=https%3A%2F%2Frecetteflix.example%2Frecettes%2Fr-tatin' +
          '&media=https%3A%2F%2Fimages.unsplash.com%2Fphoto-1%3Fw%3D1600&description=Tarte%20tatin',
      },
      {
        id: 'email',
        label: 'E-mail',
        href:
          'mailto:?subject=Tarte%20tatin' +
          '&body=Tarte%20tatin%20https%3A%2F%2Frecetteflix.example%2Frecettes%2Fr-tatin',
      },
    ]);
  });

  it('ne propose que WhatsApp et l’e-mail pour une recette de groupe', () => {
    const recipe = aGroupRecipe(FAMILLE_MARTIN, { title: 'Tarte tatin' });

    expect(shareTargets(recipe, URL_TATIN).map(({ id }) => id)).toEqual(['whatsapp', 'email']);
  });

  it('encode les caractères réservés du titre', () => {
    const recipe = aRecipe({ title: 'Poulet & frites #1 ?' });

    const email = shareTargets(recipe, URL_TATIN).find(({ id }) => id === 'email');

    expect(email?.href).toBe(
      'mailto:?subject=Poulet%20%26%20frites%20%231%20%3F' +
        '&body=Poulet%20%26%20frites%20%231%20%3F%20https%3A%2F%2Frecetteflix.example%2Frecettes%2Fr-tatin',
    );
  });
});
