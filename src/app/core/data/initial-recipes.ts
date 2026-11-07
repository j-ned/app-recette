import { RecipeContent } from '../models/recipe.model';

export const INITIAL_RECIPES: RecipeContent[] = [
  {
    id: 'recette-1',
    title: 'Smash Burger Signature & Frites Maison',
    synopsis:
      'Double steak de bœuf croustillant caramélisé sur plaque brûlante, cheddar affiné fondu, sauce secrète fumée et oignons doux dans un pain brioché doré au beurre.',
    category: 'Tendances',
    imageUrl:
      'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=1200&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=1920&q=80',
    prepTimeMinutes: 15,
    cookTimeMinutes: 10,
    servings: 2,
    difficulty: 'Facile',
    matchPercentage: 99,
    caloriesPerServing: 750,
    isFavorite: true,
    tags: ['Top 10', 'Street Food', 'Américain', 'Ultra Gourmand'],
    ingredients: [
      { name: 'Viande hachée de bœuf (15-20% MG)', amount: '300 g', category: 'Boucherie' },
      { name: 'Buns briochés', amount: '2 pièces', category: 'Boulangerie' },
      { name: 'Tranches de cheddar affiné', amount: '4 tranches', category: 'Fromagerie' },
      { name: 'Oignon rouge émincé', amount: '1/2', category: 'Légumes' },
      { name: 'Cornichons aigre-doux (pickles)', amount: '6 rondelles', category: 'Épicerie' },
      { name: 'Sauce mayonnaise & moutarde douce', amount: '3 c. à soupe', category: 'Sauces' },
      { name: 'Beurre doux', amount: '20 g', category: 'Frais' },
    ],
    steps: [
      {
        order: 1,
        title: 'Façonnage des boules de viande',
        instruction:
          'Divisez la viande en 4 boules égales sans trop les compacter. Assaisonnez généreusement de sel fin et de poivre du moulin.',
        tip: 'Gardez la viande très froide jusqu’au moment de la cuisson.',
      },
      {
        order: 2,
        title: 'Toastage des pains',
        instruction:
          'Faites dorer les faces intérieures des buns dans une poêle avec une noisette de beurre jusqu’à coloration ambrée.',
      },
      {
        order: 3,
        title: 'Le grand Smash',
        instruction:
          'Chauffez une poêle en fonte ou plancha à feu très vif. Déposez les boules de viande et écrasez-les fermement avec une spatule plate pour former une croûte caramélisée. Cuisez 2 minutes sans y toucher.',
        tip: 'Appuyez fermement pendant les 10 premières secondes.',
      },
      {
        order: 4,
        title: 'Fromage et assemblage',
        instruction:
          'Retournez les steaks, déposez immédiatement le cheddar et laissez fondre 1 minute. Assemblez sur les buns avec sauce, pickles et oignons.',
      },
    ],
    createdAt: '2026-11-01T12:00:00.000Z',
  },
  {
    id: 'recette-2',
    title: 'Bœuf Bourguignon Traditionnel',
    synopsis:
      'Mijoté réconfortant lentement confit au vin rouge de Bourgogne, lardons fumés, petits oignons grelots dorés et carottes fondantes.',
    category: 'Classiques & Terroir',
    imageUrl:
      'https://images.unsplash.com/photo-1534939561126-855b8675edd7?auto=format&fit=crop&w=1200&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=1920&q=80',
    prepTimeMinutes: 30,
    cookTimeMinutes: 180,
    servings: 6,
    difficulty: 'Moyen',
    matchPercentage: 97,
    caloriesPerServing: 620,
    isFavorite: true,
    tags: ['Cuisine Française', 'Mijoté', 'Repas de Famille', 'Hiver'],
    ingredients: [
      { name: 'Paleron ou macreuse de bœuf', amount: '1,2 kg', category: 'Boucherie' },
      {
        name: 'Vin rouge corsé (Bourgogne ou Côtes du Rhône)',
        amount: '75 cl',
        category: 'Boissons',
      },
      { name: 'Lardons fumés', amount: '150 g', category: 'Boucherie' },
      { name: 'Carottes', amount: '4 pièces', category: 'Légumes' },
      { name: 'Champignons de Paris', amount: '250 g', category: 'Légumes' },
      { name: 'Oignons grelots', amount: '12 pièces', category: 'Légumes' },
      { name: 'Bouquet garni (thym, laurier)', amount: '1', category: 'Aromates' },
      { name: 'Farine', amount: '2 c. à soupe', category: 'Épicerie' },
    ],
    steps: [
      {
        order: 1,
        title: 'Coloration de la viande',
        instruction:
          'Coupez le bœuf en cubes de 4-5 cm. Dans une cocotte en fonte, faites suer les lardons puis saisissez la viande à feu vif sur toutes ses faces.',
      },
      {
        order: 2,
        title: 'Singeage et déglaçage',
        instruction:
          'Saupoudrez de farine, mélangez 1 minute, puis versez le vin rouge en grattant bien les sucs au fond de la cocotte.',
      },
      {
        order: 3,
        title: 'Mijotage lent',
        instruction:
          'Ajoutez les carottes en rondelles, l’ail et le bouquet garni. Couvrez et laissez mijoter à feu très doux pendant 3 heures.',
        tip: 'Le plat est encore meilleur réchauffé le lendemain.',
      },
      {
        order: 4,
        title: 'Champignons et finition',
        instruction:
          'Faites dorer les champignons et oignons grelots à part dans un peu de beurre, puis incorporez-les dans la cocotte 20 minutes avant de servir.',
      },
    ],
    createdAt: '2026-11-02T14:30:00.000Z',
  },
  {
    id: 'recette-3',
    title: 'Ramen Tonkotsu & Œuf Ajitsuke Mollet',
    synopsis:
      'Bouillon soyeux ultra concentré mijoté aux arômes de sésame et gingembre, nouilles fraîches ondulées, chashu fondant et œuf mariné coulant.',
    category: 'Saveurs du Monde',
    imageUrl:
      'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=1200&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1552611052-33e04de081de?auto=format&fit=crop&w=1920&q=80',
    prepTimeMinutes: 25,
    cookTimeMinutes: 45,
    servings: 2,
    difficulty: 'Moyen',
    matchPercentage: 98,
    caloriesPerServing: 580,
    isFavorite: false,
    tags: ['Japonais', 'Street Food', 'Bouillon', 'Confort'],
    ingredients: [
      { name: 'Nouilles ramen fraîches', amount: '250 g', category: 'Épicerie asiatique' },
      { name: 'Bouillon de volaille & porc concentré', amount: '800 ml', category: 'Frais' },
      { name: 'Poitrine de porc braisée (Chashu)', amount: '6 tranches', category: 'Boucherie' },
      { name: 'Œufs marinés soja (Ajitsuke)', amount: '2 pièces', category: 'Frais' },
      { name: 'Cébette / ciboule émincée', amount: '2 tiges', category: 'Légumes' },
      { name: 'Pâte miso blanc & sauce soja tare', amount: '3 c. à soupe', category: 'Épicerie' },
      { name: 'Feuille de nori', amount: '2 feuilles', category: 'Épicerie asiatique' },
    ],
    steps: [
      {
        order: 1,
        title: 'Préparation du bouillon',
        instruction:
          'Chauffez le bouillon avec la base tare (miso, soja, huile de sésame grillée, ail râpé) jusqu’à frémissement.',
      },
      {
        order: 2,
        title: 'Cuisson des nouilles',
        instruction:
          'Plongez les nouilles ramen dans une grande casserole d’eau bouillante pendant 1 minute 30. Égouttez vigoureusement.',
      },
      {
        order: 3,
        title: 'Dressage express',
        instruction:
          'Répartissez le bouillon bouillant dans les bols, déposez les nouilles en vague, puis disposez le chashu tiédi, l’œuf coupé en deux, la cébette et le nori.',
      },
    ],
    createdAt: '2026-11-03T18:00:00.000Z',
  },
  {
    id: 'recette-4',
    title: 'Pâtes Cacio e Pepe Crémeuses (15 min)',
    synopsis:
      'L’élégance romaine absolue : spaghettis al dente enrobés d’une émulsion soyeuse de Pecorino Romano fraîchement râpé et de poivre noir torréfié.',
    category: 'Express (<20m)',
    imageUrl:
      'https://images.unsplash.com/photo-1621996346565-e3d5d6281781?auto=format&fit=crop&w=1200&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1551183053-bf91a1d81141?auto=format&fit=crop&w=1920&q=80',
    prepTimeMinutes: 5,
    cookTimeMinutes: 10,
    servings: 2,
    difficulty: 'Facile',
    matchPercentage: 96,
    caloriesPerServing: 510,
    isFavorite: true,
    tags: ['Italien', 'Express', 'Moins de 20 min', 'Pâtes', 'Végétarien'],
    ingredients: [
      {
        name: 'Spaghetti tréfilés au bronze (n°5 ou bucatini)',
        amount: '250 g',
        category: 'Épicerie',
      },
      { name: 'Pecorino Romano AOP râpé finement', amount: '120 g', category: 'Fromagerie' },
      { name: 'Poivre noir en grains entiers', amount: '2 c. à café', category: 'Épices' },
      { name: 'Sel de mer pour l’eau de cuisson', amount: '1 c. à soupe', category: 'Épicerie' },
    ],
    steps: [
      {
        order: 1,
        title: 'Torréfaction du poivre',
        instruction:
          'Concassez le poivre noir au mortier et faites-le toaster à sec dans une poêle large pendant 1 à 2 minutes jusqu’à libération des parfums.',
      },
      {
        order: 2,
        title: 'Cuisson des pâtes',
        instruction:
          'Faites cuire les pâtes dans une eau peu salée (le fromage apportera le sel) pendant 2 minutes de moins que le temps indiqué sur le paquet.',
      },
      {
        order: 3,
        title: 'Création de la crème de Pecorino',
        instruction:
          'Dans un bol, mélangez le Pecorino avec quelques louches d’eau de cuisson tiédie pour créer une pâte homogène sans grumeaux.',
        tip: 'L’eau ne doit pas être bouillante sous peine de faire coaguler le fromage.',
      },
      {
        order: 4,
        title: 'Mantecatura',
        instruction:
          'Transférez les pâtes dans la poêle avec le poivre, hors du feu ajoutez la crème de pecorino et émulsionnez vigoureusement.',
      },
    ],
    createdAt: '2026-11-04T19:15:00.000Z',
  },
  {
    id: 'recette-5',
    title: 'Tiramisu Vénitien au Mascarpone & Espresso',
    synopsis:
      'Biscuits cuillère imbibés d’espresso serré à la pointe d’Amaretto, mousse aérienne au mascarpone et nuage de cacao pur amer.',
    category: 'Desserts & Douceurs',
    imageUrl:
      'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?auto=format&fit=crop&w=1200&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1586040140372-b4224a1b0db6?auto=format&fit=crop&w=1920&q=80',
    prepTimeMinutes: 20,
    cookTimeMinutes: 0,
    servings: 6,
    difficulty: 'Facile',
    matchPercentage: 99,
    caloriesPerServing: 420,
    isFavorite: true,
    tags: ['Dessert', 'Italien', 'Café', 'Sans cuisson', 'Gourmandise'],
    ingredients: [
      { name: 'Mascarpone frais', amount: '500 g', category: 'Crèmerie' },
      { name: 'Œufs frais (extra frais)', amount: '4 pièces', category: 'Frais' },
      { name: 'Sucre en poudre', amount: '100 g', category: 'Épicerie' },
      { name: 'Biscuits Savoiardi (cuillère)', amount: '24 pièces', category: 'Boulangerie' },
      { name: 'Café espresso fort refroidi', amount: '30 cl', category: 'Boissons' },
      { name: 'Cacao amer non sucré en poudre', amount: '2 c. à soupe', category: 'Épicerie' },
      { name: 'Amaretto (optionnel)', amount: '2 c. à soupe', category: 'Boissons' },
    ],
    steps: [
      {
        order: 1,
        title: 'Préparation de l’appareil au mascarpone',
        instruction:
          'Séparez les blancs des jaunes d’œufs. Fouettez les jaunes avec le sucre jusqu’à blanchiment, puis incorporez le mascarpone au fouet.',
      },
      {
        order: 2,
        title: 'Montage des blancs en neige',
        instruction:
          'Montez les blancs d’œufs en neige bien ferme avec une pincée de sel, puis incorporez-les délicatement à la spatule dans la crème.',
      },
      {
        order: 3,
        title: 'Imbibage et dressage',
        instruction:
          'Trempez rapidement les biscuits dans le café froid aromatisé à l’amaretto. Disposez une couche au fond d’un plat, recouvrez de crème, puis répétez.',
      },
      {
        order: 4,
        title: 'Repos au frais',
        instruction:
          'Laissez reposer au réfrigérateur au moins 6 heures (idéalement une nuit). Saupoudrez généreusement de cacao amer juste avant de servir.',
      },
    ],
    createdAt: '2026-11-05T09:00:00.000Z',
  },
  {
    id: 'recette-6',
    title: 'Bowl Thaï au Curry Vert & Légumes Croquants',
    synopsis:
      'Lait de coco onctueux parfumé à la citronnelle, basilic thaï et pâte de curry vert maison, tofu doré et légumes croquants sur riz jasmin.',
    category: 'Végétarien',
    imageUrl:
      'https://images.unsplash.com/photo-1455619452474-d2be8b1e70cd?auto=format&fit=crop&w=1200&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1920&q=80',
    prepTimeMinutes: 15,
    cookTimeMinutes: 15,
    servings: 4,
    difficulty: 'Facile',
    matchPercentage: 94,
    caloriesPerServing: 460,
    isFavorite: false,
    tags: ['Végétarien', 'Thaï', 'Épicé', 'Santé & Vitalité'],
    ingredients: [
      { name: 'Lait de coco riche', amount: '400 ml', category: 'Épicerie' },
      { name: 'Pâte de curry vert thaï', amount: '2 c. à soupe', category: 'Épicerie' },
      { name: 'Tofu ferme pressé', amount: '250 g', category: 'Frais' },
      { name: 'Pois gourmands', amount: '150 g', category: 'Légumes' },
      { name: 'Mini maïs & pousses de bambou', amount: '100 g', category: 'Légumes' },
      { name: 'Feuilles de basilic thaï', amount: '1 poignée', category: 'Aromates' },
      { name: 'Riz jasmin parfumé', amount: '300 g', category: 'Épicerie' },
    ],
    steps: [
      {
        order: 1,
        title: 'Dorure du tofu',
        instruction:
          'Coupez le tofu en cubes et faites-le dorer dans un wok chaud avec une cuillère d’huile de coco jusqu’à ce qu’il soit croustillant.',
      },
      {
        order: 2,
        title: 'Explosion des saveurs de curry',
        instruction:
          'Ajoutez la pâte de curry vert et faites-la revenir 1 minute pour réveiller les huiles aromatiques, puis versez le lait de coco.',
      },
      {
        order: 3,
        title: 'Cuisson des légumes',
        instruction:
          'Ajoutez les légumes et laissez frémir 5 minutes afin qu’ils restent bien croquants et éclatants en couleur.',
      },
      {
        order: 4,
        title: 'Service parfumé',
        instruction:
          'Ajoutez le basilic thaï et un filet de jus de citron vert. Servez bien chaud avec le riz jasmin.',
      },
    ],
    createdAt: '2026-11-05T15:20:00.000Z',
  },
  {
    id: 'recette-7',
    title: 'Tacos de Carnitas Fondantes & Salsa Verde',
    synopsis:
      'Épaule de porc confite aux agrumes et épices mexicaines, effilochée et dorée, servie dans de vraies tortillas de maïs avec coriandre fraîche et oignon blanc.',
    category: 'Saveurs du Monde',
    imageUrl:
      'https://images.unsplash.com/photo-1551504734-5ee1c4a1479b?auto=format&fit=crop&w=1200&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1565299585323-38d6b0865b47?auto=format&fit=crop&w=1920&q=80',
    prepTimeMinutes: 20,
    cookTimeMinutes: 120,
    servings: 4,
    difficulty: 'Moyen',
    matchPercentage: 97,
    caloriesPerServing: 590,
    isFavorite: false,
    tags: ['Mexicain', 'Street Food', 'Convivial', 'Top 10'],
    ingredients: [
      { name: 'Épaule de porc en gros morceaux', amount: '1 kg', category: 'Boucherie' },
      { name: 'Tortillas de maïs artisanales', amount: '8 pièces', category: 'Boulangerie' },
      { name: 'Jus d’orange et zestes', amount: '2 oranges', category: 'Fruits' },
      { name: 'Jus de citron vert', amount: '2 citrons', category: 'Fruits' },
      { name: 'Cumin, origan mexicain, ail pilé', amount: '2 c. à café', category: 'Épices' },
      { name: 'Coriandre fraîche et oignon blanc haché', amount: '1 botte', category: 'Aromates' },
    ],
    steps: [
      {
        order: 1,
        title: 'Confiture lente de la viande',
        instruction:
          'Faites cuire la viande à couvert avec les agrumes et les épices à feu doux pendant 2 heures jusqu’à ce qu’elle s’effiloche à la fourchette.',
      },
      {
        order: 2,
        title: 'Crispy finish',
        instruction:
          'Faites dorer la viande effilochée à feu très vif dans son propre gras de cuisson pour obtenir des bords croustillants.',
      },
      {
        order: 3,
        title: 'Montage festif',
        instruction:
          'Chauffez les tortillas, garnissez généreusement de carnitas, arrosez de salsa verde, parsemez d’oignon blanc et de coriandre.',
      },
    ],
    createdAt: '2026-11-06T10:00:00.000Z',
  },
  {
    id: 'recette-8',
    title: 'Moelleux Coulant au Chocolat Noir 70%',
    synopsis:
      'Le roi des desserts : une croûte délicatement cuite révélant un cœur intensément liquide et chocolaté. Prêt en 12 minutes de cuisson.',
    category: 'Desserts & Douceurs',
    imageUrl:
      'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=1200&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1617305855058-336d24456869?auto=format&fit=crop&w=1920&q=80',
    prepTimeMinutes: 10,
    cookTimeMinutes: 12,
    servings: 4,
    difficulty: 'Facile',
    matchPercentage: 99,
    caloriesPerServing: 380,
    isFavorite: false,
    tags: ['Dessert', 'Chocolat', 'Express', 'Plaisir Coupable'],
    ingredients: [
      { name: 'Chocolat noir pâtissier 70%', amount: '200 g', category: 'Épicerie' },
      { name: 'Beurre demi-sel', amount: '100 g', category: 'Crèmerie' },
      { name: 'Œufs entiers', amount: '3 pièces', category: 'Frais' },
      { name: 'Sucre de canne', amount: '70 g', category: 'Épicerie' },
      { name: 'Farine de blé', amount: '50 g', category: 'Épicerie' },
    ],
    steps: [
      {
        order: 1,
        title: 'Fonte du chocolat',
        instruction:
          'Faites fondre le chocolat avec le beurre au bain-marie ou à feu très doux en remuant jusqu’à texture lisse.',
      },
      {
        order: 2,
        title: 'Mélange des ingrédients',
        instruction:
          'Battez les œufs avec le sucre, ajoutez la farine tamisée, puis versez le chocolat fondu.',
      },
      {
        order: 3,
        title: 'Cuisson ultra précise',
        instruction:
          'Beurrez des ramequins, versez la pâte et enfournez à 200°C pendant exactement 11 à 12 minutes. Le pourtour doit être cuit et le centre tremblotant.',
      },
    ],
    createdAt: '2026-11-06T11:00:00.000Z',
  },
  {
    id: 'recette-9',
    title: 'Tarte aux poireaux et aux lardons',
    synopsis:
      'La grande classique des repas réconfortants : pâte dorée et croustillante, fondue de poireaux fondante et lardons fumés dorés dans un appareil onctueux à la crème fraîche.',
    category: 'Classiques & Terroir',
    imageUrl: 'https://assets.afcdn.com/recipe/20160325/58176_w1024h768c1cx2808cy1872.jpg',
    bannerUrl: 'https://assets.afcdn.com/recipe/20160325/58176_w1024h576c1cx2808cy1872.jpg',
    prepTimeMinutes: 25,
    cookTimeMinutes: 25,
    servings: 6,
    difficulty: 'Facile',
    matchPercentage: 98,
    caloriesPerServing: 440,
    isFavorite: true,
    tags: ['Marmiton', 'Tarte Salée', 'Familial', 'Terroir'],
    ingredients: [
      { name: 'Farine', amount: '250 g', category: 'Épicerie' },
      { name: 'Beurre', amount: '140 g', category: 'Crèmerie' },
      { name: 'Eau', amount: '2 cuillères à soupe', category: 'Boissons' },
      { name: 'Poireaux émincés', amount: '3 pièces', category: 'Légumes' },
      { name: 'Lardons fumés', amount: '200 g', category: 'Boucherie' },
      { name: 'Crème fraîche épaisse', amount: '20 cl', category: 'Crèmerie' },
      { name: 'Œufs entiers', amount: '3 pièces', category: 'Frais' },
      { name: 'Muscade râpée, sel & poivre', amount: '1 pincée', category: 'Épices' },
    ],
    steps: [
      {
        order: 1,
        title: 'Préchauffage',
        instruction: 'Préchauffer le four à 210°C (thermostat 7).',
      },
      {
        order: 2,
        title: 'Pâte brisée',
        instruction:
          'Préparer la pâte brisée en mélangeant la farine, le beurre mou et un peu d’eau. Étaler dans un moule à tarte.',
        tip: 'Laissez reposer la pâte 15 minutes au frais avant de l’étaler.',
      },
      {
        order: 3,
        title: 'Fondue de poireaux',
        instruction:
          'Émincer les poireaux et les faire fondre doucement à la poêle avec une noisette de beurre pendant 15 minutes.',
      },
      {
        order: 4,
        title: 'Cuisson des lardons',
        instruction:
          'Faire dorer les lardons à la poêle à sec puis les égoutter sur du papier absorbant pour retirer l’excédent de gras.',
      },
      {
        order: 5,
        title: 'Appareil à quiche',
        instruction:
          'Battre les œufs avec la crème fraîche, assaisonner de sel, poivre et d’une pointe de noix de muscade.',
      },
      {
        order: 6,
        title: 'Assemblage et cuisson',
        instruction:
          'Déposer les poireaux et les lardons sur le fond de tarte, verser l’appareil et enfourner 25 à 30 minutes jusqu’à belle coloration dorée.',
      },
    ],
    createdAt: '2026-11-06T12:00:00.000Z',
  },
];
