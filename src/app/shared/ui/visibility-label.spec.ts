import { FAMILLE_MARTIN } from '../../features/recipes/testing/recipe.builder';
import { visibilityLabel } from './visibility-label';

const GROUP = {
  kind: 'group',
  groupId: FAMILLE_MARTIN.id,
  groupName: FAMILLE_MARTIN.name,
} as const;

describe('visibilityLabel', () => {
  it('n’étiquette pas une recette publique quand la publique n’est pas montrée', () => {
    expect(visibilityLabel({ kind: 'public' }, { showPublic: false })).toBeNull();
  });

  it('étiquette « Publique » une recette publique quand la publique est montrée', () => {
    expect(visibilityLabel({ kind: 'public' }, { showPublic: true })).toMatchObject({
      text: 'Publique',
    });
  });

  it.each([false, true])(
    'étiquette une recette de groupe par le nom du groupe (publique montrée : %s)',
    (showPublic) => {
      expect(visibilityLabel(GROUP, { showPublic })).toEqual({
        icon: 'users-three',
        text: 'Groupe Famille Martin',
      });
    },
  );

  it.each([false, true])(
    'étiquette « Privée » une recette privée (publique montrée : %s)',
    (showPublic) => {
      expect(visibilityLabel({ kind: 'private' }, { showPublic })).toEqual({
        icon: 'lock',
        text: 'Privée',
      });
    },
  );

  it('garde le nom du groupe entier, sans le couper', () => {
    const longName = 'Les cousins de la branche Martin-Lefebvre du Haut-Languedoc!';

    expect(visibilityLabel({ ...GROUP, groupName: longName }, { showPublic: false })?.text).toBe(
      `Groupe ${longName}`,
    );
  });
});
