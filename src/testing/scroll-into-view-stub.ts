// jsdom ne fait aucune mise en page : amener un élément à l'écran n'y a aucun effet observable.
if (!('scrollIntoView' in Element.prototype)) {
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value: () => undefined,
  });
}
