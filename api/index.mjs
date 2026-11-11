// Fonction Vercel : l'API bundlée par `pnpm build:vercel-function` pendant le build (source dans
// `server/vercel/function.ts`). Le dossier `_bundle`, préfixé d'un tiret bas, n'est pas une fonction.
export { vercelFunction as default } from './_bundle/function.mjs';
