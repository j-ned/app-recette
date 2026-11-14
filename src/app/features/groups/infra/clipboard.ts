export async function copyText(text: string): Promise<boolean> {
  try {
    // `navigator.clipboard` manque hors contexte sécurisé malgré le typage du DOM : l'accès lève alors ici.
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
