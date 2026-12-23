// Faux processus d'import pour `isolated-import.spec.ts` : lit la demande sur l'entrée standard et
// joue le comportement nommé par le chemin de l'URL (`essai:<comportement>`,
// `https://essai.invalid/<comportement>`).
import { readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';

const { url } = JSON.parse(await text(process.stdin));
const behaviour = new URL(url).pathname.replace(/^\//, '');

const recipe = (title) => ({
  title,
  synopsis: 'Synopsis',
  category: 'Tendances',
  imageUrl: 'https://images.example/photo.jpg',
  prepTimeMinutes: 10,
  cookTimeMinutes: 20,
  servings: 4,
  difficulty: 'Facile',
  tags: ['Importé'],
  ingredients: [{ name: 'Farine', amount: '250 g' }],
  steps: [{ order: 1, title: 'Étape 1', instruction: 'Mélanger.' }],
});
const reply = (value) => process.stdout.write(JSON.stringify(value));

switch (behaviour) {
  case 'recette':
    reply({ outcome: 'imported', recipe: recipe('Tarte aux pommes') });
    break;
  case 'incomplete':
    reply({ outcome: 'imported', recipe: { ...recipe('Bûche'), ingredients: [], steps: [] } });
    break;
  case 'refus':
    reply({ outcome: 'refused', message: 'Adresse de destination non autorisée' });
    break;
  case 'boucle':
    // Calcul qui ne rend jamais la main : aucun minuteur du processus ne peut l'interrompre.
    for (;;);
  case 'attente':
    await new Promise((resolve) => setTimeout(resolve, 60_000));
    break;
  case 'deluge':
    for (;;) process.stdout.write('x'.repeat(64 * 1024));
  case 'charabia':
    process.stdout.write('<html>pas du JSON</html>');
    break;
  case 'forme':
    reply({ outcome: 'imported', recipe: { title: 42 } });
    break;
  case 'plantage':
    process.exit(3);
  case 'environnement':
    reply({
      outcome: 'imported',
      recipe: recipe(`variables:[${Object.keys(process.env).sort().join(',')}]`),
    });
    break;
  case 'lecture':
    try {
      readFileSync(new URL('../../../package.json', import.meta.url));
      reply({ outcome: 'imported', recipe: recipe('lecture permise') });
    } catch (error) {
      reply({ outcome: 'imported', recipe: recipe(`lecture refusée ${error.code}`) });
    }
    break;
  default:
    throw new Error(`comportement inconnu : ${behaviour}`);
}
